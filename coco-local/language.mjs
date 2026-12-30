import { clarification, correctsMeaning, expressionKey, hintQuestion, interpretation, isMeaning, meaningQuestion } from "../src/lib/coco/language.ts";
import { contextLifetime } from "../src/lib/coco/portal.ts";
import { portalLookup } from "./library.mjs";

const lifetime=60*86400000;
const idFor=(s,key)=>s.hash("expresion/"+key);
const valid=key=>typeof key==="string" && !!key && expressionKey(key)===key;
export const localTopic=meaning=>meaning==="stock" ? "disponibilidad" : meaning;

export function initExpressions(s) {
  s.db.exec("CREATE TABLE IF NOT EXISTS expression(id TEXT PRIMARY KEY, updated INTEGER NOT NULL, data BLOB NOT NULL)");
}

function read(s,key) {
  const id=idFor(s,key);
  const row=s.db.prepare("SELECT data FROM expression WHERE id=?").get(id);
  const entry=row ? s.open(row.data,id) : {key,revision:0,signals:[]};
  entry.signals=entry.signals.filter(x=>x.at>Date.now()-lifetime);
  return entry;
}
function save(s,entry) {
  const id=idFor(s,entry.key);
  entry.revision++;
  s.db.prepare("INSERT OR REPLACE INTO expression VALUES(?,?,?)").run(id,Date.now(),s.seal(entry,id));
}

// Cada origen puede aportar una sola señal por expresión. El identificador
// cambia entre expresiones, nunca sale del registro cifrado y caduca.
export function learn(s,key,source,meaning,at=Date.now()) {
  if (!valid(key) || !source || (meaning!==null && !isMeaning(meaning))) return;
  const entry=read(s,key);
  if (entry.blocked || entry.manual || entry.ask || at<=(entry.clearedAt||0)) return;
  const tag=s.hash("aclaracion/"+key+"/"+source);
  const prior=entry.signals.find(x=>x.tag===tag);
  if (prior && prior.at>at) return;
  if (!meaning && prior?.at!==at) return;
  entry.signals=entry.signals.filter(x=>x.tag!==tag);
  if (meaning) entry.signals.push({tag,meaning,at});
  if (entry.signals.length>32) entry.signals.shift();
  save(s,entry);
}

function summary({key,revision,manual,blocked,ask,signals}) {
  const votes={};
  for (const x of signals) votes[x.meaning]=(votes[x.meaning]||0)+1;
  return {key,revision,manual,votes,ask,...(ask?{}:interpretation(votes,manual,blocked))};
}
export function expressions(s) {
  return s.db.prepare("SELECT id,data FROM expression ORDER BY updated DESC").all()
    .map(row=>s.open(row.data,row.id))
    .map(entry=>summary({...entry,signals:entry.signals.filter(x=>x.at>Date.now()-lifetime)}))
    .filter(x=>x.direct || x.hint || x.conflict || x.blocked || x.ask);
}
export function expireExpressions(s,now) {
  for (const row of s.db.prepare("SELECT id,data FROM expression").all()) {
    const entry=s.open(row.data,row.id);
    const signals=entry.signals.filter(x=>x.at>now-lifetime);
    if (!signals.length && !entry.manual && !entry.blocked && !entry.ask) s.db.prepare("DELETE FROM expression WHERE id=?").run(row.id);
    else if (signals.length!==entry.signals.length) save(s,{...entry,signals});
  }
}
export function decideExpression(s,cmd,assert) {
  assert(valid(cmd.expression),"Revisá la expresión.");
  const entry=read(s,cmd.expression);
  assert(entry.revision>0 && entry.revision===cmd.version,"La expresión cambió. Revisala de nuevo.");
  assert(isMeaning(cmd.decision) || ["block","reset","ask"].includes(cmd.decision));
  entry.ask=cmd.decision==="ask";
  entry.manual=isMeaning(cmd.decision) ? cmd.decision : undefined;
  entry.blocked=cmd.decision==="block";
  if (entry.blocked || cmd.decision==="reset") {
    entry.signals=[];
    entry.clearedAt=Date.now();
  }
  save(s,entry);
}

// Este intercambio interno solo acepta una expresión normalizada y un tema
// cerrado. La web nunca puede fijar una decisión del equipo por este medio.
export function portalExpression(s,b,actor,assert) {
  assert(actor.role==="OPERADOR" && actor.id==="coco-vocabulario");
  assert(valid(b.key) || (!b.key && b.lookup && !b.signal));
  if (b.signal) {
    const {origin,meaning,at}=b.signal;
    assert(typeof origin==="string" && /^[0-9a-f]{64}$/.test(origin));
    assert(isMeaning(meaning) || meaning===null);
    assert(Number.isSafeInteger(at) && at<=Date.now()+60000 && at>Date.now()-lifetime);
    learn(s,b.key,"portal/"+origin,meaning,at);
  }
  const {direct,hint,conflict,blocked}=b.key?summary(read(s,b.key)):{};
  const lesson=b.lookup?portalLookup(s.cfg.options,b.lookup,direct,assert):undefined;
  return {direct,hint,conflict,blocked,lesson};
}

// Solo el mensaje de Coco inmediatamente anterior, confirmado en este chat,
// puede vincular una aclaración con una expresión. No aprende de un «gracias»,
// de una pregunta distinta, de un mensaje manual ni de un borrador editado.
export function previousExpression(s,c,body) {
  const row=s.db.prepare("SELECT id,data,status FROM msg WHERE chat=? AND seq<(SELECT seq FROM msg WHERE id=? AND chat=?) ORDER BY seq DESC LIMIT 1").get(c.id,c.last,c.id);
  if (!row || !["sent","delivered","read","test"].includes(row.status)) return;
  const m=s.message(row);
  const approved=m.source==="admin" && m.draftId;
  if (!m.expression || (!approved && (m.source!=="coco" || m.time<(c.enabledAt||0))) || Date.now()-m.time>contextLifetime) return;
  if (m.topic!=="lenguaje" && !correctsMeaning(body)) return;
  const {key,hint,revision}=m.expression;
  if (!valid(key)) return;
  const current=read(s,key);
  if (current.blocked || current.manual || m.time<=(current.clearedAt||0)) return;
  if (current.revision!==revision && (!current.signals.length || (hint && summary(current).hint!==hint && summary(current).direct!==hint))) return;
  const meaning=clarification(body,hint);
  if (meaning) return {key,meaning};
}

export function interpretExpression(s,body) {
  const key=expressionKey(body);
  if (!key) return;
  const {direct,hint,revision,blocked}=summary(read(s,key));
  if (blocked) return;
  const expression={key,revision,hint};
  if (direct) return {expression,direct};
  const answer=hint ? hintQuestion(hint) : meaningQuestion;
  return {expression,answer,category:"tema",topic:"lenguaje"};
}
