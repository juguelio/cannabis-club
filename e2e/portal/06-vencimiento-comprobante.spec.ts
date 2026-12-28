import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../env";
import { expect, test } from "../fixtures";
import { crearPedido, PNG_1X1 } from "../helpers";

/**
 * El club pidió el 28/12 tres cosas después del caso del legajo 13 (pagó y el pedido ya había vencido):
 * cuenta regresiva también en «Mis pedidos», refresco automático al vencer, y poder acreditar el pago
 * después del vencimiento.
 *
 * Acá se prueban las dos primeras pantallas: el plazo se ve en «Mis pedidos», y un pedido vencido sin
 * comprobante todavía acepta el comprobante (entra a revisión; el club decide).
 */
const db = () => new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

test("«Mis pedidos» muestra cuánto falta para subir el comprobante", async ({ page }) => {
  await crearPedido(page);
  await page.goto("/portal", { waitUntil: "networkidle" });
  await expect(page.getByRole("timer").first()).toHaveText(/Quedan \d+:\d\d para subir el comprobante/);
});

test("un pedido vencido sin comprobante acepta el comprobante tardío y entra a revisión", async ({ page }) => {
  const pickupId = await crearPedido(page);

  // Se envejece el pedido 20 minutos: al abrir el pago, el servidor lo da por vencido (expireStale).
  const prisma = db();
  try {
    await prisma.pickupRequest.update({
      where: { id: pickupId },
      data: { createdAt: new Date(Date.now() - 20 * 60000) },
    });
  } finally {
    await prisma.$disconnect();
  }

  await page.goto(`/portal/pedido/pago/${pickupId}`, { waitUntil: "networkidle" });
  // No lo devuelve al portal: le explica que venció y que si ya transfirió puede subir el comprobante.
  await expect(page).toHaveURL(/\/portal\/pedido\/pago\//);
  await expect(page.locator("body")).toContainText(/venció sin comprobante/i);
  await expect(page.locator("body")).toContainText(/si ya transferiste/i);

  await page.locator("input[type=file]").last().setInputFiles({ name: "comprobante.png", mimeType: "image/png", buffer: PNG_1X1 });
  const subir = page.getByRole("button", { name: /Subir comprobante/ });
  await expect(subir).toBeEnabled();
  await subir.click();

  await expect(page).toHaveURL(/\/portal\/pedido\/listo\//, { timeout: 20_000 });

  const prisma2 = db();
  try {
    const pickup = await prisma2.pickupRequest.findUniqueOrThrow({
      where: { id: pickupId },
      select: { status: true, paymentProofs: { select: { status: true } } },
    });
    expect(pickup.status).toBe("VENCIDA");
    expect(pickup.paymentProofs.map((p) => p.status)).toContain("EN_REVISION");
  } finally {
    await prisma2.$disconnect();
  }
});
