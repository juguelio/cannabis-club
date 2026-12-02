import { PrismaClient, type MovementType } from "@prisma/client";
import { E2E_DATABASE_URL } from "../env";
import { expect, test } from "../fixtures";

/**
 * Marcar un lote como destruido desde su ficha tenía dos caminos y sólo uno escribía el libro: el botón
 * (`POST /api/batches/[id]/stage`) cambiaba la etapa y no dejaba ningún `StockMovement`. El lote salía del
 * stock disponible pero el libro seguía mostrando los gramos, y el informe de destrucciones no lo tenía.
 *
 * Acá se crea un lote descartable, se destruye con el botón de verdad y se mira el libro: el asiento tiene
 * que existir, el saldo tiene que quedar en cero y la auditoría tiene que decir cuántos gramos se destruyeron.
 */
const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
test.afterAll(() => db.$disconnect());

const ENTRADAS: MovementType[] = ["INGRESO", "AJUSTE_POSITIVO", "DISPENSACION_REVERSA"];

test("marcar destruido escribe el asiento y deja el saldo del lote en cero", async ({ page }) => {
  const admin = await db.user.findFirstOrThrow({ where: { email: "admin@club.test" }, select: { id: true } });
  const strain = await db.strain.findFirstOrThrow({ where: { active: true }, select: { id: true } });
  const code = `E2E-DEST-${Date.now().toString().slice(-6)}`;
  const batch = await db.batch.create({
    data: { code, strainId: strain.id, stage: "DISPONIBLE", dryWeightG: 50, releasedAt: new Date() },
    select: { id: true },
  });
  await db.stockMovement.create({
    data: { batchId: batch.id, type: "INGRESO", grams: 50, reason: `Cosecha de prueba ${code}`, actorId: admin.id },
  });

  try {
    page.on("dialog", (dialogo) => void dialogo.accept());
    await page.goto(`/stock/${batch.id}/calidad`);
    await page.getByLabel("Motivo del cambio de etapa").fill("Descarte por hongos (prueba e2e)");
    await page.getByRole("button", { name: "Marcar destruido" }).click();

    await expect
      .poll(async () => db.stockMovement.count({ where: { batchId: batch.id, type: "DESTRUCCION" } }), { timeout: 15_000 })
      .toBe(1);

    const asiento = await db.stockMovement.findFirstOrThrow({ where: { batchId: batch.id, type: "DESTRUCCION" } });
    expect(Number(asiento.grams)).toBe(50);

    const lote = await db.batch.findUniqueOrThrow({ where: { id: batch.id }, select: { stage: true } });
    expect(lote.stage).toBe("DESTRUIDO");

    const libro = await db.stockMovement.findMany({ where: { batchId: batch.id }, select: { type: true, grams: true } });
    const saldo = libro.reduce((acc, m) => acc + (ENTRADAS.includes(m.type) ? Number(m.grams) : -Number(m.grams)), 0);
    expect(saldo, "el libro del lote tiene que cerrar en cero").toBe(0);

    const auditoria = await db.auditLog.findFirst({
      where: { entityId: batch.id, action: "BATCH_STAGE_CHANGE" },
      orderBy: { createdAt: "desc" },
      select: { payload: true },
    });
    expect(auditoria?.payload).toMatchObject({ from: "DISPONIBLE", to: "DESTRUIDO", destroyedG: 50 });
  } finally {
    await db.stockMovement.deleteMany({ where: { batchId: batch.id } });
    await db.auditLog.deleteMany({ where: { entityId: batch.id } });
    await db.batch.delete({ where: { id: batch.id } });
  }
});
