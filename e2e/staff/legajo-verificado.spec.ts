import { PrismaClient } from "@prisma/client";
import { expect, test } from "../fixtures";
import { E2E_DATABASE_URL } from "../env";

/**
 * El schema declara «sólo VERIFICADO habilita reservar y retirar»: reservar lo exige siempre
 * (`src/lib/pickups.ts`), retirar sólo si el club lo pide (`Club.requiereLegajoVerificado`).
 *
 * Este test ejerce el camino real de la entrega por la API con sesión de administración:
 * con el control prendido, un legajo sin verificar tiene que rebotar con `VERIFICATION_REQUIRED`
 * y ninguno de los dos intentos puede dejar asiento en el libro.
 *
 * La base de test se rehace en cada corrida, así que escribir con Prisma acá no ensucia nada.
 */
const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });

test.describe("legajo verificado para entregar", () => {
  test.afterAll(async () => {
    await prisma.$disconnect();
  });

  test("sin verificar no entrega; verificado entrega", async ({ request }) => {
    // Un socio activo cualquiera del seed y un lote disponible con la liberación firmada.
    const socio = await prisma.member.findFirst({ where: { status: "ACTIVO" }, orderBy: { legajo: "asc" } });
    expect(socio, "el seed tiene que dejar al menos un socio activo").not.toBeNull();
    const lote = await prisma.batch.findFirst({ where: { stage: "DISPONIBLE" }, orderBy: { code: "asc" } });
    expect(lote, "el seed tiene que dejar un lote disponible").not.toBeNull();
    if (!lote!.releasedAt) await prisma.batch.update({ where: { id: lote!.id }, data: { releasedAt: new Date() } });

    const entregasAntes = await prisma.dispensation.count();
    await prisma.club.update({ where: { id: "singleton" }, data: { requiereLegajoVerificado: true } });
    try {
      await prisma.member.update({ where: { id: socio!.id }, data: { verificationStatus: "PENDIENTE" } });

      const bloqueada = await request.post("/api/dispensations", {
        data: { memberId: socio!.id, batchId: lote!.id, grams: 1, idempotencyKey: `e2e-verif-1-${Date.now()}` },
      });
      expect(bloqueada.status()).toBe(422);
      const cuerpo = await bloqueada.json();
      expect(cuerpo.error).toBe("VERIFICATION_REQUIRED");
      expect(await prisma.dispensation.count()).toBe(entregasAntes);

      await prisma.member.update({ where: { id: socio!.id }, data: { verificationStatus: "VERIFICADO" } });
      const permitida = await request.post("/api/dispensations", {
        data: { memberId: socio!.id, batchId: lote!.id, grams: 1, idempotencyKey: `e2e-verif-2-${Date.now()}` },
      });
      expect([200, 201]).toContain(permitida.status());
      expect(await prisma.dispensation.count()).toBe(entregasAntes + 1);
    } finally {
      await prisma.club.update({ where: { id: "singleton" }, data: { requiereLegajoVerificado: false } });
    }
  });

  test("el dispensario sigue entregando con el control apagado (default)", async ({ request }) => {
    const club = await prisma.club.findUnique({ where: { id: "singleton" }, select: { requiereLegajoVerificado: true } });
    expect(club?.requiereLegajoVerificado).toBe(false);

    const socio = await prisma.member.findFirst({ where: { status: "ACTIVO" }, orderBy: { legajo: "desc" } });
    const lote = await prisma.batch.findFirst({ where: { stage: "DISPONIBLE" }, orderBy: { code: "asc" } });
    if (!socio || !lote) test.skip(true, "el seed no dejó socio o lote");
    await prisma.member.update({ where: { id: socio!.id }, data: { verificationStatus: "PENDIENTE" } });
    if (!lote!.releasedAt) await prisma.batch.update({ where: { id: lote!.id }, data: { releasedAt: new Date() } });

    const entrega = await request.post("/api/dispensations", {
      data: { memberId: socio!.id, batchId: lote!.id, grams: 1, idempotencyKey: `e2e-verif-3-${Date.now()}` },
    });
    expect([200, 201, 409, 422]).toContain(entrega.status());
    const cuerpo = await entrega.json().catch(() => ({}));
    expect(cuerpo.error).not.toBe("VERIFICATION_REQUIRED");

    await prisma.member.update({ where: { id: socio!.id }, data: { verificationStatus: "VERIFICADO" } });
  });
});
