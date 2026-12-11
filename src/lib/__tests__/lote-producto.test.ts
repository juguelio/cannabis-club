import { describe, expect, it } from "vitest";
import { DESCRIPCION_MAX, cantidadTexto, normalizarDescripcion, validarCambioLote } from "../lote-producto";

describe("ficha de un lote de preparaciones", () => {
  it("acepta lo que el club corrige a mano: código, THC y descripción", () => {
    expect(validarCambioLote({ codigo: "L-122026-10" })).toBeNull();
    expect(validarCambioLote({ thcPct: 21 })).toBeNull();
    expect(validarCambioLote({ thcPct: null })).toBeNull();
    expect(validarCambioLote({ descripcion: "Live rosin prensado en frío, 90u." })).toBeNull();
  });

  it("no deja el código vacío: es la identificación del lote", () => {
    expect(validarCambioLote({ codigo: "   " })).toMatch(/no puede quedar vacío/);
  });

  it("el THC fuera de rango se rechaza con el rango, no con un error genérico", () => {
    expect(validarCambioLote({ thcPct: -1 })).toMatch(/entre 0 y 100/);
    expect(validarCambioLote({ thcPct: 101 })).toMatch(/entre 0 y 100/);
    expect(validarCambioLote({ thcPct: Number.NaN })).toMatch(/entre 0 y 100/);
  });

  it("la descripción tiene tope y se avisa cuál", () => {
    expect(validarCambioLote({ descripcion: "x".repeat(DESCRIPCION_MAX) })).toBeNull();
    expect(validarCambioLote({ descripcion: "x".repeat(DESCRIPCION_MAX + 1) })).toContain(String(DESCRIPCION_MAX));
  });

  it("un pedido vacío no escribe nada", () => {
    expect(validarCambioLote({})).toMatch(/nada para cambiar/);
  });

  it("la descripción en blanco es «sin descripción», no un texto vacío", () => {
    expect(normalizarDescripcion("  ")).toBeNull();
    expect(normalizarDescripcion("  Rosin  ") ).toBe("Rosin");
    expect(normalizarDescripcion(undefined)).toBeUndefined();
  });

  it("la cantidad se muestra con su unidad", () => {
    expect(cantidadTexto(10, "gramo")).toBe("10 g");
    expect(cantidadTexto(10, "unidad")).toBe("10 un.");
    expect(cantidadTexto(2.5, "gramo")).toBe("2,5 g");
  });
});
