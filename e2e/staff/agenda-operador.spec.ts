import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../env";
import { expect, test } from "../fixtures";

/**
 * El club entra con una cuenta OPERADOR. En Calendario veía «Cerrar el día», pero la API pedía ADMIN
 * y le respondía 403 («Tu rol no permite esta acción»): no podía cerrar el 31/12 ni el 1/1, ni tocar
 * las franjas. Acá se prueba con la sesión real de operador: cierra un día desde la grilla, el día
 * queda cerrado (el calendario lo muestra y el alta de turnos lo rechaza), y lo vuelve a reabrir.
 */

function fechaFutura(dias: number) {
  // Clave de día del club (-03:00), como la calcula `dayKeyOf()`: la máquina está en ese huso.
  const club = new Date(Date.now() - 3 * 3_600_000);
  const d = new Date(Date.UTC(club.getUTCFullYear(), club.getUTCMonth(), club.getUTCDate() + dias));
  // Un domingo no tiene franja: el día elegido tiene que ser uno que el club atiende de verdad.
  while (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

test("operador: cierra un día desde el calendario y lo reabre", async ({ browser }) => {
  const fecha = fechaFutura(21);
  const comoFecha = new Date(`${fecha}T00:00:00.000Z`);
  const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  const contexto = await browser.newContext({ storageState: "e2e/.state/operador.json" });
  const pagina = await contexto.newPage();

  try {
    await db.closedDay.deleteMany({ where: { date: comoFecha } });

    await pagina.goto(`/calendario?fecha=${fecha}`, { waitUntil: "networkidle" });
    const cerrar = pagina.getByRole("button", { name: "Cerrar el día", exact: true });
    await expect(cerrar).toBeVisible();

    const esperando = pagina.waitForResponse(
      (r) => r.url().endsWith("/api/closed-days") && r.request().method() === "POST",
    );
    await cerrar.click();
    const respuesta = await esperando;
    expect(respuesta.status(), "el operador cierra días: la API no puede responderle 403").toBe(201);

    // Lo que ve el club: el día queda marcado y el botón pasa a reabrir.
    await expect(pagina.locator(".panel-sub")).toContainText("Cerrado");
    await expect(pagina.getByRole("button", { name: "Reabrir el día", exact: true })).toBeVisible();
    await expect(pagina.locator(".cal-tag-cerrado")).toHaveCount(1);

    const cerrado = await db.closedDay.findUnique({ where: { date: comoFecha } });
    expect(cerrado).not.toBeNull();
    const asiento = await db.auditLog.findFirst({
      where: { action: "CLOSED_DAY_ADD", entityId: cerrado!.id },
      select: { actorId: true },
    });
    expect(asiento?.actorId, "el asiento lleva el actor real que cerró el día").toBeTruthy();

    // Y el alta de turnos para ese día se rechaza.
    const socio = await db.member.findFirstOrThrow({ where: { status: "ACTIVO" }, select: { id: true } });
    const turno = await contexto.request.post("/api/appointments", {
      data: { memberId: socio.id, date: fecha, startMin: 600, channel: "MOSTRADOR" },
    });
    expect(turno.status()).toBe(422);
    expect((await turno.json()).error).toBe("DAY_CLOSED");

    // El desplegable de franjas lista el día cerrado (la pantalla le pasaba una lista vacía).
    await pagina.getByText("Franjas de atención y cupos").click();
    await expect(
      pagina.locator("table.data").filter({ hasText: fecha }).getByRole("button", { name: "Reabrir" }),
    ).toBeVisible();

    // Reabrir vuelve todo atrás.
    const esperandoReabrir = pagina.waitForResponse(
      (r) => r.url().includes("/api/closed-days/") && r.request().method() === "DELETE",
    );
    await pagina.getByRole("button", { name: "Reabrir el día", exact: true }).click();
    const reabrir = await esperandoReabrir;
    expect(reabrir.status()).toBe(200);
    await expect.poll(() => db.closedDay.count({ where: { date: comoFecha } })).toBe(0);
  } finally {
    await contexto.close();
    await db.closedDay.deleteMany({ where: { date: comoFecha } });
    await db.$disconnect();
  }
});
