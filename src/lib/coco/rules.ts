import { z } from "zod";

// Se comprueba tanto en la web como en la Mac, después de descifrar la solicitud.
export const operatorActions = ["inbox", "media", "qr", "cancelQR", "read", "take", "release", "suggest", "send", "feedback"];
export const publicAnswers = ["iniciar_inscripcion","despues_de_enviar_solicitud","numero_registrado"] as const;
export type ChatMode = "off" | "draft" | "auto";

// Las respuestas informativas del Club se pueden editar por separado de las
// operaciones sobre una cuenta y de la configuración de cobros.
export const clubQuestions = {
  cultivo: ["¿Cómo funciona República Cannabis?", "¿Qué es el cultivo asociativo?", "¿Cómo funciona el club?", "¿Venden cannabis?", "¿Se vende algo?", "¿Qué cubren los aportes?"],
  vinculacion: ["¿Cómo me vinculo con la ONG?", "¿Cómo me asocio?", "¿Qué necesito para ser socio?", "¿Necesito REPROCANN?", "¿Cómo me vinculo al club?", "¿Cómo saco el REPROCANN?"],
  aportes_club: ["¿Cuánto cuesta asociarse?", "¿Cuánto sale ser socio?", "¿Qué costos hay para sumarme?", "¿Cuánto se paga para entrar?", "¿Me pasás los valores?", "¿Qué precios tienen?"],
  consulta_medica: ["¿Cuánto cuesta la consulta médica?", "¿Cuánto sale el REPROCANN?", "¿A quién le pago la consulta?", "¿Es obligatorio el médico del club?", "¿Cuánto dura la consulta médica?"],
  repro_anterior: ["¿Qué pasa si ya tengo REPROCANN?", "Ya tengo repro", "¿Me sirve mi REPROCANN?", "¿Tengo que anular el trámite anterior?", "¿Tengo que hacer un trámite nuevo?"],
  primer_retiro: ["¿Qué necesito para el primer retiro?", "¿Puedo retirar en 24 horas?", "¿Qué es la DDJJ?", "¿Cuándo puedo retirar por primera vez?", "¿Tengo que firmar algo?"],
  membresia_pais: ["¿Cuánto sale la membresía PAÍS?", "¿Qué incluye la cuota?", "¿Qué membresías tienen?", "¿Puedo elegir las variedades?", "¿Cuánto son 10 gramos?", "¿Me pasás las membresías?"],
  limites_retiro: ["¿Cuántas membresías puedo retirar?", "¿Hay límite mensual?", "¿Cuántos gramos puedo retirar por envío?", "¿Cuál es el mínimo de retiro?", "¿Puedo pedir más de 40 g al mes?"],
  extractos: ["¿Qué extractos hay?", "¿Cuánto sale el Live Rosin 90u?", "¿Qué variedades de rosin tienen?", "¿Cuánto cuesta el PEN de 24K?", "¿Qué otros productos tienen?"],
  retiro_sede: ["¿Dónde puedo retirar?", "¿Cuánto cuesta retirar en la sede?", "¿Puedo retirar en San Telmo?", "¿Cómo coordino el retiro?", "¿Dónde queda la sede?"],
  actividades: ["¿Qué actividades hay para socios?", "¿En qué ciudades hay actividades?", "¿Hay actividades en el interior?", "¿Qué beneficios tienen los socios?"],
  envios_club: ["¿Cuánto cuestan los envíos?", "¿Hacen envíos?", "¿Cómo son las entregas?", "¿Envían a todo el país?", "¿Cuánto tarda el envío?", "Valores y tiempos de envío"],
  envio_caba: ["¿Cuánto sale el envío a CABA?", "¿Cuánto demora la entrega en Capital Federal?", "¿Envían a Capital?"],
  envio_gba: ["¿Cuánto tarda el envío al Gran Buenos Aires?", "¿Cuánto cuesta el envío al primer cordón?", "¿Envían al segundo cordón?", "¿Cuánto sale el envío a GBA?"],
  envio_interior: ["¿Cómo son los envíos al interior?", "¿Envían por Andreani?", "¿El envío tiene seguimiento?", "¿Cuánto cuesta el envío al resto de la provincia de Buenos Aires?"],
};
export type ClubTopic = keyof typeof clubQuestions;
export const clubTopics = Object.keys(clubQuestions) as ClubTopic[];
export function isClubTopic(value: unknown): value is ClubTopic {
  return typeof value === "string" && Object.hasOwn(clubQuestions, value);
}

// Una respuesta se identifica por su tema. Las frases son ejemplos de entrada,
// nunca instrucciones para consultar una cuenta o ejecutar una operación.
export const phrases: Record<string,string[]> = {
  ...clubQuestions,
  saludo:["Hola, ¿cómo andás?", "Hola", "¿Cómo va?", "¿Qué onda, Coco?", "¿Todo bien?"],
  cuenta:["¿Qué puedo consultar?", "MI CUENTA", "Menú", "¿Qué podés hacer?", "¿En qué me das una mano?"],
  armar:["Armar un pedido", "Quiero hacer un pedido", "Pedido nuevo", "¿Me pasás el link para pedir?"],
  historial:["Historial de pedidos", "¿Puedo ver mi historial de pedidos?", "Mis pedidos anteriores", "Mi último pedido"],
  cupo:["¿Cuánto cupo me queda?", "Mi cupo", "¿Cuánto puedo pedir?", "¿Cuántos gramos me quedan?", "¿Cuánto cupo tengo?"],
  pagos:["Mis comprobantes", "Mis pagos", "¿Cómo subo el comprobante?", "¿Cómo hago para pagar?"],
  saldo:["Mi saldo", "¿Cuánto debo?", "Mis aportes", "¿Cuánto saldo tengo?", "¿Cuál es mi saldo?"],
  turnos:["Mis turnos", "¿Cuándo es mi próximo turno?", "¿Tengo turnos pendientes?"],
  envios:["Envíos", "Mis envíos", "¿Mi zona tiene cobertura?"],
  contacto:["Horarios y contacto", "Contacto del club", "Horarios del club", "Horarios", "Contacto"],
  pedidos:["¿Cómo van mis pedidos?", "¿Cómo va mi pedido?", "¿Qué onda con mi pedido?", "¿Qué onda mi pedido?", "¿En qué quedó mi pedido?", "¿Tengo algún pedido activo?", "¿Está listo mi pedido?", "¿Sale mi pedido?"],
  disponibilidad:[
    "¿Qué variedad hay hoy?", "¿Qué variedades tiene el Club?", "¿Qué variedades hay?", "¿Qué variedades hay hoy?",
    "¿Y qué variedades hay disponibles?", "¿Qué variedades tienen?", "¿Qué cepas hay?", "¿Cuáles del catálogo tienen stock?",
    "¿Qué hay en el catálogo?", "¿Qué hay disponible hoy?", "¿Qué onda el catálogo?", "¿Qué hay en stock?", "Stock disponible",
  ],
  reprocann:[
    "¿Cuándo vence mi REPROCANN?", "¿Cómo viene mi repro?", "¿Qué onda con mi repro?", "¿Qué onda mi repro?",
    "¿Hasta cuándo me dura el repro?", "¿Cuándo se me vence el repro?", "¿Me queda mucho de repro?",
    "¿Dónde consulto el estado de mi REPROCANN?", "Mi REPROCANN sigue pendiente", "¿Ya me aprobaron el reprocan?",
    "¿Me pasás el link del REPROCANN?",
  ],
  datos:["¿Cómo cambio mi domicilio o mi teléfono?", "Me mudé", "Cambié de casa", "Tengo que cambiar la dirección", "¿Dónde cambio el celu?", "Cambié el celu"],
  avisos:["¿Tengo activados los avisos?", "Mis avisos", "¿Me llegan las novedades?", "¿Me llegan los avisos?",
    "¿Cómo cambio mi preferencia de comunicaciones?", "¿Dónde modifico, activo o desactivo los avisos?",
    "¿Cómo hago para que no me lleguen más avisos?", "¿Cómo consulto mi preferencia de comunicaciones?",
    "¿Cómo veo si recibo avisos?", "¿Dónde me fijo si tengo avisos?", "Mis comunicaciones",
    "Quiero dejar de recibir la carta del Club", "Quiero recibir novedades", "Mis preferencias"],
  orientacion:["¿Cómo empiezo si todavía no soy socio?", "Quiero ser socio", "Quiero ser socia"],
  gracias:["Muchas gracias", "Mil gracias", "Gracias", "Se agradece", "Gracias de una"],
  iniciar_inscripcion:["¿Cómo empiezo la inscripción?", "¿Cuál es el enlace para asociarme?", "¿Cómo me anoto?", "¿Cómo me sumo al club?", "¿Me pasás el link para anotarme?"],
  despues_de_enviar_solicitud:["¿Qué pasa después de completar la solicitud?", "Ya llené el formulario, ¿ahora qué?", "Ya mandé la solicitud, ¿cómo sigue?"],
  numero_registrado:["¿Desde qué número tengo que escribir si ya soy socio?", "¿Desde qué celu les escribo?"],
};

export function questionKey(value: string) {
  const key = normalize(value).replace(/\b(?:q|ke)\b/g,"que").replace(/\b(?:xq|pq)\b/g,"por que")
    .replace(/\bdnd\b/g,"donde").replace(/\bx favor\b/g,"por favor").replace(/\breprocan+\b/g,"repro");
  const plain = key.replace(/^(?:(?:che|coco|hola|buenas|buen dia|disculpa|porfa|por favor) )+/,"")
    .replace(/ (?:porfa|por favor|gracias|coco)$/,"")
    .replace(/^y (?=(?:que|cual(?:es)?|cuando|como|donde) )/,"") || key;
  // Solo preguntas completas. «Y lo mío» necesita contexto y no se debe recortar.
  // Preguntar por la oferta no inicia un pedido. «Cuánto puedo pedir» sigue siendo cupo.
  const availability = plain.replace(/\b(?:par|pa|pra|praa|p)\s+(?=pedir|pedri|pedi\b|pedirr|elegir|encargar|reservar)/g,"para ")
    .replace(/\b(?:pedri|pedi|pedirr)\b/g,"pedir").replace(/\b(?:ay|ahi)\b/g,"hay");
  if (/^(?:hoy )?(?:que (?:hay|tenes|tienen|queda|quedo|les queda|te queda|tenemos)(?: hoy)? (?:para (?:pedir|elegir|encargar|reservar)|disponible(?:s)?|en stock)|que (?:puedo|podemos|se puede) (?:pedir|elegir|encargar|reservar)|que (?:queda|quedo|les queda|tenemos|tienen|tenes) hoy|que hay (?:hoy|ahora)|que (?:hay|queda|tienen|tenes) (?:para|pa) hoy)(?: hoy| ahora| para hoy)?$/.test(availability))
    return "stock disponible";
  // En una nota de voz «variedades hay» también puede llegar como «variedad es ahí».
  // Solo se admite la pregunta completa, sin nombres, datos de cuenta ni otras acciones.
  if (/^(?:hoy )?(?:(?:decime|decirme|contame|me decis|me contas|me podes decir|queria saber|quiero saber) )?que (?:variedad(?:es| es)?|cepas?) hay(?: hoy)?(?: en el club| en la sede)?(?: hoy)?$/.test(availability))
    return "stock disponible";
  return plain
    .replace(/^(?:stock|ver stock|que hay disponible|que hay hoy|catalogo)$/,"stock disponible")
    .replace(/^que variedades tiene el club hoy$/,"que variedades tiene el club")
    .replace(/^que (?:variedades|cepas) (?:hay|quedan|tienen|tenes) (?:disponibles?|en stock)(?: hoy)?$/,"que variedades hay disponibles")
    .replace(/^que variedades (?:tienen|tenes)(?: hoy)?$/,"que variedades tienen");
}

export const maxVariants = 32;
const variants = z.array(z.string().trim().max(130)).max(maxVariants).transform(list=>list.filter(Boolean));
const channel = z.enum(["wa","web","both"]);
export type Channel = z.infer<typeof channel>;
// Solo operaciones de lectura. Nunca se decide el socio ni se arma un pedido
// mediante una variante. Los dos canales conservan sus autorizaciones.
const webTopics: Record<string,string> = {
  disponibilidad:"stock", pedidos:"pedidos", historial:"historial", reprocann:"permiso",
  cupo:"cupo", saldo:"cuenta", pagos:"pagos", turnos:"turnos", envios:"envios",
  contacto:"club", datos:"datos", avisos:"avisos",
};
export function portalTopic(id: string) {
  return isClubTopic(id) ? id : Object.hasOwn(webTopics,id) ? webTopics[id] : undefined;
}
export function channelFor(id: string, options: { channels?: Partial<Record<string,Channel>> }): Channel {
  return portalTopic(id) ? options.channels?.[id] ?? "both" : "wa";
}
type PhraseOptions = {
  topics: {question:string; variants?:string[]}[];
  variants?: Record<string,string[]>;
};

export function formsFor(id:string, options:PhraseOptions) {
  return [phrases[id][0], ...(options.variants?.[id] ?? phrases[id].slice(1))];
}

export function questionIndex(options:PhraseOptions) {
  const index = new Map<string,string|number>();
  const duplicates = new Set<string>();
  const add = (key:string|number, list:string[]) => {
    for (const question of list) {
      const form=questionKey(question);
      if (!form || form==="desvincular" || (index.has(form) && index.get(form)!==key)) duplicates.add(question);
      else index.set(form,key);
    }
  };
  for (const key of Object.keys(phrases)) add(key,formsFor(key,options));
  options.topics.forEach((topic,i)=>add(i,[topic.question,...(topic.variants??[])]));
  return {index,duplicates};
}

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const line = z.string().trim().min(1).max(1000);
export const settings = z.object({
  name: z.string().trim().min(1).max(40).default("Coco"),
  mode: z.enum(["draft", "auto"]).default("draft"),
  style: z.string().trim().max(1200).default("Usá vos y un tono argentino cordial, claro y profesional. Evitá insultos, exceso de confianza y tecnicismos."),
  info: z.string().trim().max(4000).default(""),
  topics: z.array(z.object({
    question: line, answer: line, enabled: z.boolean().optional(), variants: variants.optional(),
    title: z.string().trim().min(1).max(72).optional(), channel: channel.optional(),
    membersOnly: z.boolean().optional(), draft: z.boolean().optional(),
  })).max(20).default([]),
  channels: z.record(z.string().refine(key=>!!portalTopic(key)),channel).optional(),
  dismissed: z.array(z.string().trim().min(1).max(130)).max(150).optional(),
  clubAnswers: z.partialRecord(z.enum(clubTopics),line).optional(),
  variants: z.record(z.string().refine(key=>Object.hasOwn(phrases,key)),variants).optional(),
  answers: z.partialRecord(z.enum(publicAnswers),line).optional(),
  disabled: z.array(z.string().regex(/^[a-z_]{1,48}$/)).max(64).default([]),
  handoff: z.string().trim().max(600).default("reclamo, queja, urgente, encargado"),
  delay: z.number().int().min(0).max(120).default(8),
  scheduled: z.boolean().default(false),
  days: z.array(z.number().int().min(0).max(6)).max(7).default([1, 2, 3, 4, 5]),
  start: clock.default("09:00"),
  end: clock.default("18:00"),
  temperature: z.number().min(0).max(1).default(0.2),
}).superRefine((o,ctx)=>{
  const {duplicates}=questionIndex(o);
  for (const phrase of duplicates) ctx.addIssue({
    code:"custom", message:"Revisá «"+phrase+"». Cada pregunta debe tener una única respuesta y DESVINCULAR está reservado.",
  });
  if (new TextEncoder().encode(JSON.stringify(o)).length>125000) {
    ctx.addIssue({code:"custom",message:"Reducí la extensión del catálogo para poder guardarlo."});
  }
})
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
export function handoff(text: string, options: Options, consulta?: string | null, outbound=false) {
  const clean = normalize(text);
  const requestsPerson = /\b(hablar|charlar|comunicar\w*|contactar\w*|pasame|pasar\w*|atender\w*|atienda\w*|quiero|necesito|puedo)\b/.test(clean);
  if (!outbound && (/\b(operador(?:a|es)?|admin(?:istrador(?:a|es)?)?|asesor(?:a|es)?)\b/.test(clean) ||
    ((requestsPerson || clean.split(" ").length <= 2) && /\b(human[oa]s?|personas?|equipo|alguien)\b/.test(clean)))) return "Pidió atención humana";
  if (!outbound && options.handoff.split(",").map(normalize).some(s => s && (" " + clean + " ").includes(" " + s + " "))) return "Derivación configurada";
  const orderLink = !outbound && (consulta === "armar" || consulta === "historial");
  if (!orderLink && consulta !== "pedidos" && /\bpedidos?\b/.test(clean)) return "Consulta reservada";
  if (consulta !== "reprocann" && /\b(reprocan+|repro)\b/.test(clean)) return "Consulta reservada";
  if (consulta !== "datos" && /\b(domicilio|direccion|vivo en|mi calle|mi celular|mi telefono)\b/.test(clean)) return "Consulta reservada";
  const resto = !outbound && (consulta === "armar" || consulta === "cupo") ? clean.replace(/\bgramos?\b/g, "") :
    !outbound && consulta === "pagos" ? clean.replace(/\b(pagar|pagos?|comprobantes?|transferencias?)\b/g, "") :
    !outbound && consulta === "envios" ? clean.replace(/\benvios?\b/g, "") :
    consulta === "datos" ? clean.replace(/direccion de envio$/, "direccion") :
    !outbound && consulta === "disponibilidad" ? clean.replace(/\b(stock|variedad(?:es)?|cepas?)\b/g, "") : clean;
  if (/\b(pagar|pagos?|comprobantes?|transferencias?|cbu|cvu|alias|compr\w*|vend\w*|venta|precio\w*|stock|envios?|retiros?|gramos?|flores|variedad(?:es)?|cepas?|geneticas?|cannabis|marihuana|thc|cbd|dosis|receta\w*|salud|medic\w*|tratamient\w*|diagnostic\w*|dni|document\w*|legajos?|credencial\w*|clave\w*)\b/.test(resto) || /\d{6,}/.test(text.replace(/[ .-]/g, ""))) return "Consulta reservada";
  return null;
}
