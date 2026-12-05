import { describe, expect, it } from "vitest";
import { aportePorGramoDe, gramosPorEnvio, preciosDeClub, PRECIOS_POR_DEFECTO, validarPrecios } from "../precios";

const republica = {
  membresiaGramos: 10,
  aporteMembresiaArs: 130_000,
  maxMembresiasPorEnvio: 4,
  envios: [
    { zona: "CABA", precioArs: 10_000, demora: "menos de 48 h" },
    { zona: "Interior", precioArs: 25_000, demora: "3 días hábiles", transportista: "Andreani" },
  ],
  productos: [{ nombre: "Live Rosin 90u", precioArs: 110_000, detalle: "1 g", activo: true }],
};

describe("precios del club", () => {
  it("un club sin configurar arranca con 10 g y 4 por envío", () => {
    const p = preciosDeClub({});
    expect(p.membresiaGramos).toBe(PRECIOS_POR_DEFECTO.membresiaGramos);
    expect(p.maxMembresiasPorEnvio).toBe(4);
    expect(aportePorGramoDe(p)).toBeNull();
  });

  it("el aporte por gramo sale de dividir el aporte por membresía", () => {
    expect(aportePorGramoDe(preciosDeClub({ precios: republica }))).toBe(13_000);
  });

  it("los gramos por envío son membresía por máximo", () => {
    expect(gramosPorEnvio(preciosDeClub({ precios: republica }))).toBe(40);
  });

  it("un club viejo sólo con aporte por gramo sigue calculando", () => {
    expect(preciosDeClub({ aportePorGramo: 13_000 }).aporteMembresiaArs).toBe(130_000);
  });

  it("valida lo que manda la pantalla y devuelve el aporte por gramo", () => {
    const r = validarPrecios(republica);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.aportePorGramo).toBe(13_000);
  });

  it("rechaza una membresía de 0 gramos", () => {
    const r = validarPrecios({ ...republica, membresiaGramos: 0 });
    expect(r.ok).toBe(false);
  });

  it("lee los productos anteriores aunque no tengan unidad estructurada", () => {
    const productos = [
      { nombre: "Pen", detalle: "1 unidad" },
      { nombre: "Rosin", detalle: "L.A. Kush, Pineapple, Chemdawg" },
    ];
    const p = preciosDeClub({ precios: { productos } });
    expect(p.productos.map(x => x.unidad)).toEqual(["unidad", undefined]);
  });

  it("conserva la unidad elegida al guardar y volver a leer", () => {
    const productos = [
      { nombre: "Pen", unidad: "unidad", precioArs: 120000 },
      { nombre: "Rosin", unidad: "gramo", detalle: "1 unidad", precioArs: 110000 },
    ];
    const r = validarPrecios({ ...republica, productos });
    expect(r.ok).toBe(true);
    if (r.ok) expect(preciosDeClub({ precios: r.precios }).productos).toMatchObject(productos);
  });

  it("rechaza una unidad de medida desconocida", () => {
    expect(validarPrecios({ ...republica, productos: [{ nombre: "Pen", unidad: "litro" }] }).ok).toBe(false);
  });

  it("rechaza más de 10 membresías por envío", () => {
    const r = validarPrecios({ ...republica, maxMembresiasPorEnvio: 12 });
    expect(r.ok).toBe(false);
  });

  it("acepta precios con coma decimal", () => {
    const p = preciosDeClub({ precios: { ...republica, aporteMembresiaArs: "130000,50" } });
    expect(p.aporteMembresiaArs).toBe(130000.5);
  });
});

describe("zonas con costo a confirmar", () => {
  // El club cobra el delivery del AMBA según la distancia: la zona se guarda sin precio fijo y con la
  // marca, para que el portal diga «costo a confirmar» en vez de inventar un número.
  const base = {
    membresiaGramos: 10, aporteMembresiaArs: 10000, maxMembresiasPorEnvio: 3,
    envios: [
      { zona: "CABA y Gran Buenos Aires", precioArs: 0, demora: "Según distancia", transportista: "Delivery", aConfirmar: true },
      { zona: "Interior del país", precioArs: 30000, demora: "5 días hábiles", transportista: "Andreani" },
    ],
  };

  it("conserva la marca al leer lo guardado", () => {
    const p = preciosDeClub({ precios: base });
    expect(p.envios[0]).toMatchObject({ zona: "CABA y Gran Buenos Aires", aConfirmar: true });
    expect(p.envios[1].aConfirmar).toBeUndefined();
  });

  it("no se inventa la marca si no está en el JSON viejo", () => {
    const p = preciosDeClub({ precios: { ...base, envios: [{ zona: "CABA", precioArs: 20000, demora: "48 h" }] } });
    expect(p.envios[0].aConfirmar).toBeUndefined();
  });

  it("valida igual que antes: el costo no puede ser negativo", () => {
    const r = validarPrecios({ ...base, envios: [{ zona: "CABA", precioArs: -1, demora: "48 h" }] });
    expect(r.ok).toBe(false);
  });
});
