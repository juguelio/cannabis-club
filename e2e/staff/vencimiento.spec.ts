import type { Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../env";
import { expect, test } from "../fixtures";

/**
 * El vencimiento de pedidos se ejerce con el mismo botón que usa el club —`POST /api/mantenimiento/pedidos`—
 * sobre pedidos sembrados con la fecha corrida: lo único que no se puede esperar en un test son 15 minutos
 * y 7 días.
 *
 * Cubre las dos formas en que la reserva se come el stock sin que nadie lo note: el comprobante rechazado
 * sobre el final del plazo (el socio se queda sin tiempo para subir otro) y el comprobante en revisión que
 * nadie aprueba (la reserva retenía gramos para siempre).
 */
const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
test.afterAll(() => db.$disconnect());

const hace = (minutos: number) => new Date(Date.now() - minutos * 60_000);

async function sembrar(opts: {
  edadMin: number;
  comprobante?: { status: "EN_REVISION" | "RECHAZADO" | "APROBADO"; haceMin: number };
}) {
  const socio = await db.member.findFirstOrThrow({ where: { legajo: 1 }, select: { id: true } });
  const pedido = await db.pickupRequest.create({
    data: { memberId: socio.id, grams: 5, status: "SOLICITADA", deliveryMode: "RETIRO", createdAt: hace(opts.edadMin) },
  });
  if (opts.comprobante) {
    await db.paymentProof.create({
      data: {
        pickupId: pedido.id,
        mime: "image/png",
        size: 68,
        sha256: "0".repeat(64),
        iv: Buffer.alloc(12),
        tag: Buffer.alloc(16),
        data: Buffer.alloc(68),
        status: opts.comprobante.status,
        createdAt: hace(opts.comprobante.haceMin),
      },
    });
  }
  return pedido.id;
}

async function estado(id: string) {
  const p = await db.pickupRequest.findUniqueOrThrow({
    where: { id },
    select: { status: true, cancelReason: true, appointmentId: true },
  });
  return p;
}

async function vencer(page: Page) {
  const res = await page.request.post("/api/mantenimiento/pedidos");
  expect(res.ok(), `el barrido respondió ${res.status()}`).toBeTruthy();
  return (await res.json()) as { vencidos: number };
}

const limpiar = (ids: string[]) => db.pickupRequest.deleteMany({ where: { id: { in: ids } } });

test.describe("vencimiento de pedidos", () => {
  test("un pedido sin comprobante se cae a los 15 minutos y libera el turno", async ({ page }) => {
    const id = await sembrar({ edadMin: 16 });
    try {
      const r = await vencer(page);
      expect(r.vencidos).toBeGreaterThanOrEqual(1);
      const p = await estado(id);
      expect(p.status).toBe("VENCIDA");
      expect(p.cancelReason ?? "").toMatch(/sin comprobante/i);
      expect(p.appointmentId).toBeNull();
    } finally {
      await limpiar([id]);
    }
  });

  test("con el comprobante en revisión el pedido no vence: está esperando al club", async ({ page }) => {
    const id = await sembrar({ edadMin: 60, comprobante: { status: "EN_REVISION", haceMin: 50 } });
    try {
      await vencer(page);
      expect((await estado(id)).status).toBe("SOLICITADA");
    } finally {
      await limpiar([id]);
    }
  });

  test("pero a los 7 días sí vence: el club no puede congelar stock para siempre", async ({ page }) => {
    // Antes la regla devolvía «no vence» para todo comprobante en revisión y la reserva se quedaba con los
    // gramos sin final. Es la regresión que dejó 65 g retenidos en producción con tres pedidos sin aprobar.
    const id = await sembrar({ edadMin: 8 * 24 * 60, comprobante: { status: "EN_REVISION", haceMin: 8 * 24 * 60 - 10 } });
    try {
      await vencer(page);
      const p = await estado(id);
      expect(p.status).toBe("VENCIDA");
      expect(p.cancelReason ?? "").toMatch(/sin retirarse/i);
    } finally {
      await limpiar([id]);
    }
  });

  test("un rechazo sobre el final del plazo le devuelve los 15 minutos al socio", async ({ page }) => {
    // El club rechaza cuando el pedido ya tiene una hora: contando desde el pedido, el socio quedaba sin
    // tiempo y el pedido se le vencía mientras subía el segundo comprobante.
    const id = await sembrar({ edadMin: 60, comprobante: { status: "RECHAZADO", haceMin: 5 } });
    try {
      await vencer(page);
      expect((await estado(id)).status).toBe("SOLICITADA");
    } finally {
      await limpiar([id]);
    }
  });

  test("pasados los 15 minutos del rechazo, sí vence", async ({ page }) => {
    const id = await sembrar({ edadMin: 60, comprobante: { status: "RECHAZADO", haceMin: 16 } });
    try {
      await vencer(page);
      const p = await estado(id);
      expect(p.status).toBe("VENCIDA");
      expect(p.cancelReason ?? "").toMatch(/rechaz/i);
    } finally {
      await limpiar([id]);
    }
  });
});
