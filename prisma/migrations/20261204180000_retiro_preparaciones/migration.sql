BEGIN;
-- CreateTable
CREATE TABLE "LoteProducto" (
    "id" TEXT NOT NULL,
    "productoId" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "unidad" TEXT NOT NULL,
    "cantidad" DECIMAL(12,2) NOT NULL,
    "thcPct" DECIMAL(5,2),
    "creado" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoteProducto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReservaProducto" (
    "id" TEXT NOT NULL,
    "pickupId" TEXT NOT NULL,
    "loteId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "unidad" TEXT NOT NULL,
    "cantidad" DECIMAL(12,2) NOT NULL,
    "aporte" DECIMAL(12,2) NOT NULL,
    "entregadoAt" TIMESTAMP(3),

    CONSTRAINT "ReservaProducto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LoteProducto_codigo_key" ON "LoteProducto"("codigo");

-- CreateIndex
CREATE INDEX "LoteProducto_productoId_idx" ON "LoteProducto"("productoId");

-- CreateIndex
CREATE INDEX "ReservaProducto_loteId_idx" ON "ReservaProducto"("loteId");

-- CreateIndex
CREATE UNIQUE INDEX "ReservaProducto_pickupId_loteId_key" ON "ReservaProducto"("pickupId", "loteId");

-- AddForeignKey
ALTER TABLE "ReservaProducto" ADD CONSTRAINT "ReservaProducto_pickupId_fkey" FOREIGN KEY ("pickupId") REFERENCES "PickupRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReservaProducto" ADD CONSTRAINT "ReservaProducto_loteId_fkey" FOREIGN KEY ("loteId") REFERENCES "LoteProducto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LoteProducto" ADD CHECK ("unidad" IN ('unidad','gramo') AND cantidad > 0 AND ("unidad" <> 'unidad' OR cantidad = trunc(cantidad)));
ALTER TABLE "ReservaProducto" ADD CHECK ("unidad" IN ('unidad','gramo') AND cantidad > 0 AND ("unidad" <> 'unidad' OR cantidad = trunc(cantidad)) AND aporte >= 0);

-- Asignar identidad estable a la lista existente y registrar las dos presentaciones confirmadas.
UPDATE "Club" c SET precios = jsonb_set(c.precios, '{productos}', (
  SELECT jsonb_agg(p || jsonb_build_object('id', COALESCE(p->>'id', gen_random_uuid()::text))
    || CASE p->>'nombre'
         WHEN 'Live Rosin 90u' THEN '{"unidad":"gramo"}'::jsonb
         WHEN 'PEN de live rosin 90u (24K)' THEN '{"unidad":"unidad"}'::jsonb
         ELSE '{}'::jsonb END ORDER BY posicion)
  FROM jsonb_array_elements(c.precios->'productos') WITH ORDINALITY AS producto(p,posicion)
)) WHERE jsonb_typeof(c.precios->'productos') = 'array' AND c.precios->'productos' <> '[]'::jsonb;

COMMIT;
