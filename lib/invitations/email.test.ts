import { describe, expect, it } from "vitest";
import { buildInviteEmail } from "./email";

describe("buildInviteEmail", () => {
  const base = { tenantName: "Clínica Aurora", roleName: "Aprovador", link: "https://app/convite/abc", validDays: 7 };

  it("leva cliente, papel, link e validade", () => {
    const m = buildInviteEmail({ ...base, inviterEmail: "ana@aurora.com.br" });
    expect(m.subject).toBe("Convite para Clínica Aurora no Visus Publish");
    expect(m.text).toContain("ana@aurora.com.br convidou você para entrar em Clínica Aurora no Visus Publish como Aprovador.");
    expect(m.text).toContain("https://app/convite/abc");
    expect(m.text).toContain("7 dias");
    expect(m.html).toContain('href="https://app/convite/abc"');
  });

  it("escapa HTML vindo do nome do cliente", () => {
    const m = buildInviteEmail({ ...base, tenantName: '<script>x</script> & "Co"' });
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;x&lt;/script&gt; &amp; &quot;Co&quot;");
  });

  it("funciona sem quem convidou", () => {
    expect(buildInviteEmail(base).text.startsWith("Você foi convidado")).toBe(true);
  });
});
