import { PrismaClient } from "@prisma/client";
import { test, expect } from "../fixtures";
import { CRED, E2E_DATABASE_URL, estadoPath } from "../env";
import { elegirRetiro } from "../helpers";
import { visitDate, visitHour, type VisitWeek } from "../../src/lib/coco/visits";

test("Coco ofrece el seguimiento oficial del REPROCANN mientras se valida el legajo", async ({ page, request, baseURL }) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(127\.0\.0\.1|localhost)$/);
  const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  const { id } = (await (await request.get("/api/portal/overview")).json()).member;
  const { verificationStatus } = await db.member.findUniqueOrThrow({ where: { id }, select: { verificationStatus: true } });
  try {
    await db.member.update({ where: { id }, data: { verificationStatus: "PENDIENTE" } });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/portal");
    await page.getByRole("button", { name: "Hablar con Coco" }).click();
    const panel = page.getByRole("dialog", { name: "Coco", exact: true });
    await expect(panel).toContainText("Mis trámites");
    await expect(panel.getByRole("link", { name: "Consultar mi REPROCANN" })).toHaveAttribute(
      "href", "https://reprocann.msal.gob.ar/",
    );
    await expect(panel.getByRole("link", { name: "Guía de REPROCANN" })).toHaveAttribute("href", "/portal/reprocann");
    await expect(panel.getByLabel("Pregunta para Coco")).toHaveCount(0);
  } finally {
    await db.member.update({ where: { id }, data: { verificationStatus } });
    await db.$disconnect();
  }
});

test("Coco responde dudas del Club y vuelve a consultar la cuenta al cambiar de tema", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/portal/coco");
  const input = page.getByLabel("Pregunta para Coco");
  const log = page.getByRole("log");
  for (const [question, expected] of [
    ["¿Cuánto cuesta la membresía?", "USD 83"],
    ["¿Y el máximo?", "40 g de flores secas"],
    ["¿Hacen envíos a CABA?", "$30.000"],
    ["¿Y al segundo cordón?", "$45.000"],
    ["¿Y al interior?", "4 días hábiles desde el despacho"],
    ["¿Qué pasa si ya tengo REPROCANN?", "Director Médico"],
    ["¿Cuándo vence mi REPROCANN?", "Según tu ficha en el Club"],
  ]) {
    await input.fill(question);
    await input.press("Enter");
    await expect(log.locator(".cw-turn").last()).toContainText(expected);
  }
  await expect(log.getByRole("button", { name: "Me sirvió", exact: true })).toHaveCount(7);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto("/reprocann");
  const faq = page.locator("details").filter({ hasText: "Ya tengo REPROCANN" });
  await faq.locator("summary").click();
  await expect(faq).toContainText("se anula el trámite anterior");
  await expect(faq).toContainText("$60.000");
  await expect(faq).not.toContainText("$40.000");
});

test("Coco separa consultas de cuenta, retoma temas y olvida el contexto al limpiar", async ({page})=>{
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/portal/coco");
  const input=page.getByLabel("Pregunta para Coco");
  const log=page.getByRole("log");
  const ask=async (question:string, expected:string)=>{
    await input.fill(question);
    await input.press("Enter");
    await expect(log.locator(".cw-turn").last()).toContainText(expected);
  };
  await ask("¿Cuánto cupo me queda y cómo van mis pedidos?", "Pedidos activos en total");
  await expect(log.locator(".cw-question")).toHaveText("¿Cuánto cupo me queda y cómo van mis pedidos?");
  await expect(log.locator(".cw-turn").first()).toContainText("Tope mensual");
  await ask("Gracias", "De nada");
  await ask("Mi saldo", "Aportes del mes");
  await ask("¿Y los anteriores?", "Historial de pedidos");
  await ask("¿Y los activos?", "Pedidos activos en total");
  await ask("¿Cuánto sale la membresía y cuánto cuesta el envío a CABA?", "$30.000");
  await expect(log).toContainText("USD 83");
  await ask("¿Y el máximo?", "40 g de flores secas");
  await ask("¿Y al interior?", "4 días hábiles");
  await page.getByRole("button",{name:"Limpiar"}).click();
  await ask("¿Y los anteriores?", "¿Qué querés consultar?");
  await ask("Necesito ayuda con un pedido", "pedido activo");
  await ask("El historial", "Historial de pedidos");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Coco propone el horario solicitado solo si está libre y deja la confirmación al socio", async ({page,request})=>{
  const overview = async () => await (await request.get("/api/portal/overview")).json();
  const before = await overview();
  const agenda = async ():Promise<VisitWeek> => (await (await request.post("/api/portal/coco", {
    data: { topic: "turnos", expectedAccount: before.member.id },
  })).json()).week;
  const week=await agenda();
  const open=week.days.slice(1).find((day)=>day.slots.length>=2)!;
  const date=visitDate(open.date), hour=visitHour(open.slots[1]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/portal/coco");
  const input=page.getByLabel("Pregunta para Coco");
  await input.fill("Armame un pedido de 10 g de Lemon Haze para retirar el "+date+" a las "+hour);
  await input.press("Enter");
  await expect(page.getByText("Preferís retirar el "+date+" a las "+hour,{exact:false})).toBeVisible();
  await expect(page.getByLabel("Cantidad de Lemon Haze")).toHaveText("10 g");
  await page.getByRole("button", { name: "Elegir entrega" }).click();
  const shortcut=page.getByRole("button",{name:/Horario que pediste/});
  await expect(shortcut).toContainText(hour);
  await expect(page.getByRole("button",{name:/Confirmar pedido/})).toBeDisabled();
  await shortcut.click();
  await expect(page.getByRole("checkbox",{name:/Revisé el pedido/})).not.toBeChecked();
  await expect(page.getByRole("button",{name:/Confirmar pedido/})).toBeDisabled();
  await page.goto("/portal/coco?tema=armar&gramos=10&variedad=lemonhaze&fecha="+open.date+"&hora=02%3A01");
  await page.getByRole("button",{name:"Elegir entrega"}).click();
  await expect(page.getByText("Ese horario no está disponible.",{exact:false})).toBeVisible();
  await expect(page.getByRole("button",{name:/Horario que pediste/})).toHaveCount(0);
  expect((await overview()).pickupTotals.todos).toBe(before.pickupTotals.todos);
  expect((await agenda()).days.find((day)=>day.date===open.date)?.slots).toContain(open.slots[1]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("un enlace de WhatsApp conserva el borrador al iniciar sesión y nunca confirma por URL", async ({
  browser, request,
}) => {
  const count = async () => (await (await request.get("/api/portal/overview")).json()).pickupTotals.todos;
  const before = await count();
  const page = await browser.newPage({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } });
  const search = "?tema=armar&gramos=20&variedad=lemonhaze&fecha=2027-01-01&hora=16%3A30";
  await page.goto("/portal/coco" + search + "&memberId=otra&confirmed=true&next=https://example.org");
  await expect(page).toHaveURL("/login" + search);
  await page.locator("#email").fill(CRED.socio.email);
  await page.locator("#password").fill(CRED.socio.password);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await expect(page).toHaveURL("/portal/coco" + search);
  await expect(page.getByText(/Preferís retirar el 01\/01 a las 16:30/)).toBeVisible();
  await expect(page.getByLabel("Cantidad de Lemon Haze")).toHaveText("20 g");
  await page.getByRole("button", { name: "Restar Lemon Haze" }).click();
  await expect(page.getByLabel("Cantidad de Lemon Haze")).toHaveText("15 g");
  await page.goto("/portal/coco?tema=armar&gramos=20&variedad=desconocida");
  await expect(page.getByLabel("Cantidad de Lemon Haze")).toHaveText("0 g");
  await page.goto("/portal/coco?tema=armar&gramos=40&variedad=lemonhaze");
  // El club de prueba admite hasta 25 g por pedido. El enlace no cambia ese límite.
  await expect(page.getByText("Querés preparar 40 g. Supera el máximo disponible")).toBeVisible();
  await expect(page.getByRole("button", { name: "Elegir entrega" })).toBeDisabled();
  await page.goto("/portal/coco?tema=armar&gramos=20");
  await expect(page.getByText("Querés preparar 20 g. Te faltan 20 g.")).toBeVisible();
  await page.getByRole("button", { name: "Sumar Lemon Haze" }).click();
  await expect(page.getByText("Querés preparar 20 g. Te faltan 15 g.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto("/portal/coco?tema=stock");
  await expect(page.getByRole("log")).toContainText("Disponibilidad del Club");
  await page.goto("/portal/coco?tema=pedidos");
  await expect(page.getByRole("log")).toContainText("Pedidos activos en total");
  await page.goto("/portal/coco?tema=legajo&number=27");
  await expect(page.getByRole("log")).not.toContainText("Legajo 27");
  await page.goto("/portal/coco?preparar=1");
  await expect(page.getByText("Tu borrador", { exact: true })).toBeVisible();
  await page.goto("/portal/coco");
  const input = page.getByLabel("Pregunta para Coco");
  await input.fill("Che, quiero pedir 15 g de Lemon Haze, dale");
  await input.press("Enter");
  await expect(page.getByLabel("Cantidad de Lemon Haze")).toHaveText("15 g");
  expect(await count()).toBe(before);
  await page.close();
});

test("Coco consulta el portal propio, rechaza otra cuenta y deja el borrador sin reservar", async ({
  page,
  request,
}) => {
  const overview = async () => await (await request.get("/api/portal/overview")).json();
  const before = await overview();
  const expectedAccount = before.member.id;
  const url = "/api/portal/coco";
  expect((await request.post(url, { data: { topic: "pedidos", expectedAccount: "otra-cuenta" } })).status()).toBe(403);
  expect(
    (await request.post(url, { data: { topic: "pedidos", expectedAccount, memberId: "otra-cuenta" } })).status(),
  ).toBe(400);
  expect((await request.post(url, { data: { topic: "socios", expectedAccount } })).status()).toBe(400);
  for (const topic of ["club", "cupo", "permiso", "pedidos", "historial", "turnos", "pagos", "stock", "envios", "cuenta", "datos"]) {
    const res = await request.post(url, { data: { topic, expectedAccount } });
    expect(res.status(), topic).toBe(200);
    expect(await res.text()).not.toMatch(/"reprocannNumber"|"docLast4"|"address"|"proofs"/);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/portal");
  await expect(page.getByText("Coco · Asistente del socio")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Abrir Coco" })).toHaveCount(0);
  await page.getByRole("button", { name: "Hablar con Coco" }).click();
  const chat = page.getByRole("dialog", { name: "Coco", exact: true });
  await chat.getByRole("button", { name: "Mis pedidos", exact: true }).click();
  await expect(chat.getByRole("log")).toContainText("Pedidos activos en total");
  await page.setViewportSize({ width: 390, height: 844 });
  await chat.getByRole("button", { name: "Consultas rápidas" }).click();
  await chat.getByRole("button", { name: "Armar un pedido" }).click();
  await expect(page.getByText("Tu borrador", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await overview()).pickupTotals.todos).toBe(before.pickupTotals.todos);
  const payload = {
    mode: "RETIRO",
    intento: crypto.randomUUID(),
    grams: 0,
    coco: { expectedAccount, confirmed: false, totalArs: 0, shippingPending: false },
  };
  expect((await request.post("/api/portal/pickups", { data: payload })).status()).toBe(400);
  expect(
    (
      await request.post("/api/portal/pickups", {
        data: { ...payload, coco: { ...payload.coco, expectedAccount: "otra-cuenta", confirmed: true } },
      })
    ).status(),
  ).toBe(403);
});

test("solo administración consulta información interna del Club", async ({ browser, request }) => {
  const url = "/api/coco/interno";
  expect((await request.post(url, { data: { topic: "socios" } })).ok()).toBe(false);
  const op = await browser.newContext({ storageState: estadoPath("operador") });
  expect((await op.request.post(url, { data: { topic: "socios" } })).status()).toBe(403);
  await op.close();
  const admin = await browser.newContext({ storageState: estadoPath("admin") });
  for (const topic of [
    "resumen",
    "club",
    "socios",
    "turnos",
    "pedidos",
    "altas",
    "comprobantes",
    "stock",
    "lotes",
    "vencimientos",
    "legajo",
  ]) {
    const data = topic === "legajo" ? { topic, number: 1 } : { topic };
    const res = await admin.request.post(url, { data });
    expect(res.status(), topic).toBe(200);
    expect(await res.text()).not.toMatch(/"firstName"|"phone"|"address"|"docLast4"|"reprocannNumber"/);
  }
  expect((await admin.request.post(url, { data: { topic: "armar" } })).status()).toBe(400);
  expect((await admin.request.post(url, { data: { topic: "legajo", number: 1, where: {} } })).status()).toBe(400);
  const p = await admin.newPage();
  await p.goto("/coco/consultas");
  await p.getByLabel("Pregunta para Coco").fill("Legajo 1");
  await p.getByRole("button", { name: "Consultar", exact: true }).click();
  await expect(p.getByRole("link", { name: "Abrir legajo" })).toBeVisible();
  await admin.close();
});

test("Coco · flujo completo, confirmación y repetición en QA local", async ({ page, browser, request, baseURL }) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(127.0.0.1|localhost)$/);
  await page.setViewportSize({ width: 390, height: 844 });
  const count = async () => (await (await request.get("/api/portal/overview")).json()).pickupTotals.todos;
  const before = await count();
  await page.goto("/portal");
  await page.getByRole("button", { name: /^10 g/ }).first().click();
  await expect(page.locator("body")).toContainText(/10 g en tu basket|10 g de 50 g/);
  await page.goto("/portal/coco");
  await page.getByRole("button", { name: "Mi saldo" }).click();
  await expect(page.getByRole("log").locator("dl")).toBeVisible();
  await page.getByRole("button", { name: "Armar un pedido" }).click();
  await page.getByRole("button", { name: "Sumar Lemon Haze" }).click();
  await page.getByRole("button", { name: "Elegir entrega" }).click();
  await elegirRetiro(page);
  const check = page.getByRole("checkbox", { name: /Revisé el pedido/ });
  const submit = page.getByRole("button", { name: /Confirmar pedido/ });
  await expect(submit).toBeDisabled();
  await check.check();
  await expect(submit).toBeEnabled();
  if ((await page.locator(".slot").count()) > 1) {
    await page.locator(".slot").nth(1).click();
    await expect(check).not.toBeChecked();
    await expect(submit).toBeDisabled();
    await check.check();
  }
  expect(await count()).toBe(before);
  await page.route(
    "**/api/portal/pickups",
    async (route) => {
      const data = route.request().postDataJSON();
      data.coco.totalArs = 1;
      await route.fulfill({ response: await route.fetch({ postData: data }) });
    },
    { times: 1 },
  );
  await submit.click();
  await expect(page.getByText(/Cambió el importe/)).toBeVisible();
  expect(await count()).toBe(before);
  const rPromise = page.waitForResponse(
    (r) => r.url().endsWith("/api/portal/pickups") && r.request().method() === "POST",
  );
  await submit.click();
  const r = await rPromise;
  expect(r.status()).toBe(201);
  const payload = r.request().postDataJSON();
  const first = await r.json();
  expect(first.pickup.grams).toBe(5);
  await page.waitForURL(/\/portal\/pedido\/pago\//);
  const replay = await request.post("/api/portal/pickups", { data: payload });
  expect(replay.status()).toBe(201);
  expect((await replay.json()).pickup.id).toBe(first.pickup.id);
  expect(await count()).toBe(before + 1);
  await page.goto("/portal/basket");
  await expect(page.locator("body")).toContainText(/10 g/);
  const a = await browser.newContext({ storageState: estadoPath("admin") });
  const admin = await a.newPage();
  await admin.setViewportSize({ width: 1260, height: 830 });
  await admin.goto("/coco/consultas");
  await admin.getByLabel("Pregunta para Coco").fill("pedido " + first.pickup.id);
  await admin.getByRole("button", { name: "Consultar", exact: true }).click();
  await expect(admin.getByRole("log")).toContainText("Pedido del legajo 1");
  await admin.getByRole("button", { name: "Pedidos abiertos" }).click();
  await admin.getByRole("button", { name: "Ver pedido · " + first.pickup.id.slice(-8) }).click();
  await expect(admin.getByRole("log").locator("h2").last()).toContainText("Pedido del legajo 1");
  await a.close();
  const release = await request.post("/api/portal/pickups/" + first.pickup.id + "/cancel", {
    data: { reason: "Fin de la prueba de Coco" },
  });
  expect(release.ok()).toBe(true);
});
