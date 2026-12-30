import { greeting, linkReply, portalLink, summary, topicFor } from "./dialogo.mjs";
import { normalize, phrases } from "../src/lib/coco/rules.ts";
import { seguimientoReprocann } from "../src/lib/coco/knowledge.ts";

export const reprocannPublico = seguimientoReprocann.text + "\n" + seguimientoReprocann.url;
const signup = "Para asociarte, entrá en https://republicacannabis.com.ar/login con Google, completá la solicitud y esperá la revisión del Club.";
const phone = "Si ya sos socio, escribí desde el número que registraste en Mis datos.";
export const welcome = "¡Hola! " + signup + " Cargá la documentación únicamente en la web. " + phone;
const answers = {
  avisos_si: "Tenés activadas las comunicaciones del Club.",
  avisos_no: "Tenés desactivadas las comunicaciones opcionales del Club.",
};

// Fragmentos públicos de la bienvenida y el menú. El modelo puede elegir el
// tema de una repregunta, pero nunca consultar la cuenta ni conocer su estado.
export const publicTopics = [
  { id:"iniciar_inscripcion", question:phrases.iniciar_inscripcion[0], answer:signup },
  { id:"despues_de_enviar_solicitud", question:phrases.despues_de_enviar_solicitud[0], answer:"Una vez que completás la solicitud, esperá la revisión del Club." },
  { id:"numero_registrado", question:phrases.numero_registrado[0], answer:phone },
];

export function accountContext(body) {
  if (body.startsWith("¡Hola! Reconocí tu número") || /^¡(?:Hola|Acá estoy),/.test(body)) return "Coco saludó al contacto.";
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
  async communications(line,sender,command,active) {
    if (!this.db || !active()) return;
    this.refresh?.();
    const {rows:[bridge]}=await this.db.query(
      "SELECT has_function_privilege(current_user,to_regprocedure('coco_rele.pase_avisos(text,text,text)'), 'EXECUTE') AS disponible"
    );
    if(!bridge?.disponible)return "portal";
    if(!active())return;
    const op=command.action==="consultar"?"consultar":command.enabled?"activar":"desactivar";
    const {rows}=await this.db.query("SELECT coco_rele.pase_avisos($1,$2,$3) AS token",[line,sender,op]);
    const token=rows[0]?.token;
    if(!token)return "publico";
    if(!active())return;
    const res=await fetch("https://republicacannabis.com.ar/api/coco/avisos",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
      body:JSON.stringify(command)
    });
    if (res.status===403) return "publico";
    if (res.status===409) return "vencido";
    if (!res.ok) throw Error("Preferencia no disponible");
    return res.json();
  }
  async visits(line,sender,command,active) {
    if (!this.db || !active()) return;
    this.refresh?.();
    const {rows}=await this.db.query("SELECT coco_rele.pase_turno($1,$2,$3) AS token",[line,sender,command.action]);
    const token=rows[0]?.token;
    if(!token)return "publico";
    if(!active())return;
    const res=await fetch("https://republicacannabis.com.ar/api/coco/turnos",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(14000),
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
      body:JSON.stringify(command)
    });
    if(res.status===403)return "publico";
    if([409,422].includes(res.status))return "ocupado";
    if(!res.ok)throw Error("Agenda no disponible");
    return res.json();
  }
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
    if (action === "disponibilidad") {
      const { rows } = await this.db.query("SELECT coco_rele.disponibilidad($1,$2) AS resultado",[line,sender]);
      return rows[0]?.resultado;
    }
    const sql = ["saludo","pedidos","reprocann"].includes(action) ?
      "SELECT coco_rele.consulta_socio($1,$2,$3) AS resultado" : "SELECT coco_rele.por_numero($1,$2,$3) AS resultado";
    const { rows } = await this.db.query(sql,[action, line, sender]);
    return rows[0]?.resultado;
  }
}

export async function resolve(store, c, action, active) {
  if (c.test || !store.channel.real || !store.canSend(c) || !store.accounts) return "publico";
  // El emisor proviene del evento directo de WhatsApp, nunca del texto o el perfil.
  const match = /^(549?(?:11|[23]\d)\d{8})@s\.whatsapp\.net$/.exec(c.peer);
  if (!match || (c.target !== c.peer && !/^\d{5,22}@lid$/.test(c.target))) return "publico";
  if(typeof action==="object" && ["consultar","cambiar"].includes(action.action))
    return store.accounts.communications?.(c.line,match[1],action,active);
  if(typeof action==="object")return store.accounts.visits?.(c.line, match[1],action,active);
  return store.accounts.run(action, c.line, match[1]);
}

export async function replyFor(store, c, message, history, learnedTopic) {
  const clean = normalize(message);
  if (/^(mi cuenta|mis avisos|desvincular)\b.*\b(otr[oa]|ajena|de)\b/.test(clean)) {
    return {text:"Solo puedo ayudarte con tu propia cuenta. ¿Qué necesitás consultar?"};
  }
  const topic = learnedTopic==="historial" || learnedTopic==="pedidos"
    ? learnedTopic : topicFor(message,history.topic,store.cfg.options) || command(message);
  if (topic === "orientacion") return {text:welcome,topic};
  if (topic === "tema") return {text:"¿Me contás un poco más? Así sé qué querés consultar.",topic};
  if (topic === "gracias") return {text:"¡De nada! Si necesitás algo más, acá estoy.",topic};
  if (topic === "aclarar") return {text:"¿Te referís al vencimiento de tu REPROCANN o a otra cosa?",topic};
  if (topic) {
    const link = linkReply(topic,message);
    if (link) return {text:link,topic};
    const detail = topic === "pedidos" ? portalLink("pedidos") : topic === "reprocann" ? portalLink("permiso") : null;
    const action = topic === "cuenta" ? "saludo" : topic === "datos" ? "cuenta" : topic;
    const value = topic === "reprocann" ? await resolve(store,c,action).catch(()=>null) : await resolve(store,c,action);
    if (!value || value === "publico") {
      if (topic === "reprocann") return {text:reprocannPublico,topic};
      const help = topic === "saludo" || topic === "cuenta" ? welcome :
        "Para consultar tus datos por acá, escribime desde el número que registraste en el Club. También podés entrar con tu cuenta.\n" + (detail || portalLink("datos"));
      return {text:help,topic:"orientacion"};
    }
    if (topic === "saludo" || topic === "cuenta") return {text:greeting(value,topic,history,store.cfg.options.disabled),topic};
    if (topic === "avisos") return {text:answers[value],topic};
    const text = summary(topic,value,history.topic===topic,clean);
    return {text:detail ? text + "\n" + detail : text,topic};
  }
  if (!history.replied && /^(informacion|info|como me asocio|quiero asociarme|quiero ser soci[oa])$/.test(clean)) return {text:welcome};
  return null;
}
