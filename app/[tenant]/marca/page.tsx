import Link from "next/link";
import { PageHeader } from "@/components/shell/app-shell";
import { SCREENS } from "@/components/shell/nav";
import { EmptyState, ErrorNote } from "@/components/ui/states";
import { can } from "@/lib/auth/permissions";
import { profileProgress } from "@/lib/brand/profile";
import { loadCadence } from "@/lib/plan/load";
import { resolveTenant } from "@/lib/tenant";
import { ProfileForm } from "./profile-form";

export default async function BrandProfilePage({ params, searchParams }: PageProps<"/[tenant]/marca">) {
  const { tenant, role, supabase } = await resolveTenant((await params).tenant);
  const sp = await searchParams;
  const header = <PageHeader title={SCREENS.marca.title} sub={SCREENS.marca.sub(tenant.name)} />;

  const { data: accounts } = await supabase.from("ig_accounts").select("id, username").eq("tenant_id", tenant.id).neq("status", "disconnected").order("username");
  const account = accounts?.find((a) => a.id === sp.conta) ?? accounts?.[0];
  if (!account) {
    return (
      <>
        {header}
        <EmptyState
          title="Conecte uma conta para montar o perfil"
          body="O perfil do negócio fica em cada conta do Instagram, porque cada marca tem o seu público e o seu estilo."
          action={<Link className="font-semibold text-brand-dark underline" href={`/${tenant.slug}/contas`}>Abrir Contas do Instagram</Link>}
        />
      </>
    );
  }

  const [{ data: profile, error }, cadence] = await Promise.all([
    supabase
      .from("brand_profiles")
      .select("segment, business_description, products, audience, audience_pains, tone, call_to_action, forbidden_topics, visual_style, visual_avoid, colors, fonts, default_hashtags, is_healthcare")
      .eq("tenant_id", tenant.id)
      .eq("ig_account_id", account.id)
      .maybeSingle(),
    loadCadence(supabase, tenant.id, account.id),
  ]);
  const p = profile ?? null;
  const values = {
    // O nicho escrito na cadência serve de ponto de partida
    segment: p?.segment ?? cadence.niche ?? "",
    business_description: p?.business_description ?? "",
    products: p?.products ?? "",
    audience: p?.audience ?? "",
    audience_pains: p?.audience_pains ?? "",
    tone: p?.tone ?? "",
    call_to_action: p?.call_to_action ?? "",
    forbidden_topics: p?.forbidden_topics ?? "",
    visual_style: p?.visual_style ?? "",
    visual_avoid: p?.visual_avoid ?? "",
    colors: (p?.colors ?? []).join(", "),
    fonts: (p?.fonts ?? []).join(", "),
    default_hashtags: (p?.default_hashtags ?? []).join(", "),
    is_healthcare: p?.is_healthcare ?? false,
  };
  const { filled, total } = profileProgress(values);

  return (
    <>
      {header}
      <div className="flex max-w-3xl flex-col gap-5">
        {accounts!.length > 1 ? (
          <nav aria-label="Conta" className="flex flex-wrap gap-1">
            {accounts!.map((a) => (
              <Link
                key={a.id}
                href={`/${tenant.slug}/marca?conta=${a.id}`}
                aria-current={a.id === account.id ? "page" : undefined}
                className={`inline-flex h-10 items-center rounded-md px-3 text-[14px] ${a.id === account.id ? "bg-brand-soft font-semibold text-brand-dark" : "text-text-2 hover:bg-brand-soft/60"}`}
              >
                @{a.username}
              </Link>
            ))}
          </nav>
        ) : null}
        <p className="text-[14px] text-text-2">
          Perfil de <span className="font-semibold text-foreground">@{account.username}</span>:{" "}
          <span className="tabular-nums">
            {filled} de {total}
          </span>{" "}
          itens principais preenchidos.{" "}
          {filled < total ? "Preencha o que puder; cada item deixa a IA mais certeira." : "A IA já tem o que precisa para acertar o nicho."}
        </p>
        {error ? <ErrorNote>Não foi possível carregar o perfil. Recarregue a página.</ErrorNote> : null}
        <ProfileForm slug={tenant.slug} accountId={account.id} values={values} canEdit={can(role, "edit_content")} canHealth={can(role, "manage_tenant")} />
      </div>
    </>
  );
}
