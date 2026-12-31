import { clubTopics, normalize, type ClubTopic } from "./rules";
import { clubIntent, knowledge } from "./knowledge";
import { expressionKey } from "./language";
import { orderReview, privateReview } from "./web-review";
import { adminTopics, memberTopics, type Answer, type InternalQuery, type MemberQuery } from "./web";

export type Scope = "ADMIN" | "SOCIO";
type Topic = (InternalQuery | MemberQuery)["topic"];
export type Destination = Exclude<Topic, "legajo" | "pedido" | "armar">;
export const names: Record<Topic, string> = {
  ...Object.fromEntries(clubTopics.map((id) => [id, knowledge[id].title])) as Record<ClubTopic, string>,
  stock: "Stock disponible",
  club: "Horarios y contacto",
  pedidos: "Pedidos",
  historial: "Historial de pedidos",
  turnos: "Turnos",
  resumen: "Resumen del Club",
  socios: "Socios",
  comprobantes: "Comprobantes por revisar",
  vencimientos: "Vencimientos",
  altas: "Altas pendientes",
  lotes: "Lotes",
  legajo: "Legajo",
  pedido: "Pedido individual",
  armar: "Preparar pedido",
  permiso: "Mi REPROCANN",
  cupo: "Mi cupo",
  cuenta: "Mi saldo",
  pagos: "Mis comprobantes",
  envios: "Cobertura de envíos",
  datos: "Mis datos",
  avisos: "Mis comunicaciones",
};
export function destinations(scope: Scope): readonly Destination[] {
  return scope === "ADMIN" ? adminTopics : memberTopics.filter((t) => t !== "armar");
}
export function allowed(scope: Scope, value: unknown): value is Destination {
  return destinations(scope).some((t) => t === value);
}
export function title(topic: string | null) {
  return topic && Object.hasOwn(names, topic) ? names[topic as Topic] : "Sin coincidencia";
}
export type QualityAnswer = {
  answer: Answer;
  topic?: Topic;
  ticket?: string;
  unknown?: boolean;
  suggestion?: Destination;
  clarify?: boolean;
  orderHelp?: boolean;
  interpreted?: boolean;
};
export type Evaluation = { vote: "good" | "bad"; wanted?: Destination };
export type Decision = "approved" | "dismissed" | "open";
export type Counts = {
  total: number;
  miss: number;
  bad: number;
  good: number;
  repeats: number;
  errors: number;
  issues: number;
};
export type Group = Counts & {
  scope: Scope;
  question: string;
  previous: number;
  recent: number;
  last: string;
  revision: number;
  state: Decision;
  active: Destination | null;
  original: string | null;
  proposed: Destination | null;
  support: number;
  before: number;
  variants?: { label: string; total: number; recent: number; selections: Record<string, number> }[];
};
export type Summary = {
  counts: Counts;
  previous: Counts;
  groups: Group[];
  protectedGroups: Group[];
  omitted: number;
  days: number;
  from: string;
};

export const groupTitle = (g: Group) =>
  g.question === orderReview ? "Pedidos · Aclarar la intención"
    : g.question === privateReview ? "Consultas sin texto" : g.question;
export const byPriority = (a: Group, b: Group) =>
  b.recent - a.recent || b.total - a.total || b.last.localeCompare(a.last);
export function webGroups(report: Summary) {
  return [...report.groups, ...(report.protectedGroups ?? [])].sort(byPriority);
}

// Vocabulario cerrado. Si falta una sola palabra, se cuenta el evento sin conservar la frase.
// La misma función se ejecuta antes de salir del navegador y al validar en el servidor.
const safeWords = new Set(
  `
  a abajo agenda acercarme caer ir pasar sede cede manana tarde acercar turno turnito lunes martes miercoles jueves viernes sabado domingo abierto abiertos abren abrira activas actividad activos afecta ahi ahora al
  algo algun alguna algunas algunos altas antes apertura aporte aportes asi atencion atender
  atendiendo atiende atienden avisos ayer bajas buscar busco busqueda cada cambiar cambio cambios
  casa catalogo cepa cepas cerca cerrado cita citas cierran cierre club cobertura como comprobante comprobantes
  comunicacion comunicar confirmado confirmados consulta consultar consultas contacto cosecha cosechas costo costos cual
  cuales cuando cuanta cuantas cuanto cuantos cuota cuotas cupo cupon cupos dame dan
  dar data datos de deberia debo decime decir decirme del demora demoran dentro
  deposito descontado despues deuda dia dias direccion dispo disponibilidad disponible disponibles domicilio donde el
  elegir en encargar entrega entregan entregas envian envio envios equipo es ese eso
  esta estado estados estan estas este estimado existe falta faltan fecha fechas figura
  figuran flores forma formas general gente gramos grupo habilitada habilitadas habilitado habilitados hacen
  hacer hay hecho hice hicieron hora horario horarios horas hoy info informacion ingreso
  inscripcion inscriptos inventario ir la las le les libre libres limite listo listos
  llega llegan llego lo los lote lotes lugar manejan manejar mas me membresia
  menu mes mi mis mismo momento mostrame mostrar mostras movimiento movimientos mucha muchas
  mucho necesito novedades nueva nuevas nuevo nuevos o ofrecen onda opcion opciones orden
  ordenes padron pagar pago pagos para pedido pedidos pedir pendiente pendientes permiso permisos
  pido pinta podemos podes podre por precios preparan producto productos pronto puede pueden
  puedo que queda quedan quedo quienes quiero quisiera reciben recibido recibir repro reprocan
  reprocann reserva reservar reservas respuesta respuestas resumen retirar retiro retiros revisando revisar revisaron
  revision sabe saber sabes saldo saldos sale salio se semana si sigue siguen
  sin sobre socios son stock te telefono tenemos tener tenes tengo tiene tienen
  todavia todo todos total traer tramite tramites transferencia transferencias turno turnos ultima ultimos
  un una unas unos vale valor variedad variedades viene vienen vemos ven vence vencen vencimiento
  vencimientos veo ver vigente vigentes y ya zona zonas
`
    .trim()
    .split(/\s+/),
);
export function safeQuestion(text: string): string | null {
  if (!text || text.length > 180 || /[^a-zA-ZáéíóúüñÁÉÍÓÚÜÑ¿?¡!.,\s]/u.test(text) || /[a-z]\.[a-z]/i.test(text))
    return null;
  const q = normalize(text)
    .replace(/\b(?:q|ke)\b/g, "que")
    .replace(/^(?:(?:che|coco|hola|buenas|buen dia|disculpa|porfa|por favor|y) )+/, "")
    .replace(/(?: (?:porfa|por favor|gracias|coco))+$/, "")
    .replace(/\b(?:par|pa|pra|praa|p) (?=pedir\b|hoy\b)/g, "para ")
    .replace(/\b(?:stok|stoc)\b/g, "stock")
    .replace(/\breprocan+\b/g, "repro");
  const words = q.split(" ");
  if (q.length >= 4 && q.length <= 90 && words.length <= 13 && words.every((w) => safeWords.has(w))) return q;
  return expressionKey(text) ?? null;
}

export function suggest(question: string, scope: Scope): Destination | null {
  const info = clubIntent(question);
  if (info) return info;
  if (scope === "SOCIO" && /\b(historial de pedidos|pedidos anteriores|ultimo pedido)\b/.test(question)) return "historial";
  const hints: [RegExp, Destination][] = [
    [
      /\b(stock|hay para|variedad\w*|cep[a-z]+|dispo|disponib\w+|menu|opciones|ofrecen|pinta|flores|inventario|manejan|catalogo|queda hoy)\b/,
      "stock",
    ],
    [/\b(turnos?|turnito|citas?|agenda|sede|cede)\b/, "turnos"],
    [/\b(pedidos?|retiros?|reservas?|orden\w*)\b/, "pedidos"],
    [/\b(transferencias?|pagos?|comprobantes?|deposito)\b/, scope === "ADMIN" ? "comprobantes" : "pagos"],
    [/\b(permiso|repro|venc\w+)\b/, scope === "ADMIN" ? "vencimientos" : "permiso"],
    [/\b(envios?|entregas?|cobertura|zonas?)\b/, "envios"],
    [/\b(saldo|debo|deuda|cuota\w*|aportes?)\b/, "cuenta"],
    [/\b(cupo|limite|gramos)\b/, "cupo"],
    [/\b(datos|domicilio|direccion|telefono)\b/, "datos"],
    [/\b(abren|cerrado|abierto|horarios?|atiend\w*|contacto|cierran|apertura|cierre)\b/, "club"],
    [/\b(altas|inscripcion|inscriptos)\b/, "altas"],
    [/\b(padron|socios)\b/, "socios"],
    [/\b(lotes?|cosecha\w*)\b/, "lotes"],
  ];
  const found = hints.filter(([rx, t]) => rx.test(question) && allowed(scope, t));
  return found.length === 1 ? found[0][1] : null;
}
