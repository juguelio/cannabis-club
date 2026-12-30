import { z } from "zod";
import type { CheckoutData } from "@/components/checkout-entrega";
import type { ItemCarrito } from "@/lib/carrito";
import { PASO_G, totalCarrito } from "@/lib/carrito";
import { clubTopics, isClubTopic, questionIndex, questionKey } from "./rules";
import { clubIntent } from "./knowledge";
import { familiarMeaning } from "./language";
import { asksCommunications, type CommunicationPreference } from "./communications";
import { visitFollowUp, type VisitWeek } from "./visits";
import { memberIntent, memberPrompt, memberTopics as portalTopics, varietyKey, questionPair, type PickupPreference } from "./portal";

export const memberTopics = [...portalTopics, ...clubTopics] as const;
export const adminTopics = [
  "club",
  "resumen",
  "socios",
  "pedidos",
  "comprobantes",
  "turnos",
  "vencimientos",
  "stock",
  "altas",
  "lotes",
  ...clubTopics,
] as const;
export const adminQuery = z.union([
  z.strictObject({ topic: z.enum(adminTopics) }),
  z.strictObject({ topic: z.literal("legajo"), number: z.number().int().positive().max(2147483647) }),
  z.strictObject({ topic: z.literal("pedido"), id: z.string().regex(/^[a-zA-Z0-9_-]{10,80}$/) }),
]);
export const memberQuery = z.strictObject({ topic: z.enum(memberTopics), expectedAccount: z.string().min(1).max(100) });
export type InternalQuery = z.infer<typeof adminQuery>;
export type MemberQuery = { topic: (typeof memberTopics)[number] };
export type Draft = {
  pickup?: PickupPreference;
  requestedGrams?: number;
  requestedVariety?: string;
  delivery: CheckoutData;
  options: { id: string; nombre: string; stockG: number }[];
  pending: { id: string; grams: number } | null;
};
export type Answer = {
  communications?: CommunicationPreference;
  week?: VisitWeek;
  title: string;
  text: string;
  rows?: { label: string; value: string; orderId?: string }[];
  links?: { label: string; href: string }[];
  draft?: Draft;
};
export const memberExamples = portalTopics.map((topic) => memberPrompt[topic]);
export const adminExamples = [
  "Resumen del Club",
  "Socios activos",
  "Pedidos abiertos",
  "Comprobantes por revisar",
  "Turnos de hoy",
  "Altas pendientes",
  "Vencimientos",
  "Stock disponible",
  "Lotes",
  "Horarios y contacto",
];

const questions = questionIndex({ topics: [] }).index;

// El navegador reconoce la intención. La API recibe una operación acotada,
// nunca la conversación, una consulta SQL ni un identificador de otro socio.
export function interpret(raw: string, admin: boolean, previous?: string): InternalQuery | MemberQuery | null {
  const q = questionKey(raw)
    .replace(/\bpoedidos?\b/g, "pedido")
    .replace(/\bstok\b/g, "stock");
  if (
    !q ||
    /\b(dni|documentos?|archivos?|diagnostico|historia clinica|clave|contrasena|borrar|cancela\w*|elimina\w*|aproba\w*|confirmame|suspende\w*)\b/.test(
      q,
    )
  )
    return null;
  const direct = questions.get(q);
  if (!admin && (direct === "avisos" || asksCommunications(q))) return { topic: "avisos" };
  const info = isClubTopic(direct) ? direct : clubIntent(q, previous);
  if (info) return { topic: info };
  if (admin) {
    const file = /^.*\blegajo\s+(?:numero |nro |n )?([1-9]\d{0,8})$/.exec(q);
    if (file) return { topic: "legajo", number: Number(file[1]) };
    const order = /\bpedido\b\s*(?:(?:nro\.?|id|n[uú]mero)\s+)?#?\s*([a-z0-9_-]{10,80})[?.!\s]*$/i.exec(raw);
    if (order) return { topic: "pedido", id: order[1] };
    if (/\b(legajo|pedido id)\b/.test(q)) return null;
    if (/\b(resumen|panorama|situacion general|como viene el club)\b/.test(q)) return { topic: "resumen" };
    if (/\b(comprobantes?|transferencias?|pagos?)\b/.test(q)) return { topic: "comprobantes" };
    if (/\b(venc\w*|repro|permisos?)\b/.test(q)) return { topic: "vencimientos" };
    if (/\b(altas?|solicitudes|inscripciones|verificaciones)\b/.test(q)) return { topic: "altas" };
    if (/\b(lotes?|cosechas?)\b/.test(q)) return { topic: "lotes" };
    if (/\b(socios?|socias?|padron|legajos)\b/.test(q)) return { topic: "socios" };
  } else {
    if (/\b(otr[ao]s?|ajena|legajo|socio|socia|admin|administrador|padron)\b/.test(q)) return null;
    const familiar = familiarMeaning(raw);
    if (familiar) return { topic: familiar };
    if (previous === "turnos" && visitFollowUp(raw)) return { topic: "turnos" };
    const topic = memberIntent(q, previous);
    if (topic) return { topic };
  }
  if (
    /\b(pedidos?|reservas?|retiros?)\b/.test(q) ||
    (previous === "pedidos" && /\b(cuantos|confirmados|pendientes|lo mio)\b/.test(q))
  )
    return { topic: "pedidos" };
  if (/\b(turnos?|agenda|citas?)\b/.test(q)) return { topic: "turnos" };
  if (/\b(stock|inventario|variedades|variedad|catalogo|cepas?|que hay hoy|que hay disponible)\b/.test(q))
    return { topic: "stock" };
  if (
    /\b(contacto|correo|horarios?|atienden|abren|laburan|ubicacion|donde estan|como me anoto|como asociarme|como me asocio|instagram|mail)\b/.test(
      q,
    )
  )
    return { topic: "club" };
  return null;
}

export function memberPair(raw: string, previous?: string) {
  const parts = questionPair(raw);
  if (!parts) return;
  const first = interpret(parts[0], false, previous);
  const second = interpret(parts[1], false, first?.topic);
  const readable = (q: InternalQuery | MemberQuery | null): q is MemberQuery =>
    !!q && (isClubTopic(q.topic) || ["stock", "pedidos", "historial", "pagos", "cuenta", "cupo", "permiso"].includes(q.topic));
  if (readable(first) && readable(second) && first.topic !== second.topic)
    return [{ question: parts[0], topic: first.topic }, { question: parts[1], topic: second.topic }];
}

export function suggestedItems(draft: Draft): ItemCarrito[] {
  const { requestedGrams, requestedVariety } = draft;
  if (!requestedGrams || !requestedVariety) return [];
  const candidates = draft.options.filter((v) => varietyKey(v.nombre) === requestedVariety);
  if (candidates.length !== 1) return [];
  const items = [{ strainId: candidates[0].id, gramos: requestedGrams }];
  return draftError(items, draft) ? [] : items;
}

export function draftError(items: ItemCarrito[], draft: Draft) {
  if (!items.length) return "Elegí al menos una variedad.";
  if (items.length > 20 || new Set(items.map((i) => i.strainId)).size !== items.length)
    return "Revisá las variedades elegidas.";
  for (const item of items) {
    const v = draft.options.find((v) => v.id === item.strainId);
    if (!v || !Number.isFinite(item.gramos) || item.gramos <= 0 || item.gramos % PASO_G || item.gramos > v.stockG) {
      return "Cambió el stock o la cantidad. Revisá la selección antes de avanzar.";
    }
  }
  if (totalCarrito(items) > draft.delivery.tope) return "La cantidad supera lo que podés reservar ahora.";
  return null;
}
