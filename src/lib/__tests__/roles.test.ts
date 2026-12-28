import { describe, expect, it } from "vitest";
import { permite, seccionDeRuta, seccionesDe, esStaff, ROLES_EQUIPO, ROLES_AGENDA, puedeEditarAgenda } from "../roles";

describe("permisos por rol", () => {
  it("COCO aparece en administración y operación", () => {
    expect(seccionDeRuta("/coco")).toBe("coco");
    for (const role of ["ADMIN","OPERADOR"]) expect(permite(role, "coco")).toBe(true);
    for (const role of ["DISPENSADOR","SOCIO",null]) expect(permite(role, "coco")).toBe(false);
  });
  it("el dispensador ve el mostrador y nada de gestión", () => {
    expect(permite("DISPENSADOR", "dispensario")).toBe(true);
    // El mostrador ve los pedidos: es lo que tiene que preparar antes de entregar.
    expect(permite("DISPENSADOR", "pedidos")).toBe(true);
    expect(permite("OPERADOR", "pedidos")).toBe(true);
    expect(permite("DISPENSADOR", "socios")).toBe(true);
    expect(permite("DISPENSADOR", "stock")).toBe(true);
    expect(permite("DISPENSADOR", "configuracion")).toBe(false);
    expect(permite("DISPENSADOR", "cierre-mensual")).toBe(false);
    expect(permite("DISPENSADOR", "informe-semestral")).toBe(false);
    expect(permite("DISPENSADOR", "reportes")).toBe(false);
    expect(permite("DISPENSADOR", "traslados")).toBe(false);
  });

  it("el operador agrega libros y stock, pero no la configuración", () => {
    expect(permite("OPERADOR", "traslados")).toBe(true);
    expect(permite("OPERADOR", "reportes")).toBe(true);
    expect(permite("OPERADOR", "configuracion")).toBe(false);
    expect(permite("OPERADOR", "cierre-mensual")).toBe(false);
  });

  it("sólo administración abre configuración, cierre mensual e informe", () => {
    expect(permite("ADMIN", "configuracion")).toBe(true);
    expect(permite("ADMIN", "cierre-mensual")).toBe(true);
    expect(permite("ADMIN", "informe-semestral")).toBe(true);
  });

  it("inspección es exclusiva de administración, como indica la matriz documentada", () => {
    expect(permite("ADMIN", "inspeccion")).toBe(true);
    expect(permite("OPERADOR", "inspeccion")).toBe(false);
    expect(permite("DISPENSADOR", "inspeccion")).toBe(false);
    expect(seccionesDe("OPERADOR")).not.toContain("inspeccion");
  });

  it("un socio no entra a ninguna sección de la consola", () => {
    expect(esStaff("SOCIO")).toBe(false);
    expect(seccionesDe("SOCIO")).toEqual([]);
    expect(permite("SOCIO", "panel")).toBe(false);
  });

  it("sin sesión no hay permisos", () => {
    expect(permite(null, "panel")).toBe(false);
    expect(seccionesDe(undefined)).toEqual([]);
  });

  it("traduce la ruta a su sección", () => {
    expect(seccionDeRuta("/")).toBe("panel");
    expect(seccionDeRuta("/stock/abc-123")).toBe("stock");
    expect(seccionDeRuta("/configuracion?seccion=equipo")).toBe("configuracion");
    expect(seccionDeRuta("/portal")).toBeNull();
    expect(seccionDeRuta("/lote/RC-001")).toBeNull();
  });

  it("el menú del dispensador no incluye gestión", () => {
    const s = seccionesDe("DISPENSADOR");
    expect(s).toContain("dispensario");
    expect(s).not.toContain("configuracion");
    expect(s).not.toContain("cierre");
  });
});

describe("agenda editable", () => {
  it("franjas y días cerrados los editan administración y operación; el mostrador no", () => {
    // La cuenta del club es OPERADOR: con la API sólo para ADMIN, «Cerrar el día» le daba 403.
    expect(ROLES_AGENDA).toEqual(["ADMIN", "OPERADOR"]);
    expect(puedeEditarAgenda("ADMIN")).toBe(true);
    expect(puedeEditarAgenda("OPERADOR")).toBe(true);
    expect(puedeEditarAgenda("DISPENSADOR")).toBe(false);
    expect(puedeEditarAgenda("SOCIO")).toBe(false);
    expect(puedeEditarAgenda(null)).toBe(false);
  });
});

describe("roles del equipo", () => {
  it("todo rol de staff se lista en Equipo (y el socio no)", () => {
    const staff = (["ADMIN", "OPERADOR", "DISPENSADOR", "SOCIO"] as const).filter((r) => ROLES_EQUIPO.includes(r));
    // Si mañana se agrega un rol de staff y no se suma a ROLES_EQUIPO, una cuenta creada no se ve en Equipo.
    expect(staff).toEqual(["ADMIN", "OPERADOR", "DISPENSADOR"]);
    expect(ROLES_EQUIPO).not.toContain("SOCIO");
  });
});
