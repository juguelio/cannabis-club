import { describe, expect, it } from "vitest";
import { interpret } from "../coco/web";
import { allowed, safeQuestion, suggest } from "../coco/quality";
import { summarize, type Bucket } from "../coco/quality-report";

describe("Consultas de disponibilidad", () => {
  it.each([
    "que hay par pedir hoy?",
    "¿Qué hay para pedir hoy?",
    "Che, q hay pa pedir",
    "coco q hay p pedir hoy",
    "¿Qué puedo pedir hoy?",
    "¿Qué se puede pedir?",
    "qué hay hoy para pedir",
    "que tenés pa hoy",
    "ke hay pra pedir ahora",
  ])("reconoce %s en ambos perfiles", (q) => {
    for (const admin of [true, false]) expect(interpret(q, admin, "pedidos")).toEqual({ topic: "stock" });
  });
  it("distingue el cupo, las reservas existentes, las acciones y una pregunta incompleta", () => {
    expect(interpret("¿Cuánto puedo pedir?", false)?.topic).toBe("cupo");
    expect(interpret("¿Tengo algún pedido activo?", false)?.topic).toBe("pedidos");
    expect(interpret("Quiero armar un pedido", false)?.topic).toBe("armar");
    expect(interpret("¿Qué hay para pagar hoy?", false)?.topic).toBe("pagos");
    expect(interpret("¿Qué hay?", true)).toBeNull();
    expect(interpret("Aprobá el pedido y decime qué hay para pedir hoy", true)).toBeNull();
  });
});
describe("Frases aptas para aprendizaje", () => {
  it("conserva solo expresiones generales del vocabulario cerrado", () => {
    for (const raw of [
      "hola juan",
      "mi celu 12345",
      "pedido abcxyzxyzxyz",
      "dni de una socia",
      "legajo 123",
      "datos@club.ar",
      "mi.cuenta",
      "diagnóstico",
      "mi domicilio es calle falsa",
      "x".repeat(200),
    ]) {
      expect(safeQuestion(raw)).toBeNull();
    }
    for (const raw of ["che, q hay par pedir hoy?", "¿Qué hay para pedir hoy?", "Coco q hay pa pedir hoy, por favor"]) {
      const key = safeQuestion(raw);
      expect(key).toBe("que hay para pedir hoy");
      expect(safeQuestion(key!)).toBe(key);
    }
  });
  it("solo propone consultas de lectura permitidas para el perfil y distingue ambigüedades", () => {
    expect(suggest("que pinta para hoy", "SOCIO")).toBe("stock");
    expect(suggest("pagos", "SOCIO")).toBe("pagos");
    expect(suggest("pagos", "ADMIN")).toBe("comprobantes");
    expect(suggest("stock y pedidos", "SOCIO")).toBeNull();
    expect(suggest("padron", "SOCIO")).toBeNull();
    for (const topic of ["armar", "pedido", "legajo", "eliminar", "constructor", undefined]) {
      expect(allowed("SOCIO", topic)).toBe(false);
      expect(allowed("ADMIN", topic)).toBe(false);
    }
  });
});
const now = new Date("2026-12-28T12:00:00Z");
const phrase = "que pinta para hoy";
const event = (options: Partial<Bucket> = {}, n = 1): Bucket => ({
  scope: "SOCIO",
  question: phrase,
  topic: null,
  outcome: "miss",
  repeated: false,
  vote: null,
  wanted: null,
  revision: 0,
  _count: { _all: n },
  _max: { createdAt: now },
  ...options,
});
const rule = { scope: "SOCIO", question: phrase, topic: "stock", state: "approved", revision: 1, updatedAt: now };
describe("Prioridades del Centro de aprendizaje", () => {
  it("compara períodos y mantiene los perfiles separados sin triplicar las señales de un mismo turno", () => {
    const result = summarize(
      [
        event({ scope: "ADMIN" }),
        event({ repeated: true, vote: "bad", wanted: "pedidos" }, 3),
        event({ question: null, outcome: "error" }),
        event({ question: "calle 123", outcome: "answer", vote: "good" }),
      ],
      [event({}, 4)],
      [],
      7,
      now,
    );
    expect(result.counts).toEqual({ total: 6, errors: 1, miss: 4, bad: 3, good: 1, repeats: 3, issues: 5 });
    expect(result.previous.total).toBe(4);
    expect(result.omitted).toBe(2);
    expect(result.groups).toHaveLength(2);
    expect(result.groups[0]).toMatchObject({
      scope: "SOCIO",
      recent: 3,
      total: 3,
      previous: 4,
      proposed: "pedidos",
      support: 3,
    });
    expect(result.groups[1]).toMatchObject({ scope: "ADMIN", previous: 0, proposed: "stock", support: 0 });
    expect(JSON.stringify(result)).not.toContain("calle");
  });
  it("una elección empatada requiere revisión manual", () => {
    expect(
      summarize([event({ vote: "bad", wanted: "pedidos" }), event({ vote: "bad", wanted: "stock" })], [], [], 7, now)
        .groups[0].proposed,
    ).toBeNull();
  });
  it("una regla mantiene su historial y vuelve a la cola si surgen problemas nuevos", () => {
    const after = event({ revision: 1, outcome: "answer", topic: "stock", vote: "good" });
    const before = event({ vote: "bad", wanted: "club" }, 4);
    expect(summarize([before, after], [], [rule], 7, now).groups[0]).toMatchObject({
      active: "stock",
      before: 4,
      recent: 0,
      proposed: null,
      total: 5,
    });
    expect(
      summarize([before, after, { ...after, vote: "bad", wanted: "turnos" }], [], [rule], 7, now).groups[0],
    ).toMatchObject({ recent: 1, proposed: "turnos" });
    expect(summarize([], [], [rule], 7, now).groups[0].active).toBe("stock");
    const dismissed = { ...rule, state: "dismissed", topic: null };
    expect(summarize([before], [], [dismissed], 7, now).groups[0].recent).toBe(0);
    expect(summarize([before, event({ revision: 1 })], [], [dismissed], 7, now).groups[0].recent).toBe(1);
  });
});
