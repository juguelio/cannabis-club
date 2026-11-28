import { describe, expect, it } from "vitest";
import { armarPaquetes, pesosDePaquetes } from "../paquetes";

describe("paquetes por despacho", () => {
  it.each([
    [0, []], [40, [40]], [40.01, [40, 0.01]], [80, [40, 40]], [85, [40, 40, 5]],
  ] as const)("distribuye %s gramos", (total, esperado) => {
    expect(pesosDePaquetes(total)).toEqual(esperado);
  });

  it("conserva las variedades cuando una cruza el límite de la caja", () => {
    expect(armarPaquetes(45, [{ strainId: "a", grams: 32.35 }, { strainId: "b", grams: 12.65 }])).toEqual([
      { grams: 40, items: [{ strainId: "a", grams: 32.35 }, { strainId: "b", grams: 7.65 }] },
      { grams: 5, items: [{ strainId: "b", grams: 5 }] },
    ]);
  });
});
