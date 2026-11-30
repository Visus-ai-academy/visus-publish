"use server";

import { revalidatePath } from "next/cache";
import { can } from "@/lib/auth/permissions";
import { createInvitation, inviteSchema, type InvitationResult } from "@/lib/invitations/create";
import { invitationIdSchema, memberChangeError, memberIdSchema, memberRoleSchema, type TeamMember } from "@/lib/team/rules";
import { resolveTenant } from "@/lib/tenant";

export type InviteState = { error?: string; link?: string; email?: string; emailSent?: boolean; emailError?: string } | undefined;
export type TeamResult = { ok: true; self?: boolean } | { ok: false; error: string };
export type ResendResult = ({ ok: true; email: string } & InvitationResult) | { ok: false; error: string };

const ONLY_ADMIN = "Só administradores mudam a equipe.";

export async function inviteMember(slug: string, _: InviteState, formData: FormData): Promise<InviteState> {
  const { tenant, role, supabase } = await resolveTenant(slug);
  if (!can(role, "manage_tenant")) return { error: "Só administradores convidam pessoas." };

  const parsed = inviteSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  try {
    const result = await createInvitation(supabase, tenant.id, tenant.name, parsed.data);
    revalidatePath(`/${slug}/equipe`);
    return { ...result, email: parsed.data.email };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Carrega a equipe com o cliente do usuário (RLS) e aplica a regra do último admin. */
async function guardMemberChange(slug: string, userId: string, newRole: TeamMember["role"] | null) {
  const ctx = await resolveTenant(slug);
  if (!can(ctx.role, "manage_tenant")) return { ok: false, error: ONLY_ADMIN } as const;
  const { data, error } = await ctx.supabase.rpc("tenant_members", { p_tenant: ctx.tenant.id });
  if (error) return { ok: false, error: "Não foi possível carregar a equipe. Tente de novo." } as const;
  const problem = memberChangeError((data ?? []) as TeamMember[], userId, newRole);
  if (problem) return { ok: false, error: problem } as const;
  return { ok: true, ctx } as const;
}

function dbError(message: string | undefined, fallback: string) {
  return message?.includes("pelo menos um admin")
    ? "A equipe precisa de pelo menos um administrador. Promova outra pessoa antes."
    : fallback;
}

export async function changeMemberRole(slug: string, userId: string, role: string): Promise<TeamResult> {
  const parsed = memberRoleSchema.safeParse({ userId, role });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const guard = await guardMemberChange(slug, parsed.data.userId, parsed.data.role);
  if (!guard.ok) return { ok: false, error: guard.error };
  const { tenant, supabase, user } = guard.ctx;

  const { data, error } = await supabase
    .from("memberships")
    .update({ role: parsed.data.role })
    .eq("tenant_id", tenant.id)
    .eq("user_id", parsed.data.userId)
    .select("user_id");
  if (error || !data?.length) return { ok: false, error: dbError(error?.message, "Não foi possível mudar o papel.") };

  revalidatePath(`/${slug}/equipe`);
  return { ok: true, self: parsed.data.userId === user.id };
}

export async function removeMember(slug: string, userId: string): Promise<TeamResult> {
  const parsed = memberIdSchema.safeParse(userId);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const guard = await guardMemberChange(slug, parsed.data, null);
  if (!guard.ok) return { ok: false, error: guard.error };
  const { tenant, supabase, user } = guard.ctx;

  const { data, error } = await supabase
    .from("memberships")
    .delete()
    .eq("tenant_id", tenant.id)
    .eq("user_id", parsed.data)
    .select("user_id");
  if (error || !data?.length) return { ok: false, error: dbError(error?.message, "Não foi possível remover a pessoa.") };

  revalidatePath(`/${slug}/equipe`);
  return { ok: true, self: parsed.data === user.id };
}

export async function cancelInvitation(slug: string, invitationId: string): Promise<TeamResult> {
  const parsed = invitationIdSchema.safeParse(invitationId);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const { tenant, role, supabase } = await resolveTenant(slug);
  if (!can(role, "manage_tenant")) return { ok: false, error: ONLY_ADMIN };

  const { data, error } = await supabase
    .from("invitations")
    .delete()
    .eq("tenant_id", tenant.id)
    .eq("id", parsed.data)
    .is("accepted_at", null)
    .select("id");
  if (error || !data?.length) return { ok: false, error: "Não foi possível cancelar o convite. Ele pode já ter sido aceito." };

  revalidatePath(`/${slug}/equipe`);
  return { ok: true };
}

/** Gera um link novo (o antigo deixa de valer), renova a validade e manda o e-mail de novo. */
export async function resendInvitation(slug: string, invitationId: string): Promise<ResendResult> {
  const parsed = invitationIdSchema.safeParse(invitationId);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const { tenant, role, supabase } = await resolveTenant(slug);
  if (!can(role, "manage_tenant")) return { ok: false, error: ONLY_ADMIN };

  const { data: invite } = await supabase
    .from("invitations")
    .select("email, role")
    .eq("tenant_id", tenant.id)
    .eq("id", parsed.data)
    .is("accepted_at", null)
    .maybeSingle();
  if (!invite) return { ok: false, error: "Esse convite não existe mais ou já foi aceito." };

  try {
    const result = await createInvitation(supabase, tenant.id, tenant.name, { email: invite.email, role: invite.role });
    revalidatePath(`/${slug}/equipe`);
    return { ok: true, email: invite.email, ...result };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
