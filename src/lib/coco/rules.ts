import { z } from "zod";

// Se comprueba tanto en la web como en la Mac, después de descifrar la solicitud.
export const operatorActions = ["inbox", "qr", "cancelQR", "read", "take", "release", "suggest", "send"];
export type ChatMode = "off" | "draft" | "auto";

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const line = z.string().trim().min(1).max(1000);
export const settings = z.object({
  name: z.string().trim().min(1).max(40).default("Coco"),
  mode: z.enum(["draft", "auto"]).default("draft"),
  style: z.string().trim().max(1200).default("Usá vos y un tono argentino cordial, claro y profesional. Evitá insultos, exceso de confianza y tecnicismos."),
  info: z.string().trim().max(4000).default(""),
  topics: z.array(z.object({ question: line, answer: line, enabled: z.boolean().optional() })).max(20).default([]),
  disabled: z.array(z.string().regex(/^[a-z_]{1,48}$/)).max(40).default([]),
  handoff: z.string().trim().max(600).default("reclamo, queja, urgente, encargado"),
  delay: z.number().int().min(0).max(120).default(8),
  scheduled: z.boolean().default(false),
  days: z.array(z.number().int().min(0).max(6)).max(7).default([1, 2, 3, 4, 5]),
  start: clock.default("09:00"),
  end: clock.default("18:00"),
  temperature: z.number().min(0).max(1).default(0.2),
}).refine(o => new Set(o.topics.map(t => normalize(t.question))).size === o.topics.length, "Hay dos preguntas iguales en el catálogo.")
  .refine(o => !o.scheduled || (o.days.length > 0 && o.start < o.end), "Revisá los días y el horario de atención.")
  .refine(o => o.mode !== "auto" || o.topics.length > 0, "Agregá al menos una respuesta aprobada para el modo automático.");

export type Options = z.infer<typeof settings>;
const argentina = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Argentina/Buenos_Aires", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
export function onDuty(o: Options, now: Date) {
  if (!o.scheduled) return true;
  const parts = Object.fromEntries(argentina.formatToParts(now).map(p => [p.type, p.value]));
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  const hour = parts.hour + ":" + parts.minute;
  return o.days.includes(day) && hour >= o.start && hour < o.end;
}

export function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

// Las reglas mínimas de derivación funcionan aunque el motor esté apagado.
export function handoff(text: string, options: Options, consulta?: string | null) {
  const clean = normalize(text);
  const requestsPerson = /\b(hablar|charlar|comunicar\w*|contactar\w*|pasame|pasar\w*|atender\w*|atienda\w*|quiero|necesito|puedo)\b/.test(clean);
  if (/\b(operador(?:a|es)?|admin(?:istrador(?:a|es)?)?|asesor(?:a|es)?)\b/.test(clean) ||
    ((requestsPerson || clean.split(" ").length <= 2) && /\b(human[oa]s?|personas?|equipo|alguien)\b/.test(clean))) return "Pidió atención humana";
  if (options.handoff.split(",").map(normalize).some(s => s && (" " + clean + " ").includes(" " + s + " "))) return "Derivación configurada";
  if (consulta !== "pedidos" && /\bpedidos?\b/.test(clean)) return "Consulta reservada";
  if (consulta !== "reprocann" && /\b(reprocan+|repro)\b/.test(clean)) return "Consulta reservada";
  if (consulta !== "datos" && /\b(domicilio|direccion|vivo en|mi calle|mi celular|mi telefono)\b/.test(clean)) return "Consulta reservada";
  const resto = consulta === "datos" ? clean.replace(/direccion de envio$/, "direccion") : clean;
  if (/\b(pagar|pagos?|comprobantes?|transferencias?|cbu|cvu|alias|compr\w*|vend\w*|venta|precio\w*|stock|envios?|retiros?|gramos?|flores|variedad(?:es)?|cepas?|geneticas?|cannabis|marihuana|thc|cbd|dosis|receta\w*|salud|medic\w*|tratamient\w*|diagnostic\w*|dni|document\w*|legajos?|credencial\w*|clave\w*)\b/.test(resto) || /\d{6,}/.test(text.replace(/[ .-]/g, ""))) return "Consulta reservada";
  return null;
}
