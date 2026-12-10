import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../env";
import { expect, test } from "../fixtures";

/**
 * Una persona, un legajo. El alta miraba que la cuenta no tuviera legajo y que el legajo reclamado estuviera
 * libre, pero no comparaba el DNI con el padrón: con dos cuentas de Google la misma persona terminaba con dos
 * legajos activos y dos cupos mensuales (pasó con los legajos 6 y 39 en producción).
 */
const archivo = () => ({
  mime: "image/png",
  size: 1,
  sha256: "0".repeat(64),
  iv: Buffer.alloc(12),
  tag: Buffer.alloc(16),
  data: Buffer.from([1]),
});

test("aprobar un alta con un DNI que ya está en el padrón se rechaza", async ({ page }) => {
  const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  let solicitudId: string;
  const huella = "e2e-huella-dni-duplicado";
  try {
    await db.member.create({
      data: { legajo: 9001, firstName: "Duplicado", lastName: "Prueba", docHash: huella, docLast4: "1234" },
    });
    const user = await db.user.create({
      data: { email: "alta-duplicada-e2e@club.test", name: "Cuenta nueva", role: "SOCIO", active: false },
    });
    const solicitud = await db.accessRequest.create({
      data: {
        userId: user.id,
        firstName: "Duplicado",
        lastName: "Prueba",
        birthDate: new Date("1990-01-01"),
        phone: "1100000000",
        address: "Calle Falsa 123",
        docHash: huella,
        docLast4: "1234",
        reprocannNumber: "12345678901",
        reprocannExpiresAt: new Date("2027-12-31"),
        documents: {
          create: [
            { tipo: "DNI_FRENTE", ...archivo() },
            { tipo: "DNI_DORSO", ...archivo() },
            { tipo: "REPROCANN", ...archivo() },
          ],
        },
      },
      select: { id: true },
    });
    solicitudId = solicitud.id;
  } finally {
    await db.$disconnect();
  }

  const res = await page.request.post(`/api/solicitudes/${solicitudId}/aprobar`);
  expect(res.status()).toBe(409);
  const body = await res.json();
  expect(JSON.stringify(body)).toContain("9001");
});
