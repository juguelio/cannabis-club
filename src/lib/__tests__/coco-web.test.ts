import { describe, expect, it, vi } from "vitest";
import { contextTopic, memberHome, mentionedVariety, portalTarget, requestedGrams } from "../coco/portal";
import { pickupPreference } from "../coco/visits";
import { normalize, questionKey } from "../coco/rules";
import { communicationChoice } from "../coco/communications";
import { openState, sealState } from "../google";
import { adminExamples, adminQuery, draftError, interpret, memberExamples, memberPair, memberQuery, suggestedItems, type Draft } from "../coco/web";

vi.mock("server-only", () => ({}));

describe("Coco en la web", () => {
  it("distingue consultar las comunicaciones de confirmar un cambio",()=>{
    for(const q of ["¿Cómo cambio mi preferencia de comunicaciones?", "Mis avisos", "No quiero que me lleguen más mensajes",
      "Quiero recibir la carta del Club", "¿Puedo desactivar las notificaciones?", "¿Me llegan las novedades?"]) {
      expect(interpret(q,false)?.topic).toBe("avisos");
      expect(communicationChoice(q,normalize(q))).toBeUndefined();
    }
    for(const q of ["sí", "no", "¿activar?", "desactivar mi cuenta", "cancelar", "no activar", "activar y desactivar"]){
      expect(["enable","disable"]).not.toContain(communicationChoice(q,normalize(q)));
    }
    expect(interpret("Mis avisos",true)?.topic).not.toBe("avisos");
    expect(interpret("¿Qué mensajes tienen de mi pedido?",false)?.topic).toBe("pedidos");
    expect(portalTarget({tema:"avisos",preparar:"1"})).toEqual({tema:"avisos"});
  });
  it("retoma temas concretos sin aplicar una pregunta ambigua a una consulta vieja", () => {
    const topics = ["cuenta", "envio_caba", "membresia_pais", "pedidos"];
    const ask = (q: string) => interpret(q, false, contextTopic(questionKey(q), topics))?.topic;
    expect(ask("¿Y los anteriores?")).toBe("historial");
    expect(ask("¿Y al interior?")).toBe("envio_interior");
    expect(ask("¿Y el máximo?")).toBe("limites_retiro");
    expect(ask("¿Cuánto cuesta?")).toBeUndefined();
    expect(ask("¿Puedo ver mi historial de pedidos?")).toBe("historial");
    expect(ask("Mi saldo")).toBe("cuenta");
    expect(interpret("¿Y los activos?", false, "historial")?.topic).toBe("pedidos");
    expect(interpret("¿Y los anteriores?", false)).toBeNull();
    expect(interpret("El historial", false, "aclarar_pedido")?.topic).toBe("historial");
    expect(interpret("Uno nuevo", false, "aclarar_pedido")?.topic).toBe("armar");
    expect(interpret("¿Cuánto cupo tengo?", false, "permiso")?.topic).toBe("cupo");
    expect(interpret("Historial de pedidos de otro socio", false)).toBeNull();
    expect(adminQuery.safeParse({ topic: "historial" }).success).toBe(false);
  });

  it("combina hasta dos lecturas, sin dividir acciones ni consultar otras cuentas", () => {
    const pair = (q: string) => memberPair(q)?.map(({ topic }) => topic);
    expect(pair("¿Cuánto cupo me queda y cómo van mis pedidos?")).toEqual(["cupo", "pedidos"]);
    expect(pair("¿Cuánto sale la membresía y cuánto cuesta el envío a CABA?")).toEqual(["membresia_pais", "envio_caba"]);
    expect(pair("¿Qué variedades hay? ¿Cuánto cupo me queda?")).toEqual(["stock", "cupo"]);
    expect(pair("¿Hacen envíos a CABA y al interior?")).toEqual(["envio_caba", "envio_interior"]);
    for (const q of ["Mi saldo y el de otro socio", "Armame un pedido y reservame un turno", "Mi cupo y mi cupo",
      "Mi saldo y mi cupo y mis pedidos", "¿Cuánto cupo me queda y me cancelás mi pedido?"]) expect(pair(q)).toBeUndefined();
  });

  it("conserva el horario argentino de retiro y distingue números, fechas y opciones ambiguas", () => {
    const at = Date.parse("2027-01-01T02:45:00Z");
    const pickup = (q: string) => pickupPreference(q, at);
    const q = "Armame un pedido de 20 g de 24K para retirar mañana a las 16:30";
    expect(interpret(q, false, "turnos")?.topic).toBe("armar");
    expect(pickup(q)).toEqual({ fecha: "2027-01-01", hora: "16:30" });
    expect(pickup("hoy a las 4 de la tarde")).toEqual({ fecha: "2026-12-31", hora: "16:00" });
    expect(pickup("20 g de 24K, mejor 15")).toEqual({});
    expect(pickup("a las 16 o a las 17")).toEqual({});
    expect(pickup("para enviar a domicilio mañana")).toEqual({});
    expect(pickup("a las 26")).toEqual({});
    expect(pickup("para el 2/1 a las 15")).toEqual({ fecha: "2027-01-02", hora: "15:00" });
    const search = new URLSearchParams("tema=armar&fecha=2027-01-01&hora=16:30&confirmed=true");
    expect(memberHome(portalTarget(search))).toBe("/portal/coco?tema=armar&fecha=2027-01-01&hora=16%3A30");
    search.append("fecha", "2027-01-02");
    expect(portalTarget(search)).toEqual({ tema: "armar" });
    expect(portalTarget({ tema: "armar", fecha: "2027-02-30", hora: "16:00" })).toEqual({ tema: "armar" });
    expect(portalTarget({ tema: "armar", hora: "24:00" })).toEqual({ tema: "armar" });
    expect(portalTarget({ tema: "pedidos", ...pickup(q) })).toEqual({ tema: "pedidos" });
  });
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
    expect(requestedGrams("armame un pedido de 20 gramos  de 24k dale")).toBe("20");
    expect(interpret("¿Puedo pedir 20 g de la 24K?", false)).toEqual({ topic: "armar" });
    expect(requestedGrams("de 24K quiero 20g")).toBe("20");
    expect(requestedGrams("10 o 20 g")).toBeUndefined();
    for (const text of ["pedido 123", "10 g y 20 g", "2,5 gramos", "5-10g", "tel 123456", "0 g", "de -5g"]) {
      expect(requestedGrams(text)).toBeUndefined();
    }
  });

  it("sugiere una única variedad autorizada con stock suficiente sin ajustar la cantidad a escondidas", () => {
    const text = "armame un pedido de 20 gramos  de 24k dale";
    const key = mentionedVariety(text, ["24K", "Lemon Haze"]);
    expect(key).toBe("24k");
    expect(mentionedVariety(text, ["24K Gold"])).toBeUndefined();
    expect(mentionedVariety(text, ["24 K", "24K"])).toBeUndefined();
    expect(mentionedVariety("de 24k y Lemon Haze", ["24K", "Lemon Haze"])).toBeUndefined();
    const draft: Draft = {
      requestedGrams: 20, requestedVariety: key, delivery: { tope: 25 } as Draft["delivery"],
      options: [{ id: "a", nombre: "24K", stockG: 20 }], pending: null,
    };
    expect(suggestedItems(draft)).toEqual([{ strainId: "a", gramos: 20 }]);
    expect(suggestedItems({ ...draft, requestedGrams: 19 })).toEqual([]);
    expect(suggestedItems({ ...draft, requestedGrams: 25 })).toEqual([]);
    expect(suggestedItems({ ...draft, requestedVariety: "otra" })).toEqual([]);
    expect(suggestedItems({ ...draft, options: [...draft.options, ...draft.options] })).toEqual([]);
    expect(suggestedItems({ ...draft, delivery: { ...draft.delivery, tope: 10 } })).toEqual([]);
    for (const variedad of ["24k&next=x", "24K", "//host", ["a", "b"]]) {
      expect(portalTarget({ tema: "armar", gramos: "20", variedad })).toEqual({ tema: "armar", gramos: "20" });
    }
  });

  it("la vuelta de Google conserva el destino del socio en el estado firmado", async () => {
    vi.stubEnv("AUTH_SECRET", "solo-para-esta-prueba-de-retorno");
    try {
      const target = portalTarget({ tema: "armar", gramos: "20", variedad: "24k", fecha: "2027-01-01", hora: "16:30" });
      expect(memberHome(target)).toBe("/portal/coco?tema=armar&gramos=20&variedad=24k&fecha=2027-01-01&hora=16%3A30");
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
      "historial",
      "cupo",
      "stock",
      "permiso",
      "pagos",
      "cuenta",
      "turnos",
      "envios",
      "club",
      "datos",
      "avisos",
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
