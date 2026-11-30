import { z } from "zod";

/**
 * Envio de e-mail pelo Resend (https://resend.com). Só no servidor: a chave
 * fica em RESEND_API_KEY e nunca vai para o client nem para os logs.
 */
export type EmailMessage = { to: string; subject: string; html: string; text: string };

export type SendResult = { ok: true; id: string } | { ok: false; reason: string };

export type ResendConfig = { apiKey: string; from: string; baseUrl: string };

const fromSchema = z
  .string()
  .trim()
  .refine((v) => /^[^<>]*<[^\s@<>]+@[^\s@<>]+>$|^[^\s@<>]+@[^\s@<>]+$/.test(v), "EMAIL_FROM inválido");

/** Lê a configuração das variáveis do servidor. Sem chave ou remetente, o envio fica desligado. */
export function resendConfigFromEnv(env: NodeJS.ProcessEnv = process.env): ResendConfig | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = fromSchema.safeParse(env.EMAIL_FROM ?? "");
  if (!apiKey || !from.success) return null;
  return { apiKey, from: from.data, baseUrl: (env.RESEND_BASE_URL || "https://api.resend.com").replace(/\/$/, "") };
}

const okBody = z.object({ id: z.string() });
const errBody = z.object({ message: z.string().optional(), name: z.string().optional() }).passthrough();

/** Traduz os erros do Resend para uma frase que o admin entende. */
export function explainResendError(status: number, message = ""): string {
  const m = message.toLowerCase();
  if (status === 401 || status === 403) {
    if (m.includes("testing emails") || m.includes("your own email")) {
      return "o remetente de teste do Resend só entrega no e-mail da conta do Resend. Verifique um domínio no Resend para enviar a qualquer pessoa.";
    }
    if (m.includes("domain") && m.includes("not verified")) {
      return "o domínio do remetente ainda não foi verificado no Resend.";
    }
    return "a chave do Resend foi recusada. Confira RESEND_API_KEY na Vercel.";
  }
  if (status === 422) return "o Resend recusou o e-mail. Confira o endereço do convidado e o EMAIL_FROM.";
  if (status === 429) return "limite de envios do Resend atingido. Tente de novo em instantes.";
  return "o serviço de e-mail não respondeu.";
}

export async function sendEmail(config: ResendConfig, msg: EmailMessage, fetchImpl: typeof fetch = fetch): Promise<SendResult> {
  let res: Response;
  try {
    res = await fetchImpl(`${config.baseUrl}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: config.from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { ok: false, reason: "o serviço de e-mail não respondeu." };
  }
  const json: unknown = await res.json().catch(() => null);
  if (res.ok) {
    const parsed = okBody.safeParse(json);
    return parsed.success ? { ok: true, id: parsed.data.id } : { ok: false, reason: "o serviço de e-mail deu uma resposta inesperada." };
  }
  const err = errBody.safeParse(json);
  return { ok: false, reason: explainResendError(res.status, err.success ? err.data.message : "") };
}
