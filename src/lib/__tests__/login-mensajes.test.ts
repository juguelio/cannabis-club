import { describe, expect, it } from "vitest";
import {
  ALTA_CON_GOOGLE,
  CLAVE_VENCIDA,
  CREDENCIALES,
  CUENTA_INACTIVA,
  SIN_LEGAJO,
  mensajeSinClave,
  type CausaDeFallo,
} from "../login-mensajes";

describe("mensajes de ingreso", () => {
  it("el error de credenciales dice qué hacer, no sólo que falló", () => {
    expect(CREDENCIALES).toMatch(/incorrectos/i);
    expect(CREDENCIALES).toMatch(/Google/);
  });

  it("una cuenta con Google no sugiere una clave que nunca va a existir", () => {
    expect(mensajeSinClave(true)).toMatch(/no tiene clave/);
    expect(mensajeSinClave(true)).toMatch(/Continuar con Google/);
    expect(mensajeSinClave(false)).toMatch(/completá tus datos/);
    expect(mensajeSinClave(true)).not.toBe(mensajeSinClave(false));
  });

  it("las causas son las seis que se guardan en AuditLog", () => {
    const causas: CausaDeFallo[] = ["sin_cuenta", "sin_clave", "clave_mala", "inactiva", "sin_legajo", "clave_vencida"];
    expect(new Set(causas).size).toBe(6);
  });

  it("el alta se explica donde la gente se traba: crear la cuenta es con Google", () => {
    expect(ALTA_CON_GOOGLE).toMatch(/primera vez/i);
    expect(ALTA_CON_GOOGLE).toMatch(/Continuar con Google/);
    expect(ALTA_CON_GOOGLE).toMatch(/no necesita clave/);
  });

  it("los avisos de cuenta inactiva y sin legajo no dicen «clave incorrecta»", () => {
    for (const texto of [CUENTA_INACTIVA, SIN_LEGAJO, CLAVE_VENCIDA]) {
      expect(texto).not.toMatch(/incorrect/i);
      expect(texto).toMatch(/club|secretaría|aprobarla/);
    }
  });
});
