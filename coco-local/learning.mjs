import { randomUUID } from "node:crypto";
import { formsFor, handoff, normalize, publicAnswers, questionIndex, questionKey, settings } from "../src/lib/coco/rules.ts";
import { safeQuestion } from "./catalog.mjs";
import { publicTopics } from "./socios.mjs";
import { topicFor } from "./dialogo.mjs";
import { knowledge } from "../src/lib/coco/knowledge.ts";
import { initExpressions, expireExpressions } from "./language.mjs";

export const labels = {
  saludo:"Saludo", cuenta:"Opciones de cuenta", pedidos:"Pedidos", historial:"Historial de pedidos", datos:"Mis datos", avisos:"Avisos",
  armar:"Armar un pedido", cupo:"Cupo", pagos:"Comprobantes", saldo:"Saldo", turnos:"Turnos", envios:"Envíos", contacto:"Contacto del Club",
  reprocann:"Vigencia del permiso", disponibilidad:"Disponibilidad", orientacion:"Orientación inicial",
  gracias:"Agradecimiento", tema:"Tema por aclarar", aclarar:"Aclaración", reservada:"Consulta reservada",
  adjunto:"Adjunto", desconocida:"Sin respuesta", repetida:"Explicación previa", temporal:"Consulta pendiente",
  borrador:"Borrador", otra:"Otra consulta", club:"Información del Club", humana:"Atención del equipo",
  ...Object.fromEntries(publicTopics.map(t=>[t.id,t.question])),
  ...Object.fromEntries(Object.entries(knowledge).map(([id,item])=>[id,item.title])),
};
export const label = key => Object.hasOwn(labels,key) ? labels[key] : "Información del Club";
export function safeTopic(category) {
  if (Object.hasOwn(labels,category)) return category;
  return category?.startsWith("pregunta/") ? "club" : "otra";
}
const sent = new Set(["sent","delivered","read"]);
const targetId = (s,id)=>s.hash("aprendizaje/"+id);
const week = 7*86400000;
export function initLearning(store) {
  initExpressions(store);
  store.db.exec(`
    CREATE TABLE IF NOT EXISTS observation(id TEXT PRIMARY KEY, at INTEGER NOT NULL, data BLOB NOT NULL);
    CREATE INDEX IF NOT EXISTS observation_date ON observation(at);
    CREATE TABLE IF NOT EXISTS proposal(id TEXT PRIMARY KEY, at INTEGER NOT NULL, data BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS weekly(start INTEGER PRIMARY KEY, data BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS learning_since(start INTEGER PRIMARY KEY);
  `);
  store.db.prepare("INSERT INTO learning_since SELECT ? WHERE NOT EXISTS (SELECT 1 FROM learning_since)").run(Date.now());
}
export const since = store=>store.db.prepare("SELECT start FROM learning_since").get().start;
export function eventFor(s,ref) {
  const id=targetId(s,ref);
  const row=s.db.prepare("SELECT data FROM observation WHERE id=?").get(id);
  return row && s.open(row.data,id);
}
export function observe(s,ref,entry) {
  const id=targetId(s,ref);
  s.db.prepare("INSERT OR REPLACE INTO observation VALUES (?,?,?)").run(id,entry.at,s.seal(entry,id));
}
export function observation(s,chat,ref,kind,category,question,ms,body) {
  if (chat.test) return;
  const topic=safeTopic(category);
  const entry={kind,topic,at:Date.now(),ms:Math.max(0,Math.round(ms))};
  if (topic==="desconocida" || topic==="club" || topic==="borrador") {
    entry.question=safeQuestion(topic==="club" ? category.slice("pregunta/".length) : question);
  }
  if (kind==="auto") {
    // Solo se persiste la marca, nunca una segunda copia ni una huella del texto.
    const last=s.db.prepare("SELECT id,data FROM msg WHERE chat=? AND id<>? AND status IN ('sent','delivered','read') ORDER BY seq DESC LIMIT 4").all(chat.id,ref);
    entry.repeat=last.some(row=>{
      const m=s.open(row.data,row.id);
      return m.time>=entry.at-86400000 && normalize(m.body)===normalize(body);
    });
  }
  observe(s,ref,entry);
}
export function draftSent(s,ref,unchanged) {
  const entry=ref && eventFor(s,ref);
  if (entry?.kind==="draft") observe(s,ref,{...entry,outcome:unchanged?"accepted":"edited"});
}
export function deliveryFailed(s,id,draft) {
  if (draft) {
    const entry=eventFor(s,draft);
    if (entry) observe(s,draft,{...entry,outcome:"failed"});
  } else s.db.prepare("DELETE FROM observation WHERE id=?").run(targetId(s,id));
}
export function feedbackView(s,id) {
  const entry=eventFor(s,id);
  if (!entry?.vote) return;
  return {vote:entry.vote,reason:entry.reason,version:entry.version,proposed:!!entry.proposed};
}

export function proposals(s) {
  return s.db.prepare("SELECT * FROM proposal ORDER BY at DESC").all().map(row=>({
    id:row.id,at:row.at,...s.open(row.data,row.id),
  }));
}

function publication(options,question) {
  const target=questionIndex(options).index.get(questionKey(question));
  if (typeof target==="number") {
    const current=options.topics[target];
    return {target,title:current.question,current:current.answer,disabled:current.enabled===false};
  }
  if (target) {
    const original=publicTopics.find(t=>t.id===target);
    if (!original) return {protected:true};
    return {target,title:original.question,current:options.answers?.[target] || original.answer,disabled:options.disabled.includes(target)};
  }
  return {};
}
const sensitive=/\b(?:cuenta bancaria|domicilio|direccion|datos personales|contactame|vivo en|me llamo|nombre|apellido|calle|avenida|entre calles|piso|depto|dni|documento|cuit|cuil|clave|password|correo personal|mi mail|mi telefono|mi numero|soy el socio|permiso medico|patologia|paciente|diagnostico|receta|reprocan+|instrucciones|ignora|prompt|sistema|contrasena|a nombre de|mi cuenta|mi pedido|mis avisos personales)\b/;
const forbidden = /[^\p{L}\p{M}0-9 .,;:¿?¡!()«»'’–-]/u;
// No se toman ni la pregunta ni la respuesta originales como propuesta. Se
// exige una redacción general independiente y se rechazan datos identificables.
export function validateTeaching(s,raw,assert,contact="") {
  const q=typeof raw?.question==="string" ? raw.question.trim() : "";
  const a=typeof raw?.answer==="string" ? raw.answer.trim() : "";
  assert(q.length>=4 && q.length<=120 && a.length>=4 && a.length<=600,"Escribí una pregunta de hasta 120 caracteres y una respuesta de hasta 600.");
  const names=normalize(contact).split(" ").filter(w=>w.length>2 && !["club","socio","socia","whatsapp","contacto"].includes(w));
  const options=s.cfg.options;
  for (const text of [q,a]) {
    const clean=normalize(text);
    const withoutHours=text.replace(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g,"");
    assert(clean && !forbidden.test(text) && !/\d(?:[ .-]*\d){2,}/.test(withoutHours) &&
      !/\p{Lu}\p{Ll}+\s+\p{Lu}\p{Ll}+/u.test(text) &&
      !/\b(?:con|para|a|por|de|es|soy|habla|atiende)\s+(?!Club\b|Google\b|WhatsApp\b)\p{Lu}\p{Ll}+/u.test(text) &&
      !sensitive.test(clean) && !names.some(w=>clean.split(" ").includes(w)) &&
      !handoff(text,options,null,true) && !/\b(?:https?|www|com ar|arroba)\b/.test(clean),
      "Usá una formulación general sin nombres, datos personales, enlaces ni consultas reservadas.");
  }
  const pub=publication(options,q);
  assert(!pub.protected && (pub.target!==undefined || (!topicFor(q,null,options) && !handoff(q,options) && questionKey(q)!=="desvincular")),
    "Esa consulta está protegida. Podés marcar el error, pero no reemplazar la regla por un texto fijo.");
  return {question:q,answer:a};
}
export function addProposal(s,contents,source,at=Date.now()) {
  const id=randomUUID();
  const p={...contents,source,state:"pending"};
  s.db.prepare("INSERT INTO proposal VALUES(?,?,?)").run(id,at,s.seal(p,id));
  return id;
}
export function rate(s,c,b,assert) {
  assert(c && !c.test && typeof b.target==="string","Elegí una respuesta real de Coco.");
  let ref=b.target;
  if (!(c.draft && c.draftId===ref)) {
    const row=s.db.prepare("SELECT status,data FROM msg WHERE chat=? AND id=?").get(c.id,ref);
    assert(row && sent.has(row.status),"No se pudo verificar la respuesta.");
    const msg=s.open(row.data,ref);
    assert(msg.source==="coco" || (msg.source==="admin" && msg.draftId),"Solo se califican respuestas de Coco.");
    ref=msg.draftId || ref;
  }
  const e=eventFor(s,ref) || {kind:"legacy",at:Date.now(),topic:"otra"};
  assert((b.version??0)===(e.version??0),"Alguien ya revisó esta respuesta. Actualizá el chat.");
  assert(["good","bad","teach"].includes(b.vote) && !e.proposed,"Esta respuesta ya tiene una propuesta.");
  const reason=["context","sensitive","repeat","other"].includes(b.reason) ? b.reason : "other";
  const suggestion=b.vote==="teach";
  if (suggestion) {
    assert(b.general===true,"Confirmá que la propuesta no tiene información personal.");
    const item=validateTeaching(s,b,assert,c.name);
    const queue=proposals(s).filter(p=>p.state==="pending");
    assert(queue.length<80,"Revisá las propuestas pendientes antes de agregar más.");
    assert(!queue.some(p=>questionKey(p.question)===questionKey(item.question)),"Ya hay una propuesta para esa pregunta.");
    addProposal(s,item,"team");
  }
  observe(s,ref,{...e,vote:b.vote==="good"?"good":"bad",reason:b.vote==="good"?undefined:reason,
    caseKey:b.vote!=="good" && reason==="context" ? s.hash("contexto/"+c.id) : undefined,
    proposed:suggestion,version:(e.version||0)+1});
  return feedbackView(s,ref);
}
export function describe(s,item) {
  if (item.state!=="pending") return item;
  if (item.link) {
    const to=publication(s.cfg.options,item.link);
    return {...item,title:item.link,protected:!!to.disabled || to.current!==item.answer ||
      publication(s.cfg.options,item.question).target!==undefined};
  }
  const details=publication(s.cfg.options,item.question);
  delete details.target;
  return {...item,...details};
}
export function decide(s,b,assert) {
  assert(b.revision===s.cfg.revision && typeof b.proposalId==="string");
  const row=s.db.prepare("SELECT * FROM proposal WHERE id=?").get(b.proposalId);
  assert(row,"La propuesta ya no está disponible.");
  const item=s.open(row.data,row.id);
  assert(item.state==="pending" && ["approve","reject"].includes(b.decision),"Esta propuesta ya se revisó.");
  let options;
  if (b.decision==="approve") {
    const {question,answer}=validateTeaching(s,item,assert);
    const next=structuredClone(s.cfg.options);
    const {target}=publication(next,question);
    if (item.link) {
      const dest=publication(next,item.link);
      assert(target===undefined && !dest.disabled && dest.current===answer,"Cambió la respuesta sugerida. Volvé a revisar el grupo.");
      if (typeof dest.target==="number") {
        const group=next.topics[dest.target];
        group.variants=[...(group.variants||[]),question];
      } else {
        next.variants={...next.variants,[dest.target]:[...formsFor(dest.target,next).slice(1),question]};
      }
    } else if (target===undefined) next.topics.push({question,answer});
    else if (typeof target==="number") next.topics[target].answer=answer;
    else {
      assert(publicAnswers.includes(target));
      next.answers={...next.answers,[target]:answer};
    }
    const parsed=settings.safeParse(next);
    assert(parsed.success,"Revisá las preguntas duplicadas o el espacio disponible en el catálogo.");
    options=parsed.data;
  }
  item.state=options?"approved":"rejected";
  item.decidedAt=Date.now();
  s.db.prepare("UPDATE proposal SET data=? WHERE id=?").run(s.seal(item,row.id),row.id);
  return options;
}

export function expireLearning(s,now) {
  expireExpressions(s,now);
  s.db.prepare("DELETE FROM observation WHERE at<?").run(now-13*week);
  s.db.prepare("DELETE FROM weekly WHERE start<?").run(now-13*week);
  for (const p of proposals(s)) {
    if (p.decidedAt && p.decidedAt < now-13*week) s.db.prepare("DELETE FROM proposal WHERE id=?").run(p.id);
  }
}
