import { describe, expect, it } from "vitest";
import { asignarLotes } from "../preparaciones";
import { evaluatePickup } from "../pickup-rules";

const lote = (id: string, libre: number) => ({ id, codigo: id, libre, cantidad: libre, reservado: 0,
  thcPct: null, descripcion: null, fotoVersion: 0, creado: "2026-12-11T00:00:00.000Z" });

const rosin = { id: "rosin", unidad: "gramo" as const, nombre: "Rosin", libre: 2.25, precioArs: 110000,
  lotes: [lote("A", 0.25), lote("B", 2)] };

describe("stock de preparaciones", () => {
  it("completa la cantidad con lotes sucesivos y conserva el aporte por gramo", () => {
    expect(asignarLotes([rosin], [{ productoId: rosin.id, cantidad: 0.75 }])).toMatchObject([
      { loteId: "A", cantidad: 0.25, aporte: 110000 }, { loteId: "B", cantidad: 0.5, aporte: 110000 },
    ]);
  });
  it("permite retirar sólo preparaciones con el cupo de flores agotado", () => {
    const pedido = { grams: 0, memberActive: true, reprocannOk: true, monthLimitG: 10, monthUsedG: 10,
      pendingGrams: 0, perOrderLimitG: 5, dayUsedG: 0, stockG: 0, soloPreparaciones: true };
    expect(evaluatePickup(pedido).ok).toBe(true);
    expect(evaluatePickup({ ...pedido, reprocannOk: false }).ok).toBe(false);
    expect(evaluatePickup({ ...pedido, soloPreparaciones: false }).ok).toBe(false);
  });
});
