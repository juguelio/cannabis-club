import { describe, expect, it } from "vitest";
import { interpret } from "../coco/web";
import { visitPreference, visitTime, visitFollowUp, type VisitDay } from "../coco/visits";
const days: VisitDay[] = [
  { date: "2026-12-31", label: "Hoy", state: "closed", slots: [] },
  { date: "2027-01-01", label: "Mañana", state: "open", slots: [600, 620, 840, 980] },
  { date: "2027-01-02", label: "Sábado", state: "open", slots: [620] },
];
describe("Turnos de Coco", () => {
  it.each([
    "Quiero ir a la cede",
    "Che, ¿cuándo puedo ir?",
    "¿Podría pasar mañana?",
    "¿Me puedo acercar al Club?",
    "¿Puedo caer el sábado?",
    "¿Qué día puedo ir a la sede?",
    "¿Me agendás para mañana?",
    "¿Tienen un turnito?",
    "¿Puedo pasar por ahí?",
    "¿Me das un turno para el viernes?",
  ])("interpreta %s", (question) => {
    expect(interpret(question, false)).toEqual({ topic: "turnos" });
  });
  it("mantiene el contexto de fecha y distingue preguntas sobre otros temas", () => {
    expect(interpret("¿y el sábado?", false, "turnos")?.topic).toBe("turnos");
    expect(interpret("¿y el sábado?", false)).toBeNull();
    expect(interpret("¿A qué hora abren?", false)?.topic).toBe("club");
    expect(interpret("quiero armar un pedido", false, "turnos")?.topic).toBe("armar");
    expect(interpret("mis pedidos", false, "turnos")?.topic).toBe("pedidos");
    expect(interpret("¿Puedo pasar mañana?", true)).toBeNull();
    expect(interpret("turnos de otro socio", false)).toBeNull();
    expect(visitFollowUp("¿mañana por la tarde?")).toBe(true);
  });
  it("usa fechas del Club incluso al cambiar de año, sin elegir otra hora por su cuenta", () => {
    expect(visitPreference("¿Hoy?", days).slots).toHaveLength(0);
    expect(visitPreference("por la mañana", days, "2027-01-01").slots).toEqual([600, 620]);
    expect(visitPreference("mañana por la tarde", days).slots).toEqual([840, 980]);
    expect(visitPreference("pasado mañana", days).day.date).toBe("2027-01-02");
    expect(visitPreference("sábado", days).day.date).toBe("2027-01-02");
    expect(visitPreference("el 2/1", days).day.date).toBe("2027-01-02");
    expect(visitPreference("el 3/1", days).unavailable).toContain("7 días");
    expect(visitPreference("mañana a las 15:50", days).unavailable).toContain("No tengo");
    expect(visitTime("mañana 16:20")).toBe(980);
    expect(visitTime("el de las 2 de la tarde")).toBe(840);
  });
});
