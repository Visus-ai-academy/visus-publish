"use server";

import { revalidatePath } from "next/cache";
import { can } from "@/lib/auth/permissions";
import { brandProfileSchema } from "@/lib/brand/profile";
import { resolveTenant } from "@/lib/tenant";

export type ProfileState = { error?: string; ok?: string } | undefined;

/** Salva o perfil do negócio da conta. Grava com o cliente do usuário: a RLS confere tenant e papel. */
export async function saveBrandProfile(slug: string, _: ProfileState, formData: FormData): Promise<ProfileState> {
  try {
    const { tenant, role, supabase, user } = await resolveTenant(slug);
    if (!can(role, "edit_content")) return { error: "Seu papel não permite editar o perfil do negócio." };
    const raw = Object.fromEntries([...formData.entries()].filter(([k]) => !k.startsWith("$")));
    const parsed = brandProfileSchema.safeParse({ ...raw, is_healthcare: formData.get("is_healthcare") === "on" });
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const { accountId, ...p } = parsed.data;

    const { data: account } = await supabase.from("ig_accounts").select("id").eq("tenant_id", tenant.id).eq("id", accountId).maybeSingle();
    if (!account) return { error: "Conta não encontrada." };
    // Ligar ou desligar as regras de saúde muda a aprovação obrigatória: só o administrador
    if (!can(role, "manage_tenant")) {
      const { data: current } = await supabase.from("brand_profiles").select("is_healthcare").eq("tenant_id", tenant.id).eq("ig_account_id", accountId).maybeSingle();
      p.is_healthcare = current?.is_healthcare ?? false;
    }

    const { error } = await supabase
      .from("brand_profiles")
      .upsert({ ...p, tenant_id: tenant.id, ig_account_id: accountId, updated_by: user.id, updated_at: new Date().toISOString() });
    if (error) {
      console.error("saveBrandProfile", error.message);
      return { error: "Não foi possível salvar o perfil." };
    }
    for (const path of ["marca", "planejamento", "criativos"]) revalidatePath(`/${slug}/${path}`);
    return { ok: "Perfil salvo. As próximas sugestões e gerações da IA já usam estas informações." };
  } catch {
    return { error: "Não foi possível salvar o perfil." };
  }
}
