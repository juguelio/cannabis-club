import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guarda de la hoja de impresión (issue #59): la app no tenía ni una regla `@media print`, así que
 * la etiqueta del lote, el remito y el informe semestral salían con el menú encima. El archivo
 * puede existir y nadie importarlo —el síntoma es el mismo—, por eso también se mira el layout.
 */
describe("hoja de impresión", () => {
  const raiz = process.cwd();
  const css = readFileSync(join(raiz, "src/app/print.css"), "utf8");
  const layout = readFileSync(join(raiz, "src/app/layout.tsx"), "utf8");

  it("vive dentro de @media print", () => {
    expect(css).toMatch(/@media print\s*\{/);
  });

  it("saca el chrome del staff y las acciones de pantalla", () => {
    for (const selector of [".rail", ".topbar", ".tabbar", ".no-print"]) {
      expect(css).toContain(selector);
    }
  });

  it("está importada en el layout raíz", () => {
    expect(layout).toContain('import "./print.css";');
  });
});
