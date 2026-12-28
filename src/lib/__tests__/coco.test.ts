import { describe, expect, it } from "vitest";
import { handoff, onDuty, settings } from "../coco/rules";

describe("COCO en WhatsApp", () => {
  it("usa voseo, borradores de entrada", () => {
    const o = settings.parse({});
    expect(o.style).toContain("vos");
    expect(o.mode).toBe("draft");
    expect(settings.safeParse({ mode: "auto" }).success).toBe(false);
    expect(settings.safeParse({ scheduled: true, days: [] }).success).toBe(false);
    expect(settings.safeParse({ scheduled: true, start: "18:00", end: "08:00" }).success).toBe(false);
  });

  it("usa la hora de Buenos Aires", () => {
    const o = settings.parse({ scheduled: true });
    expect(onDuty(o, new Date("2026-12-28T11:59:59Z"))).toBe(false);
    expect(onDuty(o, new Date("2026-12-28T12:00:00Z"))).toBe(true);
    expect(onDuty(o, new Date("2026-12-28T21:00:00Z"))).toBe(false);
    expect(onDuty(o, new Date("2026-12-27T16:00:00Z"))).toBe(false);
  });

  it("deriva consultas reservadas, atención humana y frases configuradas", () => {
    const o = settings.parse({ handoff: "sugerencia, comisión directiva" });
    expect(handoff("Buen día, ¿a qué hora abren?", o)).toBeNull();
    expect(handoff("Quisiera hablar con una persona.", o)).toBe("Pidió atención humana");
    expect(handoff("Es para la COMISION DIRECTIVA", o)).toBe("Derivación configurada");
    for (const text of ["¿Me confirmás mi pedido?", "Tengo un comprobante", "11 2222 3333", "Datos médicos", "Mi DNI", "¿Qué variedades hay?", "Una cepa"]) {
      expect(handoff(text, o)).toBe("Consulta reservada");
    }
  });

});
