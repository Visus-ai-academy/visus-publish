"use client";

import { startTransition, useActionState, useState } from "react";
import { PROFILE_LIMITS } from "@/lib/brand/profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorNote } from "@/components/ui/states";
import { Notice } from "@/components/ui/status";
import { saveBrandProfile } from "./actions";

export type ProfileValues = {
  segment: string;
  business_description: string;
  products: string;
  audience: string;
  audience_pains: string;
  tone: string;
  call_to_action: string;
  forbidden_topics: string;
  visual_style: string;
  visual_avoid: string;
  colors: string;
  fonts: string;
  default_hashtags: string;
  is_healthcare: boolean;
};

function Item({ id, label, help, children }: { id: string; label: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-text-2">
        {label}
      </label>
      {children}
      {help ? <p className="text-[13px] text-muted-fg">{help}</p> : null}
    </div>
  );
}

type Limited = keyof typeof PROFILE_LIMITS;

/** Campo de texto com contador. Fica não controlado: o que a pessoa digita não se perde num erro. */
function Area({ id, name, value, rows = 3, disabled }: { id: string; name: Limited; value: string; rows?: number; disabled: boolean }) {
  const max = PROFILE_LIMITS[name];
  const [count, setCount] = useState(value.length);
  const near = count > max * 0.9;
  return (
    <>
      <textarea
        id={id}
        name={name}
        defaultValue={value}
        maxLength={max}
        rows={rows}
        disabled={disabled}
        onInput={(e) => setCount(e.currentTarget.value.length)}
        aria-describedby={`${id}-count`}
        className="rounded-md border border-border-strong bg-background px-3 py-2 text-[14px] placeholder:text-muted-fg transition-colors duration-150 hover:border-[#bdbdb6] disabled:opacity-60"
      />
      <p id={`${id}-count`} className={`self-end text-[12px] tabular-nums ${near ? "text-danger" : "text-muted-fg"}`}>
        {count.toLocaleString("pt-BR")} de {max.toLocaleString("pt-BR")}
      </p>
    </>
  );
}

function Section({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-4 rounded-lg border border-border p-5">
      <legend className="px-1 text-[15px] font-semibold">{title}</legend>
      <p className="-mt-2 text-[13px] text-text-2">{sub}</p>
      {children}
    </fieldset>
  );
}

export function ProfileForm({ slug, accountId, values, canEdit, canHealth }: { slug: string; accountId: string; values: ProfileValues; canEdit: boolean; canHealth: boolean }) {
  const [state, action, pending] = useActionState(saveBrandProfile.bind(null, slug), undefined);
  const off = !canEdit;
  // Envia sem o reset automático do formulário: num erro, tudo o que foi digitado continua na tela
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => action(fd));
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-5" key={accountId}>
      <input type="hidden" name="accountId" value={accountId} />

      <Section title="O negócio" sub="Sem isso a IA chuta o assunto. Quanto mais específico, mais os temas ficam com a sua cara.">
        <Item id="b-segment" label="Ramo e segmento" help="O que a empresa é e para quem, numa frase. Ex.: o tipo de empresa, a especialidade e a cidade ou região.">
          <Input id="b-segment" name="segment" defaultValue={values.segment} maxLength={PROFILE_LIMITS.segment} disabled={off} />
        </Item>
        <Item id="b-desc" label="O que a empresa faz e o diferencial" help="Como trabalha, o que a separa dos concorrentes, há quanto tempo existe, onde atende.">
          <Area id="b-desc" name="business_description" value={values.business_description} disabled={off} />
        </Item>
        <Item id="b-products" label="Produtos e serviços" help="Um por linha. Escreva os nomes como o cliente conhece; a IA usa do jeito que estão.">
          <Area id="b-products" name="products" value={values.products} rows={5} disabled={off} />
        </Item>
      </Section>

      <Section title="Os clientes" sub="Os temas nascem das dúvidas e situações reais de quem compra de você.">
        <Item id="b-audience" label="Quem são os clientes" help="Idade, profissão, momento de vida, o que procuram. Se vende para empresas, que tipo de empresa e quem decide.">
          <Area id="b-audience" name="audience" value={values.audience} disabled={off} />
        </Item>
        <Item id="b-pains" label="Dúvidas, dores e desejos" help="O que perguntam antes de comprar, o que os incomoda, objeções comuns, o que querem alcançar.">
          <Area id="b-pains" name="audience_pains" value={values.audience_pains} rows={4} disabled={off} />
        </Item>
      </Section>

      <Section title="Como falar" sub="Vale para temas e legendas.">
        <Item id="b-tone" label="Tom de voz" help="Ex.: próximo e direto, técnico sem ser difícil, bem-humorado. Diga também palavras que a marca usa ou evita.">
          <Area id="b-tone" name="tone" value={values.tone} rows={2} disabled={off} />
        </Item>
        <div className="grid gap-4 md:grid-cols-2">
          <Item id="b-cta" label="Chamada para ação preferida" help="Ex.: agendar pelo WhatsApp, link da bio, visitar a loja.">
            <Input id="b-cta" name="call_to_action" defaultValue={values.call_to_action} maxLength={PROFILE_LIMITS.call_to_action} disabled={off} />
          </Item>
          <Item id="b-tags" label="Hashtags fixas" help="Separadas por vírgula. Entram em toda legenda.">
            <Input id="b-tags" name="default_hashtags" defaultValue={values.default_hashtags} maxLength={2000} disabled={off} />
          </Item>
        </div>
        <Item id="b-forbidden" label="Assuntos proibidos" help="O que a IA nunca deve mencionar: concorrentes, preços, temas sensíveis.">
          <Area id="b-forbidden" name="forbidden_topics" value={values.forbidden_topics} rows={2} disabled={off} />
        </Item>
      </Section>

      <Section title="Como devem ser os criativos" sub="Vale para as artes, os carrosséis e o vídeo do Reels.">
        <Item id="b-style" label="Estilo das artes" help="Que cenas, pessoas, lugares e clima você quer ver. Pode citar perfis ou marcas de referência e se prefere foto, ilustração ou arte só com texto.">
          <Area id="b-style" name="visual_style" value={values.visual_style} rows={4} disabled={off} />
        </Item>
        <Item id="b-avoid" label="O que evitar nas artes" help="O que você não quer ver de jeito nenhum.">
          <Area id="b-avoid" name="visual_avoid" value={values.visual_avoid} rows={2} disabled={off} />
        </Item>
        <div className="grid gap-4 md:grid-cols-2">
          <Item id="b-colors" label="Cores da marca" help="Separadas por vírgula, pelo nome ou código. Ex.: #4A5D23, areia.">
            <Input id="b-colors" name="colors" defaultValue={values.colors} maxLength={2000} disabled={off} />
          </Item>
          <Item id="b-fonts" label="Fontes da marca" help="Separadas por vírgula.">
            <Input id="b-fonts" name="fonts" defaultValue={values.fonts} maxLength={2000} disabled={off} />
          </Item>
        </div>
      </Section>

      <Section title="Saúde" sub="Para clínicas, consultórios e profissionais de saúde.">
        <label className="flex min-h-10 cursor-pointer items-start gap-3 text-[14px]">
          <input type="checkbox" name="is_healthcare" defaultChecked={values.is_healthcare} disabled={off || !canHealth} className="mt-1 size-4 accent-[var(--brand)]" />
          <span>
            Seguir as regras de publicidade médica (CFM e CRO)
            <span className="block text-[13px] text-text-2">
              A IA não promete resultado, não usa antes e depois nem preço, e posts com alerta vão para aprovação.
              {canHealth ? "" : " Só o administrador muda esta opção."}
            </span>
          </span>
        </label>
      </Section>

      {state?.error ? <ErrorNote>{state.error}</ErrorNote> : null}
      {state?.ok ? <Notice tone="success">{state.ok}</Notice> : null}
      {canEdit ? (
        <Button type="submit" disabled={pending} className="self-start">
          {pending ? "Salvando…" : "Salvar perfil"}
        </Button>
      ) : (
        <p className="text-[13px] text-text-2">Seu papel permite só consultar o perfil.</p>
      )}
    </form>
  );
}
