import { normalize, questionIndex, questionKey } from "../src/lib/coco/rules.ts";

const portal = "https://republicacannabis.com.ar/portal";
function menu(disabled) {
  const choices = [
    ["pedidos","cómo van tus pedidos"], ["reprocann","cuándo vence tu REPROCANN"],
    ["datos","cómo actualizar tu domicilio"], ["avisos","cómo consultar tus avisos"],
  ].filter(([topic])=>!disabled.includes(topic)).map(([,label])=>label);
  if (!choices.length) return "Contame en qué te puedo ayudar.";
  const last = choices.pop();
  return "Podés preguntarme " + (choices.length ? choices.join(", ") + " o " : "") + last + ".";
}

const intro = /^(?:hola |buen dia |buenas(?: tardes| noches)? )?(?:coco )?(?:como (?:andas|estas|va) )?(?:y )?/;
const memberIntro = /^(?:si )?(?:(?:yo )?(?:ya )?soy soci[oa](?: del club)? )?(?:(?:ya )?(?:sabes quien soy|me reconoces|me conoces) )?/;
const ask = /^(?:(?:me (?:decis|contas|dirias|mostras)|(?:me )?podes (?:decir|decirme|contar|ver|mostrar|revisar)|(?:quiero|quisiera|necesito|puedo|podria) (?:saber|consultar|ver|revisar)|consulta(?:r)?|ver) )?(?:si )?/;
const order = /\bpedidos?\b/;
const permit = /\b(?:reprocan+|repro)\b/;
const privateTopics = new Set(["reprocann","pedidos","datos","aclarar","disponibilidad"]);
export const isPrivate = topic => privateTopics.has(topic);

// Sólo se admiten palabras de consulta. Cualquier nombre, identificador,
// solicitud de cambio u otra operación deja la pregunta para el equipo.
function statusQuestion(q) {
  if (order.test(q)) {
    const state = q.replace(order,"").trim();
    if (!state || state.split(/\s+/).every(word =>
      /^(?:el|los|mi|mis|algun|un|de|del|en|que|como|estado|van?|vienen?|estan?|quedo|quedaron|se|encuentran?|tengo|tenes|cuantos|hay|paso|con|ya|me|confirmaron|confirmados?|activos?|abiertos?|pendientes?|vigentes?|curso|hoy|camino)$/.test(word)
    )) return "pedidos";
  }
  if (permit.test(q)) {
    const state = q.replace(permit,"").trim();
    if (!state || state.split(/\s+/).every(word =>
      /^(?:a|mi|el|de|del|en|y|la|que|cuando|como|estado|esta|vigente|vencido|vigencia|fecha|vencimiento|vence|venza|vencio|caduca|hasta|es|valido|sigue|se|me|tengo|le|dias|dia|cuanto|cuantos|tiempo|falta|para|quedan?|va|viene)$/.test(word)
    )) return "reprocann";
  }
  return null;
}

function followUp(q, previous) {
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
const privateRoutes = new Set(["saludo","cuenta","avisos","datos","pedidos","reprocann","disponibilidad","orientacion","gracias"]);
export function registered(text, options) {
  if (!options || !text || text.length>260) return;
  let index = indexes.get(options);
  if (!index) {
    index=questionIndex(options).index;
    indexes.set(options,index);
  }
  const key=questionKey(text);
  const direct=index.get(key);
  if (direct!==undefined) return direct;

  // Admitir una presentación solo si el resto completo coincide con una pregunta
  // de disponibilidad configurada. La autorización sigue dependiendo del remitente.
  const question=key.replace(memberIntro,"").replace(intro,"").replace(ask,"");
  if (question!==key && index.get(questionKey(question))==="disponibilidad") return "disponibilidad";
}
export function topicFor(text, previous, options) {
  const route=registered(text,options);
  if (privateRoutes.has(route)) return route;
  if (route!==undefined) return null;
  if (/^(?:que onda (?:con )?|en que quedo |como (?:va|viene) |ya esta |y )lo mio$/.test(questionKey(text))) {
    return ["pedidos","reprocann"].includes(previous) ? previous : "tema";
  }
  const raw = normalize(text);
  if (/^(?:(?:muchas|buenisimo|genial|dale|perfecto|listo) )?gracias(?: coco)?$/.test(raw)) return "gracias";
  const clean = raw.replace(/ (?:por favor|porfa|gracias|coco)$/,"");
  if (!clean || clean.length > 240) return null;
  const q = clean.replace(intro,"").replace(ask,"");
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
    "En Mis datos editá lo que cambió y tocá «Guardar mis datos». Te dejo el enlace de nuevo " + portal + "/datos" :
    "Podés actualizar tu domicilio, código postal o teléfono en Mis datos. Entrá con tu cuenta, hacé el cambio y tocá «Guardar mis datos».\n" + portal + "/datos\nSi ya hiciste un pedido, el cambio no modifica su dirección.";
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
