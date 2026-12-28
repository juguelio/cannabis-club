ALTER TABLE "PaymentProof" ADD COLUMN "motivoSinReserva" TEXT;
ALTER TABLE "PickupRequest" ADD COLUMN "reemplazaId" TEXT;
CREATE UNIQUE INDEX "PickupRequest_reemplazaId_key" ON "PickupRequest" ("reemplazaId");
ALTER TABLE "PickupRequest" ADD CONSTRAINT "PickupRequest_reemplazaId_fkey"
  FOREIGN KEY ("reemplazaId") REFERENCES "PickupRequest" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- La versión anterior ya registraba las cargas tardías en la auditoría.
-- Incluir las pendientes en la cola sin modificar su estado ni crear pedidos.
UPDATE "PaymentProof" AS c
SET "motivoSinReserva" = 'El comprobante llegó después de que venció la reserva.'
FROM "AuditLog" AS a, "PickupRequest" AS p
WHERE c."status" = 'EN_REVISION' AND c."pickupId" = p.id AND p."status" = 'VENCIDA'
  AND a.entity = 'PaymentProof' AND a."entityId" = c.id AND a.action = 'PAYMENT_PROOF_UPLOAD'
  AND a.payload->>'tardio' = 'true';
