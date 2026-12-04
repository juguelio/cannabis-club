import { describe, expect, it } from "vitest";
import nextConfig from "../../../next.config";

/**
 * Las cabeceras de seguridad son configuración: nada las rompe al compilar, así que sin un test
 * desaparecen en un refactor del `next.config` y nadie se entera hasta que alguien embebe el panel.
 */
describe("cabeceras de seguridad", () => {
  it("se aplican a toda la app", async () => {
    const reglas = await nextConfig.headers?.();
    expect(reglas).toHaveLength(1);
    expect(reglas?.[0].source).toBe("/:path*");
  });

  it("declara las cinco cabeceras con un valor concreto", async () => {
    const reglas = (await nextConfig.headers?.()) ?? [];
    const headers = Object.fromEntries((reglas[0]?.headers ?? []).map((h: { key: string; value: string }) => [h.key, h.value]));
    expect(headers).toMatchObject({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    });
    expect(headers["Permissions-Policy"]).toContain("camera=()");
    expect(headers["Strict-Transport-Security"]).toContain("max-age=");
  });

  it("no usa DENY: la vista previa de las cartas es un iframe del mismo origen", async () => {
    const reglas = (await nextConfig.headers?.()) ?? [];
    const headers = Object.fromEntries((reglas[0]?.headers ?? []).map((h: { key: string; value: string }) => [h.key, h.value]));
    expect(headers["X-Frame-Options"]).not.toBe("DENY");
  });

  it("no anuncia el framework en las respuestas", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});
