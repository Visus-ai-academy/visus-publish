import "server-only";
import { headers } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { z } from "zod";
import { ROLES, ROLE_LABELS } from "@/lib/auth/permissions";
import { resendConfigFromEnv, sendEmail } from "@/lib/email/resend";
import { buildInviteEmail } from "./email";
import { newInviteToken } from "./token";

const VALID_DAYS = 7;

export type InvitationResult = {
  link: string;
  /** true quando o Resend aceitou o e-mail. */
  emailSent: boolean;
  /** Motivo, em pt-BR, quando o envio está desligado ou falhou. O link continua valendo. */
  emailError?: string;
};

export const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email("Informe um e-mail válido."),
  role: z.enum(ROLES),
});

/**
 * Cria (ou renova) o convite com o cliente do usuário: o RLS só deixa
 * admin do tenant ou admin da plataforma. Manda o link por e-mail pelo Resend
 * (se configurado) e devolve o link também, para copiar se o e-mail falhar.
 */
export async function createInvitation(
  supabase: SupabaseClient<Database>,
  tenantId: string,
  tenantName: string,
  input: z.infer<typeof inviteSchema>,
): Promise<InvitationResult> {
  const { token, hash } = newInviteToken();
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await supabase.from("invitations").upsert(
    {
      tenant_id: tenantId,
      email: input.email,
      role: input.role,
      token_hash: hash,
      invited_by: auth.user?.id,
      expires_at: new Date(Date.now() + VALID_DAYS * 86_400_000).toISOString(),
      accepted_at: null,
    },
    { onConflict: "tenant_id,email" },
  );
  if (error) throw new Error("Não foi possível criar o convite.");

  const link = `${await appOrigin()}/convite/${token}`;

  const config = resendConfigFromEnv();
  if (!config) return { link, emailSent: false, emailError: "o envio por e-mail ainda não foi configurado." };

  const message = buildInviteEmail({
    tenantName,
    roleName: ROLE_LABELS[input.role].name,
    link,
    inviterEmail: auth.user?.email,
    validDays: VALID_DAYS,
  });
  const sent = await sendEmail(config, { to: input.email, ...message });
  return sent.ok ? { link, emailSent: true } : { link, emailSent: false, emailError: sent.reason };
}

/** Endereço público do app: APP_URL quando definido (o link vai por e-mail), senão o host do pedido. */
async function appOrigin() {
  const fromEnv = process.env.APP_URL?.trim().replace(/\/$/, "");
  if (fromEnv) return fromEnv;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "http";
  return `${proto}://${host}`;
}
