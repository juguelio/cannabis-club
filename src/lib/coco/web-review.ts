import { memberIntent, orderClarification, unclearOrder } from "./portal";
import { questionKey } from "./rules";

// Solo estas claves salen del navegador. Nunca interpolar partes del mensaje en los ejemplos.
export const orderExamples = {
  "pedido:hace": "hace un pedido de [cantidad] gramos de [variedad]",
  "pedido:haceme": "haceme un pedido de [cantidad] g de [variedad]",
  "pedido:aramame": "aramame [cantidad] g de [variedad]",
  "pedido:quiero": "quiero [cantidad] g de [variedad]",
  "pedido:nuevo": "Solicitud de un pedido nuevo",
  "pedido:cantidad": "Pedido con cantidad",
  "pedido:ayuda": "Consulta sobre un pedido sin especificar cuál",
} as const;
type OrderPattern = keyof typeof orderExamples;
export const choices = ["nuevo", "pedidos", "historial"] as const;
export type OrderChoice = (typeof choices)[number];
export function choiceLabel(choice: OrderChoice, admin: boolean) {
  return choice === "nuevo"
    ? "Pedido nuevo"
    : choice === "historial"
      ? "Historial"
      : admin
        ? "Pedidos del Club"
        : "Pedidos activos";
}
export function isOrderPattern(q: string | null): q is OrderPattern {
  return !!q && Object.hasOwn(orderExamples, q);
}

export function orderPattern(raw: string, admin: boolean): OrderPattern | undefined {
  const q = questionKey(raw);
  if (unclearOrder(q)) return "pedido:ayuda";
  if (/^(?:hace|haceme|aramame) (?:un |el )?pedido(?: nuevo)?$/.test(q)) return "pedido:nuevo";
  if (raw.length > 180 || /[@<>/=:]|\d{5}/.test(raw)) return;
  // Exigir la frase completa. Una cantidad suelta, un número de pedido o una
  // consulta de estado no alcanzan. El armado ya reconocido sigue su propio flujo.
  const match =
    /^(hace|haceme|aramame|armame|preparame|quiero|quisiera|necesito|reservame|separame|dame)( un pedido)? (?:de )?[1-9]\d{0,2} ?(?:g|grs?|gramos?)( de [a-z0-9]{1,24}(?: [a-z0-9]{1,24}){0,3})?$/.exec(
      q,
    );
  if (!match || (!admin && memberIntent(q) === "armar")) return;
  if (match[3]) {
    if (match[1] === "hace" && match[2]) return "pedido:hace";
    if (match[1] === "haceme" && match[2]) return "pedido:haceme";
    if (match[1] === "aramame" && !match[2]) return "pedido:aramame";
    if (match[1] === "quiero" && !match[2]) return "pedido:quiero";
  }
  return "pedido:cantidad";
}

export function orderHelp(admin: boolean) {
  return admin
    ? {
        title: "¿Es un pedido nuevo?",
        text: "Los socios preparan sus pedidos desde el portal. Acá podés consultar los pedidos del Club.",
      }
    : { title: "Te ayudo con tu pedido", text: orderClarification };
}

// Las decisiones sobre estos grupos son solo de revisión, nunca reglas de respuesta.
export const orderReview = "revision:pedidos";
export const privateReview = "revision:sin-texto";
export function isReview(q: string) {
  return q === orderReview || q === privateReview;
}
export function reviewKey(q: string | null) {
  return isOrderPattern(q) ? orderReview : (q ?? privateReview);
}
