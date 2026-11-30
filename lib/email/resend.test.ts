import { describe, expect, it, vi } from "vitest";
import { explainResendError, resendConfigFromEnv, sendEmail } from "./resend";

const config = { apiKey: "re_test", from: "Visus <convites@visus.com.br>", baseUrl: "https://resend.local" };
const msg = { to: "ana@clinica.com.br", subject: "Oi", html: "<p>Oi</p>", text: "Oi" };

describe("resendConfigFromEnv", () => {
  it("fica desligado sem chave ou remetente", () => {
    expect(resendConfigFromEnv({} as NodeJS.ProcessEnv)).toBeNull();
    expect(resendConfigFromEnv({ RESEND_API_KEY: "re_x" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(resendConfigFromEnv({ RESEND_API_KEY: "re_x", EMAIL_FROM: "sem arroba" } as unknown as NodeJS.ProcessEnv)).toBeNull();
  });
  it("aceita endereço simples ou com nome", () => {
    expect(resendConfigFromEnv({ RESEND_API_KEY: "re_x", EMAIL_FROM: "a@b.com" } as unknown as NodeJS.ProcessEnv)?.from).toBe("a@b.com");
    const c = resendConfigFromEnv({ RESEND_API_KEY: "re_x", EMAIL_FROM: "Visus Publish <onboarding@resend.dev>" } as unknown as NodeJS.ProcessEnv);
    expect(c).toEqual({ apiKey: "re_x", from: "Visus Publish <onboarding@resend.dev>", baseUrl: "https://api.resend.com" });
  });
});

describe("sendEmail", () => {
  it("envia para /emails com a chave no cabeçalho", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id: "em_1" }), { status: 200 }));
    const r = await sendEmail(config, msg, fetchImpl as unknown as typeof fetch);
    expect(r).toEqual({ ok: true, id: "em_1" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://resend.local/emails");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_test");
    expect(JSON.parse(init.body as string)).toMatchObject({ from: config.from, to: [msg.to], subject: "Oi" });
  });

  it("explica o remetente de teste sem vazar a chave", async () => {
    const body = { name: "validation_error", message: "You can only send testing emails to your own email address (x@y.com)." };
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(body), { status: 403 }));
    const r = await sendEmail(config, msg, fetchImpl as unknown as typeof fetch);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toMatch(/remetente de teste/);
      expect(r.reason).not.toContain("re_test");
    }
  });

  it("falha de rede vira motivo legível", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("ECONNRESET");
    });
    expect(await sendEmail(config, msg, fetchImpl as unknown as typeof fetch)).toEqual({ ok: false, reason: "o serviço de e-mail não respondeu." });
  });

  it("traduz os códigos mais comuns", () => {
    expect(explainResendError(403, "The visus.com.br domain is not verified.")).toMatch(/domínio/);
    expect(explainResendError(401)).toMatch(/RESEND_API_KEY/);
    expect(explainResendError(429)).toMatch(/limite/);
  });
});
