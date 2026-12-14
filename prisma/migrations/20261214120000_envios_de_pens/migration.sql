ALTER TABLE "ShipmentItem" ALTER COLUMN "batchId" DROP NOT NULL,
    ADD COLUMN "productosEntregadosAt" TIMESTAMP(3);
