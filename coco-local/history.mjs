import { handoff, normalize, questionKey } from "../src/lib/coco/rules.ts";
import { contextLifetime, contextTopic } from "../src/lib/coco/portal.ts";
import { accountContext, instruction, redact } from "./socios.mjs";
import { isPrivate, registered, topicFor } from "./dialogo.mjs";
import { label } from "./learning.mjs";
import { safeQuestion } from "./catalog.mjs";

const sources = { in:"contacto", coco:"Coco", admin:"equipo", phone:"celular del Club" };
const sent = new Set(["sent","delivered","read","test"]);
const contextBytes = 24000;
const words = text => new Set(normalize(text).split(" ").filter(w => w.length >= 4));

export function publicText(text) {
  return redact(text)
    .replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|\+?\d(?:[\s().-]*\d){5,}/gi, "[dato oculto]")
    .replace(/\b(?:mi (?:nombre|domicilio|direcci[oó]n) es|me llamo|vivo en)\s+[^\n,.!?]+/gi, "[dato oculto]");
}

// Se recorre el chat hasta el turno actual, sin el límite de páginas de la
// bandeja. El recorte para Ollama se hace después de filtrar cada mensaje.
export function conversation(store, chat, query, options, summaryOnly=false) {
  const rows = store.db.prepare(
    "SELECT id,status,data FROM msg WHERE chat=? AND seq "+(summaryOnly?"<=":"<")+" (SELECT seq FROM msg WHERE chat=? AND id=?) ORDER BY seq"
  ).iterate(chat.id,chat.id,chat.last);
  const turns = [], older = [], answers = [];
  const recentInputs = [];
  const recentTopics = [];
  const since = Math.max(chat.enabledAt || 0, Date.now()-contextLifetime);
  let previousQuestion, fragmentTopic;
  const terms = words(query);
  let size = 0, order = 0, replied = false;
  let topic = null;
  let focus=null, lastIntent=null, lastTime=0;
  const covered=new Set(), pending=new Set();
  const remember=(set,item)=>{ set.delete(item); set.add(item); if (set.size>5) set.delete(set.values().next().value); };
  for (const row of rows) {
    const msg = store.message(row);
    const incoming = msg.source === "in";
    const valid = sources[msg.source] && (incoming ? row.status === "received" : sent.has(row.status));
    const barrier = !valid || msg.media || msg.control || instruction(msg.body) || (!incoming && msg.source!=="coco");
    fragmentTopic=undefined;
    if (barrier) {
      recentTopics.length=0;
      previousQuestion=undefined;
    } else if (msg.time >= since) {
      if (incoming) previousQuestion=questionKey(msg.body);
      else if (msg.topic && !["saludo","gracias"].includes(msg.topic)) {
        recentTopics.unshift(msg.topic, ...(msg.firstTopic ? [msg.firstTopic] : []));
        recentTopics.length=Math.min(6,recentTopics.length);
      }
    }
    if (!valid) continue;
    if (msg.time-lastTime>86400000) {
      topic=null; focus=null; lastIntent=null; covered.clear(); pending.clear();
    }
    lastTime=msg.time;
    if (msg.media || msg.control || instruction(msg.body) || msg.body === "Mensaje sin texto. Revisalo en el teléfono de la asociación.") {
      recentInputs.length=0;
      topic = null;
      focus=null; lastIntent=null;
      if (msg.media) remember(pending,"adjunto");
      if (msg.control || instruction(msg.body)) {
        pending.clear(); covered.clear(); answers.length=0;
      }
      continue;
    }
    if (!incoming) {
      replied = true;
      answers.push(normalize(msg.body));
      if (answers.length > 4) answers.shift();
    }
    const prior = topic;
    const current = incoming ? topicFor(msg.body,prior,options) : msg.topic || (msg.source !== "coco" ? prior : null);
    const social=["saludo","gracias"].includes(current);
    // También puede haber dos mensajes seguidos todavía sin respuesta.
    if (incoming && !social && Date.now()-msg.time<90000) fragmentTopic=topicFor(msg.body,null,options);
    topic=social ? prior : current;
    if (incoming && !social) {
      const route=registered(msg.body,options);
      const restricted=handoff(msg.body,options,current);
      lastIntent=current || (typeof route==="number" ? safeQuestion(options.topics[route].question) || "club" : route) ||
        (restricted ? restricted==="Consulta reservada" ? "reservada" : "humana" : safeQuestion(msg.body) || "otra");
      focus=lastIntent;
      remember(pending,lastIntent);
    } else if (!incoming && !social && lastIntent) {
      if (!["desconocida","temporal","tema","aclarar","adjunto"].includes(msg.category)) {
        pending.delete(lastIntent);
        remember(covered,lastIntent==="otra" ? msg.category || "otra" : lastIntent);
      }
      lastIntent=null;
    }
    if (summaryOnly) continue;
    const privateTurn = isPrivate(current) || (!incoming && ["cuenta","saludo"].includes(current));
    // Una frase libre se puede haber reconocido recién al clasificarla. Si
    // Coco respondió con un enlace privado, ocultar también el turno original.
    if (!incoming) {
      if (privateTurn) for (const part of recentInputs) part.texto="[consulta privada de la cuenta]";
      recentInputs.length=0;
    }
    const account = !incoming && (accountContext(msg.body) || (current==="avisos" && "Se respondió la consulta sobre avisos."));
    const text = privateTurn ? "[consulta privada de la cuenta]" :
      account || (handoff(msg.body,options) ? "[consulta para el equipo]" : publicText(msg.body));
    const turn = { de:sources[msg.source], texto:text };
    if (incoming) {
      recentInputs.push(turn);
      if (recentInputs.length>4) recentInputs.shift();
    }
    const bytes = Buffer.byteLength(JSON.stringify(turn)) + 1;
    turns.push({turn,bytes});
    size += bytes;
    // Para charlas muy extensas conservamos además del tramo reciente
    // los fragmentos antiguos más afines a la pregunta, en orden de envío.
    while (size > contextBytes) {
      const prev = turns.shift();
      size -= prev.bytes;
      const tokens = words(prev.turn.texto);
      const score = [...terms].filter(t => tokens.has(t)).length;
      const offset = score ? normalize(prev.turn.texto).split(" ").findIndex(w => terms.has(w)) : 0;
      const excerpt = prev.turn.texto.split(/\s+/).slice(Math.max(0,offset-6),offset+30).join(" ").slice(0,220);
      older.push({order:order++,score,turn:{ de:prev.turn.de, texto:excerpt }});
      older.sort((a,b) => b.score-a.score || b.order-a.order);
      if (older.length > 16) older.pop();
    }
  }
  const name=key=>key?.startsWith("¿") ? key : label(key);
  const memory={focus:focus ? name(focus) : null,covered:[...covered].map(name),pending:[...pending].map(name),
    human:!!(chat.ownerId || (chat.handoff && chat.handoff!=="Borrador para revisar"))};
  const publicName=key=>isPrivate(key) || ["avisos","cuenta","reservada"].includes(key) ? "Consulta privada" : name(key);
  const key=questionKey(query);
  return {
    memory,
    replied, topic:fragmentTopic ?? contextTopic(key,recentTopics) ?? null,
    retried:!!key && key===previousQuestion,
    repeats: (body, immediate=false) => immediate ? answers.at(-1)===normalize(body) : answers.includes(normalize(body)),
    context: {
      memoria:{tema:focus ? publicName(focus) : null,explicado:[...covered].map(publicName),pendiente:[...pending].map(publicName)},
      extractos: older.sort((a,b) => a.order-b.order).map(e => e.turn),
      historial: turns.map(e => e.turn),
    },
  };
}
