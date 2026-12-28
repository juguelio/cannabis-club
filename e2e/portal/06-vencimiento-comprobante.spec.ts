import { Prisma, PrismaClient } from "@prisma/client";
import { BASE_URL, E2E_DATABASE_URL, estadoPath } from "../env";
import { expect, test } from "../fixtures";
import { crearPedido, PNG_1X1 } from "../helpers";
import { MINUTOS_SIN_COMPROBANTE } from "../../src/lib/pedido-vencimiento";

const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
const archivo = { name: "Screenshot_20261228_111906_Drive.png", mimeType: "image/png", buffer: PNG_1X1 };
const carga = { headers: { "content-type": archivo.mimeType }, data: archivo.buffer };
const envejecer = (id: string, quedan = -60) => db.pickupRequest.update({
  where: { id }, data: { createdAt: new Date(Date.now() - (MINUTOS_SIN_COMPROBANTE * 60 - quedan) * 1000) },
});
test.afterAll(() => db.$disconnect());

test("Mis pedidos en celular actualiza al vencer y conserva la captura elegida", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const id = await crearPedido(page, 5, true);
  await envejecer(id, 6);
  await page.goto("/portal#mis-pedidos", { waitUntil: "networkidle" });
  const pedidos = page.locator("#mis-pedidos");
  await pedidos.getByRole("button", { name: /^Activos/ }).click();
  await expect(pedidos.getByRole("timer")).toHaveText(/^00:0[1-6]$/);
  await pedidos.locator(`#comprobante-file-${id}`).setInputFiles(archivo);
  const fila = pedidos.locator(".rows > li").filter({ hasText: archivo.name });
  await expect(fila).toContainText("Sin enviar");
  await expect(fila).toContainText("Reserva vencida", { timeout: 12_000 });
  await expect(fila).not.toContainText("Comprobante por enviar");
  await expect(fila).not.toContainText("Transferí $");
  await expect(fila).not.toContainText("Cancelar");
  await expect(fila).toContainText("No vuelvas a transferir");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await fila.evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const original = await db.pickupRequest.findUniqueOrThrow({ where: { id }, include: { reemplazo: true } });
  expect(original.status).toBe("VENCIDA");
  expect(original.reemplazo).toBeNull();
  await fila.getByRole("button", { name: "Volver a pedir y enviar comprobante" }).click();
  await expect(page).toHaveURL(/\/portal\/pedido\/listo\//);
  await expect(page.getByText(/Volvimos a reservar tu pedido/)).toBeVisible();
  const nuevo = await db.pickupRequest.findUniqueOrThrow({ where: { reemplazaId: id }, include: { paymentProofs: true } });
  expect(page.url()).toContain(nuevo.id);
  expect(nuevo.status).toBe("SOLICITADA");
  expect(nuevo.appointmentId).toBeTruthy();
  expect(nuevo.paymentProofs.map(p => p.status)).toEqual(["EN_REVISION"]);
  await page.goto("/portal#mis-pedidos");
  await expect(pedidos.getByRole("timer")).toHaveCount(0);
  await expect(pedidos).toContainText("Comprobante recibido");
  await expect(pedidos).toContainText("Ya volviste a pedir");
});

test("el plazo del rechazo vence con la pantalla de pago abierta y permite recuperar el turno libre", async ({ page }) => {
  const id = await crearPedido(page, 5, true);
  expect((await page.request.post(`/api/portal/comprobante?pickupId=${id}`, carga)).ok()).toBe(true);
  const original = await envejecer(id, -600);
  await db.paymentProof.updateMany({ where: { pickupId: id }, data: {
    status: "RECHAZADO", motivo: "La imagen está cortada", createdAt: new Date(Date.now() - 20 * 60_000),
    reviewedAt: new Date(Date.now() - (MINUTOS_SIN_COMPROBANTE * 60 - 5) * 1000),
  } });
  await page.goto(`/portal/pedido/pago/${id}`, { waitUntil: "networkidle" });
  await expect(page.getByRole("timer")).toHaveText(/^00:0[1-5]$/);
  await expect(page.getByText(/si ya transferiste/i)).toBeVisible();
  await expect(page.getByText(/La imagen está cortada/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancelar el pedido" })).toHaveCount(0);
  await page.getByRole("button", { name: "Ya transferí" }).click();
  expect(await db.pickupRequest.count({ where: { reemplazaId: id } })).toBe(0);
  await page.locator("input[type=file]").last().setInputFiles(archivo);
  await page.getByRole("button", { name: "Volver a pedir y enviar comprobante" }).click();
  await expect(page).toHaveURL(/\/portal\/pedido\/listo\//);
  const nuevo = await db.pickupRequest.findUniqueOrThrow({ where: { reemplazaId: id }, include: { paymentProofs: true } });
  expect(nuevo.appointmentId).toBe(original.appointmentId);
  expect(nuevo.paymentProofs.map(p => p.status)).toEqual(["EN_REVISION"]);
  expect((await db.pickupRequest.findUniqueOrThrow({ where: { id } })).status).toBe("VENCIDA");
  expect((await page.request.post(`/api/portal/comprobante?pickupId=${id}&repetir=1`, carga)).status()).toBe(409);
});

test("sin stock se recibe una sola prueba y se avisa al socio y a administración sin confirmar el pedido", async ({ page, browser }) => {
  const id = await crearPedido(page, 5, true);
  await envejecer(id);
  const otro = await db.member.findUniqueOrThrow({ where: { legajo: 2 } });
  const bloqueo = await db.pickupRequest.create({ data: { memberId: otro.id, grams: 99999 } });
  const admin = await browser.newContext({ baseURL: BASE_URL, storageState: estadoPath("admin") });
  try {
    await page.goto(`/portal/pedido/pago/${id}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Ya transferí" }).click();
    await page.locator("input[type=file]").last().setInputFiles(archivo);
    await page.getByRole("button", { name: "Volver a pedir y enviar comprobante" }).click();
    await expect(page).toHaveURL(/\/portal\/pedido\/listo\//);
    await expect(page.getByRole("status").filter({ hasText: "Ya avisamos a administración" })).toContainText("suficientes gramos");
    await expect(page.locator("body")).not.toContainText("reservamos tu pedido");
    await page.goto("/portal#mis-pedidos");
    await expect(page.locator("#mis-pedidos")).toContainText("Ya avisamos a administración");
    expect((await page.request.post(`/api/portal/comprobante?pickupId=${id}&repetir=1`, carga)).status()).toBe(409);
    const proofs = await db.paymentProof.findMany({ where: { pickupId: id } });
    expect(proofs).toHaveLength(1);
    expect(proofs[0].motivoSinReserva).toContain("suficientes gramos");
    const staff = await admin.newPage();
    await staff.goto("/pedidos");
    await staff.getByRole("link", { name: "Revisar en Aportes" }).click();
    const caso = staff.locator("#sin-reserva");
    await expect(caso).toContainText("suficientes gramos");
    await caso.getByRole("button", { name: "Aprobar solo el comprobante" }).click();
    await expect(staff.getByText(/Comprobante aprobado sin reservar stock/)).toBeVisible();
    await staff.goto("/pedidos");
    await expect(staff.getByRole("link", { name: "Revisar en Aportes" })).toHaveCount(0);
    expect(await db.pickupRequest.count({ where: { reemplazaId: id } })).toBe(0);
    expect((await db.pickupRequest.findUniqueOrThrow({ where: { id } })).status).toBe("VENCIDA");
    await page.reload();
    await expect(page.locator("#mis-pedidos")).toContainText("Comprobante aprobado sin reserva");
  } finally {
    await db.pickupRequest.update({ where: { id: bloqueo.id }, data: { status: "CANCELADA" } });
    await admin.close();
  }
});

test("un pedido que vence durante la subida se repite una sola vez aunque se envíe dos veces", async ({ page }) => {
  const id = await crearPedido(page, 5, true);
  await envejecer(id);
  const subir = () => page.request.post(`/api/portal/comprobante?pickupId=${id}&repetir=1`, carga);
  const resultados = await Promise.all([subir(), subir()]);
  expect(resultados.map(r => r.status()).sort()).toEqual([200, 409]);
  const nuevo = await db.pickupRequest.findUniqueOrThrow({ where: { reemplazaId: id } });
  expect(await db.paymentProof.count({ where: { pickupId: nuevo.id, status: "EN_REVISION" } })).toBe(1);
  expect(await db.paymentProof.count({ where: { pickupId: id } })).toBe(0);
});

test("se recuperan los dos paquetes de un envío con un solo comprobante, salvo si se agotó la variedad", async ({ page }) => {
  const club = await db.club.findUniqueOrThrow({ where: { id: "singleton" } });
  const socio = await db.member.findUniqueOrThrow({ where: { legajo: 1 }, select: { address: true, postalCode: true } });
  const lote = await db.batch.findUniqueOrThrow({ where: { code: "L-2026-002" } });
  const grupos: string[] = [];
  try {
    await db.club.update({ where: { id: club.id }, data: {
      limitePorPedidoG: 40, limiteMensualG: 300, precios: { membresiaGramos: 10, maxMembresiasPorEnvio: 4,
        envios: [{ zona: "CABA", precioArs: 1000, demora: "48 h" }] },
    } });
    const direccion = "Calle Prueba 123";
    await db.member.update({ where: { legajo: 1 }, data: { address: direccion, postalCode: "1000" } });
    async function crearEnvio() {
      const respuesta = await page.request.post("/api/portal/pickups", { data: {
        mode: "ENVIO", grams: 45, items: [{ strainId: lote.strainId, grams: 45 }],
        direccion, zona: "CABA", intento: crypto.randomUUID(),
      } });
      expect(respuesta.status()).toBe(201);
      const { pickup, paquetes } = await respuesta.json();
      grupos.push(pickup.id);
      expect(paquetes).toHaveLength(2);
      await db.pickupRequest.updateMany({ where: { pagoComunId: pickup.id }, data: { createdAt: new Date(Date.now() - 20 * 60_000) } });
      return { id: pickup.id, segundo: paquetes[1].id };
    }
    const subir = (id: string) => page.request.post(`/api/portal/comprobante?pickupId=${id}&repetir=1`, carga);
    const original = await crearEnvio();
    const respuesta = await subir(original.segundo);
    expect(respuesta.status()).toBe(200);
    const { comprobante, tardio, esperadoDelPedido } = await respuesta.json();
    expect(tardio).toBe(true);
    expect(esperadoDelPedido.envio).toBe(2000);
    expect(comprobante.pickupId).not.toBe(original.id);
    grupos.push(comprobante.pickupId);
    const filas = await db.pickupRequest.findMany({
      where: { pagoComunId: comprobante.pickupId }, orderBy: { numeroPaquete: "asc" }, include: { items: true, paymentProofs: true },
    });
    expect(filas.map(p => [p.status, Number(p.grams), p.paymentProofs.length])).toEqual([["SOLICITADA", 40, 1], ["SOLICITADA", 5, 0]]);
    expect(filas[0].reemplazaId).toBe(original.id);
    expect(filas.every(p => p.deliveryAddress === direccion && p.items[0].strainId === lote.strainId)).toBe(true);
    expect((await subir(original.id)).status()).toBe(409);

    const sinVariedad = await crearEnvio();
    // Queda stock de la otra variedad. No se puede sustituir ni reservar sólo un paquete.
    await db.batch.update({ where: { id: lote.id }, data: { stage: "CURADO" } });
    const manual = await subir(sinVariedad.segundo);
    expect(manual.status()).toBe(200);
    expect((await manual.json()).comprobante).toMatchObject({
      pickupId: sinVariedad.id, status: "EN_REVISION", motivoSinReserva: expect.stringContaining("suficientes gramos"),
    });
    expect(await db.pickupRequest.count({ where: { pagoComunId: sinVariedad.id, status: "VENCIDA" } })).toBe(2);
    expect(await db.pickupRequest.count({ where: { reemplazaId: sinVariedad.id } })).toBe(0);
  } finally {
    await db.batch.update({ where: { id: lote.id }, data: { stage: lote.stage } });
    await db.pickupRequest.updateMany({ where: { pagoComunId: { in: grupos }, status: "SOLICITADA" }, data: { status: "CANCELADA" } });
    await db.club.update({ where: { id: club.id }, data: {
      limitePorPedidoG: club.limitePorPedidoG, limiteMensualG: club.limiteMensualG, precios: (club.precios as Prisma.InputJsonValue) ?? Prisma.DbNull,
    } });
    await db.member.update({ where: { legajo: 1 }, data: socio });
  }
});

test("si cambia el importe se revierte la reserva completa, incluido el turno", async ({ page }) => {
  const id = await crearPedido(page, 5, true);
  const original = await envejecer(id);
  await db.pickupRequest.update({ where: { id }, data: { aporteEstimado: { increment: 1 } } });
  const respuesta = await page.request.post(`/api/portal/comprobante?pickupId=${id}&repetir=1`, carga);
  expect(respuesta.status()).toBe(200);
  expect((await respuesta.json()).comprobante.motivoSinReserva).toContain("importes");
  expect(await db.pickupRequest.count({ where: { reemplazaId: id } })).toBe(0);
  expect((await db.appointment.findUniqueOrThrow({ where: { id: original.appointmentId! } })).status).toBe("CANCELADO");
});

test("un socio no puede repetir un pedido ajeno, cancelado o entregado", async ({ page }) => {
  for (const [legajo, status, esperado] of [[2, "VENCIDA", 404], [1, "CANCELADA", 409], [1, "RETIRADA", 409]] as const) {
    const { id: memberId } = await db.member.findUniqueOrThrow({ where: { legajo } });
    const { id } = await db.pickupRequest.create({ data: { memberId, grams: 5, status } });
    const respuesta = await page.request.post(`/api/portal/comprobante?pickupId=${id}&repetir=1`, carga);
    expect(respuesta.status()).toBe(esperado);
    expect(await db.paymentProof.count({ where: { pickupId: id } })).toBe(0);
    expect(await db.pickupRequest.count({ where: { reemplazaId: id } })).toBe(0);
  }
});

test("aprobar un comprobante en revisión sobre un pedido vencido recupera el pedido", async ({ page, browser }) => {
  // El caso de producción (issues #95 y #92): el socio subió a tiempo, el club no lo revisó y a los
  // 7 días la reserva venció con el comprobante en revisión. Aprobar tiene que hacer lo mismo que el
  // comprobante tardío —pedido nuevo con `reemplazaId`— y dejar el comprobante en el pedido nuevo.
  const id = await crearPedido(page, 5, true);
  expect((await page.request.post(`/api/portal/comprobante?pickupId=${id}`, carga)).status()).toBe(200);
  await db.pickupRequest.update({ where: { id }, data: { createdAt: new Date(Date.now() - 8 * 86_400_000) } });
  const admin = await browser.newContext({ baseURL: BASE_URL, storageState: estadoPath("admin") });
  try {
    const staff = await admin.newPage();
    expect((await staff.request.post("/api/mantenimiento/pedidos")).ok()).toBe(true);
    expect((await db.pickupRequest.findUniqueOrThrow({ where: { id } })).status).toBe("VENCIDA");
    const proof = await db.paymentProof.findFirstOrThrow({ where: { pickupId: id, status: "EN_REVISION" } });
    const decision = await staff.request.post(`/api/comprobantes/${proof.id}/decision`, { data: { decision: "APROBAR" } });
    expect(decision.status()).toBe(200);
    expect(await decision.json()).toMatchObject({ confirmado: true, recuperado: true });
    const nuevo = await db.pickupRequest.findUniqueOrThrow({
      where: { reemplazaId: id }, include: { paymentProofs: true, appointment: true },
    });
    expect(nuevo.status).toBe("CONFIRMADA");
    expect(nuevo.paymentProofs.map((p) => [p.id, p.status])).toEqual([[proof.id, "APROBADO"]]);
    expect(await db.paymentProof.count({ where: { pickupId: id } })).toBe(0);
    expect(nuevo.appointment?.status).toBe("CONFIRMADO");
    expect(await db.auditLog.count({ where: { action: "PAYMENT_PROOF_APPROVE", entityId: proof.id } })).toBe(1);
  } finally {
    await admin.close();
  }
});

test("si no hay stock, aprobar el comprobante vencido lo deja en Aportes sin crear pedido", async ({ page, browser }) => {
  const id = await crearPedido(page, 5, true);
  expect((await page.request.post(`/api/portal/comprobante?pickupId=${id}`, carga)).status()).toBe(200);
  await db.pickupRequest.update({ where: { id }, data: { createdAt: new Date(Date.now() - 8 * 86_400_000) } });
  const otro = await db.member.findUniqueOrThrow({ where: { legajo: 2 } });
  const bloqueo = await db.pickupRequest.create({ data: { memberId: otro.id, grams: 99999 } });
  const admin = await browser.newContext({ baseURL: BASE_URL, storageState: estadoPath("admin") });
  try {
    const staff = await admin.newPage();
    expect((await staff.request.post("/api/mantenimiento/pedidos")).ok()).toBe(true);
    const proof = await db.paymentProof.findFirstOrThrow({ where: { pickupId: id, status: "EN_REVISION" } });
    const decision = await staff.request.post(`/api/comprobantes/${proof.id}/decision`, { data: { decision: "APROBAR" } });
    expect(decision.status()).toBe(200);
    const cuerpo = await decision.json();
    expect(cuerpo).toMatchObject({ confirmado: false, recuperado: false });
    expect(cuerpo.comprobante.motivoSinReserva).toContain("suficientes gramos");
    expect(await db.pickupRequest.count({ where: { reemplazaId: id } })).toBe(0);
    expect((await db.pickupRequest.findUniqueOrThrow({ where: { id } })).status).toBe("VENCIDA");
    const guardado = await db.paymentProof.findUniqueOrThrow({ where: { id: proof.id } });
    expect([guardado.status, guardado.pickupId]).toEqual(["APROBADO", id]);
  } finally {
    await db.pickupRequest.update({ where: { id: bloqueo.id }, data: { status: "CANCELADA" } });
    await admin.close();
  }
});
