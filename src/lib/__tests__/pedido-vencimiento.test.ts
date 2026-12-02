import { describe, expect, it } from "vitest";
import { DIAS_SIN_RETIRAR, vencimiento } from "../pedido-vencimiento";

const base = { status: "SOLICITADA", pago: "PENDIENTE" as const, minutos: 0, enTraslado: false };
const horas = (h: number) => h * 60;

describe("vencimiento de pedidos", () => {
  it("recién hecho no vence", () => {
    expect(vencimiento(base).vence).toBe(false);
  });

  it("sin comprobante vence a los 15 minutos", () => {
    const r = vencimiento({ ...base, minutos: 15 });
    expect(r.vence).toBe(true);
    if (r.vence) expect(r.motivo).toContain("sin comprobante");
  });

  it("un minuto antes del plazo todavía no", () => {
    expect(vencimiento({ ...base, minutos: 14 }).vence).toBe(false);
  });

  it("con el comprobante rechazado también corre el reloj: el socio tiene que subir otro", () => {
    expect(vencimiento({ ...base, pago: "RECHAZADO", minutos: 15 }).vence).toBe(true);
  });

  it("con el comprobante en revisión NO vence: está esperando al club, no al socio", () => {
    expect(vencimiento({ ...base, pago: "EN_REVISION", minutos: horas(24 * 8) }).vence).toBe(false);
  });

  it("aprobado y sin retirar aguanta los días largos, después de los primeros 15 minutos", () => {
    expect(vencimiento({ ...base, status: "CONFIRMADA", pago: "APROBADO", minutos: horas(72) }).vence).toBe(false);
    const r = vencimiento({ ...base, status: "CONFIRMADA", pago: "APROBADO", minutos: DIAS_SIN_RETIRAR * 24 * 60 });
    expect(r.vence).toBe(true);
    if (r.vence) expect(r.motivo).toContain("sin retirarse");
  });

  it("un pedido cargado en un traslado no vence por calendario", () => {
    expect(vencimiento({ ...base, status: "CONFIRMADA", pago: "APROBADO", minutos: horas(24 * 30), enTraslado: true }).vence).toBe(false);
  });

  it("lo ya cerrado no se vuelve a vencer", () => {
    expect(vencimiento({ ...base, status: "RETIRADA", pago: "APROBADO", minutos: horas(500) }).vence).toBe(false);
    expect(vencimiento({ ...base, status: "CANCELADA", minutos: horas(500) }).vence).toBe(false);
    expect(vencimiento({ ...base, status: "VENCIDA", minutos: horas(500) }).vence).toBe(false);
  });
});
