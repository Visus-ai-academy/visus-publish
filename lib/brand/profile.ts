import { z } from "zod";

/** Limite de cada texto do perfil (o banco confere os mesmos números). */
export const PROFILE_LIMITS = {
  segment: 300,
  business_description: 6000,
  products: 6000,
  audience: 4000,
  audience_pains: 6000,
  tone: 2000,
  call_to_action: 300,
  forbidden_topics: 3000,
  visual_style: 6000,
  visual_avoid: 3000,
} as const;

/** O navegador manda quebra de linha como \r\n (2 caracteres) e conta como 1: normaliza antes de medir. */
const text = (key: keyof typeof PROFILE_LIMITS, label: string) =>
  z
    .string()
    .default("")
    .transform((v) => v.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim())
    .pipe(z.string().max(PROFILE_LIMITS[key], `${label} passa de ${PROFILE_LIMITS[key].toLocaleString("pt-BR")} caracteres. Encurte um pouco e salve de novo.`))
    .transform((v) => v || null);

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
  segment: text("segment", "O ramo"),
  business_description: text("business_description", "A descrição do negócio"),
  products: text("products", "Produtos e serviços"),
  audience: text("audience", "Clientes e público"),
  audience_pains: text("audience_pains", "Dúvidas e dores dos clientes"),
  tone: text("tone", "O tom de voz"),
  call_to_action: text("call_to_action", "A chamada para ação"),
  forbidden_topics: text("forbidden_topics", "Assuntos proibidos"),
  visual_style: text("visual_style", "O estilo dos criativos"),
  visual_avoid: text("visual_avoid", "O que evitar nas artes"),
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
