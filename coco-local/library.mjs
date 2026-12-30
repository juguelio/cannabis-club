import { createHash, randomUUID } from "node:crypto";
import { channelFor, formsFor, handoff, isClubTopic, phrases, portalTopic, questionKey, settings } from "../src/lib/coco/rules.ts";
import { knowledge } from "../src/lib/coco/knowledge.ts";
import { upgradeCommunications } from "./avisos.mjs";

// El historial guarda solo el catálogo. Deshacer nunca puede cambiar el modo
// del chat, la vinculación del teléfono, el horario ni las derivaciones.
const fields=["topics","answers","clubAnswers","variants","disabled","channels","dismissed"];
const content=options=>Object.fromEntries(fields.filter(k=>options[k]!==undefined).map(k=>[k,options[k]]));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export function initLibrary(s){
  s.db.exec("CREATE TABLE IF NOT EXISTS library_change(id TEXT PRIMARY KEY, data BLOB NOT NULL)");
}

export function libraryChanges(s){
  return s.db.prepare("SELECT id,data FROM library_change ORDER BY rowid DESC LIMIT 20").all().map(row=>{
    const {at,author,label}=s.open(row.data,row.id);
    return {id:row.id,at,author,label};
  });
}

export function recordLibrary(s,next,actor,undo=false){
  const old=content(s.cfg.options), updated=content(next);
  if (same(old,updated)) return;
  const edited=updated.topics.find(t=>!old.topics.some(x=>same(x,t)));
  const removed=old.topics.find(t=>!updated.topics.some(x=>same(x,t)));
  const group=["answers","clubAnswers","variants","channels"].flatMap(field=>{
    const before=old[field]||{},after=updated[field]||{};
    return [...new Set([...Object.keys(before),...Object.keys(after)])].filter(k=>!same(before[k],after[k]));
  })[0];
  const disabled=updated.disabled.find(k=>!old.disabled.includes(k));
  const active=old.disabled.find(k=>!updated.disabled.includes(k));
  const topic=disabled||active||group;
  const action=undo?"Cambio deshecho":!same(old.dismissed,updated.dismissed)?"Pregunta archivada":
    edited?.draft?"Borrador guardado":removed?.draft&&edited?"Tema publicado":
    disabled||edited?.enabled===false&&removed?.enabled!==false?"Tema en pausa":
    active||edited&&edited.enabled!==false&&removed?.enabled===false?"Tema reactivado":
    updated.topics.length>old.topics.length?"Tema publicado":
    updated.topics.length<old.topics.length?"Tema eliminado":"Tema actualizado";
  const item=edited||removed;
  const name=item?.title||item?.question||knowledge[topic]?.title||phrases[topic]?.[0]||"Catálogo";
  const id=randomUUID();
  const record={at:Date.now(),author:actor.name,label:action+" · "+name,before:old};
  s.db.prepare("INSERT INTO library_change VALUES(?,?)").run(id,s.seal(record,id));
  s.db.exec("DELETE FROM library_change WHERE rowid NOT IN (SELECT rowid FROM library_change ORDER BY rowid DESC LIMIT 20)");
}

export function restoreLibrary(s,id,assert){
  const row=s.db.prepare("SELECT id,data FROM library_change ORDER BY rowid DESC LIMIT 1").get();
  assert(row && row.id===id,"Cambió el historial. Revisá el último cambio.");
  const options={...s.cfg.options};
  for(const field of fields) delete options[field];
  const parsed=settings.safeParse(upgradeCommunications({...options,...s.open(row.data,id).before}));
  assert(parsed.success,"No se pudo restaurar esa versión.");
  return parsed.data;
}

// El portal ya validó la sesión. Solo recibe una respuesta publicada o una
// operación de lectura admitida. No se envía ni persiste la consulta original.
const digest=text=>createHash("sha256").update(questionKey(text)).digest("hex");
const indexes=new WeakMap();
function published(options){
  if(indexes.has(options))return indexes.get(options);
  const byText=new Map(),byTopic=new Map();
  for(const id of Object.keys(phrases)){
    const topic=portalTopic(id);
    if(!topic)continue;
    const paused=options.disabled.includes(id)||channelFor(id,options)==="wa";
    const text=isClubTopic(id)&&options.clubAnswers?.[id];
    const entry=paused?{paused:true}:{topic,...(text?{reply:{title:knowledge[id].title,text}}:{})};
    byTopic.set(topic,entry);
    for(const form of formsFor(id,options))byText.set(digest(form),entry);
  }
  for(const t of options.topics){
    if(!t.channel||t.channel==="wa"||t.draft||t.enabled===false||handoff(t.answer,options,null,true))continue;
    for(const q of [t.question,...(t.variants||[])]){
      if(!handoff(q,options))byText.set(digest(q),{reply:{title:t.title||t.question,text:t.answer}});
    }
  }
  const index={byText,byTopic};
  indexes.set(options,index);
  return index;
}
export function portalLookup(options,query,learned,assert){
  assert(query && (!query.match || /^[a-f0-9]{64}$/.test(query.match)));
  const {byText,byTopic}=published(options);
  const exact=byText.get(query.match);
  const standard=byTopic.get(query.topic);
  // Una frase exacta tiene prioridad sobre una inferencia general del Club.
  // Las reglas aprobadas del portal no envían match y las operaciones de
  // cuenta conservan su destino y sus permisos.
  if(exact && (isClubTopic(query.topic)||query.topic==="club"))return exact;
  if(standard)return standard;
  if(query.topic)return;
  return exact||byTopic.get(learned);
}
