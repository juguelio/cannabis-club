"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { BookOpen, Bot, ChartNoAxesCombined, Check, ClipboardCheck, FlaskConical, Languages, MessageSquareText, PencilLine, RotateCcw, Send, X } from "lucide-react";
import type { Inbox, Proposal } from "@/lib/coco/admin";
import type { Controls } from "./inbox";
import { Catalog } from "./catalog";
import { Performance } from "./performance";
import { QualityBoard } from "./quality-board";
import { meanings, type Expression, type Meaning } from "@/lib/coco/language";

const sections=[
  {name:"Para mejorar",icon:ClipboardCheck},
  {name:"Conocimiento",icon:BookOpen},
  {name:"Vocabulario",icon:Languages},
  {name:"Correcciones",icon:PencilLine},
  {name:"Simulador",icon:FlaskConical},
  {name:"Rendimiento",icon:ChartNoAxesCombined},
];
type Simulation = { data:Inbox; simulation:string; setSimulation:(id:string)=>void };
type Props = Controls & Simulation & { section:string; select:(value:string)=>void; openChat:(id:string)=>void };
export function LearningCenter(props:Props) {
  const {section,select,config}=props;
  const pending=config.learning?.proposals.filter(p=>p.state==="pending").length;
  return <section className="cc-learning">
    <nav aria-label="Centro de aprendizaje" className="cc-learning-nav">
      {sections.map(({name,icon:Icon})=><button key={name} aria-current={section===name?"page":undefined} onClick={()=>select(name)}>
        <Icon />{name}{name==="Correcciones" && !!pending && <span className="cc-count">{pending}</span>}
      </button>)}
    </nav>
    {section==="Para mejorar" ? <QualityBoard learning={config.learning} select={select}/> :
     section==="Conocimiento" ? <Catalog {...props} key={JSON.stringify(config.options)} /> :
     section==="Simulador" ? <Simulator {...props} /> :
     !config.learning ? <p role="status" className="cc-loading">Consultando el Centro de aprendizaje en la Mac…</p> :
     section==="Vocabulario" ? <Vocabulary {...props} items={config.learning.expressions ?? []}/> :
     section==="Correcciones" ? <Corrections {...props} items={config.learning.proposals}/> :
       <Performance learning={config.learning} review={()=>select("Correcciones")} openChat={props.openChat} />}
  </section>;
}

const terms: Record<Meaning,string>={stock:"Stock disponible",pedidos:"Pedidos activos",historial:"Historial de pedidos"};

function Vocabulary({items,act,busy}:Controls & {items:Expression[]}) {
  const [filter,setFilter]=useState("");
  const matches=items.filter(x=>x.key.includes(filter.trim().toLowerCase()));
  return <div className="cc-config">
    <section className="panel cc-section">
      <h2 className="panel-title cc-row"><Languages/>Vocabulario del Club</h2>
      <p>WhatsApp y el portal comparten formas de preguntar. Una aclaración permite sugerir el tema.
        Con dos fuentes distintas que coinciden, Coco lo consulta directamente. Si hay desacuerdo, vuelve a preguntar.</p>
      <p>Cada chat de WhatsApp o cuenta del portal cuenta una sola vez por expresión. Las aclaraciones duran 60 días.
        Una decisión de administración tiene prioridad hasta que la cambies.
        Cada consulta vuelve a verificar la cuenta y los datos actuales.</p>
      <input className="input" aria-label="Filtrar expresiones" placeholder="Buscar una expresión" value={filter}
        onChange={e=>setFilter(e.target.value)}/>
    </section>
    {!matches.length && <p className="panel cc-section">{items.length?"No hay coincidencias.":"Cuando alguien aclare una expresión nueva, vas a poder revisarla acá."}</p>}
    {matches.map(item=><ExpressionRow key={item.key+"/"+item.revision} item={item} act={act} busy={busy}/>)}
  </div>;
}

function ExpressionRow({item,act,busy}: Pick<Controls,"act"|"busy"> & {item:Expression}) {
  const [decision,change]=useState("");
  const topic=item.direct ?? item.hint;
  const status=item.blocked?"Bloqueada":item.manual?"Fijada por el equipo":item.conflict?"En desacuerdo":item.direct?"Automática":"Pide confirmación";
  const save=async()=>{
    const result=await act({action:"decide",expression:item.key,version:item.revision,decision},
      decision==="reset"?"Asociación eliminada":"Vocabulario actualizado");
    if (result) change("");
  };
  return <article className="panel cc-section cc-proposal">
    <div className="cc-between">
      <h3 className="panel-title">«{item.key}»</h3>
      <span className={"chip "+(item.direct?"chip-ok":"chip-warn")}>{status}</span>
    </div>
    {topic && <p>{item.direct?"Coco consulta ":"Coco pregunta si se trata de "}<strong>{meanings[topic]}</strong>.</p>}
    {item.conflict && <p>Hay interpretaciones distintas. Coco pide que aclaren el tema.</p>}
    {!!Object.keys(item.votes).length && <p>{(Object.keys(item.votes) as Meaning[]).map(k=>terms[k]+" · "+item.votes[k]).join(" / ")}</p>}
    <label>
      <span className="label">Decisión para los próximos chats</span>
      <select className="input" value={decision} onChange={e=>change(e.target.value)} disabled={busy}>
        <option value="">Elegí una acción</option>
        {Object.entries(terms).map(([key,title])=><option key={key} value={key}>Fijar en {title}</option>)}
        <option value="block">Borrar señales y bloquear esta expresión</option>
        <option value="reset">Borrar asociación y volver a aprender</option>
      </select>
    </label>
    {decision && <div className="cc-row cc-decision">
      <button type="button" className="btn btn-sm btn-quiet" disabled={busy} onClick={()=>change("")}>Cancelar</button>
      <button type="button" className="btn btn-sm" disabled={busy} onClick={save}><Check/>Confirmar decisión</button>
    </div>}
  </article>;
}

const date=new Intl.DateTimeFormat("es-AR",{timeZone:"America/Argentina/Buenos_Aires",day:"numeric",month:"short",year:"numeric"});
function Corrections({items,config,act,busy}:Controls & {items:Proposal[]}) {
  const [history,showHistory]=useState(false);
  const [confirm,setConfirm]=useState("");
  const pending=items.filter(p=>p.state==="pending");
  const list=history ? items.filter(p=>p.state!=="pending") : pending;
  const decide=async (proposalId:string,decision:"approve"|"reject")=>{
    const result=await act({action:"decide",proposalId,revision:config.revision,decision},
      decision==="approve" ? "Respuesta aprobada y guardada en Conocimiento" : "Propuesta descartada");
    if (result) setConfirm("");
  };
  return <div className="cc-config">
    <section className="panel cc-section">
      <div className="cc-between">
        <h2 className="panel-title cc-row"><ClipboardCheck />Revisión de propuestas</h2>
        <div className="cc-filters">
          <button aria-pressed={!history} onClick={()=>showHistory(false)}>Pendientes ({pending.length})</button>
          <button aria-pressed={history} onClick={()=>showHistory(true)}>Historial</button>
        </div>
      </div>
      <p>Revisá que la información sea pública y correcta. Solo una aprobación cambia lo que Coco puede responder en futuras consultas.</p>
    </section>
    {!list.length && <div className="panel cc-learning-empty"><ClipboardCheck />
      <h3>{history?"Todavía no hay decisiones":"No hay propuestas pendientes"}</h3>
      <p>{history ? "Acá vas a ver las últimas decisiones del equipo." : "En un chat, tocá «Corregir y enseñar» debajo de una respuesta de Coco para proponer un cambio."}</p>
    </div>}
    {list.map(item=>{
      const token=item.id+"/"+config.revision;
      return <article className="panel cc-section cc-proposal" key={item.id}>
        <div className="cc-between">
          <span className="cc-row">{item.source==="team"?<PencilLine/>:<Bot/>}{item.source==="team"?"Equipo del Club":"Sugerencia semanal"} · {date.format(item.at)}</span>
          <span className={"chip "+(item.state==="pending"?"chip-warn":item.state==="approved"?"chip-ok":"")}>
            {item.state==="pending" ? item.title?"Cambio en un grupo":"Nueva respuesta" : item.state==="approved"?"Aprobada":"Descartada"}
          </span>
        </div>
        <h3 className="panel-title">{item.question}</h3>
        {item.link ? <p>Agregar esta pregunta como variante de «{item.link}». Conserva el texto del grupo.</p> :
          item.title && <p>El cambio alcanzará a todas las variantes de «{item.title}». {item.disabled && "La respuesta seguirá desactivada."}</p>}
        <div className={item.current?"cc-pair":"cc-config"}>
          {item.current && <div className="cc-inset"><strong>Respuesta actual</strong><p>{item.current}</p></div>}
          <div className="cc-inset cc-proposed"><strong>Propuesta</strong><p>{item.answer}</p></div>
        </div>
        {item.protected && <p role="alert">El tema cambió o está protegido. Revisalo en Conocimiento.</p>}
        {item.state==="pending" && <div className="cc-row cc-decision">
          {confirm===token ? <>
            <span>Se aplicará al catálogo sin enviar mensajes.</span>
            <button className="btn btn-sm btn-quiet" disabled={busy} onClick={()=>setConfirm("")}>Cancelar</button>
            <button className="btn btn-sm" disabled={busy} onClick={()=>decide(item.id,"approve")}><Check/>Confirmar aprobación</button>
          </> : <>
            <button className="btn btn-quiet btn-sm" disabled={busy} onClick={()=>decide(item.id,"reject")}><X/>Descartar</button>
            <button className="btn btn-sm" disabled={busy || item.protected} onClick={()=>setConfirm(token)}><Check/>Aprobar</button>
          </>}
        </div>}
      </article>;
    })}
  </div>;
}

const examples=["¿Qué onda el catálogo?", "¿Cómo me anoto?", "¿Qué pasa después de completar la solicitud?", "Quiero hablar con una persona"];
function Simulator({simulation,setSimulation,data,act,busy}:Controls & Simulation) {
  const [text,setText]=useState("");
  const chat=simulation && data.selected===simulation ? data.chats.find(c=>c.id===simulation && c.test) : undefined;
  const waiting=!!simulation && data.selected!==simulation;
  const log=useRef<HTMLDivElement>(null);
  const last=data.messages.at(-1)?.id;
  useLayoutEffect(()=>{
    if (log.current) log.current.scrollTop=log.current.scrollHeight;
  },[last,chat?.handoff,chat?.queued]);
  const send=async (body:string)=>{
    if (!body.trim() || waiting || busy || chat?.queued || chat?.handoff) return;
    const result=await act({action:"simulate",body,simulator:true,chatId:chat?.id});
    if (result?.chatId) {
      setSimulation(result.chatId);
      setText("");
    }
  };
  const reset=async()=>{
    if (chat && !await act({action:"removeTest",chatId:chat.id,revision:chat.revision})) return;
    setSimulation(""); setText("");
  };
  const disabled=!!(waiting || busy || chat?.queued || chat?.handoff);
  return <section className="panel cc-section cc-sim">
    <div className="cc-between">
      <h2 className="panel-title cc-row"><FlaskConical />Simulador</h2>
      <button className="btn btn-quiet btn-sm" disabled={busy || waiting || (!simulation && !text)} onClick={reset}><RotateCcw />Reiniciar prueba</button>
    </div>
    <p>Probá las respuestas aprobadas con un contacto ficticio. No consulta cuentas ni envía mensajes a WhatsApp. La prueba queda en Chats hasta que la reinicies o elimines y no suma a los indicadores.</p>
    <div ref={log} className="cc-sim-log" role="log" aria-label="Simulación">
      {!chat && !waiting && <div className="cc-learning-empty"><MessageSquareText /><h3>Empezá una conversación</h3><p>Usá una de las preguntas de ejemplo o escribí la tuya.</p></div>}
      {chat && data.messages.map(m=><div key={m.id} className="cc-bubble" data-source={m.source}>
        <strong>{m.source==="in"?"Vos":"Coco"}</strong><p>{m.body}</p>
      </div>)}
      {(waiting || chat?.queued) && <span role="status">Coco está preparando la respuesta…</span>}
      {chat?.handoff && <div className="cc-inset">Intervención del equipo · {chat.handoff}. Reiniciá para probar otra conversación.</div>}
    </div>
    <div className="cc-filters">{examples.map(e=><button key={e} disabled={disabled} onClick={()=>send(e)}>{e}</button>)}</div>
    <form className="cc-row" onSubmit={e=>{e.preventDefault();void send(text);}}>
      <input className="input" value={text} aria-label="Consulta simulada" placeholder="Escribí una pregunta sin datos reales" maxLength={1000} onChange={e=>setText(e.target.value)} />
      <button className="btn" disabled={disabled || !text.trim()}><Send/>Probar</button>
    </form>
  </section>;
}
