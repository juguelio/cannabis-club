import { Prisma, PrismaClient } from "@prisma/client";
import { expect, test } from "../fixtures";
import { BASE_URL, E2E_DATABASE_URL, estadoPath } from "../env";
import { PNG_1X1 } from "../helpers";

test("45 g viajan en dos pedidos y una sola aprobación cubre ambos", async ({ page, browser }) => {
  const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  const club = await db.club.findUniqueOrThrow({ where: { id: "singleton" } });
  const socio = await db.member.findUniqueOrThrow({ where: { legajo: 1 }, select: { address: true, postalCode: true } });
  const admin = await browser.newContext({ baseURL: BASE_URL, storageState: estadoPath("admin") });
  const pen = crypto.randomUUID();
  let grupo: string | undefined;
  try {
    await db.club.update({ where: { id: club.id }, data: {
      limitePorPedidoG: 40, precios: { membresiaGramos: 10, maxMembresiasPorEnvio: 4,
        productos: [{ id: pen, nombre: "Pen del paquete", unidad: "unidad", activo: true, precioArs: 10000 }],
        envios: [{ zona: "CABA", precioArs: 1000, demora: "48 h" }] },
    } });
    await db.loteProducto.create({ data: { productoId: pen, unidad: "unidad", cantidad: 1, codigo: pen } });
    await db.member.update({ where: { legajo: 1 }, data: { address: "Calle Prueba 123", postalCode: "1000" } });
    await page.goto("/portal", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /^20 g/ }).first().click();
    const sumar = page.getByRole("button", { name: /^Agregar 5 gramos de/ }).first();
    for (let i = 0; i < 5; i++) await sumar.click();
    await page.goto("/portal/basket");
    await expect(page.getByText(/se crearán 2 pedidos \(40 g \+ 5 g\)/)).toBeVisible();
    await page.goto("/portal/pedido");
    await page.getByLabel(/Pen del paquete/).fill("1");
    await page.getByRole("button", { name: /Envío a domicilio/ }).click();
    await expect(page.getByText(/una sola transferencia/i)).toBeVisible();
    await page.getByRole("button", { name: /Continuar al pago/ }).click();
    await expect(page).toHaveURL(/\/portal\/pedido\/pago\//);
    grupo = page.url().split("/").pop()!;
    const paquetes = await db.pickupRequest.findMany({ where: { pagoComunId: grupo }, orderBy: { numeroPaquete: "asc" }, include: { productos: true } });
    expect(paquetes.map((p) => [Number(p.grams), Number(p.deliveryCostoArs)])).toEqual([[40, 1000], [5, 1000]]);
    expect(paquetes.map(p => p.productos.length)).toEqual([1, 0]);
    expect(Number(paquetes[0].aporteEstimado)).toBe(Number(paquetes[0].aportePorGramo) * 40 + 10000);
    expect(Number(paquetes[1].aporteEstimado)).toBe(Number(paquetes[1].aportePorGramo) * 5);
    await expect(page.getByText(/Un pago por 2 paquetes/)).toBeVisible();
    await page.locator("input[type=file]").last().setInputFiles({ name: "pago.png", mimeType: "image/png", buffer: PNG_1X1 });
    await page.getByRole("button", { name: /Subir comprobante/ }).click();
    await expect(page).toHaveURL(/\/portal\/pedido\/listo\//);
    const staff = await admin.newPage();
    await staff.goto("/pedidos");
    const revisar = staff.getByRole("region", { name: /A revisar/ });
    await expect(revisar.getByText(/Paquete 1 de 2/)).toBeVisible();
    await revisar.getByRole("button", { name: /Paquete 2 de 2/ }).click();
    await expect(staff.getByText("Coincide con lo esperado.")).toBeVisible();
    await staff.getByRole("button", { name: /Aprobar y pasar a preparar/ }).click();
    await expect(staff.getByRole("region", { name: /A preparar/ }).getByText(/Paquete [12] de 2/)).toHaveCount(2);
    expect(await db.paymentProof.count({ where: { pickupId: grupo, status: "APROBADO" } })).toBe(1);
    expect(await db.pickupRequest.count({ where: { pagoComunId: grupo, status: "CONFIRMADA" } })).toBe(2);
    const lote = await db.batch.findFirstOrThrow({ where: { stage: "DISPONIBLE" } });
    async function nuevoTraslado() {
      const respuesta = await staff.request.post("/api/shipments", { data: {
        fromAddress: "Sede del club", toAddress: "Calle Prueba 123", carrierName: "Correo demo",
      } });
      expect(respuesta.status()).toBe(201);
      return (await respuesta.json()).shipment.id as string;
    }
    const cargar = (traslado: string, pedido: typeof paquetes[number]) => staff.request.post(`/api/shipments/${traslado}/items`, {
      data: { memberId: pedido.memberId, batchId: lote.id, grams: Number(pedido.grams), pickupRequestId: pedido.id },
    });
    const primero = await nuevoTraslado();
    expect((await cargar(primero, paquetes[0])).status()).toBe(201);
    const mismo = await cargar(primero, paquetes[1]);
    expect(mismo.status()).toBe(409);
    expect((await mismo.json()).error).toBe("PAQUETE_SEPARADO");
    expect((await cargar(await nuevoTraslado(), paquetes[1])).status()).toBe(201);
  } finally {
    if (grupo) await db.pickupRequest.updateMany({ where: { pagoComunId: grupo }, data: { status: "CANCELADA" } });
    await db.club.update({ where: { id: club.id }, data: {
      limitePorPedidoG: club.limitePorPedidoG, precios: (club.precios as Prisma.InputJsonValue) ?? Prisma.DbNull,
    } });
    await db.member.update({ where: { legajo: 1 }, data: socio });
    await admin.close();
    await db.$disconnect();
  }
});
