import { questionKey, questionIndex, formsFor } from "../src/lib/coco/rules.ts";
import { publicTopics } from "./socios.mjs";
import { expressions } from "./language.mjs";
import { addProposal, describe, expireLearning, label, proposals, since, validateTeaching } from "./learning.mjs";

const day=86400000, week=7*day;
const argentina=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Argentina/Buenos_Aires",day:"2-digit",month:"2-digit",year:"numeric"});
export function monday(now) {
  const date=Object.fromEntries(argentina.formatToParts(now).map(p=>[p.type,p.value]));
  const local=Date.UTC(+date.year,+date.month-1,+date.day);
  return local-((new Date(local).getUTCDay()+6)%7)*day+3*3600000;
}
const top=map=>[...map].sort((a,b)=>b[1]-a[1]).slice(0,6).map(([text,count])=>({text,count}));
const bump=(map,key)=>map.set(key,(map.get(key)||0)+1);

export function summary(s,start,end) {
  const result={start,end,since:Math.max(since(s),start),auto:0,rated:0,wrong:0,repeated:0,drafts:0,accepted:0,edited:0,
    sensitive:0,routed:0,duration:0,samples:0,unlisted:0,positive:0,negative:0};
  const questions=new Map(), fixes=new Map(), lost=new Map(), cases=new Map();
  for (const row of s.db.prepare("SELECT id,data FROM observation WHERE at>=? AND at<? ORDER BY at DESC").iterate(start,end)) {
    const e=s.open(row.data,row.id);
    if (e.kind==="handoff") {
      result.sensitive++;
      if (e.routed) result.routed++;
      continue;
    }
    if (e.kind==="auto") {
      result.auto++;
      if (e.vote) result.rated++;
      if (e.vote==="bad") result.wrong++;
      if (e.repeat || e.reason==="repeat") result.repeated++;
    }
    if (e.kind==="draft") {
      result.drafts++;
      if (e.outcome==="accepted") result.accepted++;
      if (e.outcome==="edited") result.edited++;
    }
    if (e.reason==="sensitive" && e.kind!=="legacy") result.sensitive++;
    if (Number.isFinite(e.ms)) { result.duration+=e.ms; result.samples++; }
    if (e.vote==="good") result.positive++;
    if (e.vote==="bad") result.negative++;
    const topic=e.question || label(e.topic);
    if (e.outcome==="edited" || e.vote==="bad") bump(fixes,topic);
    if (e.reason==="context") {
      bump(lost,topic);
      if (e.caseKey && !cases.has(e.caseKey)) cases.set(e.caseKey,{key:e.caseKey,at:e.at,topic});
    }
    if (e.topic==="desconocida") {
      if (e.question) bump(questions,e.question);
      else result.unlisted++;
    }
  }
  const proposed=proposals(s).filter(p=>p.source==="team" && p.at>=start && p.at<end).map(p=>({question:p.question,source:p.source}));
  return {...result,questions:top(questions),fixes:top(fixes),lost:top(lost),cases:[...cases.values()],proposed};
}

// Solo las formulaciones públicas que pasaron safeQuestion. El modelo elige
// entre textos aprobados, sin chats, datos de cuenta ni acceso al canal.
async function suggest(s,report,respond) {
  const options=s.cfg.options;
  const known=questionIndex(options).index;
  const choices=[...options.topics,...publicTopics.map(t=>({...t,variants:formsFor(t.id,options).slice(1),
    answer:options.answers?.[t.id] || t.answer}))].filter(t=>!t.membersOnly && !t.draft && t.channel!=="web" && t.enabled!==false && !options.disabled.includes(t.id));
  // Las líneas de información pública ya verificadas también pueden dar
  // lugar a respuestas nuevas. No aceptar texto libre generado por el motor.
  const compiled=choices.length;
  for (const line of options.info.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).slice(0,12)) {
    if (line.length<=600 && !choices.some(t=>t.answer===line)) {
      choices.push({id:"info_"+choices.length,question:"Información pública del Club",answer:line});
    }
  }
  if (!s.online || !respond) return;
  for (const {text} of report.questions.slice(0,3)) {
    if (known.has(questionKey(text)) || s.working || [...s.chats.values()].some(c=>c.due)) continue;
    const previous=proposals(s);
    if (previous.filter(p=>p.state==="pending").length>=80 ||
      previous.some(p=>questionKey(p.question)===questionKey(text))) continue;
    try {
      const result=await respond({mode:"auto",name:options.name,style:"",info:"",topics:choices,
        context:{extractos:[],historial:[]},query:text});
      if (s.cfg.options!==options) return;
      const match=choices[result?.topic];
      if (!match || proposals(s).some(p=>questionKey(p.question)===questionKey(text))) continue;
      const item=validateTeaching(s,{question:text,answer:match.answer},ok=>{if (!ok) throw Error();});
      addProposal(s,{...item,link:result.topic<compiled ? match.question : undefined},"weekly");
      report.proposed.unshift({question:item.question,source:"weekly"});
    } catch { /* Sin una coincidencia válida, la pregunta queda para revisión humana. */ }
  }
}
export async function weekly(s,respond,now=Date.now()) {
  if (s.reporting) return;
  s.reporting=true;
  try {
    const current=monday(now);
    expireLearning(s,now);
    for (let start=Math.max(current-12*week,monday(since(s))); start<current; start+=week) {
      if (s.db.prepare("SELECT 1 FROM weekly WHERE start=?").get(start)) continue;
      const report=summary(s,start,start+week);
      if (start===current-week) await suggest(s,report,respond);
      s.db.prepare("INSERT OR IGNORE INTO weekly VALUES(?,?)").run(start,s.seal(report,"week/"+start));
    }
  } finally { s.reporting=false; }
}
export function dashboard(s,now=Date.now()) {
  const start=monday(now);
  const list=proposals(s);
  const reports=s.db.prepare("SELECT * FROM weekly ORDER BY start DESC LIMIT 12").all().map(row=>s.open(row.data,"week/"+row.start));
  const previousStart=start-week;
  // El informe en disco no copia el hilo ni guarda el número. Solo se
  // resuelven enlaces a chats que ya existen en la bandeja administrativa.
  const chatIds=new Map([...s.chats.keys()].map(id=>[s.hash("contexto/"+id),id]));
  const withCases=r=>({...r,cases:(r.cases||[]).flatMap(c=>chatIds.has(c.key) ?
    [{chatId:chatIds.get(c.key),topic:c.topic,at:c.at}] : [])});
  return {
    proposals:[...list.filter(p=>p.state==="pending"),...list.filter(p=>p.state!=="pending").slice(0,40)].map(p=>describe(s,p)),
    expressions:expressions(s),current:withCases(summary(s,start,now+1)),
    previous:since(s)<previousStart+(now-start) ? {...summary(s,previousStart,now-week+1),cases:[]} : null,
    reports:reports.map(withCases),
  };
}
