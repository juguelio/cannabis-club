import { handoff, normalize } from "../src/lib/coco/rules.ts";
import { accountContext, instruction, redact } from "./socios.mjs";
import { isPrivate, topicFor } from "./dialogo.mjs";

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
export function conversation(store, chat, query, options) {
  const rows = store.db.prepare(
    "SELECT id,status,data FROM msg WHERE chat=? AND seq < (SELECT seq FROM msg WHERE chat=? AND id=?) ORDER BY seq"
  ).iterate(chat.id,chat.id,chat.last);
  const turns = [], older = [], answers = [];
  const terms = words(query);
  let size = 0, order = 0, replied = false;
  let topic = null;
  for (const row of rows) {
    const msg = store.open(row.data,row.id);
    const incoming = msg.source === "in";
    if (!sources[msg.source] || (incoming ? row.status !== "received" : !sent.has(row.status))) continue;
    if (msg.media || msg.control || instruction(msg.body) || msg.body === "Mensaje sin texto. Revisalo en el teléfono de la asociación.") {
      topic = null;
      continue;
    }
    if (!incoming) {
      replied = true;
      answers.push(normalize(msg.body));
      if (answers.length > 4) answers.shift();
    }
    const prior = topic;
    topic = incoming ? topicFor(msg.body,prior,options) : msg.topic || (msg.source !== "coco" ? prior : null);
    const privateTurn = isPrivate(topic) || (!incoming && ["cuenta","saludo"].includes(topic));
    const account = !incoming && (accountContext(msg.body) || (topic==="avisos" && "Se respondió la consulta sobre avisos."));
    const text = privateTurn ? "[consulta privada de la cuenta]" :
      account || (handoff(msg.body,options) ? "[consulta para el equipo]" : publicText(msg.body));
    const turn = { de:sources[msg.source], texto:text };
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
  return {
    replied, topic,
    repeats: (body, immediate=false) => immediate ? answers.at(-1)===normalize(body) : answers.includes(normalize(body)),
    context: {
      extractos: older.sort((a,b) => a.order-b.order).map(e => e.turn),
      historial: turns.map(e => e.turn),
    },
  };
}
