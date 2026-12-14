import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { expect, test } from "../fixtures";
import { BASE_URL, E2E_DATABASE_URL, estadoPath } from "../env";
import { elegirRetiro, PNG_1X1 } from "../helpers";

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
    await page.getByRole("link", { name: "Elegir preparaciones" }).click();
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
    await expect(page.locator(".catalogo-productos li").filter({ hasText: "Pen de prueba" })).toContainText("1 un. disponibles");
    await expect(page.locator(".catalogo-productos li").filter({ hasText: "Rosin de prueba" })).toContainText("3,5 g disponibles");
  } finally {
    await db.club.update({ where: { id: "singleton" }, data: { precios: (club.precios as Prisma.InputJsonValue) ?? Prisma.DbNull } });
    await admin.close();
    await db.$disconnect();
  }
});

test("un pen viaja al interior con su lote, costo de zona y un solo cargo al entregar", async ({ page, browser }, testInfo) => {
  const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  const admin = await browser.newContext({ baseURL: BASE_URL, storageState: estadoPath("admin") });
  const socio = await db.member.findUniqueOrThrow({ where: { legajo: 1 }, select: { address: true, postalCode: true, locality: true, province: true } });
  const club = await db.club.findUniqueOrThrow({ where: { id: "singleton" }, select: { precios: true } });
  const penId = randomUUID();
  const producto = { id: penId, nombre: "Pen de envío", unidad: "unidad", activo: true, precioArs: 120000 };
  try {
    await db.member.update({ where: { legajo: 1 }, data: { address: "Calle Demo 123", postalCode: "8370", locality: "San Martín de los Andes", province: "Neuquén" } });
    await db.club.update({ where: { id: "singleton" }, data: { precios: { ...(club.precios as object), minimoEnvioG: 5, productos: [producto],
      envios: [{ zona: "Interior del país", precioArs: 30000, demora: "5 días", transportista: "Andreani" }] } } });
    await db.loteProducto.create({ data: { productoId: penId, codigo: penId, cantidad: 2, unidad: "unidad", thcPct: 10 } });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/portal");
    const catalogo = page.getByRole("region", { name: "Variedades disponibles" });
    const basket = page.locator(".basket-panel");
    await expect(basket).toBeVisible();
    const anchoCatalogo = await catalogo.boundingBox();
    const anchoBasket = await basket.boundingBox();
    expect(anchoCatalogo!.width).toBeGreaterThan(anchoBasket!.width);
    expect(anchoCatalogo!.x + anchoCatalogo!.width).toBeLessThanOrEqual(anchoBasket!.x);
    await testInfo.attach("Catálogo en escritorio", { body: await page.locator(".catalogo-grid").screenshot(), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(basket).toBeHidden();
    await page.locator("#preparaciones-title").evaluate(el => el.scrollIntoView({ block: "start" }));
    const cabecera = await page.locator(".ph").boundingBox();
    const titulo = await page.locator("#preparaciones-title").boundingBox();
    expect(titulo!.y).toBeGreaterThanOrEqual(cabecera!.y + cabecera!.height);
    await testInfo.attach("Catálogo en celular", { body: await page.screenshot(), contentType: "image/png" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("link", { name: "Elegir preparaciones" }).click();
    await page.getByLabel(/Pen de envío/).fill("1");
    await page.getByRole("button", { name: /Envío a domicilio/ }).click();
    await expect(page.getByText(/Enviamos a Interior del país/)).toBeVisible();
    const continuar = page.getByRole("button", { name: /Continuar al pago/ });
    await expect(continuar).toContainText(/150.000/);
    await continuar.click();
    await expect(page).toHaveURL(/\/portal\/pedido\/pago\//);
    await expect(page.getByText("Pen de envío · 1 un.")).toBeVisible();
    const id = page.url().split("/").pop()!;
    const pedido = await db.pickupRequest.findUniqueOrThrow({ where: { id }, include: { productos: true } });
    expect(pedido.appointmentId).toBeNull();
    expect(Number(pedido.grams)).toBe(0);
    expect(Number(pedido.deliveryCostoArs)).toBe(30000);
    expect(pedido.productos).toHaveLength(1);
    await page.locator("input[type=file]").last().setInputFiles({ name: "pago.png", mimeType: "image/png", buffer: PNG_1X1 });
    await page.getByRole("button", { name: /Subir comprobante/ }).click();
    await expect(page).toHaveURL(/\/portal\/pedido\/listo\//);
    const pago = await db.paymentProof.findFirstOrThrow({ where: { pickupId: id } });
    expect((await admin.request.post(`/api/comprobantes/${pago.id}/decision`, { data: { decision: "APROBAR" } })).ok()).toBe(true);
    const staff = await admin.newPage();
    await staff.goto("/pedidos");
    await expect(staff.locator(".para-preparar li").filter({ hasText: producto.nombre })).toContainText("1 un.");
    const traslado = await admin.request.post("/api/shipments", { data: {
      fromAddress: "Sede del club", toAddress: "Calle Demo 123", carrierName: "Correo demo",
    } });
    expect(traslado.status()).toBe(201);
    const ruta = `/api/shipments/${(await traslado.json()).shipment.id}`;
    const cargar = await admin.request.post(ruta + "/items", { data: { memberId: pedido.memberId, pickupRequestId: id, grams: 0 } });
    expect(cargar.status(), await cargar.text()).toBe(201);
    const item = (await cargar.json()).item;
    expect(item.batchId).toBeNull();
    expect((await admin.request.post(ruta + "/dispatch")).status()).toBe(422);
    expect((await admin.request.patch(ruta + "/items/" + item.id, { data: { ddjjSigned: true } })).ok()).toBe(true);
    await staff.goto(`/traslados/${item.shipmentId}/remito`);
    await expect(staff.getByText(penId)).toBeVisible();
    await expect(staff.getByText("Pen de envío · 1 un.")).toBeVisible();
    expect((await admin.request.post(ruta + "/dispatch")).ok()).toBe(true);
    for (let intento = 0; intento < 2; intento++) {
      const entrega = await admin.request.post(ruta + "/deliver");
      expect((await entrega.json()).status).toBe("ENTREGADO");
    }
    expect((await db.pickupRequest.findUniqueOrThrow({ where: { id } })).status).toBe("RETIRADA");
    expect(await db.accountEntry.count({ where: { note: { endsWith: id }, amountArs: 120000 } })).toBe(1);
  } finally {
    await db.club.update({ where: { id: "singleton" }, data: { precios: (club.precios as Prisma.InputJsonValue) ?? Prisma.DbNull } });
    await db.member.update({ where: { legajo: 1 }, data: socio });
    await admin.close();
    await db.$disconnect();
  }
});
