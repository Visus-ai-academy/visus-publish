import Link from "next/link";
import { PageHeader } from "@/components/shell/app-shell";
import { SCREENS } from "@/components/shell/nav";
import { EmptyState, ErrorNote } from "@/components/ui/states";
import { Notice, StatusDot } from "@/components/ui/status";
import { firstMediaUrls, Thumb } from "@/components/ui/thumb";
import { PROVIDER_LABELS, type CaptionProviderId } from "@/lib/ai/providers";
import { can } from "@/lib/auth/permissions";
import { resolveTenant } from "@/lib/tenant";
import { monthRange, shiftMonth, tomorrowIn, utcToZoned, zonedToUtc } from "@/lib/time";
import { loadCadence } from "@/lib/plan/load";
import { planPlaceholders, profileProgress } from "@/lib/brand/profile";
import { firstProduct } from "@/lib/ai/prompts/brand";
import { monthSlots, takenKeys, weekOptions, weeklySummary } from "@/lib/plan/cadence";
import { DELETABLE_STATUSES } from "@/lib/posts/transitions";
import { FormatTag } from "@/components/ui/format-tag";
import { latestBatch } from "@/lib/ai/queue";
import { AddItemForm, GenerateAll, GenerationProgress, RowActions, SuggestForm } from "./plan-forms";
import { BulkBar, PlanSelection, SelectAll, SelectRow } from "./bulk-delete";

// "Gerar" põe na fila e a fila começa logo depois da resposta (after), no tempo desta função
export const maxDuration = 300;

const GENERATABLE = new Set(["planned", "rejected", "generation_failed"]);
const DELETABLE = new Set<string>(DELETABLE_STATUSES);
const WARN: Record<string, string> = {
  scheduled: "Este post já está agendado e deixa de ser publicado.",
  pending_approval: "Este post está aguardando aprovação.",
};

export default async function PlanningPage({ params, searchParams }: PageProps<"/[tenant]/planejamento">) {
  const { tenant, role, supabase } = await resolveTenant((await params).tenant);
  const sp = await searchParams;
  const canEdit = can(role, "edit_content");
  const current = utcToZoned(new Date(), tenant.timezone).date.slice(0, 7);
  const month = typeof sp.mes === "string" && /^\d{4}-\d{2}$/.test(sp.mes) ? sp.mes : current;
  const { start, end } = monthRange(month, tenant.timezone);

  const { data: accounts } = await supabase.from("ig_accounts").select("id, username, require_approval").eq("tenant_id", tenant.id).eq("status", "connected").order("username");
  const account = accounts?.find((a) => a.id === sp.conta) ?? accounts?.[0];

  const header = <PageHeader title={SCREENS.planejamento.title} sub={SCREENS.planejamento.sub(tenant.name)} />;
  if (!account) {
    return (
      <>
        {header}
        <EmptyState
          title="Conecte uma conta para planejar"
          body="O planejamento é feito por conta do Instagram."
          action={<Link className="font-semibold text-brand-dark underline" href={`/${tenant.slug}/contas`}>Abrir Contas do Instagram</Link>}
        />
      </>
    );
  }

  const { data: rows, error } = await supabase
    .from("posts")
    .select("id, theme, format, status, scheduled_at, caption, caption_provider, media_provider, origin, last_error, compliance_flags, post_media(storage_path, kind, position)")
    .eq("tenant_id", tenant.id)
    .eq("ig_account_id", account.id)
    .gte("scheduled_at", start.toISOString())
    .lt("scheduled_at", end.toISOString())
    .order("scheduled_at");

  const thumbOf = await firstMediaUrls(supabase.storage, rows ?? []);
  const [y, m] = month.split("-").map(Number);
  const monthName = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
  const fmt = new Intl.DateTimeFormat("pt-BR", { timeZone: tenant.timezone, weekday: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const base = `/${tenant.slug}/planejamento`;
  const q = (o: { mes?: string; conta?: string }) => `${base}?mes=${o.mes ?? month}&conta=${o.conta ?? account.id}`;
  // Fila de geração em segundo plano destes posts
  const { data: requests } = rows?.length
    ? await supabase
        .from("generation_requests")
        .select("post_id, batch_id, status, error, created_at, finished_at")
        .eq("tenant_id", tenant.id)
        .in(
          "post_id",
          rows.map((r) => r.id),
        )
        .gte("created_at", new Date(new Date().getTime() - 2 * 86_400_000).toISOString())
        .order("created_at", { ascending: false })
        .limit(1000)
    : { data: [] };
  const inQueue = new Map<string, "queued" | "running">();
  for (const q of requests ?? []) if (q.status === "queued" || q.status === "running") inQueue.set(q.post_id, q.status);
  const batch = latestBatch(requests ?? []);
  const lastFinished = Math.max(0, ...(requests ?? []).filter((q) => q.batch_id === batch?.batchId && q.finished_at).map((q) => new Date(q.finished_at!).getTime()));
  const showBatch = batch && (batch.active > 0 || lastFinished > new Date().getTime() - 30 * 60_000);
  const pending = (rows ?? []).filter((r) => r.origin === "ai" && GENERATABLE.has(r.status) && !(r.status === "planned" && r.caption) && !inQueue.has(r.id));
  const providerLabel = (p: string | null) => (p && p in PROVIDER_LABELS ? PROVIDER_LABELS[p as CaptionProviderId] : "—");
  const defaultDate = month === current ? tomorrowIn(tenant.timezone) : `${month}-01`;
  const [cadence, { data: brand }] = await Promise.all([
    loadCadence(supabase, tenant.id, account.id),
    supabase
      .from("brand_profiles")
      .select("segment, business_description, products, audience, audience_pains, tone, visual_style")
      .eq("tenant_id", tenant.id)
      .eq("ig_account_id", account.id)
      .maybeSingle(),
  ]);
  const examples = planPlaceholders(firstProduct(brand));
  const profile = profileProgress(brand);
  const profileHref = `/${tenant.slug}/marca?conta=${account.id}`;
  const soonest = new Date().getTime() + 60 * 60_000;
  const today = utcToZoned(new Date(), tenant.timezone).date;
  const taken = takenKeys(rows ?? [], tenant.timezone);
  const freeSlots =
    month < current ? [] : monthSlots(month, cadence.slots, today.startsWith(month) ? Number(today.slice(8)) + 1 : 1, taken).filter((x) => zonedToUtc(x.date, x.time, tenant.timezone).getTime() > soonest);

  const deletable = canEdit ? (rows ?? []).filter((r) => DELETABLE.has(r.status)) : [];

  return (
    <>
      {header}
      <div className="flex flex-col gap-5">
        <nav aria-label="Conta e mês" className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Conta">
            {accounts!.map((a) => (
              <Link
                key={a.id}
                href={q({ conta: a.id })}
                aria-current={a.id === account.id ? "page" : undefined}
                className={`inline-flex h-10 items-center rounded-md px-3 text-[14px] ${a.id === account.id ? "bg-brand-soft font-semibold text-brand-dark" : "text-text-2 hover:bg-brand-soft/60"}`}
              >
                @{a.username}
              </Link>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Link href={q({ mes: shiftMonth(month, -1) })} aria-label="Mês anterior" className="inline-flex size-10 items-center justify-center rounded-md border border-border-strong hover:bg-subtle">
              ‹
            </Link>
            <span className="min-w-32 text-center font-semibold capitalize tabular-nums">
              {monthName} {y}
            </span>
            <Link href={q({ mes: shiftMonth(month, 1) })} aria-label="Próximo mês" className="inline-flex size-10 items-center justify-center rounded-md border border-border-strong hover:bg-subtle">
              ›
            </Link>
          </div>
        </nav>

        {canEdit && !(brand?.segment || cadence.niche) ? (
          <Notice tone="info">
            A IA ainda não conhece o negócio de @{account.username}, por isso os temas podem sair fora do nicho.{" "}
            <Link href={profileHref} className="font-semibold underline">
              Preencher o perfil do negócio
            </Link>
          </Notice>
        ) : canEdit && profile.filled < profile.total ? (
          <p className="text-[13px] text-text-2">
            A IA usa o perfil do negócio de @{account.username} ({profile.filled} de {profile.total} itens preenchidos).{" "}
            <Link href={profileHref} className="text-brand-dark underline">
              Completar o perfil
            </Link>
          </p>
        ) : null}

        {canEdit ? (
          <section aria-label="Adicionar e sugerir temas" className="flex flex-col gap-2">
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <div className="rounded-lg border border-border p-5">
                <AddItemForm slug={tenant.slug} accountId={account.id} defaultDate={defaultDate} placeholder={examples.theme} />
              </div>
              <div className="rounded-lg border border-border p-5">
                <SuggestForm
                  slug={tenant.slug}
                  accountId={account.id}
                  month={month}
                  monthName={monthName}
                  weeks={weekOptions(freeSlots, month)}
                  placeholders={examples}
                  cadence={{ summary: weeklySummary(cadence.slots), saved: cadence.saved, free: freeSlots.length, href: `${base}/cadencia?conta=${account.id}&mes=${month}` }}
                />
              </div>
            </div>
            <p className="text-[13px] text-text-2">
              Depois de gerar, @{account.username} {account.require_approval ? "manda os posts para aprovação." : "agenda direto (posts com alerta de saúde vão para aprovação)."}{" "}
              <Link href={`/${tenant.slug}/contas`} className="text-brand-dark underline">
                Mudar em Contas
              </Link>
            </p>
          </section>
        ) : null}

        <section>
          <PlanSelection ids={deletable.map((r) => r.id)}>
            <div className="flex min-w-0 flex-col rounded-lg border border-border">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
              <div>
                <h2 className="text-[15px] font-semibold">
                  Plano de {monthName} · @{account.username}
                </h2>
                <p className="text-[13px] tabular-nums text-text-2">
                  {rows?.length ?? 0} itens · {pending.length} sem conteúdo gerado
                </p>
              </div>
              {canEdit && pending.length ? <GenerateAll slug={tenant.slug} ids={pending.map((r) => r.id)} /> : null}
            </div>
            {showBatch ? <GenerationProgress slug={tenant.slug} summary={batch} canEdit={canEdit} /> : null}
            {canEdit ? <BulkBar slug={tenant.slug} warnIds={deletable.filter((r) => r.status in WARN).map((r) => r.id)} /> : null}
            {error ? (
              <div className="p-4">
                <ErrorNote>Não foi possível carregar o planejamento.</ErrorNote>
              </div>
            ) : !rows.length ? (
              <p className="p-4 text-text-2">Nada planejado para {monthName}. Adicione um tema, escreva os seus ou peça sugestões à IA.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[660px] border-collapse text-left text-[14px]">
                  <thead>
                    <tr className="border-b border-brand/40 text-[13px] text-brand-dark">
                      {canEdit ? (
                        <th className="w-px py-0 pl-2 font-medium">
                          <SelectAll />
                        </th>
                      ) : null}
                      <th className={`${canEdit ? "pr-4" : "px-4"} py-2 font-medium`}>Data</th>
                      <th className="py-2 pr-3 font-medium">
                        <span className="sr-only">Mídia</span>
                      </th>
                      <th className="py-2 pr-4 font-medium">Tema</th>
                      <th className="py-2 pr-4 font-medium">Formato</th>
                      <th className="py-2 pr-4 font-medium">Gerado por</th>
                      <th className="py-2 pr-4 font-medium">Status</th>
                      <th className="py-2 pr-4 font-medium">
                        <span className="sr-only">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const waitingVideo = r.status === "planned" && r.format === "reels" && !!r.caption && !r.post_media.length;
                      return (
                        <tr key={r.id} className="border-b border-row align-top">
                          {canEdit ? <td className="w-px py-1 pl-2">{DELETABLE.has(r.status) ? <SelectRow id={r.id} label={r.theme} /> : null}</td> : null}
                          <td className={`whitespace-nowrap ${canEdit ? "pr-4" : "px-4"} py-3 font-semibold tabular-nums`}>{fmt.format(new Date(r.scheduled_at))}</td>
                          <td className="py-2 pr-3">
                            <Thumb {...thumbOf(r.id)} alt={r.theme} />
                          </td>
                          <td className="py-3 pr-4">
                            <Link href={`${base}/${r.id}`} className="font-medium hover:underline">
                              {r.theme}
                            </Link>
                            {r.status === "generation_failed" && r.last_error ? <p className="text-[13px] text-danger">{r.last_error}</p> : null}
                            {r.compliance_flags.length ? <p className="text-[13px] text-danger">Atenção: {r.compliance_flags.join("; ")}</p> : null}
                          </td>
                          <td className="py-3 pr-4">
                            <FormatTag format={r.format} />
                          </td>
                          <td className="py-3 pr-4 text-text-2">{r.origin === "upload" ? "Equipe" : providerLabel(r.media_provider ?? r.caption_provider)}</td>
                          <td className="py-3 pr-4">{waitingVideo ? <span className="text-text-2">Aguardando vídeo</span> : <StatusDot status={r.status} />}</td>
                          <td className="w-px py-3 pr-4 text-right whitespace-nowrap">
                            {canEdit ? <RowActions
                                slug={tenant.slug}
                                postId={r.id}
                                canGenerate={r.origin === "ai" && GENERATABLE.has(r.status)}
                                regenerate={!!r.caption}
                                canDelete={DELETABLE.has(r.status)}
                                warn={WARN[r.status]}
                                queued={inQueue.get(r.id)}
                              /> : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            </div>
          </PlanSelection>
        </section>
      </div>
    </>
  );
}
