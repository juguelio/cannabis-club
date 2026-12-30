import { test, expect } from "../fixtures";
import { estadoPath } from "../env";

test("el socio puede aclarar una expresión y consultar su cuenta sin salir del chat", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/portal/coco");
  const ask = async (text: string, expected: string) => {
    const input = page.getByLabel("Pregunta para Coco");
    await input.fill(text);
    await input.press("Enter");
    await expect(page.getByRole("log").locator(".cw-turn").last()).toContainText(expected);
  };
  await ask("Qué onda mi paquetito", "stock disponible, tus pedidos activos o el historial");
  const feedback = page.waitForResponse((r) =>
    r.url().endsWith("/api/portal/coco/calidad") && r.request().postDataJSON()?.action === "rate");
  await ask("Me refiero a mis pedidos", "Pedidos activos en total");
  const result = await feedback;
  expect(result.status()).toBe(200);
  expect(result.request().postDataJSON().wanted).toBe("pedidos");
  await ask("¿Qué genéticas tienen hoy?", "Disponibilidad del Club");
  await ask("Mis órdenes anteriores", "Historial de pedidos");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Coco consulta stock ante formas coloquiales y enseña una variante con aprobación", async ({
  browser,
  request,
  baseURL,
  page,
}) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(127.0.0.1|localhost)$/);
  const admin = await browser.newContext({ storageState: estadoPath("admin") });
  const operator = await browser.newContext({ storageState: estadoPath("operador") });
  const board = "/api/coco/aprendizaje";
  const staff = "/api/coco/interno/calidad";
  const portal = "/api/portal/coco/calidad";
  const overview = async () => await (await request.get("/api/portal/overview")).json();
  const before = await overview();
  const expectedAccount = before.member.id;
  expect((await request.get(board)).status()).toBe(403);
  expect((await operator.request.get(board)).status()).toBe(403);
  expect((await operator.request.post(staff, { data: {} })).status()).toBe(403);
  const ask = { action: "ask", topic: null, question: "que pinta para hoy", repeated: false };
  const message = { ...ask, expectedAccount };
  expect((await request.post(portal, { data: { ...message, expectedAccount: "ajena" } })).status()).toBe(403);
  for (const bad of [
    { topic: "socios" },
    { topic: "armar" },
    { question: "calle de prueba 123" },
    { question: "dni de una persona" },
    { question: "hola rodrigo" },
    { where: {} },
  ]) {
    expect((await request.post(portal, { data: { ...message, ...bad } })).status()).toBe(400);
  }
  const a = await admin.newPage();
  await a.goto("/coco/consultas");
  const send = async (q: string) => {
    const input = a.getByLabel("Pregunta para Coco");
    await input.fill(q);
    const reply = a.waitForResponse((r) => r.url().endsWith(staff) && r.request().postDataJSON()?.action === "ask");
    await input.press("Enter");
    const res = await reply;
    expect(res.status()).toBe(200);
    return res.json();
  };
  const stock = await send("que hay par pedir hoy?");
  expect(stock.topic).toBe("stock");
  expect(stock.answer.rows.length).toBeGreaterThan(0);
  await expect(a.getByRole("log")).toContainText("Lemon Haze");
  await a.getByRole("button", { name: "Me sirvió", exact: true }).click();
  await expect(a.getByText("Gracias por avisar")).toBeVisible();
  const first = await send("Che, ¿qué pinta para hoy?");
  expect(first.unknown).toBe(true);
  expect(first.suggestion).toBe("stock");
  expect(
    (
      await request.post(portal, { data: { action: "rate", vote: "good", ticket: first.ticket, expectedAccount } })
    ).status(),
  ).toBe(404);
  await send("q pinta para hoy");
  await a.getByRole("button", { name: "Consultar stock disponible" }).last().click();
  await expect(a.getByRole("log").locator("h2").last()).toHaveText("Stock disponible");
  await a.getByRole("button", { name: "No me sirvió" }).last().click();
  await expect(a.getByRole("button", { name: "No me sirvió" }).last()).toHaveAttribute("aria-pressed", "true");
  await a.getByRole("button", { name: "Me sirvió", exact: true }).last().click();
  await expect(a.getByRole("button", { name: "Me sirvió", exact: true }).last()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const report = async () => await (await admin.request.get(board + "?scope=ADMIN")).json();
  const group = async () => (await report()).groups.find((g: { question: string }) => g.question === ask.question);
  expect(await group()).toMatchObject({
    total: 2,
    miss: 2,
    bad: 1,
    repeats: 1,
    recent: 2,
    proposed: "stock",
    support: 1,
  });
  const rule = { scope: "ADMIN", question: ask.question, revision: 0, state: "approved", topic: "stock" };
  expect((await admin.request.post(board, { data: { ...rule, topic: "armar" } })).status()).toBe(400);
  expect((await admin.request.post(board, { data: { ...rule, topic: "pedido" } })).status()).toBe(400);
  expect((await operator.request.post(board, { data: rule })).status()).toBe(403);
  const variant = await send("¿Qué onda el menú de hoy?");
  expect(variant.suggestion).toBe("stock");
  await a.goto("/coco/aprendizaje");
  await a.getByRole("button",{name:"Revisión web",exact:true}).click();
  const related = a.getByRole("button", { name: /Stock disponible · 2 frases/ });
  await related.click();
  await expect(a.getByRole("article")).toHaveCount(2);
  await a.getByText("Probar una pregunta sin contarla").click();
  await a.getByLabel("Pregunta de prueba web").fill("que hay par pedir hoy?");
  const count = (await report()).counts.total;
  await a.getByRole("button", { name: "Ver respuesta actual" }).click();
  await expect(a.getByText(/Lemon Haze/).first()).toBeVisible();
  expect((await report()).counts.total).toBe(count);
  await a.getByText("Probar una pregunta sin contarla").click();
  const row = a.getByRole("article").filter({ hasText: ask.question }).filter({ hasText: "Administración" });
  await row.getByText("Revisar y enseñar").click();

  await row.getByRole("button", { name: "Aprobar asociación" }).click();
  expect((await group()).revision).toBe(0);
  await row.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(a.getByText("Mejora aprobada", { exact: false })).toBeVisible();
  expect((await admin.request.post(board, { data: rule })).status()).toBe(409);
  expect((await sendFrom(admin.request)).topic).toBe("stock");
  async function sendFrom(r: typeof request) {
    return await (await r.post(staff, { data: ask })).json();
  }
  expect((await (await request.post(portal, { data: message })).json()).unknown).toBe(true);
  expect(await group()).toMatchObject({ revision: 1, state: "approved", recent: 0, before: 2, total: 3 });
  const latest = await sendFrom(admin.request);
  await admin.request.post(staff, { data: { action: "rate", ticket: latest.ticket, vote: "bad" } });
  expect((await group()).recent).toBe(1);
  await a.setViewportSize({ width: 360, height: 800 });
  await a.reload();
  await a.getByRole("button",{name:"Revisión web",exact:true}).click();
  await expect(row).toBeVisible();

  expect(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await row.getByText("Revisar y enseñar").click();
  await row.getByRole("button", { name: "Deshacer asociación" }).click();
  await row.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(a.getByText("Se restauró la interpretación original.")).toBeVisible();
  expect((await sendFrom(admin.request)).unknown).toBe(true);
  await page.goto("/portal/coco");
  await page.getByLabel("Pregunta para Coco").fill("q hay pa pedir hoy?");
  await page.getByLabel("Pregunta para Coco").press("Enter");
  await expect(page.getByRole("log")).toContainText("Lemon Haze");
  expect((await overview()).pickupTotals.todos).toBe(before.pickupTotals.todos);
  await admin.close();
  await operator.close();
});
