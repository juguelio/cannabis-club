import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { expect, test } from "../fixtures";
import { BASE_URL, E2E_DATABASE_URL, estadoPath } from "../env";
import { elegirRetiro } from "../helpers";

test("el retiro cobra Pens y Rosin por su medida y conserva el cupo de flores", async ({ page, browser }) => {
  const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  const admin = await browser.newContext({ baseURL: BASE_URL, storageState: estadoPath("admin") });
  const club = await db.club.findUniqueOrThrow({ where: { id: "singleton" }, select: { precios: true } });
  const pen = randomUUID();
  const rosin = randomUUID();
  try {
    await db.club.update({ where: { id: "singleton" }, data: { precios: { ...(club.precios as object), productos: [
      { id: pen, nombre: "Pen de prueba", unidad: "unidad", activo: true, precioArs: 120000 },
      { id: rosin, nombre: "Rosin de prueba", unidad: "gramo", activo: true, precioArs: 110000 },
    ] } } });
    for (const productoId of [pen, rosin]) {
      const ingreso = await admin.request.post("/api/preparaciones/lotes", { data: {
        productoId, cantidad: 4, codigo: productoId, thcPct: 10, liberado: true,
      } });
      expect(ingreso.ok(), await ingreso.text()).toBeTruthy();
    }
    const overview = async () => (await page.request.get("/api/portal/overview")).json();
    const antes = await overview();
    await page.goto("/portal");
    await page.getByRole("link", { name: "Elegir para retirar" }).click();
    await page.getByLabel(/Pen de prueba/).fill("2");
    await page.getByLabel(/Rosin de prueba/).fill("0.5");
    await elegirRetiro(page, 1);
    const respuesta = page.waitForResponse(r => r.url().endsWith("/api/portal/pickups") && r.request().method() === "POST");
    await page.getByRole("button", { name: /Continuar al pago/ }).click();
    const creada = await respuesta;
    expect(creada.status(), await creada.text()).toBe(201);
    const { pickup } = await creada.json();
    await expect(page.getByText("Pen de prueba · 2 un.")).toBeVisible();
    await expect(page.getByText("Rosin de prueba · 0,5 g")).toBeVisible();
    const datos = await db.pickupRequest.findUniqueOrThrow({ where: { id: pickup.id } });
    expect(Number(datos.grams)).toBe(0);
    expect(Number(datos.aporteEstimado)).toBe(295000);
    const ruta = `/api/pickups/${pickup.id}/preparaciones`;
    expect((await admin.request.post(ruta)).status()).toBe(409);
    const confirmada = await admin.request.post(`/api/pickups/${pickup.id}/status`, { data: {
      status: "CONFIRMADA", sinComprobanteMotivo: "Aporte verificado en la prueba del retiro",
    } });
    expect(confirmada.ok(), await confirmada.text()).toBeTruthy();
    for (let intento = 0; intento < 2; intento++) expect((await admin.request.post(ruta)).ok()).toBeTruthy();
    expect((await overview()).usage).toEqual(antes.usage);
    const cargos = await db.accountEntry.findMany({ where: { note: { endsWith: pickup.id } } });
    expect(cargos.map(c => Number(c.amountArs)).sort((a,b) => a-b)).toEqual([55000, 240000]);
    const retiroDirecto = { memberId: datos.memberId, productoId: pen, cantidad: 1, intento: randomUUID() };
    for (let intento = 0; intento < 2; intento++) {
      const directo = await admin.request.post("/api/preparaciones/retiro", { data: retiroDirecto });
      expect(directo.ok(), await directo.text()).toBeTruthy();
    }
    const fraccion = await admin.request.post("/api/preparaciones/retiro", { data: { ...retiroDirecto, cantidad: 0.5 } });
    expect(fraccion.status()).toBe(422);
    const exceso = await admin.request.post("/api/preparaciones/retiro", { data: { ...retiroDirecto, cantidad: 2 } });
    expect(exceso.status()).toBe(409);
    expect((await overview()).usage).toEqual(antes.usage);
    await page.goto("/portal");
    await expect(page.getByText("Pen de prueba · 1 un. disponibles")).toBeVisible();
    await expect(page.getByText("Rosin de prueba · 3.5 g disponibles")).toBeVisible();
  } finally {
    await db.club.update({ where: { id: "singleton" }, data: { precios: (club.precios as Prisma.InputJsonValue) ?? Prisma.DbNull } });
    await admin.close();
    await db.$disconnect();
  }
});
