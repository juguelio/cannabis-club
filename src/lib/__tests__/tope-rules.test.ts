import { describe, expect, it } from "vitest";
import { explicarTope } from "../tope-rules";

const base = { tope: 0, motivo: "mes" as const, disponibleMes: 0, perOrderLimitG: 40, stock: 0 };

describe("explicarTope", () => {
  it("sin stock libre dice que no hay stock y no presenta el cupo como pedible", () => {
    const t = explicarTope({ ...base, tope: 0, motivo: "stock", disponibleMes: 400, stock: 0 });
    expect(t.bloqueado).toBe(true);
    expect(t.porStock).toBe(true);
    expect(t.corto).toContain("Sin stock");
    expect(t.detalle).toContain("no tiene stock libre");
    expect(t.detalle).toContain("cupo del mes sigue siendo 400 g");
  });

  it("con stock libre 20 y cupo 400 explica que el 20 es stock del club, no el cupo", () => {
    const t = explicarTope({ ...base, tope: 20, motivo: "stock", disponibleMes: 400, stock: 20 });
    expect(t.bloqueado).toBe(false);
    expect(t.porStock).toBe(true);
    expect(t.corto).toBe("hasta 20 g · stock disponible");
    expect(t.detalle).toContain("stock libre del club");
    expect(t.detalle).toContain("no tu cupo del mes");
    expect(t.detalle).toContain("te quedan 400 g");
  });

  it("cuando limita el cupo del mes lo nombra como cupo, no como stock", () => {
    const t = explicarTope({ ...base, tope: 15, motivo: "mes", disponibleMes: 15, stock: 300 });
    expect(t.porStock).toBe(false);
    expect(t.corto).toBe("hasta 15 g · cupo del mes");
    expect(t.detalle).toBe("Te quedan 15 g de cupo este mes.");
  });

  it("cuando limita el tope por pedido dice cuánto es y que puede hacer otro pedido", () => {
    const t = explicarTope({ ...base, tope: 40, motivo: "dia", disponibleMes: 300, stock: 500 });
    expect(t.corto).toBe("hasta 40 g · tope por pedido");
    expect(t.detalle).toContain("40 g");
    expect(t.detalle).toContain("otro pedido");
  });

  it("sin cupo del mes lo dice y no culpa al stock", () => {
    const t = explicarTope({ ...base, tope: 0, motivo: "mes", disponibleMes: 0, stock: 500 });
    expect(t.bloqueado).toBe(true);
    expect(t.porStock).toBe(false);
    expect(t.detalle).toBe("Ya usaste todo tu cupo del mes.");
  });

  it("formatea decimales con coma, como el resto del portal", () => {
    const t = explicarTope({ ...base, tope: 7.5, motivo: "stock", disponibleMes: 400, stock: 7.5 });
    expect(t.corto).toBe("hasta 7,5 g · stock disponible");
  });
});
