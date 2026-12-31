import { describe, expect, it } from "vitest";
import { safeQuestion, webGroups } from "../coco/quality";
import { summarize, type Bucket } from "../coco/quality-report";
import { isOrderPattern, orderExamples, orderPattern, orderReview, privateReview } from "../coco/web-review";

const now = new Date("2026-12-31T14:00:00Z");
function event(fields: Partial<Bucket>, n = 1): Bucket {
  return {
    scope: "SOCIO",
    question: null,
    revision: 0,
    topic: null,
    outcome: "clarify",
    vote: null,
    wanted: null,
    repeated: false,
    _count: { _all: n },
    _max: { createdAt: now },
    ...fields,
  };
}
const review = { scope: "SOCIO", question: orderReview, topic: null, state: "dismissed", revision: 1, updatedAt: now };

describe("Revisión de consultas de la web", () => {
  it.each([
    ["hace un pedido de 20 gramos de 24k", "pedido:hace"],
    ["Hola Coco, hacé un pedido de 10grs de prueba por favor", "pedido:hace"],
    ["aramame 20 g de 24 k", "pedido:aramame"],
    ["Aramame 15g de prueba", "pedido:aramame"],
    ["haceme un pedido de 10 gr de otra", "pedido:haceme"],
    ["Quiero 20g de prueba", "pedido:quiero"],
    ["Reservame 10g", "pedido:cantidad"],
  ])("clasifica localmente sin guardar la frase ni habilitar una regla · %s", (text, pattern) => {
    expect(orderPattern(text, false)).toBe(pattern);
    expect(orderPattern(text, true)).toBe(pattern);
    expect(safeQuestion(text)).toBeNull();
    expect(safeQuestion(pattern)).toBeNull();
    expect(isOrderPattern(pattern)).toBe(true);
  });

  it("respeta las consultas de lectura, las operaciones ya reconocidas y las referencias individuales", () => {
    expect(orderPattern("Necesito ayuda con un pedido", false)).toBe("pedido:ayuda");
    expect(orderPattern("Haceme un pedido", false)).toBe("pedido:nuevo");
    expect(orderPattern("Armame un pedido de 10g de prueba", false)).toBeUndefined();
    expect(orderPattern("armame 10g de prueba", false)).toBeUndefined();
    expect(orderPattern("Quiero pedir 10 gramos", false)).toBeUndefined();
    for (const text of [
      "¿Llegó mi pedido de 20 g?",
      "pedido 12345678123",
      "¿Cuánto puedo pedir?",
      "stock de 24k",
      "cancela un pedido de 20 g",
      "aramame 10g para Juan",
      "20 g",
      "legajo 01234567",
      "hace 2 dias hice un pedido",
      "hace un pedido de 20 g de prueba 12345678",
      "datos@club.ar",
      "pedido:aramame",
    ]) {
      expect(orderPattern(text, false)).toBeUndefined();
      expect(orderPattern(text, true)).toBeUndefined();
    }
    for (const key of ["constructor", "__proto__", "pedido:privado", null]) expect(isOrderPattern(key)).toBe(false);
  });

  it("un caso por perfil, cuenta una sola vez cada señal y desglosa las elecciones", () => {
    const rows = [
      event({ question: "pedido:hace", wanted: "nuevo", repeated: true, vote: "bad" }, 2),
      event({ question: "pedido:aramame", wanted: "historial" }),
      event({ question: "pedido:hace", scope: "ADMIN" }),
      event({ question: "pedido:desconocido", outcome: "miss" }),
      event({ topic: "stock", outcome: "answer", vote: "bad" }, 3),
      event({ outcome: "answer", vote: "good" }, 7),
    ];
    const report = summarize(rows, [event({ question: "pedido:aramame" }, 4)], [], 30, now);
    expect(report.counts).toMatchObject({ issues: 8, total: 15, miss: 1, repeats: 2, bad: 5 });
    expect(report.groups).toEqual([]);
    expect(report.omitted).toBe(11);
    expect(webGroups(report)).toHaveLength(3);
    expect(report.protectedGroups).toMatchObject([
      {
        scope: "SOCIO",
        question: privateReview,
        total: 4,
        recent: 4,
        variants: [
          { label: "COCO interpretó · Stock disponible", total: 3 },
          { label: "Sin coincidencia", total: 1 },
        ],
      },
      {
        scope: "SOCIO",
        question: orderReview,
        recent: 3,
        previous: 4,
        total: 3,
        proposed: null,
        variants: [
          { label: orderExamples["pedido:hace"], total: 2, selections: { "Pedido nuevo": 2 } },
          { label: orderExamples["pedido:aramame"], total: 1, selections: { Historial: 1 } },
        ],
      },
      { scope: "ADMIN", question: orderReview, recent: 1 },
    ]);
    expect(JSON.stringify(report)).not.toContain("desconocido");
  });

  it("archivar solo retira los eventos ya revisados y se puede reabrir", () => {
    for (const question of [orderReview, privateReview]) {
      const before = event({ question: question === orderReview ? "pedido:aramame" : null, outcome: "miss" }, 3);
      const after = event({ question: before.question, outcome: "miss", revision: 1 });
      const rule = { ...review, question };
      expect(summarize([before], [], [rule], 30, now).protectedGroups[0].recent).toBe(0);
      expect(summarize([before, after], [], [rule], 30, now).protectedGroups[0]).toMatchObject({
        before: 3,
        recent: 1,
        total: 4,
        variants: [{ recent: 1, total: 4 }],
      });
      expect(
        summarize([before, after], [], [{ ...rule, state: "open", revision: 2 }], 30, now).protectedGroups[0].recent,
      ).toBe(4);
    }
  });
});
