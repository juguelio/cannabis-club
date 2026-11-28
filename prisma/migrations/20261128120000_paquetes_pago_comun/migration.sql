ALTER TABLE "PickupRequest" ADD COLUMN "pagoComunId" TEXT, ADD COLUMN "numeroPaquete" INTEGER;
CREATE INDEX "PickupRequest_pagoComunId_idx" ON "PickupRequest"("pagoComunId");
ALTER TABLE "PickupRequest" ADD CONSTRAINT "PickupRequest_pagoComunId_fkey"
  FOREIGN KEY ("pagoComunId") REFERENCES "PickupRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ShipmentItem" ADD COLUMN "pagoComunId" TEXT;
CREATE UNIQUE INDEX "ShipmentItem_shipmentId_pagoComunId_key" ON "ShipmentItem"("shipmentId", "pagoComunId");
