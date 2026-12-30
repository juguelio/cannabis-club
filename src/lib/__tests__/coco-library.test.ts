import { describe, expect, it } from "vitest";
import type { CatalogData } from "../coco/admin";
import { example, libraryTopics, setEnabled, setVariants, topicMatches } from "../coco/library";
import { formsFor, maxVariants, questionIndex, questionKey, settings } from "../coco/rules";

const catalog: CatalogData = {
  base: ["pedidos", "disponibilidad", "envio_interior", "armar", "reprocann"].map((id) => ({
    id,
    question: formsFor(id, { topics: [] })[0],
    answer: "Descripción del sistema",
    count: 0,
    at: null,
  })),
  custom: [],
  pending: [],
  system: [],
};

describe("Centro de aprendizaje de COCO", () => {
  it("acepta la respuesta de una Mac que todavía tiene los textos anteriores de avisos", () => {
    const base = ["consultar_avisos", "cambiar_avisos", "avisos"].map(id=>({...catalog.base[0],id}));
    const topics=libraryTopics(settings.parse({}),{...catalog,base},[]);
    expect(topics.map(t=>t.id)).toEqual(["avisos"]);
    expect(topics[0]).toMatchObject({member:true,editable:false,channel:"both"});
    expect(example(topics[0],"wa")).toContain("DEJAR ASÍ");
  });

  it("lista el conocimiento manual, la información del Club y las expresiones confirmadas", () => {
    const options = settings.parse({
      topics: [
        { question: "¿Hay biblioteca?", answer: "Los martes." },
        { title: "Ciclo de cine", question: "¿Qué películas pasan?", answer: "Consultá la agenda.", draft: true },
      ],
      disabled: ["pedidos"],
    });
    const list = libraryTopics(options, catalog, [
      { key: "cartelera", revision: 2, direct: "stock", votes: { stock: 2 } },
      { key: "paquetito", revision: 1, hint: "pedidos", votes: { pedidos: 1 } },
    ]);
    expect(list[0]).toMatchObject({ id: "disponibilidad", editable: false, channel: "both", member: true });
    expect(topicMatches(list[0], "cartelera")).toBe(true);
    expect(list[1]).toMatchObject({ id: "pedidos", status: "paused", learned: [] });
    expect(list[2]).toMatchObject({ name: "¿Hay biblioteca?", channel: "wa", status: "on" });
    expect(list[3].status).toBe("draft");
    expect(topicMatches(list[3], "peliculas")).toBe(true);
    expect(list.find((t) => t.id === "armar")?.channel).toBe("wa");
    expect(list.find((t) => t.id === "envio_interior")?.editable).toBe(true);
  });
  it("permite ampliar las variantes de stock sin permitir colisiones entre temas", () => {
    const options = settings.parse({});
    const [stock, orders] = libraryTopics(options, catalog, []);
    const q = "¿Me pasás la pizarra?";
    setVariants(options, stock, [...stock.forms.slice(1), q]);
    expect(questionIndex(settings.parse(options)).index.get(questionKey(q))).toBe("disponibilidad");
    setVariants(options, orders, ["Coco, me pasas la pizarra"]);
    expect(settings.safeParse(options).success).toBe(false);
    setVariants(
      options,
      orders,
      Array.from({ length: maxVariants + 1 }, (_, i) => "Otra frase " + i),
    );
    expect(settings.safeParse(options).success).toBe(false);
  });
  it("conserva el texto al pausar y solo lo muestra en la vista previa autorizada", () => {
    const options = settings.parse({
      topics: [{ question: "¿Cuándo hay taller?", answer: "El martes.", membersOnly: true }],
    });
    const [stock, , custom] = libraryTopics(options, catalog, []);
    setEnabled(options, custom, false);
    setEnabled(options, stock, false);
    expect(options.disabled).toEqual(["disponibilidad"]);
    expect(options.topics[0]).toMatchObject({ enabled: false, answer: "El martes." });
    setEnabled(options, custom, true);
    setEnabled(options, stock, true);
    expect(options.disabled).toEqual([]);
    expect(options.topics[0].enabled).toBe(true);
    expect(example(custom, "wa", true)).not.toContain("martes");
    expect(example(custom, "web")).toBe("El martes.");
  });
});
