import { isClubTopic, normalize, questionIndex, questionKey } from "../src/lib/coco/rules.ts";
import { clubIntent } from "../src/lib/coco/knowledge.ts";
import { familiarMeaning } from "../src/lib/coco/language.ts";
import { asksCommunications } from "../src/lib/coco/communications.ts";
import { asksOrderHistory, memberHome, memberIntent, orderAction, orderChoice, orderFollowUp, questionPair, requestedGrams, unclearOrder } from "../src/lib/coco/portal.ts";

const origin = "https://republicacannabis.com.ar";
export const portalLink = (tema, gramos, variedad, pickup) => origin + memberHome({tema, gramos, variedad, ...pickup});
export const linkReplies = {
  armar:["armar","Armá tu pedido en el portal. Elegí las variedades y revisá la entrega antes de confirmar."],
  historial:["historial","Acá podés ver tus pedidos más recientes, incluidos los finalizados. Entrá con tu cuenta."],
  cupo:["cupo","Consultá cuánto cupo te queda en tu portal."],
  pagos:["pagos","Revisá tus pagos y comprobantes en el portal."],
  saldo:["cuenta","Consultá tu saldo y tus aportes en el portal."],
  turnos:["turnos","Revisá tus próximos turnos en el portal."],
  envios:["envios","Consultá las opciones de entrega y cobertura en el portal."],
  contacto:["club","Acá tenés los horarios y los datos de contacto del Club."],
};

export function linkReply(topic, message) {
  if (!Object.hasOwn(linkReplies,topic)) return;
  const [tema, text] = linkReplies[topic];
  const gramos = tema === "armar" ? requestedGrams(message) : undefined;
  return text + "\n" + portalLink(tema, gramos);
}

function menu(disabled) {
  const choices = [
    ...(!disabled.includes("pedidos") ? [["armar","cómo armar un pedido"]] : []),
    ["pedidos","cómo van tus pedidos"], ["reprocann","cuándo vence tu REPROCANN"],
    ["cupo","cuánto cupo te queda"], ["disponibilidad","qué variedades hay"],
    ["datos","cómo actualizar tu domicilio"], ["avisos","cómo ver y cambiar tus comunicaciones"],
  ].filter(([topic])=>!disabled.includes(topic)).map(([,label])=>label);
  if (!choices.length) return "Contame en qué te puedo ayudar.";
  const last = choices.pop();
  const link = disabled.includes("saldo") ? origin + "/portal/coco" : portalLink("cuenta");
  return "Podés preguntarme " + (choices.length ? choices.join(", ") + " o " : "") + last + ".\n" + link;
}

const intro = /^(?:hola |buen dia |buenas(?: tardes| noches)? )?(?:coco )?(?:como (?:andas|estas|va) )?(?:y )?/;
const memberIntro = /^(?:si )?(?:(?:yo )?(?:ya )?soy soci[oa](?: del club)? )?(?:(?:ya )?(?:sabes quien soy|me reconoces|me conoces) )?/;
const ask = /^(?:(?:me (?:decis|contas|dirias|mostras)|(?:me )?podes (?:decir|decirme|contar|ver|mostrar|revisar)|(?:quiero|quisiera|necesito|puedo|podria) (?:saber|consultar|ver|revisar)|consulta(?:r)?|ver) )?(?:si )?/;
const order = /\bpedidos?\b/;
const permit = /\b(?:reprocan+|repro)\b/;
const privateTopics = new Set(["reprocann","pedidos","datos","aclarar","disponibilidad","lenguaje",...Object.keys(linkReplies)]);
export const isPrivate = topic => privateTopics.has(topic) || isClubTopic(topic);

// En el chat solo se ofrece navegación. Ante nombres, terceros u otras
// operaciones, mantener los controles habituales en lugar de interpretar datos.
function linkQuestion(q) {
  const topic=memberIntent(q);
  if (!topic || /\b(?:otr[oa]s?|ajena|soci[oa]s?|legajo|admin|padron|todos|cancela\w*|elimina\w*|confirm\w*|aproba\w*|borrar|cambiar|modificar)\b/.test(q)) return;
  if (topic==="armar") {
    // Respaldo si el modelo local tarda o está apagado. La parte libre nunca
    // se copia al enlace. La variedad debe coincidir con el catálogo del socio.
    const plain=q.replace(/(?: (?:dale|porfa|por favor|gracias))+$/,"").replace(/ (?:asi puedo|para poder) hacer /," para hacer ")
      .replace(/ (?:y |para )?(?:pasar a )?retirar(?:lo)?(?: (?:en|por) la (?:sede|cede))?(?: (?:el )?(?:hoy|manana|pasado manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo))?(?: a las? \d{1,2}(?: \d\d)?(?: ?(?:hs?|horas?))?)?(?: (?:en|por) la (?:sede|cede))?$/,"");
    const detail=/\b\d{1,3} ?(?:g|grs?|gramos?) de ([a-z0-9]{1,20}(?: [a-z0-9]{1,20}){0,4})$/.exec(plain);
    if (detail && /\b(?:para|nombre|con|sin|y|dni|tel|mi|mis|su|pedido)\b/.test(detail[1])) return;
    const stem=detail ? plain.slice(0,detail.index) : plain;
    const words=stem.replace(orderAction,"").replace(/\b\d{1,3} ?(?:g|grs?|gramos?)\b/g,"").trim().split(/\s+/);
    if (words.every(w=>/^(?:como|hago|para|puedo|se|puede|podria|podes|podrias|quiero|quisiera|necesito|me|nuevo|pedir|un|el|mi|pedido|de|a|nombre|hoy|link|enlace|pasas|pasame|mandas|mandame|envias|enviame)$/.test(w))) return "armar";
    return;
  }
  if (topic==="turnos" && /^(?:(?:quiero|puedo|quisiera|podria|me gustaria) )?(?:ir|pasar|acercarme|voy|paso)(?: (?:por|a) la (?:sede|cede))?(?: (?:el )?(?:hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo))? a las? (?:[01]?\d|2[0-3])(?: [0-5]\d)?(?: ?(?:hs?|horas?))?(?: (?:por|a) la (?:sede|cede))?$/.test(q)) return "turnos";
  if (/\d/.test(q) || order.test(q)) return;
  if (topic==="cuenta") return /\b(saldo|aportes?|debo|deuda)\b/.test(q) ? "saldo" : undefined;
  if (topic==="cupo" && /^(?:cuanto me queda|cuanto me falta)$/.test(q)) return;
  if (Object.hasOwn(linkReplies,topic)) return topic;
}

// Sólo se admiten palabras de consulta. Cualquier nombre, identificador,
// solicitud de cambio u otra operación deja la pregunta para el equipo.
function statusQuestion(q) {
  if (asksOrderHistory(q)) return "historial";
  if (order.test(q)) {
    const state = q.replace(order,"").trim();
    if (!state || state.split(/\s+/).every(word =>
      /^(?:el|los|mi|mis|algun|un|de|del|en|que|como|estado|van?|vienen?|estan?|quedo|quedaron|se|encuentran?|tengo|tenes|cuantos|hay|paso|con|ya|me|confirmaron|confirmados?|activos?|abiertos?|pendientes?|vigentes?|curso|hoy|camino)$/.test(word)
    )) return "pedidos";
  }
  if (permit.test(q)) {
    // Puede ser un relato de la espera. Solo admitir números como duración.
    const state = q.replace(permit,"")
      .replace(/^(?:todavia |aun )?no soy soci[oa](?: del club)? /,"")
      .replace(/\b(?:desde hace|hace|llevo|van) (?:\d{1,3}|un[ao]?|dos|tres|cuatro|cinco|seis|varios|varias) (?:dias?|semanas?|mes(?:es)?|anos?)\b/,"")
      .trim();
    if (!state || state.split(/\s+/).every(word =>
      /^(?:a|mi|el|de|del|en|y|la|que|cual|cuando|como|estado|esta|vigente|vencido|vigencia|fecha|vencimiento|vence|venza|vencio|caduca|dura|hasta|es|valido|sigue|se|me|tengo|le|dias|dia|cuanto|cuantos|tiempo|falta|para|quedan?|va|viene)$/.test(word) ||
      /^(?:empece|inicie|hice|tramite|solicitud|pendiente|revision|espera|esperando|demora|tarda|ya|todavia|aun|sin|respuesta|novedades|aprobado|aprobaron|aprueban|aprobacion|rechazado|figura|salio|si|no|donde|puedo|queria|hago|ver|veo|consultar|consulto|chequear|chequeo|revisar|reviso|saber|seguimiento|link|enlace|web|pasas|pasame)$/.test(word)
    )) return "reprocann";
  }
  return null;
}

function followUp(q, previous) {
  if (previous==="pedidos" || previous==="historial") {
    const follow=orderFollowUp(q);
    if (follow) return follow;
  }
  if (previous==="reprocann" && /^(?:(?:me pasas |pasame )?el (?:link|enlace)|(?:como|donde) (?:lo )?(?:veo|chequeo|reviso|consulto)|(?:todavia |aun )?sigue pendiente|cuanto (?:tarda|demora))$/.test(q)) return previous;
  if (/^(?:cuando (?:se )?(?:me )?vence|hasta cuando(?: esta vigente| es valido)?|cuantos dias (?:me )?quedan|cuanto (?:tiempo )?(?:me|le) queda|ya vencio|esta (?:vigente|vencido)|la fecha|que dia vence|cuando vence exactamente)$/.test(q)) {
    return previous === "reprocann" ? previous : "aclarar";
  }
  if (previous === "pedidos" &&
    /^(?:ya (?:me )?(?:lo |los )?confirmaron|(?:ya )?(?:esta|estan) confirmados?|cuantos (?:hay|tengo|son)|cuantos (?:estan )?(?:pendientes|confirmados)|como van?|en que estado (?:esta|estan))$/.test(q)) return previous;
  if (previous === "datos" &&
    /^(?:como (?:lo |la )?(?:cambio|edito|actualizo)|donde|donde (?:lo |la )?(?:cambio|actualizo)|como hago|me pasas el link|el enlace|pasame el link|el codigo postal)$/.test(q)) return previous;
  if (previous === "aclarar" && /^(?:si|ese|eso|exacto|tal cual|dale)$/.test(q)) return "reprocann";
  return null;
}

// El texto sólo elige la consulta. Nunca se usa como identidad del remitente.
const indexes = new WeakMap();
const privateRoutes = new Set(["saludo","cuenta","avisos","datos","pedidos","reprocann","disponibilidad","orientacion","gracias",...Object.keys(linkReplies)]);
const defaults = {topics:[]};
export function registered(text, options=defaults, previous) {
  if (!options || !text || text.length>260) return;
  let index = indexes.get(options);
  if (!index) {
    index=questionIndex(options).index;
    indexes.set(options,index);
  }
  const key=questionKey(text);
  const direct=index.get(key);
  if (direct!==undefined) return direct;
  if (asksCommunications(key)) return "avisos";
  const familiar=familiarMeaning(text);
  if (familiar) return familiar==="stock" ? "disponibilidad" : familiar;

  // La presentación nunca acredita identidad. Para revelar disponibilidad
  // debe coincidir la pregunta completa con una variante configurada.
  const question=key.replace(memberIntro,"").replace(intro,"").replace(ask,"");
  const match=index.get(questionKey(question));
  if (match==="disponibilidad" || isClubTopic(match) || Object.hasOwn(linkReplies,match)) return match;
  const status=statusQuestion(question);
  if (status==="reprocann" && /\b(pendiente|demora|aprobaron|revision|seguimiento)\b/.test(question)) return status;
  return clubIntent(key,previous) || status || linkQuestion(question);
}
export function topicFor(text, previous, options) {
  const route=registered(text,options,previous);
  if (privateRoutes.has(route) || isClubTopic(route)) return route;
  if (route!==undefined) return null;
  if (unclearOrder(questionKey(text))) return "aclarar_pedido";
  if (previous==="aclarar_pedido") {
    const choice=orderChoice(questionKey(text));
    if (choice) return choice;
  }
  if (/^(?:que onda (?:con )?|en que quedo |como (?:va|viene) |ya esta |y )lo mio$/.test(questionKey(text))) {
    return ["pedidos","reprocann"].includes(previous) ? previous : "tema";
  }
  const raw = normalize(text);
  if (/^(?:(?:muchas|buenisimo|genial|dale|perfecto|listo) )?gracias(?: coco)?$/.test(raw)) return "gracias";
  const clean = raw.replace(/ (?:por favor|porfa|gracias|coco)$/,"");
  if (!clean || clean.length > 240) return null;
  const q = clean.replace(intro,"").replace(ask,"");
  if (Object.hasOwn(linkReplies,previous) && /^(?:me pasas el link|el enlace|pasame el link)$/.test(q)) return previous;
  const status = statusQuestion(q) || followUp(q,previous);
  if (status) return status;
  const field = q.replace(/^me mude /,"").replace(/^(?:como |donde |desde donde )?(?:quiero |necesito |quisiera |puedo |se puede |hago para )?/,"")
    .replace(/^(?:cambiar|actualizar|editar|modificar|corregir|cambio|actualizo|edito|modifico|corrijo|completar) /,"");
  if (/^(?:me mude|(?:(?:mi|mis|el|la|de|los) )?(?:domicilio|direccion(?: de envio)?|codigo postal|cp|telefono|celular|numero de telefono|localidad|provincia|datos(?: de domicilio| personales)?))$/.test(field)) return "datos";
  if (/^(?:como (?:estan|tengo) (?:mis )?avisos|(?:mis )?avisos|(?:tengo|recibo) (?:los )?avisos(?: activados)?|(?:tengo|recibo) (?:las )?comunicaciones(?: activadas)?|(?:mi )?preferencia de comunicaciones)$/.test(q)) return "avisos";
  if (/^(?:mi cuenta|menu|ya soy soci[oa]|(?:que|en que|como) (?:podes|me podes|puedo) (?:hacer|ayudar|consultar|preguntar|preguntarte|ayudarme)(?: por (?:aca|whatsapp))?|que opciones tengo|ayuda|(?:mis )?opciones|que sabes de mi)$/.test(q)) return "cuenta";
  if (/^(?:(?:hola|buen dia|buenos dias|buenas(?: tardes| noches)?|que tal|como estas|como andas|como (?:te )?va|todo bien|coco|estas|estas ahi|me lees|sabes quien soy|me reconoces|me conoces|quien soy|como me llamo|quien sos) ?)+$/.test(clean)
    || /^(?:sabes mi nombre|mi nombre|como me llamo|quien soy|me conoces|me reconoces)$/.test(q)) return "saludo";
  return null;
}

// Para una consulta doble exigir variantes completas en las dos partes
// privadas. No extender el acceso a datos por una coincidencia parcial.
export function pairedQueries(text, previous, options) {
  const parts=questionPair(text);
  if (!parts) return;
  const index=indexes.get(options) ?? questionIndex(options).index;
  const queries=[];
  for (const part of parts) {
    const key=questionKey(part);
    const topic=index.get(key) ?? statusQuestion(key) ?? clubIntent(key,previous);
    if (!isClubTopic(topic) && !["cupo","saldo","pedidos","historial","pagos","reprocann","disponibilidad"].includes(topic)) return;
    queries.push({topic,part});
    previous=topic;
  }
  if (queries[0].topic!==queries[1].topic) return queries;
}

function firstName(value) {
  const token = typeof value === "string" ? value.trim().split(/\s/)[0] : "";
  if (!/^[\p{L}][\p{L}\p{M}'’-]{0,39}$/u.test(token)) return "";
  return token[0].toLocaleUpperCase("es-AR") + token.slice(1).toLocaleLowerCase("es-AR");
}

export function greeting(profile, topic, history, disabled=[]) {
  const name = firstName(profile.nombre);
  const who = name ? ", " + name : "";
  const hi = "¡Hola" + who + "!";
  if (topic === "cuenta") return (history.replied ? "" : hi + " ") + menu(disabled);
  const hello = hi + " ¿Cómo andás? Soy Coco, del Club. ¿En qué te doy una mano?";
  if (!history.replied) return hello;
  const back = hi + " ¿Cómo va? ¿En qué te puedo ayudar hoy?";
  return history.repeats(back) ? "¡Acá estoy" + who + "! Contame, ¿qué necesitás?" : back;
}

export function summary(topic, data, followUp, question = "") {
  if (topic === "datos") return followUp ?
    "En Mis datos editá lo que cambió y tocá «Guardar mis datos».\n" + portalLink("datos") :
    "Podés actualizar tu domicilio, código postal o teléfono en Mis datos. Si ya hiciste un pedido, el cambio no modifica su dirección.\n" + portalLink("datos");
  if (topic === "pedidos") {
    const {confirmados, pendientes} = data;
    if (![confirmados,pendientes].every(n => Number.isSafeInteger(n) && n>=0)) throw Error("Estado incompleto");
    const total = confirmados + pendientes;
    if (!total) return followUp ? "Recién volví a revisar. En este momento no tenés pedidos activos." : "Por ahora no tenés pedidos activos.";
    if (followUp && /\bconfirmad|\bconfirmaron/.test(question)) {
      if (total === 1) return confirmados ? "Sí, el Club ya lo confirmó." : "Todavía no, sigue pendiente de confirmación.";
      if (!pendientes) return "Sí, los " + total + " ya están confirmados.";
      if (!confirmados) return "Todavía no. Los " + total + " siguen pendientes de confirmación.";
      return "De los " + total + ", " + (confirmados === 1 ? "uno ya está confirmado" : confirmados + " ya están confirmados") +
        (pendientes === 1 ? " y el otro sigue pendiente." : " y los otros " + pendientes + " siguen pendientes.");
    }
    const details = [confirmados && (confirmados === 1 ? "uno confirmado" : confirmados+" confirmados"),
      pendientes && (pendientes === 1 ? "uno pendiente de confirmación" : pendientes+" pendientes de confirmación")].filter(Boolean).join(" y ");
    const result = total === 1 ? "Tenés un pedido activo. " + (confirmados ? "Ya lo confirmó el Club." : "Todavía falta que lo confirme el Club.") :
      "Tenés " + total + " pedidos activos, " + details + ".";
    return followUp ? "Volví a revisar. " + result : result;
  }
  if (topic === "reprocann") {
    const {estado,vence,dias} = data;
    const labels = { NO_APORTA:"En tu ficha del Club no figura un REPROCANN cargado.", EN_TRAMITE:"Tu REPROCANN figura en trámite en el Club. Todavía no tengo un vencimiento confirmado.", RECHAZADO:"Tu REPROCANN figura como rechazado en el Club. Si necesitás revisarlo, pedime hablar con el equipo." };
    if (Object.hasOwn(labels,estado)) return labels[estado];
    if (!["VIGENTE","VENCIDO"].includes(estado)) throw Error("Estado incompleto");
    if (vence === null && dias === null) return "En el Club tu REPROCANN figura " + (estado === "VIGENTE" ? "vigente" : "vencido") + ", sin fecha de vencimiento cargada.";
    if (!/^\d{4}-\d\d-\d\d$/.test(vence) || !Number.isInteger(dias)) throw Error("Fecha incompleta");
    const date = vence.split("-").reverse().join("/");
    if (dias < 0) return "Según la fecha que figura en el Club, tu REPROCANN venció el " + date + ".";
    if (estado === "VENCIDO") return "En el Club tu REPROCANN figura vencido, pero la fecha cargada no coincide. Pedile al equipo que lo revise.";
    if (!dias) return "Según tu ficha del Club, tu REPROCANN vence hoy, " + date + ".";
    const remaining = dias === 1 ? "Te queda un día." : "Te quedan " + dias + " días.";
    if (followUp && /\b(cuando|fecha|que dia)\b/.test(question)) return "La fecha de vencimiento que tenemos en el Club es el " + date + ".";
    return followUp ? remaining + " La fecha que tenemos en el Club es el " + date + "." :
      "Según tu ficha del Club, tu REPROCANN está vigente y vence el " + date + ". " + remaining;
  }
}
