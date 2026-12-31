import { test, expect } from "../fixtures";
import { estadoPath } from "../env";
import type { Summary } from "../../src/lib/coco/quality";
import { orderReview, privateReview } from "../../src/lib/coco/web-review";

test("las aclaraciones y las consultas sin texto se revisan en la web por perfil", async ({
  page,
  browser,
  request,
  baseURL,
}) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(127.0.0.1|localhost)$/);
  const admin = await browser.newContext({ storageState: estadoPath("admin") });
  const staff = await admin.newPage();
  const board = "/api/coco/aprendizaje";
  const portal = "/api/portal/coco/calidad";
  const internal = "/api/coco/interno/calidad";
  const overview = async () => (await request.get("/api/portal/overview")).json();
  const before = await overview();
  const expectedAccount = before.member.id;
  const first = "hace un pedido de 20 gramos de 24k";
  const second = "aramame 20 g de 24 k";
  const summary = async (scope = "SOCIO"): Promise<Summary> =>
    (await admin.request.get(board + "?days=30&scope=" + scope)).json();
  const group = async (scope = "SOCIO") => (await summary(scope)).protectedGroups.find((g) => g.question === orderReview);
  const baseline = await group();
  const ask = async (text: string, admin = false) => {
    const p = admin ? staff : page;
    const input = p.getByLabel("Pregunta para Coco");
    const reply = p.waitForResponse(
      (r) => r.url().endsWith(admin ? internal : portal) && r.request().postDataJSON().action === "ask",
    );
    await input.fill(text);
    await input.press("Enter");
    const res = await reply;
    expect(res.status()).toBe(200);
    return { sent: res.request().postDataJSON(), result: await res.json() };
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/portal/coco");
  const a = await ask(first);
  expect(a.sent).toEqual({ action: "ask", expectedAccount, question: "pedido:hace", topic: null, repeated: false });
  expect(a.result.orderHelp).toBe(true);
  const options = page.getByRole("group", { name: "Opciones de pedido" });
  await expect(options.getByRole("button", { name: "Pedido nuevo" })).toBeVisible();
  const choice = page.waitForResponse((r) => r.url().endsWith(portal) && r.request().postDataJSON().action === "choice");
  await options.getByRole("button", { name: "Ver activos" }).click();
  expect((await choice).status()).toBe(200);
  await expect(page.getByRole("log")).toContainText("Pedidos activos en total");
  const b = await ask(second);
  expect(b.sent.question).toBe("pedido:aramame");
  expect(b.sent).not.toHaveProperty("match");
  await expect(options).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const typed = page.waitForResponse((r) => r.url().endsWith(portal) && r.request().postDataJSON().action === "choice");
  await ask("El historial");
  expect((await typed).status()).toBe(200);
  await expect(page.getByRole("log")).toContainText("Historial de pedidos");
  const unknown = await ask("untextoquenoconoce 12345678");
  expect(unknown.sent.question).toBeNull();
  expect(unknown.result.unknown).toBe(true);
  await staff.goto("/coco/consultas");
  const c = await ask(first, true);
  expect(c.sent.question).toBe("pedido:hace");
  expect(c.result.orderHelp).toBe(true);
  await expect(staff.getByRole("log")).toContainText("Los socios preparan sus pedidos desde el portal");
  await expect(staff.getByRole("button", { name: "Pedido nuevo", exact: true })).toHaveCount(0);
  const decision = { scope: "SOCIO", question: orderReview, revision: baseline?.revision ?? 0, state: "dismissed" };
  const report = await summary();
  expect(JSON.stringify(report)).not.toMatch(/24k|24 k|untextoquenoconoce|12345678/);
  expect(await group()).toMatchObject({ recent: (baseline?.recent ?? 0) + 2, active: null, proposed: null });
  expect(report.protectedGroups.some((g) => g.question === privateReview && g.recent)).toBe(true);
  expect((await group("ADMIN"))?.recent).toBeGreaterThan(0);
  for (const question of [orderReview, privateReview, "pedido:hace", first]) {
    expect(
      (
        await admin.request.post(board, { data: { ...decision, question, state: "approved", topic: "pedidos" } })
      ).status(),
    ).toBe(400);
  }
  for (const extra of [
    { question: first },
    { question: "pedido:hace", topic: "stock" },
    { question: "pedido:alterado" },
    { question: orderReview },
  ]) {
    expect((await request.post(portal, { data: { ...a.sent, ...extra } })).status()).toBe(400);
  }
  const mark = { action: "choice", choice: "nuevo", ticket: c.result.ticket };
  expect((await request.post(portal, { data: { ...mark, expectedAccount } })).status()).toBe(404);
  expect((await admin.request.post(internal, { data: mark })).status()).toBe(400);
  expect(
    (await request.post(portal, { data: { ...mark, expectedAccount, ticket: unknown.result.ticket } })).status(),
  ).toBe(404);

  await staff.route("**/api/coco", (route) => route.fulfill({ status: 503, json: { message: "Catálogo desconectado" } }));
  await staff.goto("/coco/aprendizaje");
  const shortcut = staff.getByRole("button", { name: /Pedidos · Aclarar la intención Portal de socios/ });
  await shortcut.click();
  const dialog = staff.getByRole("dialog");
  const issue = dialog
    .getByRole("article")
    .filter({ hasText: "Portal de socios" })
    .filter({ hasText: "Pedidos · Aclarar la intención" });
  await expect(issue).toContainText("hace un pedido de [cantidad] gramos de [variedad]");
  await expect(issue).toContainText("aramame [cantidad] g de [variedad]");
  await expect(issue).toContainText("Eligieron «Pedidos activos»");
  await expect(issue).toContainText("Eligieron «Historial»");
  await expect(issue.getByRole("button", { name: "Aprobar asociación" })).toHaveCount(0);
  await dialog.getByText("Probar una pregunta sin contarla").click();
  await dialog.getByLabel("Pregunta de prueba web").fill(second);
  await expect(dialog.locator(".cq-probe")).toContainText("¿Querés armar uno nuevo");
  expect((await summary()).counts.total).toBe(report.counts.total);
  await staff.setViewportSize({ width: 360, height: 800 });
  expect(await staff.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await issue.getByRole("button", { name: "Marcar como revisado" }).click();
  await expect(dialog.getByText(/Caso revisado/)).toBeVisible();
  expect((await group())?.recent).toBe(0);
  expect((await group("ADMIN"))?.recent).toBeGreaterThan(0);
  expect((await admin.request.post(board, { data: decision })).status()).toBe(409);
  await dialog.getByRole("button", { name: "Archivadas" }).click();
  await expect(issue.getByRole("button", { name: "Reabrir" })).toBeVisible();
  await ask(second);
  await staff.evaluate(() => window.dispatchEvent(new Event("focus")));
  await dialog.getByRole("button", { name: /Para revisar/ }).click();
  await expect(issue).toContainText("1 para revisar");
  await expect(
    dialog.getByRole("article").filter({ hasText: "Consultas sin texto" }).filter({ hasText: "Portal de socios" }),
  ).toBeVisible();
  await dialog.getByLabel("Motivo de revisión").selectOption({ label: "Aclaraciones de pedido" });
  await dialog.getByLabel("Buscar pregunta o tema").fill(second);
  await expect(dialog.getByRole("article")).toHaveCount(1);
  await expect(issue).toBeVisible();
  await dialog.getByLabel("Buscar pregunta o tema").clear();
  await dialog.getByLabel("Motivo de revisión").selectOption({ label: "Consultas sin texto" });
  await expect(issue).toHaveCount(0);
  const hidden = dialog.getByRole("article").filter({ hasText: "Portal de socios" });
  await hidden.getByRole("button", { name: "Marcar como revisado" }).click();
  await expect(hidden).toHaveCount(0);
  await expect
    .poll(async () => (await summary()).protectedGroups.find((g) => g.question === privateReview)?.recent)
    .toBe(0);
  await dialog.getByRole("button", { name: "Archivadas" }).click();
  await hidden.getByRole("button", { name: "Reabrir" }).click();
  await expect(dialog.getByText("Caso reabierto.")).toBeVisible();
  await dialog.getByRole("button", { name: /Para revisar/ }).click();
  await expect(hidden).toBeVisible();
  expect((await overview()).pickupTotals.todos).toBe(before.pickupTotals.todos);
  await admin.close();
});
