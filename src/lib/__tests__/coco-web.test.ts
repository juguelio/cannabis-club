import { describe, expect, it } from "vitest";
import { adminExamples, adminQuery, draftError, interpret, memberExamples, memberQuery, type Draft } from "../coco/web";

describe("Coco en la web", () => {
  it("reconoce todos los accesos rápidos según el perfil", () => {
    expect(memberExamples.map((q) => interpret(q, false)?.topic)).toEqual([
      "armar",
      "pedidos",
      "cupo",
      "stock",
      "permiso",
      "pagos",
      "cuenta",
      "turnos",
      "envios",
      "club",
      "datos",
    ]);
    expect(adminExamples.map((q) => interpret(q, true)?.topic)).toEqual([
      "resumen",
      "socios",
      "pedidos",
      "comprobantes",
      "turnos",
      "altas",
      "vencimientos",
      "stock",
      "lotes",
      "club",
    ]);
  });

  it("entiende preguntas comunes y breves repreguntas sin cambiar de cuenta", () => {
    expect(interpret("Che, q variedades tiene el Club hoy?", false)).toEqual({ topic: "stock" });
    expect(interpret("¿Me armás un pedido, porfa?", false)).toEqual({ topic: "armar" });
    expect(interpret("¿Y cuándo vence?", false, "permiso")).toEqual({ topic: "permiso" });
    expect(interpret("¿Cuántos confirmados?", false, "pedidos")).toEqual({ topic: "pedidos" });
    expect(interpret("¿Cuántos confirmados?", false)).toBeNull();
    expect(interpret("Me mudé", false)).toEqual({ topic: "datos" });
    expect(interpret("¿Cuánto debo?", false)).toEqual({ topic: "cuenta" });
    expect(interpret("¿Cuándo se me vence el reprocan?", false)).toEqual({ topic: "permiso" });
  });

  it("admite referencias internas precisas y no interpreta instrucciones administrativas", () => {
    expect(interpret("Legajo N° 27", true)).toEqual({ topic: "legajo", number: 27 });
    expect(interpret("Pedido #aB_0123-456", true)).toEqual({ topic: "pedido", id: "aB_0123-456" });
    expect(interpret("Legajo 27", false)).toBeNull();
    expect(interpret("Ver pedidos de otro socio", false)).toBeNull();
    expect(interpret("Aprobá el legajo 27", true)).toBeNull();
    expect(interpret("Documentos del legajo 27", true)).toBeNull();
    expect(interpret("Cancelá mi pedido", false)).toBeNull();
  });

  it("las operaciones tienen parámetros cerrados y distintos por rol", () => {
    expect(adminQuery.safeParse({ topic: "legajo", number: 10 }).success).toBe(true);
    expect(adminQuery.safeParse({ topic: "pedido", id: "../no-es-un-pedido" }).success).toBe(false);
    expect(adminQuery.safeParse({ topic: "pedidos", where: {} }).success).toBe(false);
    expect(adminQuery.safeParse({ topic: "armar" }).success).toBe(false);
    const session = { expectedAccount: "session" };
    expect(memberQuery.safeParse({ ...session, topic: "pedidos" }).success).toBe(true);
    expect(memberQuery.safeParse({ ...session, topic: "pedidos", memberId: "otra" }).success).toBe(false);
    expect(memberQuery.safeParse({ ...session, topic: "legajo", number: 1 }).success).toBe(false);
    expect(memberQuery.safeParse({ topic: "armar" }).success).toBe(false);
  });

  it("valida el borrador frente al stock actual, el paso en gramos y el cupo total", () => {
    const draft: Draft = {
      options: [
        { id: "a", nombre: "A", stockG: 10 },
        { id: "b", nombre: "B", stockG: 15 },
      ],
      delivery: { tope: 15 } as Draft["delivery"],
      pending: null,
    };
    const item = (strainId: string, gramos: number) => ({ strainId, gramos });
    expect(draftError([item("a", 5), item("b", 10)], draft)).toBeNull();
    expect(draftError([item("a", 10), item("b", 10)], draft)).toContain("supera");
    expect(draftError([item("a", 5), item("a", 5)], draft)).toContain("variedades");
    for (const gramos of [-5, 0, 3, NaN, 15]) expect(draftError([item("a", gramos)], draft)).toContain("stock");
    expect(draftError([item("c", 5)], draft)).toContain("stock");
  });
});
