import { timingSafeEqual } from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";
import { providersFromEnv } from "@/lib/ai/providers";
import { drainGenerationQueue } from "@/lib/ai/queue";
import { pollVideoJobs } from "@/lib/ai/video";
import { refreshExpiringTokens } from "@/lib/meta/accounts";
import { MetaApiError, refreshToken } from "@/lib/meta/client";
import { getMetaConfig } from "@/lib/meta/config";
import { metaPort, type MetaPort } from "@/lib/meta/port";
import { metricoolEnv, metricoolPort } from "@/lib/metricool/port";
import { publishDue } from "@/lib/publishing/publisher";
import { weeklyAnalysis } from "@/lib/insights/analysis";
import { collectInsights, insightsPort } from "@/lib/insights/collect";
import { createAdminClient } from "@/lib/supabase/admin";

// Rotinas chamadas pelo agendador (pg_cron + pg_net, ou cron da hospedagem).
// Autenticação: Authorization: Bearer $CRON_SECRET.
export const maxDuration = 300;

const notConfigured = async (): Promise<never> => {
  throw new MetaApiError("o app da Meta ainda não está configurado no servidor", 0, undefined, undefined, false);
};
const unconfiguredMeta: MetaPort = {
  publishingLimit: notConfigured,
  createContainer: notConfigured,
  containerStatus: notConfigured,
  publishContainer: notConfigured,
  getPermalink: notConfigured,
};

function authorized(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const got = request.headers.get("authorization") ?? "";
  if (!secret || secret.length < 32) return false;
  const a = Buffer.from(`Bearer ${secret}`);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest, ctx: RouteContext<"/api/jobs/[job]">) {
  if (!authorized(request)) return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  const { job } = await ctx.params;
  const cfg = getMetaConfig();
  const db = createAdminClient();

  switch (job) {
    case "publish-due": {
      // Sem app da Meta configurado, contas da Meta falham com mensagem clara e as do Metricool seguem.
      const meta = cfg ? metaPort(cfg) : unconfiguredMeta;
      const results = await publishDue({ db, meta, metricool: metricoolPort(metricoolEnv()) });
      // O mesmo agendador de minuto em minuto confere os vídeos da IA em andamento
      const videos = await pollVideoJobs(db, { providers: providersFromEnv() }).catch((e: unknown) => {
        console.error("poll-generation", e instanceof Error ? e.message : e);
        return [];
      });
      // E continua a fila de "Gerar legendas e criativos" depois de responder
      after(() => drainGenerationQueue(createAdminClient(), { providers: providersFromEnv() }));
      return NextResponse.json({ processed: results.length, results, videos: videos.length });
    }
    case "poll-generation": {
      const videos = await pollVideoJobs(db, { providers: providersFromEnv() });
      return NextResponse.json({ processed: videos.length, done: videos.filter((v) => v.state === "done").length, failed: videos.filter((v) => v.state === "failed").length });
    }
    case "generate-queue": {
      // Responde na hora; a fila roda em seguida, no limite de tempo desta função
      after(() => drainGenerationQueue(db, { providers: providersFromEnv() }));
      return NextResponse.json({ started: true });
    }
    case "refresh-tokens": {
      if (!cfg) return NextResponse.json({ processed: 0, skipped: "Meta não configurada" });
      const results = await refreshExpiringTokens(db, (t) => refreshToken(cfg, t));
      return NextResponse.json({ processed: results.length, failed: results.filter((r) => !r.ok).length });
    }
    case "collect-insights": {
      if (!cfg) return NextResponse.json({ processed: 0, skipped: "Meta não configurada" });
      const results = await collectInsights(db, insightsPort(cfg));
      return NextResponse.json({ processed: results.length, failed: results.filter((r) => !r.ok).length, read: results.reduce((s, r) => s + r.read, 0) });
    }
    case "weekly-analysis": {
      const results = await weeklyAnalysis(db, { providers: providersFromEnv() });
      return NextResponse.json({ processed: results.length, failed: results.filter((r) => !r.ok).length });
    }
    default:
      return NextResponse.json({ error: "rotina desconhecida" }, { status: 404 });
  }
}
