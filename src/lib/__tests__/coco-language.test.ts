import { describe, expect, it } from "vitest";
import { clarification, expressionKey, familiarMeaning, interpretation, isMeaning } from "../coco/language";
import { safeQuestion } from "../coco/quality";
import { interpret } from "../coco/web";

describe("Vocabulario compartido de COCO", () => {
  it.each([
    ["¿Me pasás la lista de flores?", "stock"],
    ["Che, ¿qué genéticas tienen hoy?", "stock"],
    ["¿Tenés dispo?", "stock"],
    ["¿Cómo viene mi encargo?", "pedidos"],
    ["¿Ya salió lo que pedí?", "pedidos"],
    ["¿Cómo va mi orden?", "pedidos"],
    ["Mis órdenes anteriores", "historial"],
    ["Quiero ver el último encargo", "historial"],
  ])("consulta el tema correcto para %s", (text, topic) => {
    expect(familiarMeaning(text)).toBe(topic);
    expect(interpret(text, false)?.topic).toBe(topic);
  });

  it("reconoce variaciones sin perder posesivos ni calificativos", () => {
    for (const text of ["La cartelera", "Che, pasame la cartelera de hoy", "¿Qué tienen en cartelera?", "Mostrame la cartelera del club"]) {
      expect(expressionKey(text)).toBe("cartelera");
      expect(expressionKey(safeQuestion(text)!)).toBe("cartelera");
    }
    expect(expressionKey("¿Y cómo viene mi paquetito?")).toBe("mi paquetito");
    expect(expressionKey("Che, ¿qué pasó con mi paquetito?")).toBe("mi paquetito");
    expect(expressionKey("Los paquetes anteriores")).toBe("paquetes anteriores");
    expect(expressionKey("¿Qué hay de rico hoy?")).toBe("que hay de rico");
    expect(expressionKey("¿Qué pinta para hoy?")).toBe("que pinta");
  });

  it.each([
    "Mi encargo para Ana", "Lista de José", "cartelera.ar", "mis pedidos 998", "la cartelera 中文",
    "Lo mío", "mi dirección", "paquete de otro socio", "mi orden y mi saldo", "borrá mi orden",
    "¿Qué dosis me conviene?", "¿Cuánto puedo pedir?", "Quiero armar un pedido", "Mi REPROCANN",
  ])("no genera asociaciones de %s", (text) => {
    expect(expressionKey(text)).toBeUndefined();
    expect(familiarMeaning(text)).toBeUndefined();
  });

  it("solo acepta aclaraciones concretas y confirmaciones con un único sentido", () => {
    expect(clarification("Me refiero al stock")).toBe("stock");
    expect(clarification("No, hablo del pedido", "stock")).toBe("pedidos");
    expect(clarification("Quiero ver mis pedidos anteriores")).toBe("historial");
    expect(clarification("Sí")).toBeUndefined();
    expect(clarification("Sí", "stock")).toBe("stock");
    for (const text of ["no, eso", "no", "sí, gracias por la info", "el pedido de otra persona", "stock o pedidos", "mi saldo"])
      expect(clarification(text, "historial")).toBeUndefined();
  });

  it("no resuelve por mayoría ante significados distintos y respeta la decisión del equipo", () => {
    expect(interpretation({ stock: 1 })).toEqual({ hint: "stock" });
    expect(interpretation({ pedidos: 2 })).toEqual({ direct: "pedidos" });
    expect(interpretation({ stock: 12, historial: 1 })).toEqual({ conflict: true });
    expect(interpretation({ stock: 12, historial: 1 }, "historial")).toEqual({ direct: "historial" });
    expect(interpretation({ stock: 2 }, undefined, true)).toEqual({ blocked: true });
    for (const key of ["__proto__", "constructor", "armar", "saldo", "permiso"]) expect(isMeaning(key)).toBe(false);
  });
});
