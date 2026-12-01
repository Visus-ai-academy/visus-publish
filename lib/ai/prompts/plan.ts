import { z } from "zod";
import type { Format } from "@/lib/posts/upload";
import { WEEKDAY_SHORT, type MonthSlot } from "@/lib/plan/cadence";
import { businessLines, STAY_IN_NICHE, visualLines, type Brand } from "./brand";
import { isTechBusiness, pickVisual, type Visual } from "./visual";

export const FORMAT_WORD = { foto: "image", carrossel: "carousel", reels: "reels", stories: "story" } as const satisfies Record<string, Format>;

/** Quantas vagas vão em cada pedido à IA. Meses cheios (60+ vagas) saem em vários lotes. */
export const THEMES_BATCH = 20;

/** A IA dá um tema para cada vaga numerada da cadência. Entradas a mais são ignoradas em `toItems`. */
export const themesOutputSchema = z.object({
  temas: z
    .array(z.object({ vaga: z.coerce.number().int().min(1), tema: z.string().trim().min(3).max(160) }))
    .min(1)
    .max(200),
});

/** Divide as vagas em lotes de `size`. */
export function chunk<T>(list: T[], size = THEMES_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export type ThemeItem = { date: string; day: number; time: string; format: Format; theme: string };

/** Junta os temas às vagas; ignora vaga inexistente, repetida ou tema repetido. */
export function toItems(out: z.infer<typeof themesOutputSchema>, slots: MonthSlot[]): ThemeItem[] {
  const seenSlot = new Set<number>();
  const seenTheme = new Set<string>();
  const items: ThemeItem[] = [];
  for (const t of out.temas) {
    const slot = slots[t.vaga - 1];
    const theme = t.tema.replace(/\s+/g, " ").slice(0, 120);
    if (!slot || seenSlot.has(t.vaga) || seenTheme.has(theme.toLowerCase())) continue;
    seenSlot.add(t.vaga);
    seenTheme.add(theme.toLowerCase());
    items.push({ ...slot, theme });
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
}

/** Lista de temas escrita pela equipe: uma linha por tema, sem marcadores nem numeração, sem repetidos. */
export function parseThemeList(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const theme = line
      .replace(/^\s*(?:[-*•–]|\d{1,3}[.)-])\s*/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);
    if (theme.length < 3 || seen.has(theme.toLowerCase())) continue;
    seen.add(theme.toLowerCase());
    out.push(theme);
  }
  return out;
}

/** Põe os temas da equipe nas primeiras vagas, em ordem. Devolve as vagas que sobraram e os temas que não couberam. */
export function assignOwnThemes(themes: string[], slots: MonthSlot[]): { items: ThemeItem[]; rest: MonthSlot[]; left: string[] } {
  const n = Math.min(themes.length, slots.length);
  return {
    items: slots.slice(0, n).map((slot, k) => ({ date: slot.date, day: slot.day, time: slot.time, format: slot.format, theme: themes[k] })),
    rest: slots.slice(n),
    left: themes.slice(n),
  };
}

export type ThemesPromptInput = {
  monthLabel: string;
  username: string;
  brand?: Brand | null;
  niche?: string | null;
  existing: string[];
  hint?: string;
  slots: MonthSlot[];
  /** Ângulos que a análise de desempenho pediu para priorizar. */
  learnings?: string[];
};

const WORD: Record<Format, string> = { image: "foto", carousel: "carrossel", reels: "reels", story: "stories" };

/** Fórmulas que denunciam texto de IA nos temas. */
const THEME_CLICHES = [
  '"Descubra", "desvende", "o poder de", "o segredo de", "revolucione", "transforme", "eleve", "potencialize", "desbloqueie"',
  '"guia definitivo", "tudo o que você precisa saber", "no mundo de hoje", "na era digital", "do jeito certo"',
  'títulos no molde "X: como Y faz Z" ou com dois-pontos em todos os temas',
  'começar vários temas com "Como", "O que", "Por que" ou com número',
];

export function themesPrompt(i: ThemesPromptInput): { system: string; user: string } {
  const b = i.brand ?? {};
  const system = [
    "Você é o social media da própria marca, não um robô de conteúdo. Escreve em português do Brasil, do jeito que gente de verdade fala no Instagram.",
    `Monte um calendário editorial: dê um tema para cada uma das ${i.slots.length} vagas abaixo, já com dia, horário e formato definidos.`,
    STAY_IN_NICHE,
    "Cada tema nasce de uma situação concreta do dia a dia do público: uma dúvida que ele faz, um erro que comete, uma cena que reconhece, uma opinião da marca, um bastidor real. Nada genérico que serviria para qualquer empresa.",
    "Varie o tipo (dica prática, bastidor, opinião, pergunta frequente, caso do dia a dia, prova de autoridade) e a forma de escrever: pergunta, frase de efeito, afirmação direta, fala do cliente entre aspas.",
    `Evite clichês de IA: ${THEME_CLICHES.join("; ")}.`,
    "Combine o tema com o formato: Stories pede algo rápido e próximo (enquete, bastidor, pergunta); Reels, algo que se mostra em movimento; carrossel, um passo a passo ou lista; foto, uma ideia só.",
    "tema: título curto e específico, até 80 caracteres, sem hashtag nem emoji. Não repita temas nem a mesma estrutura de frase em sequência.",
    "Use o perfil do negócio: fale dos produtos e serviços dele, responda às dúvidas e dores dos clientes dele e use o vocabulário do ramo.",
    "Se houver orientação de quem planeja, ela manda: todos os temas precisam tratar do que ela pede. Nomes próprios na orientação (produtos, serviços, marcas, campanhas) são da conta: use-os como estão, sem traduzir nem interpretar o significado das palavras.",
    'Responda só com JSON: {"temas": [{"vaga": number, "tema": string}]}, uma entrada por vaga.',
    b.is_healthcare ? "Perfil de saúde: siga a publicidade médica do CFM/CRO (sem promessa de resultado, antes e depois, preço ou superlativo)." : "",
  ]
    .filter(Boolean)
    .join("\n");
  const vagas = i.slots.map((s, n) => `${n + 1}. ${WEEKDAY_SHORT[new Date(`${s.date}T12:00:00Z`).getUTCDay()]} ${s.day}, ${s.time}, ${WORD[s.format]}`);
  const user = [
    `Mês: ${i.monthLabel}. Conta: @${i.username}.`,
    ...businessLines(b, { niche: i.niche }),
    i.existing.length ? `Já planejados (não repita): ${i.existing.slice(0, 80).join("; ")}` : "",
    i.learnings?.length ? `A análise do desempenho da conta mostrou que funciona melhor (priorize): ${i.learnings.join("; ")}` : "",
    i.hint ? `Orientação obrigatória de quem planeja: ${i.hint}` : "",
    `Vagas:\n${vagas.join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n");
  return { system, user };
}

export const ASPECT: Record<Format, "4:5" | "9:16"> = { image: "4:5", carousel: "4:5", reels: "9:16", story: "9:16" };

/** O que deixa a arte com "cara de IA". Vale para a arte e para o quadro inicial do vídeo. */
export const IMAGE_AVOID =
  "Evite tudo o que entrega imagem de IA: hologramas, circuitos, cérebros digitais, robôs, chips escrito IA, ícones e telas flutuando no ar, neon, brilho e partículas mágicas, gradientes roxo e azul, ícones 3D de massinha, tudo perfeito e simétrico demais, pele de plástico, sorriso de banco de imagem, cores saturadas demais. Evite também a cena batida de pessoa pensativa com a mão no queixo diante do notebook.";

/** Texto do perfil que diz se o negócio é de tecnologia. */
export const techText = (b: Brand | null | undefined) => [b?.segment, b?.products, b?.business_description].filter(Boolean).join(" ");

/** Prompt da arte: tema + brief visual + proporção + texto curto a escrever na imagem. */
export function imagePrompt(i: {
  theme: string;
  title: string;
  body?: string;
  format: Format;
  brand?: Brand | null;
  slide?: { n: number; total: number };
  hint?: string;
  /** Quadro inicial do vídeo: sem texto escrito. */
  noText?: boolean;
  /** Direção de arte escolhida para o post (varia entre posts). Sem ela, sai do tema. */
  visual?: Visual;
}): string {
  const b = i.brand ?? {};
  const v = i.visual ?? pickVisual(i.theme, [], { tech: isTechBusiness(techText(b)) });
  return [
    `Arte para Instagram (${ASPECT[i.format]}${i.format === "story" ? ", Stories" : i.format === "reels" ? ", Reels" : ", feed"}) sobre: ${i.theme}.`,
    i.slide ? `Slide ${i.slide.n} de ${i.slide.total} de um carrossel; mantenha a mesma direção de arte, a mesma tipografia e o mesmo layout em todos os slides, variando só o conteúdo.` : "",
    `Direção de arte deste post (siga à risca; cada post da marca usa uma diferente): ${v.direction.prompt}`,
    v.person ? `Pessoa da cena: ${v.person}. Papel, roupa e ambiente adaptados ao ramo do negócio (jaleco só se for profissional de saúde atendendo). Pose natural, fazendo algo, olhando para o que faz.` : "",
    "Se for foto: real e editorial, no Brasil, luz natural, lente 35 mm ou 50 mm, cores naturais, um pouco de granulação. Se for arte gráfica: plana, limpa, com muito espaço livre.",
    "Quando aparecer tecnologia, ela é como de verdade: computadores e celulares reais com telas de interface plana e legível, como um aplicativo atual.",
    IMAGE_AVOID,
    i.noText
      ? "Sem texto escrito na imagem."
      : `Escreva na arte, em português do Brasil, com ortografia correta e letras legíveis: "${i.title}"${i.body ? ` e, menor, "${i.body}"` : ""}. Tipografia de revista: uma fonte sem serifa limpa, no máximo dois tamanhos, alinhada à esquerda, direto sobre a área mais calma da foto ou numa faixa de cor sólida. Sem balões, selos, setas, contornos ou sombras no texto.`,
    b.colors?.length ? `Cores da marca, como detalhe (faixa do texto, objeto da cena), sem tingir a foto toda: ${b.colors.join(", ")}.` : "",
    b.fonts?.length ? `Tipografia parecida com: ${b.fonts.join(", ")}.` : "",
    ...visualLines(b),
    "Boa margem nas bordas, sem logotipos de terceiros, sem marca d'água.",
    b.is_healthcare ? "Não mostre antes e depois, resultados de procedimentos nem pessoas em sofrimento." : "",
    i.hint ? `Pedido de ajuste de quem está postando (siga, sem quebrar as regras acima): ${i.hint}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Prompt do vídeo do Reels (vertical, curto, sem texto longo na tela). */
export function videoPrompt(i: { theme: string; brand?: Brand | null; hint?: string; fromImage?: boolean }): string {
  const b = i.brand ?? {};
  return [
    `Vídeo vertical curto (9:16) para Reels do Instagram sobre: ${i.theme}.`,
    i.fromImage
      ? "Anime a imagem inicial com movimento de câmera suave e natural, sem trocar de cena."
      : "Uma cena só e cotidiana, filmada como vídeo real de celular ou câmera na mão: luz natural, pessoas e lugares de verdade, movimento de câmera suave.",
    "Sem cara de IA: nada de hologramas, telas brilhando, robôs, neon, partículas mágicas ou pele de plástico.",
    "Sem texto escrito na tela, sem logotipos de terceiros, sem marca d'água.",
    b.colors?.length ? `Use as cores da marca no cenário quando fizer sentido: ${b.colors.join(", ")}.` : "",
    ...visualLines(b),
    b.tone ? `Clima do vídeo de acordo com o tom: ${b.tone}.` : "",
    b.is_healthcare ? "Não mostre antes e depois, procedimentos, sangue, resultados prometidos nem pessoas em sofrimento." : "",
    i.hint ? `Pedido de ajuste de quem está postando (siga, sem quebrar as regras acima): ${i.hint}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
