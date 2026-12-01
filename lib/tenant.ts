import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/auth/permissions";
import { TENANT_COOKIE, pickDefaultTenant, tenantSlugSchema, type TenantSummary } from "@/lib/tenant-core";

export type SessionUser = { id: string; email: string | undefined };

/**
 * Sessão do request. `getClaims` valida o JWT localmente (chave pública em cache),
 * evitando uma ida ao servidor de Auth em cada tela.
 */
export const getSession = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const user: SessionUser | null = claims?.sub ? { id: claims.sub, email: typeof claims.email === "string" ? claims.email : undefined } : null;
  return { supabase, user };
});

export async function requireUser() {
  const { supabase, user } = await getSession();
  if (!user) redirect("/login");
  return { supabase, user };
}

export const isPlatformAdmin = cache(async () => {
  const { supabase } = await requireUser();
  const { data } = await supabase.rpc("is_platform_admin");
  return data === true;
});

/** Clientes que o usuário enxerga (o RLS já filtra por membership e status ativo). */
export const listMyTenants = cache(async (): Promise<TenantSummary[]> => {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("tenants").select("id, slug, name, plan").order("name");
  if (error) throw new Error("Não foi possível carregar os clientes.");
  return data;
});

export async function getDefaultTenant() {
  const cookieStore = await cookies();
  return pickDefaultTenant(await listMyTenants(), cookieStore.get(TENANT_COOKIE)?.value);
}

/**
 * Resolve o cliente da URL e valida o acesso no servidor a cada request.
 * Cliente inexistente ou sem acesso responde 404, sem revelar qual dos dois.
 */
export const resolveTenant = cache(async (slug: string) => {
  if (!tenantSlugSchema.safeParse(slug).success) notFound();
  const { supabase, user } = await requireUser();

  // Cliente e papel numa consulta só; a checagem de admin da plataforma corre em paralelo
  // (o menu lateral também usa, e o cache do request reaproveita o resultado).
  const [{ data: row }, platformAdmin] = await Promise.all([
    supabase
      .from("tenants")
      .select("id, slug, name, plan, timezone, memberships(role)")
      .eq("slug", slug)
      .eq("memberships.user_id", user.id)
      .maybeSingle(),
    isPlatformAdmin(),
  ]);
  if (!row) notFound();
  const { memberships, ...tenant } = row;

  const role: Role | null = (memberships[0]?.role as Role | undefined) ?? (platformAdmin ? "admin" : null);
  if (!role) notFound();

  return { tenant, role, user, supabase };
});
