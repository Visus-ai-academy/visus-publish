import { z } from "zod";

const text = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} passa de ${max} caracteres.`)
    .transform((v) => v.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n") || null);

/** Lista separada por vírgula ou linha, sem repetidos. */
const list = (maxItems: number, maxLen: number, label: string, normalize: (s: string) => string | null = (s) => s) =>
  z
    .string()
    .max(2000)
    .transform((v) => {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const raw of v.split(/[\n,]/)) {
        const s = normalize(raw.trim().slice(0, maxLen));
        if (!s || seen.has(s.toLowerCase())) continue;
        seen.add(s.toLowerCase());
        out.push(s);
      }
      return out;
    })
    .refine((a) => a.length <= maxItems, `Use no máximo ${maxItems} ${label}.`);

export function normalizeHashtag(t: string): string | null {
  const v = t.replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, "");
  return v ? `#${v}` : null;
}

/** Perfil do negócio que a equipe preenche (tela Perfil do negócio). Limites iguais aos do banco. */
export const brandProfileSchema = z.object({
  accountId: z.string().uuid("Escolha a conta."),
  segment: text(200, "O ramo"),
  business_description: text(1500, "A descrição do negócio"),
  products: text(2000, "Produtos e serviços"),
  audience: text(1000, "Clientes e público"),
  audience_pains: text(1500, "Dúvidas e dores dos clientes"),
  tone: text(600, "O tom de voz"),
  call_to_action: text(200, "A chamada para ação"),
  forbidden_topics: text(1000, "Assuntos proibidos"),
  visual_style: text(1500, "O estilo dos criativos"),
  visual_avoid: text(1000, "O que evitar nas artes"),
  colors: list(8, 30, "cores"),
  fonts: list(4, 40, "fontes"),
  default_hashtags: list(15, 60, "hashtags fixas", normalizeHashtag),
  is_healthcare: z.boolean().default(false),
});
export type BrandProfileInput = z.input<typeof brandProfileSchema>;

/** Campos que a tela mostra e o quanto cada um ajuda a IA. */
export const PROFILE_FIELDS = ["segment", "business_description", "products", "audience", "audience_pains", "tone", "visual_style"] as const;

/** Quantos dos campos principais estão preenchidos. */
export function profileProgress(p: Partial<Record<(typeof PROFILE_FIELDS)[number], string | null>> | null | undefined): { filled: number; total: number } {
  return { filled: PROFILE_FIELDS.filter((k) => (p?.[k] ?? "").trim().length > 0).length, total: PROFILE_FIELDS.length };
}

/** Exemplos dos campos do Planejamento tirados do perfil, nunca de outro ramo. */
export function planPlaceholders(product: string | null): { theme: string; list: string; hint: string } {
  return product
    ? {
        theme: `Ex.: o que perguntar antes de escolher ${product}`,
        list: `Um tema por linha, do jeito que deve aparecer no plano. Ex.:\nBastidor: como preparamos ${product}\nA dúvida que mais ouvimos sobre ${product}`,
        hint: `Ex.: ${product}, campanha de fim de ano`,
      }
    : {
        theme: "Ex.: a dúvida que seus clientes mais fazem",
        list: "Um tema por linha, do jeito que deve aparecer no plano.",
        hint: "Ex.: um produto ou serviço em destaque, campanha de fim de ano",
      };
}
