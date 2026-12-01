import { expect, test, type Page } from "@playwright/test";
import { shiftMonth, utcToZoned } from "../../lib/time";
import { FAKE_AI_KEY } from "./fake-ai";

const PASSWORD = "visus-dev-123";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test("admin vê os modelos do provedor para texto e arte", async ({ page }) => {
  await login(page, "admin@visus.local");
  await page.goto("/admin/ia");
  await page.getByLabel("Chave da API").fill(FAKE_AI_KEY);
  await page.getByRole("button", { name: "Guardar chave" }).click();
  await expect(page.getByText("Chave conferida e guardada com criptografia.")).toBeVisible();
  await page.reload();
  const text = page.getByLabel("Texto (tema e legenda), OpenAI (ChatGPT)");
  await expect(text.locator("option")).toContainText(["gpt-4.1-mini", "gpt-5-mini"]);
  await expect(text.locator("option", { hasText: "whisper-1" })).toHaveCount(0);
  await expect(page.getByLabel("Arte (imagem), OpenAI (ChatGPT)").locator("option")).toContainText(["gpt-image-1"]);
  await text.selectOption("gpt-5-mini");
  await page.getByRole("row").filter({ hasText: "OpenAI" }).getByRole("button", { name: "Salvar" }).first().click();
  await expect(page.getByText("Modelo salvo.")).toBeVisible();
  await text.selectOption("gpt-4.1-mini");
  await page.getByRole("row").filter({ hasText: "OpenAI" }).getByRole("button", { name: "Salvar" }).first().click();
});

test("editor pede temas do mês, gera legendas e artes e envia o vídeo do Reels", async ({ page }) => {
  test.setTimeout(90_000);
  const month = shiftMonth(utcToZoned(new Date(), "America/Sao_Paulo").date.slice(0, 7), 1);
  await login(page, "edu@aurora.local");
  await page.goto(`/clinica-aurora/planejamento?mes=${month}`);
  await expect(page.getByRole("heading", { name: /Plano de .* · @aurora\.estetica/ })).toBeVisible();

  // Cadência: a IA propõe pelo nicho, a equipe revisa e salva
  await expect(page.getByText("(padrão)", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "Editar cadência" }).click();
  await page.getByLabel("Nicho do cliente").fill("Clínica odontológica de estética");
  await page.getByRole("button", { name: "Sugerir cadência" }).click();
  await expect(page.getByText("Sugestão da IA: Segunda concentra", { exact: false })).toBeVisible();
  await expect(page.getByLabel("Formato do slot 1")).toHaveValue("reels");
  await expect(page.getByText("2 posts por semana em 1 dia")).toBeVisible();
  // Um slot vale para vários dias: "Todos os dias" vira 7 posts de uma vez
  await page.getByRole("button", { name: "Adicionar slot de post" }).click();
  await page.getByRole("group", { name: "Dias do slot 3" }).getByRole("button", { name: "Todos os dias" }).click();
  await expect(page.getByText("9 posts por semana em 7 dias")).toBeVisible();
  await page.getByRole("button", { name: "Remover slot 3" }).click();
  await expect(page.getByText("2 posts por semana em 1 dia")).toBeVisible();
  await page.getByRole("button", { name: "Salvar cadência" }).click();
  await expect(page.getByText("Cadência salva.", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "Voltar e sugerir temas" }).click();
  await expect(page.getByText("2 posts por semana em 1 dia")).toBeVisible();

  await page.getByRole("button", { name: /Sugerir temas para/ }).click();
  await expect(page.getByText("2 temas adicionados", { exact: false })).toBeVisible();
  const foto = page.getByRole("row").filter({ hasText: "Mitos sobre clareamento" }).first();
  const reels = page.getByRole("row").filter({ hasText: "Um dia na recepção" }).first();
  await expect(foto.getByText("Planejado")).toBeVisible();

  // A geração vai para a fila do servidor; a tela acompanha sozinha
  await page.getByRole("button", { name: "Gerar legendas e criativos" }).click();
  await expect(page.getByText(/Gerando em segundo plano|Geração concluída/)).toBeVisible();
  await expect(foto.getByText("Agendado")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Geração concluída: 2 de 2 prontos", { exact: false })).toBeVisible({ timeout: 30_000 });
  await expect(reels.getByText("Aguardando vídeo")).toBeVisible();
  await expect(foto.getByText("OpenAI (ChatGPT)")).toBeVisible();

  await reels.getByRole("link", { name: "Abrir" }).click();
  await expect(page.getByLabel("Legenda")).toHaveValue(/Agende sua avaliação/);
  await page.getByLabel("Vídeo do Reels").setInputFiles({ name: "reels.mp4", mimeType: "video/mp4", buffer: Buffer.from("fake-video") });
  await page.getByRole("button", { name: "Enviar e agendar" }).click();
  await expect(page.locator("video")).toBeVisible();
  await expect(page.getByRole("main").getByText("Agendado", { exact: true }).first()).toBeVisible();
});

test("calendário alterna entre lista e grade do mês", async ({ page }) => {
  const month = shiftMonth(utcToZoned(new Date(), "America/Sao_Paulo").date.slice(0, 7), 1);
  await login(page, "edu@aurora.local");
  await page.goto(`/clinica-aurora/calendario?mes=${month}`);
  await page.getByRole("link", { name: "Calendário", exact: true }).last().click();
  await expect(page.getByRole("grid", { name: "Calendário do mês" })).toBeVisible();
  await expect(page.getByRole("gridcell", { name: /2 posts/ }).filter({ hasText: "Mitos sobre clareamento" })).toBeVisible();
  await page.getByRole("link", { name: "Lista", exact: true }).click();
  await expect(page.getByRole("row").filter({ hasText: "Mitos sobre clareamento" })).toBeVisible();
});
