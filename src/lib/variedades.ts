import { cache } from "react";
import { prisma } from "@/lib/db";
import { expireStale } from "./pickups";
import { armarCatalogo, type Variedad } from "@/lib/variedad-rules";

export type { Variedad };

/**
 * Catálogo del club: variedades activas con su stock disponible (sin precios).
 * Una lectura por request: el encabezado, el basket y la página lo pueden pedir a la vez.
 */
export const catalogoDelClub = cache(catalogoDelClubLeer);

async function catalogoDelClubLeer(): Promise<Variedad[]> {
  // Las tres consultas van juntas: con la base a un viaje de distancia, esperar una para pedir la
  // siguiente sumaba ese viaje entero al catálogo.
  await expireStale();
  const [strains, saldos, lotes] = await Promise.all([
    prisma.strain.findMany({
      select: { id: true, name: true, genetics: true, thcPct: true, cbdPct: true, active: true, fotoVersion: true },
      orderBy: { name: "asc" },
    }),
    prisma.$queryRaw<{ strainId: string; grams: unknown }[]>`
      WITH fisico AS (
        SELECT b."strainId", SUM(CASE WHEN m.type IN ('INGRESO','AJUSTE_POSITIVO','DISPENSACION_REVERSA')
          THEN m.grams ELSE -m.grams END) AS gramos
        FROM "StockMovement" m JOIN "Batch" b ON b.id = m."batchId"
        WHERE b.stage = 'DISPONIBLE'
        GROUP BY b."strainId"
      ), abiertos AS (
        SELECT id, grams FROM "PickupRequest" WHERE status IN ('SOLICITADA','CONFIRMADA')
      ), reservado AS (
        SELECT i."strainId", SUM(i.grams) AS gramos FROM "PickupItem" i
        JOIN abiertos a ON a.id = i."pickupId" WHERE i."dispensationId" IS NULL
        GROUP BY i."strainId"
      ), libre AS (
        -- El basket descuenta también los pedidos históricos sin detalle de variedades.
        SELECT COALESCE((SELECT SUM(gramos) FROM fisico), 0)
             - COALESCE((SELECT SUM(grams) FROM abiertos), 0) AS gramos
      )
      SELECT f."strainId", GREATEST(0, LEAST(f.gramos - COALESCE(r.gramos, 0), libre.gramos)) AS grams
      FROM fisico f LEFT JOIN reservado r USING ("strainId") CROSS JOIN libre
    `,
    // El lote que se entrega hoy: el más reciente de los disponibles de esa cepa.
    prisma.batch.findMany({
      where: { stage: "DISPONIBLE" },
      select: { strainId: true, code: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const lotePorCepa = new Map<string, string>();
  for (const b of lotes) if (!lotePorCepa.has(b.strainId)) lotePorCepa.set(b.strainId, b.code);

  return armarCatalogo(
    strains,
    new Map(saldos.map((r) => [r.strainId, Number(r.grams ?? 0)])),
    lotePorCepa,
  );
}
