import { describe, expect, it } from "vitest";
import { resumenRevision, type PedidoParaRevision } from "../pedidos-revision";

const pedido = (over: Partial<PedidoParaRevision> & { id: string }): PedidoParaRevision => ({
  grams: 10,
  columna: "A_REVISAR",
  comprobante: { id: `proof-${over.id}`, estado: "EN_REVISION" },
  ...over,
});

describe("resumenRevision", () => {
  it("cuenta y suma los comprobantes que esperan revisión", () => {
    const r = resumenRevision([pedido({ id: "a", grams: 40 }), pedido({ id: "b", grams: 10 })]);
    expect(r).toEqual({ comprobantes: 2, gramos: 50, primeroId: "a" });
  });

  it("no cuenta pedidos que no están en A_REVISAR ni comprobantes ya decididos", () => {
    const r = resumenRevision([
      pedido({ id: "a", grams: 40, columna: "A_PREPARAR", comprobante: { id: "p1", estado: "APROBADO" } }),
      pedido({ id: "b", grams: 20, columna: "FALTA_PAGO", comprobante: null }),
      pedido({ id: "c", grams: 5 }),
    ]);
    expect(r).toEqual({ comprobantes: 1, gramos: 5, primeroId: "c" });
  });

  it("un pago común con varios paquetes es un solo comprobante y suma los gramos de todos", () => {
    const r = resumenRevision([
      pedido({ id: "p1", grams: 40, comprobante: { id: "mismo", estado: "EN_REVISION" } }),
      pedido({ id: "p2", grams: 40, comprobante: { id: "mismo", estado: "EN_REVISION" } }),
      pedido({ id: "p3", grams: 40, comprobante: { id: "mismo", estado: "EN_REVISION" } }),
    ]);
    expect(r.comprobantes).toBe(1);
    expect(r.gramos).toBe(120);
    expect(r.primeroId).toBe("p1");
  });

  it("sin nada pendiente devuelve ceros y ningún primero", () => {
    expect(resumenRevision([])).toEqual({ comprobantes: 0, gramos: 0, primeroId: null });
  });

  it("redondea los gramos a dos decimales", () => {
    const r = resumenRevision([pedido({ id: "a", grams: 0.1 }), pedido({ id: "b", grams: 0.2 })]);
    expect(r.gramos).toBe(0.3);
  });
});
