import { beforeEach, describe, expect, it, vi } from "vitest";

const generatePost = vi.fn();
// Falha inesperada fora do vi.fn (o vitest acusa promessa recusada devolvida por um mock)
const crash = vi.hoisted(() => ({ on: false }));
vi.mock("./plan", () => ({
  generatePost: async (...a: unknown[]) => {
    if (crash.on) throw new Error("detalhe interno");
    return generatePost(...a);
  },
  PlanError: class PlanError extends Error {},
}));

const { latestBatch, processGenerationQueue, requestOptions, stopsBatch } = await import("./queue");

type Req = { id: string; tenant_id: string; post_id: string; batch_id: string; status: string };

/** Banco simulado: entrega a fila em ordem e registra as atualizações. */
function fakeDb(queue: Req[], opts: { startOk?: (id: string) => boolean } = {}) {
  const updates: { values: Record<string, unknown>; filters: Record<string, unknown> }[] = [];
  const db = {
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === "claim_generation_requests") {
        const next = queue.find((r) => r.status === "queued");
        if (!next) return { data: [], error: null };
        next.status = "running";
        return { data: [next], error: null };
      }
      if (name === "start_generation_request") return { data: opts.startOk ? opts.startOk(String(args.p_request)) : true, error: null };
      return { data: null, error: null };
    }),
    from: () => ({
      update(values: Record<string, unknown>) {
        const filters: Record<string, unknown> = {};
        const chain = {
          eq(col: string, v: unknown) {
            filters[col] = v;
            return chain;
          },
          then(res: (v: unknown) => void) {
            updates.push({ values, filters });
            // aplica no lote simulado
            for (const r of queue) if (Object.entries(filters).every(([k, v]) => (r as Record<string, unknown>)[k] === v)) r.status = String(values.status);
            res({ error: null });
          },
        };
        return chain;
      },
    }),
  };
  return { db: db as never, updates };
}

const req = (id: string, batch = "b1"): Req => ({ id, tenant_id: "t1", post_id: `p-${id}`, batch_id: batch, status: "queued" });

beforeEach(() => generatePost.mockReset());

describe("fila de geração", () => {
  it("gera cada pedido e marca como pronto ou com erro", async () => {
    const queue = [req("1"), req("2")];
    generatePost.mockResolvedValueOnce({ status: "scheduled" }).mockResolvedValueOnce({ status: "generation_failed", error: "A arte falhou." });
    const { db } = fakeDb(queue);
    const r = await processGenerationQueue(db);
    expect(r.more).toBe(false);
    expect(r.results.map((x) => x.ok)).toEqual([true, false]);
    expect(queue.map((q) => q.status)).toEqual(["done", "failed"]);
    expect(generatePost).toHaveBeenCalledWith(db, "t1", "p-1", expect.anything());
  });

  it("sem chave de IA, o resto do lote para com o mesmo aviso", async () => {
    const queue = [req("1"), req("2"), req("3"), req("4", "outro")];
    generatePost.mockResolvedValue({ status: "generation_failed", error: "A geração com IA ainda não foi configurada. Um administrador precisa cadastrar a chave de IA." });
    const { db } = fakeDb(queue);
    const r = await processGenerationQueue(db);
    expect(generatePost).toHaveBeenCalledTimes(2); // o pedido 1 e o do outro lote
    expect(r.results).toHaveLength(2);
    expect(queue.map((q) => q.status)).toEqual(["failed", "failed", "failed", "failed"]);
  });

  it("pula o post que mudou de status", async () => {
    const queue = [req("1"), req("2")];
    generatePost.mockResolvedValue({ status: "scheduled" });
    const { db } = fakeDb(queue, { startOk: (id) => id !== "1" });
    const r = await processGenerationQueue(db);
    expect(generatePost).toHaveBeenCalledTimes(1);
    expect(r.results.map((x) => x.id)).toEqual(["2"]);
  });

  it("para de pegar posts novos quando acaba o tempo e avisa que sobrou", async () => {
    const queue = [req("1"), req("2"), req("3")];
    generatePost.mockResolvedValue({ status: "scheduled" });
    let t = 0;
    const { db } = fakeDb(queue);
    const r = await processGenerationQueue(db, { budgetMs: 100, now: () => (t += 60) });
    expect(r.more).toBe(true);
    expect(generatePost).toHaveBeenCalledTimes(1);
    expect(queue[2].status).toBe("queued");
  });

  it("erro inesperado vira mensagem genérica", async () => {
    const queue = [req("1")];
    crash.on = true;
    const { db } = fakeDb(queue);
    const r = await processGenerationQueue(db);
    crash.on = false;
    expect(r.results[0].error).toBe("Não foi possível gerar agora. Tente de novo.");
  });
});

describe("resumo do lote", () => {
  it("usa só o lote mais recente", () => {
    const s = latestBatch([
      { batch_id: "velho", status: "failed", error: "x", created_at: "2026-12-01T10:00:00Z" },
      { batch_id: "novo", status: "done", error: null, created_at: "2026-12-01T11:00:00Z" },
      { batch_id: "novo", status: "queued", error: null, created_at: "2026-12-01T11:00:00Z" },
      { batch_id: "novo", status: "failed", error: "A arte falhou.", created_at: "2026-12-01T11:00:00Z" },
      { batch_id: "novo", status: "failed", error: "A arte falhou.", created_at: "2026-12-01T11:00:00Z" },
    ]);
    expect(s).toMatchObject({ batchId: "novo", total: 4, done: 1, failed: 2, active: 1, errors: ["A arte falhou."] });
    expect(latestBatch([])).toBeNull();
  });

  it("reconhece erros que valem para o lote todo", () => {
    expect(stopsBatch("Créditos insuficientes para gerar.")).toBe(true);
    expect(stopsBatch("A arte falhou.")).toBe(false);
  });
});

describe("o que refazer no pedido", () => {
  it("lê legenda/arte e orientação; pedido antigo ou inválido gera tudo", () => {
    expect(requestOptions({ only: "image", hint: "sem pessoa", source: "review" })).toEqual({ only: "image", hint: "sem pessoa" });
    expect(requestOptions({ only: "caption", hint: "" })).toEqual({ only: "caption", hint: undefined });
    expect(requestOptions({})).toEqual({ only: undefined, hint: undefined });
    expect(requestOptions(undefined)).toEqual({ only: undefined, hint: undefined });
    expect(requestOptions({ only: "tudo" })).toEqual({});
  });

  it("passa as opções do pedido para a geração", async () => {
    const queue = [{ ...req("1"), options: { only: "caption", hint: "mais curta" } }];
    generatePost.mockResolvedValueOnce({ status: "pending_approval" });
    const { db } = fakeDb(queue);
    await processGenerationQueue(db);
    expect(generatePost).toHaveBeenCalledWith(db, "t1", "p-1", expect.objectContaining({ only: "caption", hint: "mais curta" }));
  });
});
