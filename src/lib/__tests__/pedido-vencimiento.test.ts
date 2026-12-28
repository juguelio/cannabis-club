import { describe, expect, it } from "vitest";
import { DIAS_SIN_RETIRAR, MINUTOS_SIN_COMPROBANTE, permiteRepetir, plazoComprobante, vencimiento } from "../pedido-vencimiento";

const base = { status: "SOLICITADA", pago: "PENDIENTE" as const, minutos: 0, enTraslado: false };
const horas = (h: number) => h * 60;
const dias = (d: number) => d * 24 * 60;

describe("vencimiento de pedidos", () => {
  it("el reloj del portal usa el mismo plazo que el servidor y arranca de nuevo al rechazar", () => {
    const creado = new Date("2026-12-28T13:53:50Z");
    const ultimo = { createdAt: new Date("2026-12-28T13:55:00Z"), reviewedAt: new Date("2026-12-28T15:00:00Z") };
    expect(plazoComprobante(creado, null, false)).toBe(Date.parse("2026-12-28T14:08:50Z"));
    expect(plazoComprobante(creado, { ...ultimo, status: "RECHAZADO" }, false)).toBe(Date.parse("2026-12-28T15:15:00Z"));
    expect(plazoComprobante(creado, { ...ultimo, status: "APROBADO" }, false)).toBeNull();
    expect(plazoComprobante(creado, { ...ultimo, status: "EN_REVISION" }, false)).toBeNull();
    expect(plazoComprobante(creado, null, true)).toBeNull();
  });

  it("sólo se repite una reserva vencida que aún necesita comprobante", () => {
    expect(permiteRepetir("VENCIDA", "PENDIENTE", false)).toBe(true);
    expect(permiteRepetir("VENCIDA", "RECHAZADO", false)).toBe(true);
    expect(permiteRepetir("VENCIDA", "PENDIENTE", true)).toBe(false);
    for (const status of ["RETIRADA", "CANCELADA", "CONFIRMADA", "SOLICITADA"])
      expect(permiteRepetir(status, "PENDIENTE", false)).toBe(false);
    for (const pago of ["EN_REVISION", "APROBADO"]) expect(permiteRepetir("VENCIDA", pago, false)).toBe(false);
  });
  it("recién hecho no vence", () => {
    expect(vencimiento(base).vence).toBe(false);
  });

  it("sin comprobante vence a los 15 minutos", () => {
    const r = vencimiento({ ...base, minutos: MINUTOS_SIN_COMPROBANTE });
    expect(r.vence).toBe(true);
    if (r.vence) expect(r.motivo).toContain("sin comprobante");
  });

  it("un minuto antes del plazo todavía no", () => {
    expect(vencimiento({ ...base, minutos: MINUTOS_SIN_COMPROBANTE - 1 }).vence).toBe(false);
  });

  it("con el comprobante rechazado el reloj corre desde el rechazo, no desde el pedido", () => {
    // El club rechaza a los 14 minutos: al socio le quedaba 1 minuto y el pedido se le vencía mientras
    // subía el segundo comprobante. El plazo se cuenta desde el rechazo.
    expect(
      vencimiento({ ...base, pago: "RECHAZADO", minutos: 14, minutosComprobante: 0 }).vence,
    ).toBe(false);
    expect(
      vencimiento({ ...base, pago: "RECHAZADO", minutos: 60, minutosComprobante: 5 }).vence,
    ).toBe(false);
    expect(
      vencimiento({ ...base, pago: "RECHAZADO", minutos: 60, minutosComprobante: MINUTOS_SIN_COMPROBANTE }).vence,
    ).toBe(true);
  });

  it("un comprobante en revisión no corre el reloj corto: espera al club, no al socio", () => {
    expect(vencimiento({ ...base, pago: "EN_REVISION", minutos: horas(6) }).vence).toBe(false);
  });

  it("pero un comprobante en revisión tampoco congela el stock para siempre: vence a los 7 días", () => {
    // Antes esta rama devolvía «no vence» y el pedido nunca se liberaba: el club seguía sin revisarlo y
    // la reserva retenía gramos sin final.
    expect(vencimiento({ ...base, pago: "EN_REVISION", minutos: dias(DIAS_SIN_RETIRAR) - 1 }).vence).toBe(false);
    const r = vencimiento({ ...base, pago: "EN_REVISION", minutos: dias(DIAS_SIN_RETIRAR) });
    expect(r.vence).toBe(true);
    if (r.vence) expect(r.motivo).toContain("sin retirarse");
  });

  it("aprobado y sin retirar aguanta los días largos, no los 15 minutos", () => {
    expect(vencimiento({ ...base, status: "CONFIRMADA", pago: "APROBADO", minutos: horas(72) }).vence).toBe(false);
    const r = vencimiento({ ...base, status: "CONFIRMADA", pago: "APROBADO", minutos: dias(DIAS_SIN_RETIRAR) });
    expect(r.vence).toBe(true);
    if (r.vence) expect(r.motivo).toContain("sin retirarse");
  });

  it("un pedido cargado en un traslado no vence por calendario", () => {
    expect(vencimiento({ ...base, status: "CONFIRMADA", pago: "APROBADO", minutos: horas(24 * 30), enTraslado: true }).vence).toBe(false);
    expect(vencimiento({ ...base, pago: "PENDIENTE", minutos: horas(24 * 30), enTraslado: true }).vence).toBe(false);
  });

  it("lo ya cerrado no se vuelve a vencer", () => {
    expect(vencimiento({ ...base, status: "RETIRADA", pago: "APROBADO", minutos: horas(500) }).vence).toBe(false);
    expect(vencimiento({ ...base, status: "CANCELADA", minutos: horas(500) }).vence).toBe(false);
    expect(vencimiento({ ...base, status: "VENCIDA", minutos: horas(500) }).vence).toBe(false);
  });
});
