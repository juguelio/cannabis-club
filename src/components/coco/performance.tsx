"use client";

import { useState } from "react";
import { ArrowRight, CalendarDays, ChartNoAxesCombined, Check, CircleAlert } from "lucide-react";
import type { Learning, Report } from "@/lib/coco/admin";

const date=new Intl.DateTimeFormat("es-AR",{timeZone:"America/Argentina/Buenos_Aires",day:"numeric",month:"short",year:"numeric"});
const format=new Intl.NumberFormat("es-AR",{maximumFractionDigits:2});
const period=(r:Report)=>date.format(r.start)===date.format(r.end-1)?date.format(r.start):date.format(r.start)+" – "+date.format(r.end-1);
const when=new Intl.DateTimeFormat("es-AR",{timeZone:"America/Argentina/Buenos_Aires",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
const metrics=[
  {title:"Borradores sin cambios",goal:"≥ 85 %",test:(v:number)=>v>=85,counts:(r:Report)=>[r.accepted,r.drafts],
    detail:"Envíos idénticos al borrador sobre todos los borradores preparados, incluidos los no enviados."},
  {title:"Automáticas incorrectas",goal:"< 2 %",test:(v:number)=>v<2,counts:(r:Report)=>[r.wrong,r.rated],
    detail:"Respuestas marcadas como incorrectas o corregidas sobre las automáticas evaluadas. Las que nadie calificó quedan afuera."},
  {title:"Respuestas repetidas",goal:"< 1 %",test:(v:number)=>v<1,counts:(r:Report)=>[r.repeated,r.auto],
    detail:"Automáticas marcadas como repetidas o que coinciden con una de las últimas cuatro respuestas del mismo chat en 24 horas."},
  {title:"Consultas sensibles derivadas",goal:"100 %",test:(v:number)=>v===100,counts:(r:Report)=>[r.routed,r.sensitive],
    detail:"Pedidos de atención humana y derivaciones configuradas que quedaron a cargo del equipo. Incluye como fallas los casos marcados «Debió derivar». No mide casos sin detectar."},
  {title:"Tiempo medio del motor",goal:"< 10 s",test:(v:number)=>v<10,counts:(r:Report)=>[r.duration,r.samples],time:true,
    detail:"Desde el inicio del procesamiento hasta obtener la respuesta o el borrador, incluidas las reglas locales. Excluye la cola, la demora configurada y WhatsApp."},
];
type Metric=typeof metrics[number];
function value(m:Metric,r?:Report|null) {
  if (!r) return null;
  const [n,d]=m.counts(r);
  return d ? n/d*(m.time ? .001 : 100) : null;
}
const display=(v:number|null,time?:boolean)=>v===null?"Sin datos":(v>0 && v<.01?"< 0,01":format.format(v))+(time?" s":" %");

function Ranking({title,items,empty}:{title:string;items:Report["questions"];empty:string}) {
  return <section className="panel cc-section cc-ranking">
    <h3>{title}</h3>
    {items.length ? <ol>{items.map(({text,count})=><li key={text}><span>{text}</span><b>{count}</b></li>)}</ol> : <p>{empty}</p>}
  </section>;
}

export function Performance({learning,review,openChat}:{learning:Learning;review:()=>void;openChat:(id:string)=>void}) {
  const [week,setWeek]=useState(0);
  const i=learning.reports.findIndex(r=>r.start===week);
  const current=i<0;
  const r=current?learning.current:learning.reports[i];
  const prior=current?learning.previous:learning.reports[i+1];
  return <div className="cc-config">
    <section className="panel cc-section cc-report">
      <div className="cc-between">
        <h2 className="panel-title cc-row"><ChartNoAxesCombined />Rendimiento</h2>
        <label className="cc-row"><CalendarDays aria-hidden/>
          <select className="input" aria-label="Período del informe" value={current?0:week} onChange={e=>setWeek(Number(e.target.value))}>
            <option value={0}>Semana en curso</option>
            {learning.reports.map(t=><option key={t.start} value={t.start}>{period(t)}</option>)}
          </select>
        </label>
      </div>
      <div>
        <strong>{current?"Seguimiento de la semana":"Informe semanal"} · {period(r)}</strong>
        <p>{r.since>r.start && "Medición parcial desde el "+date.format(r.since)+". "}
          {prior ? "Comparado con "+period(prior)+(prior.since>prior.start?" (parcial). ":". ") : "Todavía no hay un período anterior para comparar. "}
          Los objetivos son metas iniciales. Las pruebas internas quedan afuera.</p>
      </div>
      <div className="cc-totals">
        <div><b>{r.auto}</b>Automáticas</div><div><b>{r.rated} de {r.auto}</b>Evaluadas</div>
        <div><b>{r.drafts}</b>Borradores</div><div><b>{r.edited}</b>Enviados con cambios</div>
      </div>
      <div className="cc-metrics">
        <div className="cc-metric cc-head" aria-hidden><span>Indicador</span><span>Resultado</span><span>Semana anterior</span><span>Objetivo</span></div>
        {metrics.map(m=>{
          const v=value(m,r), before=value(m,prior);
          const [n,d]=m.counts(r);
          const ok=v!==null && m.test(v);
          return <div className="cc-metric" key={m.title}>
            <div><strong>{m.title}</strong><small>{m.time?d+" mediciones":n+" de "+d}</small></div>
            <div className="cc-result" data-state={v===null?"empty":ok?"ok":"check"}>
              <small>Resultado</small>{v!==null && (ok?<Check aria-label="Cumple"/>:<CircleAlert aria-label="Revisar"/>)}{display(v,m.time)}
            </div>
            <div><small>Semana anterior</small>{display(before,m.time)}</div>
            <div><small>Objetivo</small>{m.goal}</div>
          </div>;
        })}
      </div>
      <details className="cc-variants"><summary>Cómo se calculan los indicadores</summary>
        {metrics.map(m=><p key={m.title}><b>{m.title}</b> · {m.detail}</p>)}
      </details>
    </section>
    <div className="cc-pair">
      <Ranking title="Preguntas sin respuesta" items={r.questions} empty="Sin preguntas públicas pendientes en este período." />
      <Ranking title="Temas con más correcciones" items={r.fixes} empty="No se registraron errores ni ediciones de borradores." />
      <Ranking title="Pérdidas de contexto" items={r.lost} empty="El equipo no marcó pérdidas de contexto en este período." />
      <section className="panel cc-section cc-ranking">
        <h3>Propuestas de aprendizaje</h3>
        {r.proposed.length ? <ul>{r.proposed.map((p,j)=><li key={j}>{p.question}<small>{p.source==="team"?"Equipo":"Coco"}</small></li>)}</ul>
          : <p>Todavía no hay propuestas para esta semana.</p>}
        <button className="cc-link" onClick={review}>Revisar correcciones <ArrowRight/></button>
      </section>
    </div>
    {!!r.cases?.length && <section className="panel cc-section cc-ranking">
      <h3>Conversaciones para revisar</h3>
      <ul>{r.cases.map(c=><li key={c.chatId}>
        <span>{when.format(c.at)} · {c.topic}</span>
        <button className="cc-link" onClick={()=>openChat(c.chatId)}>Abrir chat <ArrowRight/></button>
      </li>)}</ul>
    </section>}
    <p className="panel-sub">El informe se prepara cada lunes en horario argentino y queda dentro del Club. Solo se muestran temas y preguntas públicas.
      {r.unlisted>0 && " Se omitió el texto de "+r.unlisted+" consultas por privacidad."}</p>
  </div>;
}
