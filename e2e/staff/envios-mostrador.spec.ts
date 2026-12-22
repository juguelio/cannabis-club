import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../env";
import { expect, test } from "../fixtures";
import { sinCargando } from "../helpers";

/**
 * Los pedidos de envío del portal se atienden en el dispensario: ahí el club asigna el lote y la
 * entrega cierra el pedido y descuenta stock. Desde el PR #88 el mostrador filtraba sólo RETIRO y el
 * tablero mandaba los envíos a `/traslados#pedido-…` (sin traslado abierto, un callejón sin salida):
 * quedaron 11 pedidos ENVIO/SUCURSAL trabados y el stock sin bajar.
 *
 * Acá se prueba que un envío confirmado con pago aprobado se ve en el tablero con su botón principal
 * hacia el mostrador, y que `/dispensario?socio=…&pickup=…` lo precarga como cualquier reserva.
 */
test("pedidos de envío: el tablero lleva al mostrador y el dispensario los atiende", async ({ page }) => {
  const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  const sello = Date.now();
  let memberId: string;
  let pickupId: string;
  try {
    const strain = await db.strain.findFirstOrThrow({ select: { id: true, name: true } });
    const member = await db.member.create({
      data: {
        legajo: 9104,
        firstName: "Lucía",
        lastName: `Envio${sello}`,
        status: "ACTIVO",
        reprocannStatus: "VIGENTE",
        reprocannExpiresAt: new Date(Date.now() + 180 * 86_400_000),
        birthDate: new Date("1990-01-01"),
      },
    });
    memberId = member.id;
    const pickup = await db.pickupRequest.create({
      data: {
        memberId,
        grams: 10,
        status: "CONFIRMADA",
        deliveryMode: "ENVIO",
        confirmedAt: new Date(),
        deliveryZona: "CABA",
        deliveryAddress: "Av. Siempre Viva 123",
        items: { create: [{ strainId: strain.id, strainName: strain.name, grams: 10 }] },
      },
    });
    pickupId = pickup.id;
    await db.paymentProof.create({
      data: {
        pickupId,
        status: "APROBADO",
        mime: "image/png",
        size: 67,
        sha256: `e2e-envio-mostrador-${sello}`,
        iv: Buffer.alloc(12),
        tag: Buffer.alloc(16),
        data: Buffer.alloc(8),
      },
    });
  } finally {
    await db.$disconnect();
  }

  // Tablero: el envío con pago aprobado está en «A preparar» y su botón principal es Atender.
  await page.goto("/pedidos", { waitUntil: "networkidle" });
  await sinCargando(page);
  await page.getByRole("button", { name: /^Envíos/ }).click();
  await page.getByRole("button", { name: new RegExp(`Envio${sello}`) }).first().click();
  const panel = page.getByRole("complementary", { name: new RegExp(`Pedido de .*Envio${sello}`) });
  const atender = panel.getByRole("link", { name: "Atender esta reserva" });
  await expect(atender).toBeVisible();
  await expect(atender).toHaveAttribute("href", `/dispensario?socio=${memberId}&pickup=${pickupId}`);
  await expect(panel.getByRole("link", { name: "Traslado" })).toHaveAttribute("href", `/traslados#pedido-${pickupId}`);

  // Mostrador: el envío aparece en la cola y en «Reservas del portal», y el enlace lo precarga.
  await page.goto(`/dispensario?socio=${memberId}&pickup=${pickupId}`, { waitUntil: "networkidle" });
  await sinCargando(page);
  await expect(page.locator("ul.rows.queue li").filter({ hasText: `Envio${sello}` })).toContainText("reservó 10 g");
  const fila = page.locator("table.data tbody tr").filter({ hasText: `Envio${sello}` });
  await expect(fila.getByRole("link", { name: "Atender" })).toBeVisible();
  await expect(page.getByText("Reservó 10 g").first()).toBeVisible();
  await expect(page.locator(".readout-value").first()).toHaveValue("10");
});
