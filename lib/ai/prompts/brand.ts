/** Perfil do negócio (brand_profiles): o que a IA sabe do cliente em toda geração. */
export type Brand = {
  segment?: string | null;
  business_description?: string | null;
  products?: string | null;
  audience?: string | null;
  audience_pains?: string | null;
  tone?: string | null;
  call_to_action?: string | null;
  forbidden_topics?: string | null;
  visual_style?: string | null;
  visual_avoid?: string | null;
  default_hashtags?: string[] | null;
  is_healthcare?: boolean | null;
  colors?: string[] | null;
  fonts?: string[] | null;
};

/** Colunas lidas para os prompts. */
export const BRAND_COLUMNS =
  "segment, business_description, products, audience, audience_pains, tone, call_to_action, forbidden_topics, visual_style, visual_avoid, default_hashtags, is_healthcare, colors, fonts" as const;

const flat = (v: string | null | undefined, max: number) => {
  const t = (v ?? "").replace(/\s*\n+\s*/g, "; ").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, "")}…` : t;
};

/** O perfil tem o mínimo para a IA saber de que negócio se trata. */
export function hasBusiness(b: Brand | null | undefined, niche?: string | null): boolean {
  return !!(flat(b?.segment, 200) || flat(niche, 200) || flat(b?.business_description, 50) || flat(b?.products, 50));
}

/** Regra de sistema: tudo dentro do ramo do cliente. */
export const STAY_IN_NICHE =
  "Tudo o que você escrever precisa ser do negócio descrito no perfil: do ramo, dos produtos e serviços e dos clientes dele. Nunca puxe assuntos de outro ramo nem exemplos genéricos que serviriam para qualquer empresa. Não invente produto, serviço, preço ou promoção que não esteja no perfil.";

/** Linhas do perfil para os prompts de texto (temas, legenda, cadência). */
export function businessLines(b: Brand | null | undefined, opts: { niche?: string | null } = {}): string[] {
  const x = b ?? {};
  const segment = flat(x.segment, 300) || flat(opts.niche, 300);
  return [
    segment ? `Ramo e segmento: ${segment}` : "",
    x.business_description ? `O negócio: ${flat(x.business_description, 6000)}` : "",
    x.products ? `Produtos e serviços: ${flat(x.products, 6000)}` : "",
    x.audience ? `Clientes e público: ${flat(x.audience, 4000)}` : "",
    x.audience_pains ? `Dúvidas, dores e desejos dos clientes: ${flat(x.audience_pains, 6000)}` : "",
    x.tone ? `Tom de voz: ${flat(x.tone, 2000)}` : "",
    x.call_to_action ? `Chamada para ação preferida: ${flat(x.call_to_action, 300)}` : "",
    x.forbidden_topics ? `Não fale de: ${flat(x.forbidden_topics, 3000)}` : "",
  ].filter(Boolean);
}

/** Linhas do perfil para os prompts de arte e vídeo (mais curtas: o prompt de imagem tem limite). */
export function visualLines(b: Brand | null | undefined): string[] {
  const x = b ?? {};
  return [
    x.segment ? `A cena é do mundo deste negócio (${flat(x.segment, 160)})${x.products ? `, com o que ele oferece: ${flat(x.products, 300)}` : ""}.` : "",
    x.audience ? `Quando a cena tiver pessoas, elas são do mundo destes clientes, variando quem aparece: ${flat(x.audience, 200)}.` : "",
    x.visual_style ? `Como a marca quer os criativos (siga no clima, nas cores e no acabamento; a cena e o enquadramento vêm da direção de arte deste post): ${flat(x.visual_style, 1200)}.` : "",
    x.visual_avoid ? `A marca não quer ver: ${flat(x.visual_avoid, 600)}.` : "",
  ].filter(Boolean);
}

/** Primeiro produto ou serviço do perfil, para exemplos na tela. */
export function firstProduct(b: Pick<Brand, "products"> | null | undefined): string | null {
  const first = (b?.products ?? "").split(/\r?\n|[;,]/).map((s) => s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).find((s) => s.length >= 2);
  return first ? first.slice(0, 40) : null;
}
