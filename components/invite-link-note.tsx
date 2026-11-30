import { Input } from "@/components/ui/input";

/**
 * Resultado de um convite: diz se o e-mail saiu e mostra o link para copiar
 * (sempre, para o caso de o e-mail cair no spam ou não chegar).
 */
export function InviteLinkNote({
  link,
  email,
  emailSent,
  emailError,
  prefix,
}: {
  link: string;
  email?: string;
  emailSent?: boolean;
  emailError?: string;
  prefix?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5 rounded-md bg-brand-soft px-3 py-2.5" role="status">
      <p className="text-[13px] text-text-2">
        {prefix ? `${prefix} ` : ""}
        {emailSent
          ? `Convite enviado por e-mail para ${email}. Se não chegar, confira o spam ou envie o link abaixo. Ele vale por 7 dias.`
          : `${emailError ? `O e-mail não foi enviado: ${emailError} ` : ""}Envie este link para ${email}. Ele vale por 7 dias.`}
      </p>
      <Input readOnly value={link} aria-label="Link do convite" onFocus={(e) => e.currentTarget.select()} />
    </div>
  );
}
