import Link from "next/link";
import { PageHeader } from "@/components/shell/app-shell";
import { SCREENS } from "@/components/shell/nav";
import { EmptyState, ErrorNote } from "@/components/ui/states";
import { can } from "@/lib/auth/permissions";
import { FORMAT_LABELS } from "@/lib/posts/upload";
import { resolveTenant } from "@/lib/tenant";
import { ReviewButtons } from "../post-buttons";
import { AutoRefresh } from "../planejamento/[id]/item-forms";

export default async function ApprovalsPage({ params }: PageProps<"/[tenant]/aprovacoes">) {
  const { tenant, role, supabase } = await resolveTenant((await params).tenant);
  const canApprove = can(role, "approve");
  const canEdit = can(role, "edit_content");

  const { data: posts, error } = await supabase
    .from("posts")
    .select("id, theme, format, origin, caption, scheduled_at, ig_accounts(username), post_media(storage_path, kind, position)")
    .eq("tenant_id", tenant.id)
    .eq("status", "pending_approval")
    .order("scheduled_at");

  // Posts que saíram daqui para ganhar uma nova versão (Gerar de novo): na fila, gerando ou com erro recente
  const { data: redoReqs } = await supabase
    .from("generation_requests")
    .select("id, post_id, status, error, created_at, posts(theme, status, scheduled_at)")
    .eq("tenant_id", tenant.id)
    .eq("options->>source", "review")
    .gte("created_at", new Date(new Date().getTime() - 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(50);
  const seen = new Set<string>();
  const redo = (redoReqs ?? []).filter((r) => {
    if (seen.has(r.post_id)) return false; // só o pedido mais novo de cada post
    seen.add(r.post_id);
    if (r.status === "queued" || r.status === "running") return true;
    // Com erro: mostra enquanto o post não foi gerado de outro jeito
    return r.status === "failed" && (r.posts?.status === "generation_failed" || r.posts?.status === "rejected");
  });
  const active = redo.some((r) => r.status === "queued" || r.status === "running");

  const paths = (posts ?? []).flatMap((p) => p.post_media.map((m) => m.storage_path));
  const { data: signed } = paths.length ? await supabase.storage.from("media").createSignedUrls(paths, 600) : { data: [] };
  const urlOf = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const when = new Intl.DateTimeFormat("pt-BR", { timeZone: tenant.timezone, weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <>
      <PageHeader title={SCREENS.aprovacoes.title} sub={SCREENS.aprovacoes.sub(tenant.name)} />
      <div className="flex max-w-[960px] flex-col gap-4">
        {error ? (
          <ErrorNote>Não foi possível carregar as aprovações.</ErrorNote>
        ) : null}
        {redo.length ? (
          <section aria-labelledby="redo-title" className="rounded-xl border border-border p-4">
            {active ? <AutoRefresh every={15_000} /> : null}
            <h2 id="redo-title" className="text-[14px] font-semibold">
              Gerando nova versão
            </h2>
            <p className="mb-2 text-[13px] text-text-2">Quando a IA terminar, o post volta para esta lista. Você pode sair da tela.</p>
            <ul className="flex flex-col divide-y divide-border">
              {redo.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-[14px]">{r.posts?.theme}</p>
                    {r.posts?.scheduled_at ? <p className="text-[13px] text-text-2 tabular-nums">{when.format(new Date(r.posts.scheduled_at))}</p> : null}
                    {r.status === "failed" && r.error ? <p className="text-[13px] text-danger">{r.error}</p> : null}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1.5 text-[13px]">
                      <span aria-hidden className={`size-2 rounded-full ${r.status === "failed" ? "bg-danger" : "bg-brand"}`} />
                      {r.status === "running" ? "Gerando…" : r.status === "queued" ? "Na fila" : "Não deu certo"}
                    </span>
                    <Link href={`/${tenant.slug}/planejamento/${r.post_id}`} className="inline-flex h-10 items-center rounded-md px-2.5 text-[13px] font-semibold hover:bg-muted">
                      Abrir
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {error ? null : posts.length === 0 && redo.length === 0 ? (
          <EmptyState
            title="Nenhuma publicação esperando você"
            body="Conteúdos para contas que pedem aprovação aparecem aqui. Contas que publicam direto vão para o calendário como agendadas."
            action={<Link className="font-semibold text-brand-dark underline" href={`/${tenant.slug}/calendario`}>Abrir calendário</Link>}
          />
        ) : (
          posts.map((p) => {
            const media = [...p.post_media].sort((a, b) => a.position - b.position);
            return (
              <article key={p.id} className="grid grid-cols-[200px_1fr] gap-5 rounded-xl border border-border p-4">
                <div className="flex flex-col gap-2">
                  {media.slice(0, 1).map((m) =>
                    m.kind === "video" ? (
                      <video key={m.storage_path} src={urlOf.get(m.storage_path) ?? undefined} controls preload="metadata" className="aspect-[4/5] w-full rounded-md bg-muted object-cover" />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element -- URL assinada e temporária
                      <img key={m.storage_path} loading="lazy" decoding="async" src={urlOf.get(m.storage_path) ?? ""} alt={`Criativo: ${p.theme}`} className="aspect-[4/5] w-full rounded-md bg-muted object-cover" />
                    ),
                  )}
                  {media.length > 1 ? <p className="text-[13px] text-text-2 tabular-nums">+{media.length - 1} arquivos</p> : null}
                </div>
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="text-[13px] text-text-2">
                      @{p.ig_accounts?.username} · {FORMAT_LABELS[p.format]} · <span className="tabular-nums">{when.format(new Date(p.scheduled_at))}</span>
                    </p>
                    <h2 className="text-[16px] font-semibold">{p.theme}</h2>
                  </div>
                  <p className="whitespace-pre-wrap text-text-2">{p.caption || "Sem legenda."}</p>
                  {canApprove || (canEdit && p.origin === "ai") ? (
                    <ReviewButtons slug={tenant.slug} postId={p.id} canApprove={canApprove} canRegenerate={canEdit && p.origin === "ai"} isReels={p.format === "reels"} />
                  ) : null}
                  {canApprove ? null : <p className="text-[13px] text-muted-fg">Aguardando um aprovador.</p>}
                </div>
              </article>
            );
          })
        )}
      </div>
    </>
  );
}
