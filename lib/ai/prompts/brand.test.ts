import { describe, expect, it } from "vitest";
import { businessLines, firstProduct, hasBusiness, visualLines } from "./brand";
import { captionPrompt } from "./caption";
import { cadencePrompt } from "./cadence";
import { imagePrompt, themesPrompt, videoPrompt } from "./plan";
import { brandProfileSchema, planPlaceholders, profileProgress } from "@/lib/brand/profile";

const brand = {
  segment: "Clínica odontológica de estética em Campinas",
  business_description: "Atende há 12 anos, foco em lentes de contato dental.",
  products: "Lentes de contato dental\nClareamento\nImplantes",
  audience: "Adultos de 30 a 55 anos",
  audience_pains: "Medo de dor\nAcham que fica artificial",
  tone: "acolhedor e direto",
  call_to_action: "Agende pelo WhatsApp",
  forbidden_topics: "preço",
  visual_style: "Consultório claro, luz natural, pacientes reais sorrindo de leve",
  visual_avoid: "dentes brancos demais",
};

describe("perfil do negócio nos prompts", () => {
  it("leva ramo, produtos, clientes, dores, tom e CTA para os prompts de texto", () => {
    const lines = businessLines(brand).join("\n");
    for (const t of ["Clínica odontológica", "Lentes de contato dental; Clareamento; Implantes", "Adultos de 30", "Medo de dor", "acolhedor", "Agende pelo WhatsApp", "Não fale de: preço"]) {
      expect(lines).toContain(t);
    }
  });

  it("temas: ficam no nicho e usam o perfil; o nicho da cadência é o ramo quando o perfil não tem", () => {
    const slots = [{ date: "2026-12-07", day: 7, time: "18:00", format: "image" as const }];
    const p = themesPrompt({ monthLabel: "dezembro de 2026", username: "c", existing: [], slots, brand });
    expect(p.system).toContain("Nunca puxe assuntos de outro ramo");
    expect(p.user).toContain("Produtos e serviços: Lentes");
    expect(p.user).toContain("Dúvidas, dores e desejos dos clientes: Medo de dor");
    const fallback = themesPrompt({ monthLabel: "dezembro de 2026", username: "c", existing: [], slots, brand: null, niche: "padaria artesanal" });
    expect(fallback.user).toContain("Ramo e segmento: padaria artesanal");
  });

  it("legenda, cadência, arte e vídeo recebem o perfil", () => {
    const cap = captionPrompt({ format: "image", mediaKind: "image", frameCount: 0, username: "c", theme: "T", brand });
    expect(cap.user).toContain("Ramo e segmento: Clínica");
    expect(cap.user).toContain("Chamada para ação preferida: Agende pelo WhatsApp");
    expect(cadencePrompt({ username: "c", niche: "odonto", brand }).user).toContain("Clientes e público: Adultos");
    const img = imagePrompt({ theme: "T", title: "T", format: "image", brand });
    expect(img).toContain("Consultório claro");
    expect(img).toContain("A marca não quer ver: dentes brancos demais");
    expect(img).toContain("mundo deste negócio (Clínica odontológica");
    expect(videoPrompt({ theme: "T", brand })).toContain("Consultório claro");
  });

  it("sem perfil, nada de linhas vazias", () => {
    expect(businessLines(null)).toEqual([]);
    expect(visualLines({})).toEqual([]);
    expect(hasBusiness(null)).toBe(false);
    expect(hasBusiness(null, "padaria")).toBe(true);
  });
});

describe("tela do perfil", () => {
  it("valida e normaliza listas", () => {
    const r = brandProfileSchema.parse({
      accountId: "6f1c1d3e-1f7a-4e43-9a37-0e3a3d2b1c11",
      segment: "  Padaria  ",
      business_description: "",
      products: "Pão\r\nBolo",
      audience: "",
      audience_pains: "",
      tone: "",
      call_to_action: "",
      forbidden_topics: "",
      visual_style: "",
      visual_avoid: "",
      colors: "#4A5D23, areia, #4a5d23",
      fonts: "",
      default_hashtags: "padaria, #Pão fresco, #padaria",
      is_healthcare: false,
    });
    expect(r.segment).toBe("Padaria");
    expect(r.business_description).toBeNull();
    expect(r.products).toBe("Pão\nBolo");
    expect(r.colors).toEqual(["#4A5D23", "areia"]);
    expect(r.default_hashtags).toEqual(["#padaria", "#Pãofresco"]);
    expect(brandProfileSchema.safeParse({ accountId: "x" }).success).toBe(false);
  });

  it("quebra de linha do navegador (\\r\\n) conta como 1 caractere, como no contador da tela", () => {
    const base = { accountId: "6f1c1d3e-1f7a-4e43-9a37-0e3a3d2b1c11", colors: "", fonts: "", default_hashtags: "" };
    const lines = Array.from({ length: 1000 }, () => "abcde").join("\r\n"); // 5.999 na tela, 6.998 com \r\n
    const ok = brandProfileSchema.safeParse({ ...base, audience_pains: lines });
    expect(ok.success).toBe(true);
    const tooLong = brandProfileSchema.safeParse({ ...base, audience_pains: "x".repeat(6001) });
    expect(tooLong.success).toBe(false);
    if (!tooLong.success) expect(tooLong.error.issues[0].message).toContain("6.000");
  });

  it("exemplos do Planejamento vêm do produto do cliente, nunca de outro ramo", () => {
    expect(firstProduct(brand)).toBe("Lentes de contato dental");
    expect(firstProduct({ products: "- Pão de fermentação natural, bolos" })).toBe("Pão de fermentação natural");
    const ex = planPlaceholders(firstProduct(brand));
    expect(ex.hint).toContain("Lentes de contato dental");
    for (const t of Object.values(planPlaceholders(null))) expect(t).not.toMatch(/Vector|Pulse|consultas/);
    expect(profileProgress({ segment: "x", products: " " })).toEqual({ filled: 1, total: 7 });
  });
});
