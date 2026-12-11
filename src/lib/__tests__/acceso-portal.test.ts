import { describe, expect, it } from "vitest";
import { motivoEmailTomado, puedeAdoptarCuenta } from "../acceso-portal";

describe("email tomado al dar acceso al portal", () => {
  it("adopta la cuenta que quedó a mitad de camino (sin legajo y sin clave)", () => {
    expect(puedeAdoptarCuenta({ memberId: null, passwordHash: null, active: false })).toBe(true);
    expect(puedeAdoptarCuenta({ memberId: null, passwordHash: null, active: true })).toBe(true);
  });

  it("no adopta una cuenta que ya es de otro legajo", () => {
    expect(puedeAdoptarCuenta({ memberId: "otro", passwordHash: null, active: true })).toBe(false);
  });

  it("no adopta una cuenta que ya tiene clave: eso es una cuenta en uso", () => {
    expect(puedeAdoptarCuenta({ memberId: null, passwordHash: "hash", active: true })).toBe(false);
  });

  it("sin cuenta no hay nada que adoptar", () => {
    expect(puedeAdoptarCuenta(null)).toBe(false);
    expect(puedeAdoptarCuenta(undefined)).toBe(false);
  });

  it("el mensaje dice qué hacer y con qué legajo choca", () => {
    const enOtroLegajo = motivoEmailTomado({ memberId: "x", passwordHash: "h", active: true, legajo: 46 });
    expect(enOtroLegajo).toContain("46");
    expect(enOtroLegajo).toMatch(/unificá/i);

    const conClave = motivoEmailTomado({ memberId: null, passwordHash: "h", active: true });
    expect(conClave).toMatch(/renová la clave/i);
  });
});
