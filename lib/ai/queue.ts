import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { generatePost, PlanError, type RegenerateOpts } from "./plan";
import type { ProvidersConfig } from "./providers";
import { AiProviderError } from "./providers/types";

type Db = SupabaseClient<Database>;
type Request = Database["public"]["Tables"]["generation_requests"]["Row"];

/** Tempo para começar um post novo. Um carrossel pode levar uns 3 min; a função tem 5. */
export const START_BUDGET_MS = 100_000;

/** Erros que valem para o lote inteiro: sem chave de IA ou sem créditos não adianta seguir. */
export const stopsBatch = (error: string) => /configurada|chave|créditos/i.test(error);

/** O que refazer, gravado no pedido (Aprovações → Gerar de novo). Pedido antigo ou inválido = tudo. */
const optionsSchema = z.object({ only: z.enum(["caption", "image"]).optional(), hint: z.string().max(500).optional() });
export function requestOptions(raw: unknown): RegenerateOpts {
  const r = optionsSchema.safeParse(raw ?? {});
  return r.success ? { only: r.data.only, hint: r.data.hint || undefined } : {};
}

export type RequestResult = { id: string; postId: string; ok: boolean; error?: string };

async function close(db: Db, req: Request, error?: string) {
  await db
    .from("generation_requests")
    .update({ status: error ? "failed" : "done", error: error ?? null, finished_at: new Date().toISOString() })
    .eq("tenant_id", req.tenant_id)
    .eq("id", req.id);
}

async function run(db: Db, req: Request, providers?: ProvidersConfig): Promise<RequestResult | null> {
  const { data: started, error } = await db.rpc("start_generation_request", { p_request: req.id });
  if (error) {
    console.error("start_generation_request", error.message);
    await close(db, req, "Não foi possível começar a geração. Tente de novo.");
    return { id: req.id, postId: req.post_id, ok: false };
  }
  if (!started) return null; // o post mudou de status; o banco já fechou o pedido

  const r = await generatePost(db, req.tenant_id, req.post_id, { providers, ...requestOptions(req.options) }).catch((e: unknown) => ({
    status: "generation_failed",
    error: e instanceof PlanError || e instanceof AiProviderError ? e.message : "Não foi possível gerar agora. Tente de novo.",
  }));
  await close(db, req, r.error);
  if (r.error && stopsBatch(r.error)) {
    // Os outros do lote não começaram: ficam com o mesmo aviso e os posts continuam como estavam
    await db
      .from("generation_requests")
      .update({ status: "failed", error: r.error, finished_at: new Date().toISOString() })
      .eq("tenant_id", req.tenant_id)
      .eq("batch_id", req.batch_id)
      .eq("status", "queued");
  }
  return { id: req.id, postId: req.post_id, ok: !r.error, error: r.error };
}

/**
 * Processa a fila de geração enquanto houver tempo para começar outro post.
 * Vários processos podem rodar juntos: o banco entrega cada pedido a um só (skip locked).
 */
export async function processGenerationQueue(
  db: Db,
  opts: { providers?: ProvidersConfig; budgetMs?: number; now?: () => number } = {},
): Promise<{ results: RequestResult[]; more: boolean }> {
  const now = opts.now ?? Date.now;
  const start = now();
  const budget = opts.budgetMs ?? START_BUDGET_MS;
  const results: RequestResult[] = [];
  while (now() - start < budget) {
    const { data, error } = await db.rpc("claim_generation_requests", { p_limit: 1 });
    if (error) {
      console.error("claim_generation_requests", error.message);
      return { results, more: false };
    }
    const req = data?.[0];
    if (!req) return { results, more: false };
    const r = await run(db, req, opts.providers);
    if (r) results.push(r);
  }
  return { results, more: true };
}

/** Pede ao próprio app outra rodada da fila (a função atual está perto do limite de tempo). */
export async function kickGenerationQueue(): Promise<void> {
  const base = process.env.APP_URL?.trim().replace(/\/$/, "");
  const secret = process.env.CRON_SECRET;
  if (!base || !secret) return; // sem isso, o agendador de minuto em minuto continua a fila
  await fetch(`${base}/api/jobs/generate-queue`, { method: "POST", headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(10_000) }).catch(
    (e: unknown) => console.error("generate-queue", e instanceof Error ? e.message : e),
  );
}

/** Roda a fila e, se sobrou trabalho, chama a próxima rodada. Para usar dentro de after(). */
export async function drainGenerationQueue(db: Db, opts: { providers?: ProvidersConfig } = {}): Promise<void> {
  try {
    const { more } = await processGenerationQueue(db, opts);
    if (more) await kickGenerationQueue();
  } catch (e) {
    console.error("generation-queue", e instanceof Error ? e.message : e);
  }
}

export type BatchSummary = { batchId: string; total: number; done: number; failed: number; active: number; canceled: number; errors: string[] };

/** Progresso do lote mais recente (pedidos em ordem do mais novo para o mais antigo). */
export function latestBatch(reqs: Pick<Request, "batch_id" | "status" | "error" | "created_at">[]): BatchSummary | null {
  if (!reqs.length) return null;
  const newest = reqs.reduce((a, b) => (b.created_at > a.created_at ? b : a));
  const batch = reqs.filter((r) => r.batch_id === newest.batch_id);
  const count = (s: string) => batch.filter((r) => r.status === s).length;
  return {
    batchId: newest.batch_id,
    total: batch.length,
    done: count("done"),
    failed: count("failed"),
    canceled: count("canceled"),
    active: count("queued") + count("running"),
    errors: [...new Set(batch.filter((r) => r.status === "failed" && r.error).map((r) => r.error!))],
  };
}
