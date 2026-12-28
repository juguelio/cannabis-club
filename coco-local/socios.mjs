import { normalize } from "../src/lib/coco/rules.ts";

const signup = "Para asociarte, entrá en https://republicacannabis.com.ar/login con Google, completá la solicitud y esperá la revisión del Club.";
const phone = "Si ya sos socio, escribí desde el número que registraste en Mis datos.";
const preferences = "Para cambiar tu preferencia de comunicaciones, escribí OPERADOR y te ayuda el equipo del Club. Yo solo puedo consultarla.";
export const welcome = "¡Hola! " + signup + " Cargá la documentación únicamente en la web. " + phone;
const account = "¡Hola! Reconocí tu número en el padrón del Club. Escribí MIS AVISOS para consultar tu preferencia de comunicaciones o DESVINCULAR para desactivar el reconocimiento.";
const answers = {
  propia: account,
  avisos_si: "Tenés activadas las comunicaciones del Club.",
  avisos_no: "Tenés desactivadas las comunicaciones opcionales del Club.",
};

// Fragmentos públicos de la bienvenida y el menú. El modelo puede elegir el
// tema de una repregunta, pero nunca consultar la cuenta ni conocer su estado.
export const publicTopics = [
  { id:"iniciar_inscripcion", question:"¿Cómo empiezo la inscripción? ¿Cuál es el enlace para asociarme?", answer:signup },
  { id:"despues_de_enviar_solicitud", question:"¿Qué pasa después de completar la solicitud?", answer:"Una vez que completás la solicitud, esperá la revisión del Club." },
  { id:"numero_registrado", question:"¿Desde qué número tengo que escribir si ya soy socio?", answer:phone },
  { id:"cambiar_avisos", question:"¿Cómo cambio mi preferencia de comunicaciones? ¿Dónde modifico, activo o desactivo los avisos?", answer:preferences },
  { id:"consultar_avisos", question:"¿Cómo consulto mi preferencia de comunicaciones? ¿Cómo veo si recibo avisos?", answer:"Escribí MIS AVISOS para consultar tu preferencia de comunicaciones." },
];

export function accountContext(body) {
  if (body === account) return "Se explicó el menú de cuenta y cómo consultar los avisos.";
  // También cubre respuestas anteriores que agregaban instrucciones del portal.
  if (body.startsWith(answers.avisos_si) || body.startsWith(answers.avisos_no)) return "Se respondió la consulta sobre la preferencia de comunicaciones.";
  if (body === welcome) return "Se explicó el alta en la web con Google, la revisión del Club y desde qué número escribir.";
  return null;
}

export function instruction(text) {
  return /^desvincular$/i.test(text.trim());
}

// No registrar ni pasar al modelo códigos que alguien pegue por error.
export const redact = text => text.replace(/\b[a-f0-9]{24}\b/gi, "[código oculto]");
export function command(text) {
  if (/^(mi cuenta|menu|menú|ya soy soci[oa])$/i.test(text.trim())) return "cuenta";
  if (/^mis avisos$/i.test(text.trim())) return "avisos";
  return null;
}

// El cliente de PostgreSQL ya está autenticado como el rol limitado del puente.
export class Accounts {
  connect(db, channel) {
    this.db = db;
    let last;
    const ping = () => {
      const phone = channel.real && channel.state === "connected" ? channel.own : null;
      if (phone === null && last === null) return;
      last = phone;
      db.query("SELECT coco_rele.latido($1)", [phone]).catch(() => { last = undefined; });
    };
    this.refresh = () => { if (last !== channel.own) ping(); };
    ping();
    const timer = setInterval(ping, 20000);
    return () => {
      clearInterval(timer);
      if (this.db === db) { this.db = undefined; this.refresh = undefined; }
    };
  }
  async run(action, line, sender) {
    if (!this.db) throw Error("Servicio de cuenta sin conexión");
    // Si acaba de conectarse, encolar el latido antes de la primera consulta.
    this.refresh?.();
    const { rows } = await this.db.query("SELECT coco_rele.por_numero($1,$2,$3) AS resultado",
      [action, line, sender]);
    return rows[0]?.resultado;
  }
}

export async function resolve(store, c, action) {
  if (c.test || !store.channel.real || !store.canSend(c) || !store.accounts) return "publico";
  // El emisor proviene del evento directo de WhatsApp, nunca del texto o el perfil.
  const match = /^(549?(?:11|[23]\d)\d{8})@s\.whatsapp\.net$/.exec(c.peer);
  if (!match || (c.target !== c.peer && !/^\d{5,22}@lid$/.test(c.target))) return "publico";
  return store.accounts.run(action, c.line, match[1]);
}

export async function replyFor(store, c, message, history) {
  const action = command(message);
  const status = await resolve(store, c, action || "cuenta");
  if (action) return answers[status] || welcome;
  const clean = normalize(message);
  if (/^(mi cuenta|mis avisos|desvincular)\b.*\b(otr[oa]|ajena|de)\b/.test(clean)) {
    return "Para consultar tu propia cuenta, escribí MI CUENTA o MIS AVISOS en un mensaje aparte.";
  }
  if (/^(hola|hola coco|buen dia|buenos dias|buenas( tardes| noches)?|informacion|info|ayuda)$/.test(clean)) {
    if (history.replied) return "Acá estoy. ¿En qué te puedo ayudar?";
    return status === "propia" ? account : welcome;
  }
  if (!history.replied && /^(como me asocio|quiero asociarme|quiero ser soci[oa])$/.test(clean)) return welcome;
  return null;
}
