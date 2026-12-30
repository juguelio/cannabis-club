import type { CatalogData, TopicUsage } from "./admin";
import { knowledge } from "./knowledge";
import { communicationPrompt, communicationStatus } from "./communications";
import type { Expression, Meaning } from "./language";
import {
  channelFor,
  formsFor,
  isClubTopic,
  normalize,
  phrases,
  publicAnswers,
  questionKey,
  type Channel,
  type Options,
} from "./rules";

export const channelNames = { both: "WhatsApp y portal", wa: "WhatsApp", web: "Portal web" };
export const audiences = { all: "Público general", member: "Solo socios" };
export const meaningsById: Record<Meaning, string> = { stock: "disponibilidad", pedidos: "pedidos", historial: "historial" };
const titles: Record<string, string> = {
  disponibilidad: "Stock disponible",
  pedidos: "Mis pedidos",
  historial: "Historial de pedidos",
  reprocann: "Mi REPROCANN",
  saldo: "Mi saldo",
  cupo: "Mi cupo",
  pagos: "Comprobantes",
  turnos: "Turnos",
  envios: "Cobertura de envíos",
  contacto: "Horarios y contacto",
  datos: "Mis datos",
  avisos: "Mis comunicaciones",
  cuenta: "Menú del socio",
  saludo: "Saludo",
  gracias: "Agradecimiento",
  armar: "Armar un pedido",
  orientacion: "Orientación inicial",
  iniciar_inscripcion: "Inscripción",
  numero_registrado: "Número registrado",
  despues_de_enviar_solicitud: "Seguimiento de solicitud",
};
const priority = ["disponibilidad", "pedidos", "envios_club", "retiro_sede", "membresia_pais", "reprocann", "historial"];
const protectedTopics = new Set([
  "disponibilidad",
  "pedidos",
  "historial",
  "cupo",
  "saldo",
  "pagos",
  "turnos",
  "datos",
  "avisos",
  "armar",
  "envios",
]);
export type Topic = {
  id: string;
  index?: number;
  name: string;
  answer: string;
  forms: string[];
  channel: Channel;
  status: "on" | "paused" | "draft";
  member: boolean;
  editable: boolean;
  usage?: TopicUsage;
  learned: Expression[];
};

export function libraryTopics(options: Options, catalog: CatalogData, expressions: Expression[]): Topic[] {
  // La web y la Mac se actualizan por separado. Durante el despliegue el
  // catálogo anterior todavía incluye las dos respuestas fijas de avisos.
  const base = catalog.base.filter(t=>Object.hasOwn(phrases,t.id)).map((t): Topic => {
    const id = t.id;
    const forms = formsFor(id, options);
    return {
      id,
      name: isClubTopic(id) ? knowledge[id].title : titles[id] || t.question,
      answer: t.answer,
      forms,
      channel: channelFor(id, options),
      usage: t,
      member: protectedTopics.has(id),
      editable: isClubTopic(id) || publicAnswers.some((key) => key === id),
      status: options.disabled.includes(id) ? "paused" : "on",
      learned: expressions.filter(
        (x) => x.direct && meaningsById[x.direct] === id && !forms.some((q) => questionKey(q) === x.key),
      ),
    };
  });
  const order = (id: string) => (priority.includes(id) ? priority.indexOf(id) : priority.length);
  base.sort((a, b) => order(a.id) - order(b.id) || a.name.localeCompare(b.name, "es"));
  const custom = options.topics.map((t, index): Topic => ({
    id: "custom-" + index,
    index,
    name: t.title || t.question,
    answer: t.answer,
    channel: t.channel || "wa",
    forms: [t.question, ...(t.variants || [])],
    member: !!t.membersOnly,
    editable: true,
    usage: catalog.custom[index],
    status: t.draft ? "draft" : t.enabled === false ? "paused" : "on",
    learned: [],
  }));
  return [...base.slice(0, 2), ...custom, ...base.slice(2)];
}
export function topicMatches(t: Topic, query: string) {
  const q = normalize(query);
  return [t.name, ...t.forms, ...t.learned.map((x) => x.key), t.editable ? t.answer : ""].some((value) =>
    normalize(value).includes(q),
  );
}
export function setVariants(o: Options, topic: Topic, list: string[]) {
  if (topic.index === undefined) o.variants = { ...o.variants, [topic.id]: list };
  else o.topics[topic.index].variants = list;
}
export function setEnabled(o: Options, topic: Topic, on: boolean) {
  if (topic.index === undefined)
    o.disabled = on ? o.disabled.filter((k) => k !== topic.id) : [...new Set([...o.disabled, topic.id])];
  else o.topics[topic.index].enabled = on;
}
export function sourceName(t: Topic) {
  if (t.id === "disponibilidad") return "Inventario del Club";
  if (t.id === "pedidos" || t.id === "historial") return "Pedidos del socio";
  return t.editable ? "Respuesta del Club" : t.member ? "Cuenta del socio" : "Respuesta del sistema";
}
export function example(t: Topic, channel: "wa" | "web", visitor = false) {
  if (visitor && t.member)
    return t.id === "disponibilidad"
      ? "Si ya sos socio, entrá con tu cuenta para ver la disponibilidad de hoy."
      : "Para consultar tus datos por acá, escribime desde el número registrado en el Club o entrá con tu cuenta.";
  if (t.id === "avisos") return channel === "wa" ? communicationPrompt(true).replaceAll("*","") : communicationStatus(true);
  if (t.id === "disponibilidad")
    return channel === "wa"
      ? "Hoy hay dos variedades disponibles, Bruma y Andina. Podés ver el detalle en el portal."
      : "Disponibilidad del Club · 2 variedades con stock libre. Bruma y Andina.";
  if (t.id === "pedidos")
    return channel === "wa" ? "Tenés un pedido activo. Está confirmado." : "Mis pedidos · 1 confirmado y 0 pendientes.";
  if (t.id === "reprocann" && visitor) return t.answer.split("\n").slice(1).join("\n") || t.answer;
  if (t.id === "reprocann") return "Tu permiso está vigente. Podés revisar la fecha de vencimiento en tu ficha.";
  return t.answer;
}
