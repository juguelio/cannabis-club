import { describe, expect, it } from "vitest";
import { MAX_SUBIDA_BYTES, esHeic, esImagen, ladoEscalado, necesitaAchicar } from "../imagen-subida";

describe("fotos que se achican antes de subir", () => {
  it("el tope queda por debajo de los 4,5 MB que corta el deploy", () => {
    expect(MAX_SUBIDA_BYTES).toBe(4 * 1024 * 1024);
    expect(MAX_SUBIDA_BYTES).toBeLessThan(4.5 * 1024 * 1024);
  });

  it("una foto de 5 MB de celular se achica; una de 1 MB se manda tal cual", () => {
    expect(necesitaAchicar(5 * 1024 * 1024, "image/jpeg", "dni.jpg")).toBe(true);
    expect(necesitaAchicar(1 * 1024 * 1024, "image/jpeg", "dni.jpg")).toBe(false);
  });

  it("un PDF grande no pasa por el canvas: se rechaza con su mensaje", () => {
    expect(necesitaAchicar(5 * 1024 * 1024, "application/pdf", "dni.pdf")).toBe(false);
    expect(esImagen("application/pdf", "dni.pdf")).toBe(false);
  });

  it("un HEIC chico igual se convierte, aunque no pese de más", () => {
    expect(necesitaAchicar(500_000, "image/heic", "IMG_0001.HEIC")).toBe(true);
    expect(esHeic("image/heic", "IMG_0001.HEIC")).toBe(true);
    expect(esHeic("", "IMG_0002.heif")).toBe(true);
  });

  it("sin MIME la extensión decide (pasa en algunos Android)", () => {
    expect(esImagen("", "foto.jpg")).toBe(true);
    expect(esImagen("", "escaneo.pdf")).toBe(false);
    expect(esImagen("text/plain", "notas.txt")).toBe(false);
    expect(necesitaAchicar(5 * 1024 * 1024, "", "foto.jpeg")).toBe(true);
  });

  it("escala el lado mayor a 1800 px sin deformar ni agrandar", () => {
    expect(ladoEscalado(4032, 3024)).toEqual({ ancho: 1800, alto: 1350 });
    expect(ladoEscalado(3024, 4032)).toEqual({ ancho: 1350, alto: 1800 });
    expect(ladoEscalado(800, 600)).toEqual({ ancho: 800, alto: 600 });
    expect(ladoEscalado(0, 0)).toEqual({ ancho: 0, alto: 0 });
    expect(ladoEscalado(3000, 1000, 1500)).toEqual({ ancho: 1500, alto: 500 });
  });
});
