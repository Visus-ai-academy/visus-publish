import { z } from "zod";
import { ROLES, type Role } from "@/lib/auth/permissions";

export const memberRoleSchema = z.object({
  userId: z.string().uuid("Pessoa inválida."),
  role: z.enum(ROLES, { message: "Escolha um papel válido." }),
});

export const memberIdSchema = z.string().uuid("Pessoa inválida.");
export const invitationIdSchema = z.string().uuid("Convite inválido.");

export type TeamMember = { user_id: string; email: string; role: Role };

/**
 * Regra de equipe antes de mudar o papel (newRole) ou remover (newRole = null)
 * alguém. Devolve o motivo em pt-BR ou null quando pode. O banco repete a
 * regra do último admin no trigger keep_one_admin.
 */
export function memberChangeError(members: readonly TeamMember[], targetId: string, newRole: Role | null): string | null {
  const target = members.find((m) => m.user_id === targetId);
  if (!target) return "Essa pessoa não faz mais parte da equipe.";
  if (newRole === target.role) return null;

  const otherAdmins = members.filter((m) => m.role === "admin" && m.user_id !== targetId).length;
  if (target.role === "admin" && otherAdmins === 0) {
    return newRole === null
      ? "Não dá para remover o único administrador. Promova outra pessoa a Administrador antes."
      : "Não dá para tirar o papel do único administrador. Promova outra pessoa a Administrador antes.";
  }
  return null;
}

/** Só aparece o controle quando a ação é possível, para não oferecer o que o banco vai recusar. */
export function canChangeMember(members: readonly TeamMember[], targetId: string): boolean {
  return memberChangeError(members, targetId, null) === null;
}
