/** Texto do e-mail de convite (HTML simples, sem imagens, e versão em texto). */
export type InviteEmailInput = {
  tenantName: string;
  roleName: string;
  link: string;
  inviterEmail?: string | null;
  validDays: number;
};

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function buildInviteEmail(input: InviteEmailInput) {
  const { tenantName, roleName, link, inviterEmail, validDays } = input;
  const who = inviterEmail ? `${inviterEmail} convidou você` : "Você foi convidado";
  const subject = `Convite para ${tenantName} no Visus Publish`;
  const intro = `${who} para entrar em ${tenantName} no Visus Publish como ${roleName}.`;
  const validity = `O link vale por ${validDays} dias. Se você não esperava este convite, ignore este e-mail.`;

  const text = [intro, "", "Para aceitar, abra o link abaixo e crie sua senha:", link, "", validity].join("\n");

  const e = escapeHtml;
  const html = `<!doctype html>
<html lang="pt-BR">
<body style="margin:0;padding:0;background:#ffffff;font-family:'Plus Jakarta Sans',Arial,sans-serif;color:#1a1a18">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;border:1px solid #e6e6e1;border-radius:8px;padding:28px">
        <tr><td style="font-size:13px;color:#4A5D23;font-weight:600;padding-bottom:16px">Visus Publish</td></tr>
        <tr><td style="font-size:20px;font-weight:600;padding-bottom:12px">Convite para ${e(tenantName)}</td></tr>
        <tr><td style="font-size:15px;line-height:1.55;padding-bottom:24px">${e(intro)}</td></tr>
        <tr><td style="padding-bottom:24px">
          <a href="${e(link)}" style="display:inline-block;background:#111111;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 20px;border-radius:6px">Aceitar convite</a>
        </td></tr>
        <tr><td style="font-size:13px;line-height:1.5;color:#5c5c57;padding-bottom:8px">Se o botão não abrir, copie este endereço no navegador:</td></tr>
        <tr><td style="font-size:13px;line-height:1.5;word-break:break-all;padding-bottom:20px"><a href="${e(link)}" style="color:#1a1a18">${e(link)}</a></td></tr>
        <tr><td style="font-size:13px;line-height:1.5;color:#5c5c57">${e(validity)}</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}
