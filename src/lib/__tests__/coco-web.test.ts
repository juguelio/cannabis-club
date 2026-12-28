import { describe, expect, it, vi } from "vitest";
import { memberHome, portalTarget, requestedGrams } from "../coco/portal";
import { openState, sealState } from "../google";
import { adminExamples, adminQuery, draftError, interpret, memberExamples, memberQuery, type Draft } from "../coco/web";

vi.mock("server-only", () => ({}));

describe("Coco en la web", () => {
  it("los enlaces solo conservan un tema del portal y una cantidad explícita en un pedido", () => {
    const url = new URLSearchParams("tema=armar&gramos=40&memberId=otro&confirmed=true&next=https://example.org");
    expect(memberHome(portalTarget(url))).toBe("/portal/coco?tema=armar&gramos=40");
    expect(memberHome(portalTarget({ tema: "pagos", gramos: "40" }))).toBe("/portal/coco?tema=pagos");
    expect(memberHome(portalTarget({ preparar: "1" }))).toBe("/portal/coco?tema=armar");
    for (const tema of ["socios", "legajo", "https://example.org", "armar&confirmed=true", ["armar", "datos"]]) {
      expect(memberHome(portalTarget({ tema }))).toBe("/portal");
    }
    for (const gramos of ["-1", "0", "2.5", "1000", "40&next=/", ["10", "15"]]) {
      expect(portalTarget({ tema: "armar", gramos })).toEqual({ tema: "armar" });
    }
    url.append("tema", "datos");
    expect(portalTarget(url)).toBeUndefined();
  });

  it("distingue la cantidad solicitada de un identificador o de varias cantidades", () => {
    const question = "¿Puedo armar un pedido de 40 gramos a mi nombre?";
    expect(interpret(question, false)).toEqual({ topic: "armar" });
    expect(requestedGrams(question)).toBe("40");
    expect(requestedGrams("Quiero pedir 15g")).toBe("15");
    for (const text of ["pedido 123", "10 g y 20 g", "2,5 gramos", "5-10g", "tel 123456", "0 g", "de -5g"]) {
      expect(requestedGrams(text)).toBeUndefined();
    }
  });

  it("la vuelta de Google conserva el destino del socio en el estado firmado", async () => {
    vi.stubEnv("AUTH_SECRET", "solo-para-esta-prueba-de-retorno");
    try {
      const target = portalTarget({ tema: "armar", gramos: "40" });
      const state = await openState(await sealState("n", "v", target));
      expect(state).toEqual({ nonce: "n", verifier: "v", target });
      expect(memberHome((await openState(await sealState("n", "v")))?.target)).toBe("/portal");
    } finally {
      vi.unstubAllEnvs();
    }
  });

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
