import { describe, expect, it } from "vitest";
import { chunk, imagePrompt, themesOutputSchema, themesPrompt, toItems } from "./prompts/plan";
import { captionPrompt } from "./prompts/caption";
import { cadenceOutputSchema, toSlots } from "./prompts/cadence";
import { monthSlots } from "@/lib/plan/cadence";
import { imageProvider, providerOf } from "./providers";

describe("temas do mês", () => {
  const slots = monthSlots("2026-12", [{ weekday: 1, time: "18:00", format: "image" }, { weekday: 3, time: "12:00", format: "reels" }], 1, new Set());

  it("liga cada tema à sua vaga e ignora vaga inexistente, repetida ou tema repetido", () => {
    const out = themesOutputSchema.parse({
      temas: [
        { vaga: 2, tema: "Dica A" },
        { vaga: 1, tema: "Bastidores" },
        { vaga: 99, tema: "Sem vaga" },
        { vaga: 1, tema: "Vaga repetida" },
        { vaga: 3, tema: "dica a" },
      ],
    });
    expect(toItems(out, slots)).toEqual([
      { date: "2026-12-02", day: 2, time: "12:00", format: "reels", theme: "Bastidores" },
      { date: "2026-12-07", day: 7, time: "18:00", format: "image", theme: "Dica A" },
    ]);
  });

  it("prompt lista as vagas com dia, horário e formato, temas já planejados e regras de saúde", () => {
    const p = themesPrompt({ monthLabel: "dezembro de 2026", username: "c", existing: ["Tema velho"], slots: slots.slice(0, 2), niche: "Odontologia", brand: { is_healthcare: true } });
    expect(p.user).toContain("1. qua 2, 12:00, reels");
    expect(p.user).toContain("2. seg 7, 18:00, foto");
    expect(p.user).toContain("Ramo e segmento: Odontologia");
    expect(p.system).toContain("CFM");
    expect(p.user).toContain("Tema velho");
  });

  it("legenda a partir do tema pede slides só no carrossel", () => {
    const base = { mediaKind: "image" as const, frameCount: 0, username: "c", theme: "Como escovar" };
    expect(captionPrompt({ ...base, format: "carousel" }).system).toContain("slides");
    expect(captionPrompt({ ...base, format: "image" }).system).not.toContain("slides");
    expect(captionPrompt({ ...base, format: "image" }).user).toContain("Tema: Como escovar");
  });

  it("prompt da arte leva texto, proporção e cores", () => {
    const p = imagePrompt({ theme: "T", title: "Título", format: "story", brand: { colors: ["#4A5D23"] }, slide: { n: 1, total: 3 } });
    expect(p).toContain("9:16");
    expect(p).toContain('"Título"');
    expect(p).toContain("#4A5D23");
    expect(p).toContain("Slide 1 de 3");
  });

  it("nome do provedor de imagem vira o da chave", () => {
    expect(providerOf("gemini_image")).toBe("gemini");
    expect(providerOf("openai")).toBe("openai");
    expect(providerOf("canva")).toBeNull();
  });
});

describe("provedores de imagem", () => {
  const req = { apiKey: "k", model: "m", prompt: "p", aspect: "9:16" as const };
  it("OpenAI pede JPEG no tamanho vertical", async () => {
    let body: Record<string, unknown> = {};
    const f = (async (_: string, init: RequestInit) => ((body = JSON.parse(String(init.body))), Response.json({ data: [{ b64_json: "AQID" }] }))) as unknown as typeof fetch;
    const img = await imageProvider("openai", { openai: { fetch: f } }).generateImage(req);
    expect(body).toMatchObject({ model: "m", size: "1024x1536", output_format: "jpeg" });
    expect(img).toEqual({ mime: "image/jpeg", bytes: new Uint8Array([1, 2, 3]) });
  });

  it("DALL·E 3 pede base64 sem output_format, no vertical 1024x1792", async () => {
    let body: Record<string, unknown> = {};
    const f = (async (_: string, init: RequestInit) => ((body = JSON.parse(String(init.body))), Response.json({ data: [{ b64_json: "AQID" }] }))) as unknown as typeof fetch;
    const img = await imageProvider("openai", { openai: { fetch: f } }).generateImage({ ...req, model: "dall-e-3" });
    expect(body).toMatchObject({ model: "dall-e-3", size: "1024x1792", response_format: "b64_json" });
    expect(body).not.toHaveProperty("output_format");
    expect(img.mime).toBe("image/png");
  });

  it("Gemini lê inlineData e manda a proporção", async () => {
    let body: { generationConfig?: { imageConfig?: { aspectRatio?: string } } } = {};
    const f = (async (_: string, init: RequestInit) => (
      (body = JSON.parse(String(init.body))), Response.json({ candidates: [{ content: { parts: [{ text: "ok" }, { inlineData: { mimeType: "image/png", data: "AQID" } }] } }] })
    )) as unknown as typeof fetch;
    const img = await imageProvider("gemini", { gemini: { fetch: f } }).generateImage(req);
    expect(body.generationConfig?.imageConfig?.aspectRatio).toBe("9:16");
    expect(img.mime).toBe("image/png");
  });
});

import { classifyModels, modelOptions } from "./models";

describe("lista de modelos", () => {
  it("separa texto e imagem pelos ids do provedor", () => {
    expect(classifyModels("openai", ["gpt-4.1-mini", "gpt-image-1", "whisper-1", "gpt-4o-realtime-preview", "text-embedding-3-small", "o4-mini", "dall-e-3"])).toEqual({
      caption: ["gpt-4.1-mini", "o4-mini"],
      image: ["dall-e-3", "gpt-image-1"],
      transcription: ["whisper-1"],
      video: [],
    });
    expect(classifyModels("gemini", ["gemini-2.5-flash", "gemini-2.5-flash-image", "gemini-embedding-001", "imagen-4", "veo-3.0-fast-generate-001"])).toEqual({
      caption: ["gemini-2.5-flash"],
      image: ["gemini-2.5-flash-image"],
      transcription: [],
      video: ["veo-3.0-fast-generate-001"],
    });
  });

  it("usa a reserva sem resposta da API e mantém o modelo atual", () => {
    expect(modelOptions("openai", "image", "meu-modelo", null)).toEqual(["meu-modelo", "gpt-image-1", "gpt-image-1-mini"]);
    expect(modelOptions("gemini", "caption", "gemini-2.5-flash", { caption: ["gemini-2.5-flash", "gemini-3-pro"], image: [], transcription: [], video: [] })).toEqual(["gemini-2.5-flash", "gemini-3-pro"]);
  });
});

describe("cadência", () => {
  it("vagas do mês seguem os dias da semana e pulam as já ocupadas e as passadas", () => {
    const c = [
      { weekday: 1, time: "18:00", format: "image" as const },
      { weekday: 5, time: "12:00", format: "carousel" as const },
    ];
    const v = monthSlots("2026-12", c, 5, new Set(["2026-12-07 image"]));
    expect(v.map((x) => `${x.date} ${x.time} ${x.format}`)).toEqual([
      "2026-12-11 12:00 carousel",
      "2026-12-14 18:00 image",
      "2026-12-18 12:00 carousel",
      "2026-12-21 18:00 image",
      "2026-12-25 12:00 carousel",
      "2026-12-28 18:00 image",
    ]);
  });

  it("resposta da IA vira vagas válidas, sem repetição, de segunda a domingo", () => {
    const out = cadenceOutputSchema.parse({
      vagas: [
        { dia: "Sex", horario: "9:00", formato: "reels" },
        { dia: "seg", horario: "18:00", formato: "foto" },
        { dia: "seg", horario: "18:00", formato: "foto" },
        { dia: "seg", horario: "18:00", formato: "stories" },
        { dia: "dom", horario: "10:00", formato: "stories" },
        { dia: "xyz", horario: "10:00", formato: "foto" },
        { dia: "ter", horario: "26:00", formato: "foto" },
      ],
      motivo: "Equilíbrio entre alcance e autoridade.",
    });
    expect(toSlots(out)).toEqual([
      { weekday: 1, time: "18:00", format: "image" },
      { weekday: 1, time: "18:00", format: "story" },
      { weekday: 5, time: "09:00", format: "reels" },
      { weekday: 0, time: "10:00", format: "story" },
    ]);
  });
});

import { expandRows, groupSlots } from "@/lib/plan/cadence";

describe("slots de post em vários dias", () => {
  it("agrupa dias com o mesmo horário e formato e volta a uma vaga por dia", () => {
    const daily = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, time: "09:00", format: "story" as const }));
    const slots = [...daily, { weekday: 3, time: "18:00", format: "reels" as const }, { weekday: 1, time: "18:00", format: "reels" as const }];
    const rows = groupSlots(slots);
    expect(rows).toEqual([
      { days: [1, 2, 3, 4, 5, 6, 0], time: "09:00", format: "story" },
      { days: [1, 3], time: "18:00", format: "reels" },
    ]);
    expect(expandRows(rows)).toHaveLength(9);
    expect(expandRows(rows)[0]).toEqual({ weekday: 1, time: "09:00", format: "story" });
  });
});

import { cadenceSchema, takenKeys } from "@/lib/plan/cadence";

describe("vagas ocupadas", () => {
  it("dia com post do mesmo formato não recebe outro, mesmo em outro horário", () => {
    // Post de foto já existe na segunda 7/12 às 18:00 (21:00 UTC). A cadência mudou para 12:00.
    const taken = takenKeys([{ scheduled_at: "2026-12-07T21:00:00Z", format: "image" }], "America/Sao_Paulo");
    expect(taken.has("2026-12-07 image")).toBe(true);
    const v = monthSlots("2026-12", [{ weekday: 1, time: "12:00", format: "image" }, { weekday: 1, time: "09:00", format: "story" }], 7, taken);
    expect(v.filter((x) => x.date === "2026-12-07").map((x) => x.format)).toEqual(["story"]);
    expect(v.some((x) => x.date === "2026-12-14" && x.format === "image")).toBe(true);
  });
});

describe("formatos diferentes no mesmo horário", () => {
  it("aceita foto e stories às 18:00 no mesmo dia, mas não dois do mesmo formato", () => {
    const foto = [1, 3, 5, 0].map((weekday) => ({ weekday, time: "18:00", format: "image" as const }));
    const stories = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, time: "18:00", format: "story" as const }));
    expect(cadenceSchema.safeParse([...foto, ...stories]).success).toBe(true);
    const dup = cadenceSchema.safeParse([...foto, { weekday: 1, time: "18:00", format: "image" }]);
    expect(dup.success).toBe(false);
  });

  it("post de foto já marcado não bloqueia o stories no mesmo horário", () => {
    const taken = takenKeys([{ scheduled_at: "2026-12-07T21:00:00Z", format: "image" }], "America/Sao_Paulo");
    const v = monthSlots("2026-12", [{ weekday: 1, time: "18:00", format: "image" }, { weekday: 1, time: "18:00", format: "story" }], 7, taken);
    expect(v.filter((x) => x.date === "2026-12-07").map((x) => x.format)).toEqual(["story"]);
    expect(v.filter((x) => x.date === "2026-12-14").map((x) => x.format).sort()).toEqual(["image", "story"]);
  });
});

describe("mês cheio de vagas", () => {
  it("aceita resposta com mais de 60 temas e divide as vagas em lotes de 20", () => {
    const slots = Array.from({ length: 62 }, (_, n) => ({ date: "2026-12-01", day: 1, time: "18:00", format: "story" as const, n }));
    expect(chunk(slots).map((b) => b.length)).toEqual([20, 20, 20, 2]);
    const out = themesOutputSchema.safeParse({ temas: slots.map((_, n) => ({ vaga: n + 1, tema: `Tema número ${n + 1}` })) });
    expect(out.success).toBe(true);
  });
});

import { weekOptions, weekStart } from "@/lib/plan/cadence";

describe("sugerir por semana", () => {
  it("agrupa as vagas livres de segunda a domingo, só com os dias do mês", () => {
    expect(weekStart("2026-12-06")).toBe("2026-11-30");
    expect(weekStart("2026-12-07")).toBe("2026-12-07");
    const c = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, time: "18:00", format: "story" as const }));
    const w = weekOptions(monthSlots("2026-12", c, 1, new Set()), "2026-12");
    expect(w.map((x) => `${x.label} ${x.free}`)).toEqual(["1 a 6 de dez 6", "7 a 13 de dez 7", "14 a 20 de dez 7", "21 a 27 de dez 7", "28 a 31 de dez 4"]);
    expect(w[0].start).toBe("2026-11-30");
  });
});

import { assignOwnThemes, parseThemeList } from "./prompts/plan";

describe("temas escritos pela equipe", () => {
  it("lê um tema por linha, tira marcadores e numeração e ignora repetidos e linhas curtas", () => {
    expect(parseThemeList("1. Lançamento do Vector\n- Bastidor do Pulse\n\n• lançamento do vector\nok\n  2) Pergunta da semana  ")).toEqual([
      "Lançamento do Vector",
      "Bastidor do Pulse",
      "Pergunta da semana",
    ]);
  });

  it("ocupa as primeiras vagas em ordem e devolve as vagas e os temas que sobraram", () => {
    const slots = monthSlots("2026-12", [{ weekday: 1, time: "18:00", format: "image" }], 1, new Set()).slice(0, 2);
    const a = assignOwnThemes(["A", "B", "C"], slots);
    expect(a.items.map((i) => `${i.date} ${i.theme}`)).toEqual(["2026-12-07 A", "2026-12-14 B"]);
    expect(a.rest).toEqual([]);
    expect(a.left).toEqual(["C"]);
    expect(assignOwnThemes(["A"], slots).rest).toHaveLength(1);
  });
});

describe("menos cara de IA", () => {
  it("arte pede fotografia real, evita clichês e sai sem texto no quadro do vídeo", () => {
    const p = imagePrompt({ theme: "T", title: "Título", format: "image" });
    expect(p).toContain("Direção de arte deste post");
    expect(p).toContain("hologramas");
    const frame = imagePrompt({ theme: "T", title: "Título", format: "reels", noText: true });
    expect(frame).toContain("Sem texto escrito na imagem.");
    expect(frame).not.toContain('"Título"');
  });

  it("orientação dos temas é obrigatória e nomes próprios não são interpretados", () => {
    const slots = monthSlots("2026-12", [{ weekday: 1, time: "18:00", format: "story" }], 1, new Set()).slice(0, 1);
    const p = themesPrompt({ monthLabel: "dezembro de 2026", username: "c", existing: [], slots, hint: "Vector, Pulse" });
    expect(p.user).toContain("Orientação obrigatória de quem planeja: Vector, Pulse");
    expect(p.system).toContain("sem traduzir nem interpretar");
    expect(p.system).toContain("Evite clichês de IA");
  });
});

import { isTechBusiness, pickVisual, VISUAL_DIRECTIONS } from "./prompts/visual";

describe("variedade das artes", () => {
  it("não repete as direções de arte recentes e alterna cenas com e sem pessoa", () => {
    let recent: { direction: string; person: string | null }[] = [];
    const seen: string[] = [];
    for (let n = 0; n < 6; n++) {
      const v = pickVisual(`post-${n}`, recent, { tech: true });
      seen.push(v.direction.id);
      recent = [{ direction: v.direction.id, person: v.person }, ...recent];
    }
    expect(new Set(seen).size).toBe(6);
    // nunca três cenas com pessoa seguidas
    const withPerson = seen.map((id) => VISUAL_DIRECTIONS.find((d) => d.id === id)!.person);
    for (let n = 2; n < withPerson.length; n++) expect(withPerson[n] && withPerson[n - 1] && withPerson[n - 2]).toBe(false);
  });

  it("negócio sem tecnologia não recebe cenas de tela de software", () => {
    for (let n = 0; n < 30; n++) expect(pickVisual(`x-${n}`, [], { tech: false }).direction.tech).toBeFalsy();
    expect(isTechBusiness("Software de gestão para clínicas: agenda, prontuário com IA")).toBe(true);
    expect(isTechBusiness("Padaria artesanal com pães de fermentação natural")).toBe(false);
  });

  it("prompt leva a direção e a pessoa escolhidas", () => {
    const v = pickVisual("s", [], { tech: true });
    const p = imagePrompt({ theme: "T", title: "Título", format: "image", visual: v });
    expect(p).toContain(v.direction.prompt);
    if (v.person) expect(p).toContain(v.person);
    expect(p).toContain("mão no queixo");
  });
});
