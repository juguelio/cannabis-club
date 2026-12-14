import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../env";
import { expect, test } from "../fixtures";
import { sinCargando } from "../helpers";

/**
 * El club aprueba el pedido en Pedidos y después toca «Atender» en Dispensario. Si el turno del socio es
 * para otro día, la cola no mostraba la fila y el dispensario se abría sin precargar nada: el mostrador
 * terminaba cargando la entrega a mano y la reserva quedaba abierta (pasó el 11/12 con cuatro pedidos de
 * Mateo Mancini, con turnos del 12 al 16).
 *
 * Acá se prueba que una reserva CONFIRMADA con turno para mañana entra en la cola con su día, y que el
 * enlace «Atender» precarga los gramos y las variedades.
 */
test("dispensario: una reserva confirmada con turno para mañana se puede atender", async ({ page }) => {
  const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  const sello = Date.now();
  let memberId: string;
  let pickupId: string;
  try {
    const strain = await db.strain.findFirstOrThrow({ select: { id: true, name: true } });
    const member = await db.member.create({
      data: { legajo: 9103, firstName: "Mateo", lastName: `Mancini${sello}`, status: "ACTIVO" },
    });
    memberId = member.id;

    const manana = new Date();
    manana.setDate(manana.getDate() + 1);
    manana.setHours(16, 0, 0, 0);
    const turno = await db.appointment.create({
      data: { memberId, scheduledAt: manana, status: "CONFIRMADO" },
    });
    const pickup = await db.pickupRequest.create({
      data: {
        memberId,
        grams: 40,
        status: "CONFIRMADA",
        appointmentId: turno.id,
        confirmedAt: new Date(),
        items: { create: [{ strainId: strain.id, strainName: strain.name, grams: 40 }] },
      },
    });
    pickupId = pickup.id;
    // Mismo socio y dos turnos. Crear el de hoy último hace visible una asociación por socio.
    const hoy = new Date(manana);
    hoy.setDate(hoy.getDate() - 1);
    const turnoHoy = await db.appointment.create({ data: { memberId, scheduledAt: hoy, status: "CONFIRMADO" } });
    await db.pickupRequest.create({ data: {
      memberId, appointmentId: turnoHoy.id, grams: 5, status: "CONFIRMADA",
      items: { create: [{ strainId: strain.id, strainName: strain.name, grams: 5 }] },
    } });
  } finally {
    await db.$disconnect();
  }

  await page.goto("/dispensario", { waitUntil: "networkidle" });
  await sinCargando(page);

  // La cola del mostrador: lista propia, no la del buscador de socios.
  const reservas = page.locator("ul.rows.queue li").filter({ hasText: `Mancini${sello}` });
  await expect(reservas).toHaveCount(2);
  await expect(reservas.filter({ hasNotText: "mañana" })).toContainText("reservó 5 g");
  const fila = reservas.filter({ hasText: "mañana" });
  await expect(fila).toBeVisible();
  // El día del turno se ve en la fila: no es una reserva «de hoy».
  await expect(fila).toContainText("mañana");
  await expect(fila).toContainText("reservó 40 g");
  await expect(fila).toContainText("Northern Lights");

  // El enlace que arma «Atender» en Pedidos precarga la reserva.
  await page.goto(`/dispensario?socio=${memberId}&pickup=${pickupId}`, { waitUntil: "networkidle" });
  await sinCargando(page);
  // La reserva viene con variedad, así que el mostrador abre imputando por genética, con los gramos puestos.
  await expect(page.getByText("Reservó 40 g").first()).toBeVisible();
  await expect(page.locator(".readout-value").first()).toHaveValue("40");
});
