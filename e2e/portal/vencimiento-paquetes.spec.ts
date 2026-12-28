import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "../fixtures";
import { E2E_DATABASE_URL } from "../env";
import { PNG_1X1 } from "../helpers";

test("el comprobante protege ambos paquetes y un pago tardío libera los dos", async ({ page }) => {
  const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  const grupos: string[] = [];
  try {
    const member = await db.member.findUniqueOrThrow({ where: { legajo: 1 } });
    async function crearGrupo(minutos: number) {
      const id = randomUUID();
      const createdAt = new Date(Date.now() - minutos * 60000);
      const base = { pagoComunId: id, memberId: member.id, deliveryMode: "ENVIO" as const, createdAt };
      const [, otro] = await db.$transaction([
        db.pickupRequest.create({ data: { ...base, id, numeroPaquete: 1, grams: 40 } }),
        db.pickupRequest.create({ data: { ...base, numeroPaquete: 2, grams: 5 } }),
      ]);
      grupos.push(id);
      return { id, segundo: otro.id };
    }
    const subir = (id: string) => page.request.post(`/api/portal/comprobante?pickupId=${id}`, {
      headers: { "content-type": "image/png" }, data: PNG_1X1,
    });

    const vigente = await crearGrupo(14);
    await page.goto(`/portal/pedido/pago/${vigente.segundo}`);
    await expect(page.getByText(/Subí el comprobante antes de las/)).toBeVisible();
    expect((await subir(vigente.segundo)).ok()).toBe(true);
    await db.pickupRequest.updateMany({ where: { pagoComunId: vigente.id }, data: { createdAt: new Date(Date.now() - 16 * 60000) } });

    const tarde = await crearGrupo(15);
    const respuesta = await subir(tarde.segundo);
    // Un cliente anterior puede enviar el comprobante sin pedir volver a reservar.
    expect(respuesta.status()).toBe(200);
    expect(await respuesta.json()).toMatchObject({
      tardio: true,
      comprobante: { pickupId: tarde.id, status: "EN_REVISION", motivoSinReserva: expect.any(String) },
    });
    expect(await db.pickupRequest.count({ where: { reemplazaId: tarde.id } })).toBe(0);
    const sinPago = await crearGrupo(16);
    expect((await page.request.get("/api/portal/overview")).ok()).toBe(true);
    for (const id of [tarde.id, sinPago.id]) {
      expect(await db.pickupRequest.count({ where: { pagoComunId: id, status: "VENCIDA" } })).toBe(2);
    }
    expect(await db.pickupRequest.count({ where: { pagoComunId: vigente.id, status: "SOLICITADA" } })).toBe(2);
  } finally {
    await db.pickupRequest.updateMany({ where: { pagoComunId: { in: grupos }, status: "SOLICITADA" }, data: { status: "CANCELADA" } });
    await db.$disconnect();
  }
});
