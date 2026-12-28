"use client";

import { useState } from "react";
import { Check, MessageSquareText, Plus, Save, Trash2 } from "lucide-react";
import type { TopicUsage } from "@/lib/coco/admin";
import { formsFor, normalize, publicAnswers, questionIndex, questionKey, settings, type Options } from "@/lib/coco/rules";
import type { Controls } from "./inbox";

function Usage({ value }: { value?: TopicUsage }) {
  if (!value?.count) return <small>Sin consultas registradas</small>;
  const date = value.at && new Date(value.at).toLocaleDateString("es-AR", { timeZone:"America/Argentina/Buenos_Aires", day:"numeric", month:"short" });
  return <small>{value.count} {value.count === 1 ? "consulta" : "consultas"}{date ? " · Última el " + date : ""}</small>;
}

function Switch({ label, on, change }: { label:string; on:boolean; change:()=>void }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label}
    className="cc-topic-switch" onClick={change}>
    <span aria-hidden="true">{on && <Check size={13} />}</span>{on ? "Activa" : "Desactivada"}
  </button>;
}

function Variants({question,values,change}:{question:string; values:string[]; change:(next:string[])=>void}) {
  const count=values.filter(v=>v.trim()).length;
  return <details className="cc-variants">
    <summary>Otras formas de preguntar ({count})</summary>
    <label>
      <span className="hint">Una por renglón, hasta 12 por respuesta. Podés incluir lunfardo y abreviaturas.</span>
      <textarea rows={Math.min(8,Math.max(3,count+1))} className="textarea" aria-label={"Variantes de "+question}
        placeholder="Por ejemplo, ¿qué onda los horarios?" value={values.join("\n")} onChange={e=>change(e.target.value.split("\n"))}/>
    </label>
  </details>;
}

export function Catalog({ config, act, busy }: Controls) {
  const catalog = config.catalog;
  const [opt,set] = useState(config.options);
  const [error,setError] = useState("");
  const [filter,select] = useState("Respuestas");
  const disabled = opt.disabled ?? [];
  const dirty = JSON.stringify(opt) !== JSON.stringify(config.options);
  const update = (patch: Partial<Options>) => { set({...opt,...patch}); setError(""); };
  type Item = Options["topics"][number];
  const edit = (i:number, patch: Partial<Item>) => update({topics:opt.topics.map((t,j)=>i===j ? {...t,...patch} : t)});
  const add = (question="") => {
    update({topics:[{question,answer:""},...opt.topics]});
    select("Respuestas");
    requestAnimationFrame(()=>document.getElementById(question ? "cc-answer-0" : "cc-question-0")?.focus());
  };
  const save = async () => {
    const result = settings.safeParse(opt);
    if (!result.success) {
      const issue = result.error.issues[0];
      setError(issue.code === "custom" ? issue.message : issue.path.includes("variants") ?
        "Usá hasta 12 variantes de 130 caracteres cada una." : "Completá la pregunta y el texto de cada respuesta.");
      return;
    }
    await act({action:"configure",revision:config.revision,options:result.data},"Catálogo guardado");
  };
  if (!catalog) return <div className="panel cc-section" role="status">Consultando el catálogo de la Mac…</div>;
  const index=questionIndex(opt).index;
  const pending=catalog.pending.filter(p=>!index.has(questionKey(p.question)));
  const variantsFor=(id:string)=>formsFor(id,opt).slice(1);
  const editBase=(id:string,variants:string[])=>update({variants:{...opt.variants,[id]:variants}});
  const associate=(value:string,question:string)=>{
    if (!value) return;
    const [kind,key]=value.split(":");
    if (kind==="base") editBase(key,[...variantsFor(key),question]);
    else {
      const i=Number(key);
      edit(i,{variants:[...(opt.topics[i].variants||[]),question]});
    }
  };
  const full = opt.topics.length>=20;
  return <div className="cc-config cc-catalog">
    <section className="panel cc-section">
      <div className="cc-between">
        <h2 className="panel-title cc-row"><MessageSquareText size={20} />Preguntas y respuestas</h2>
        <button type="button" className="btn btn-sm" disabled={busy || full} onClick={()=>add()}><Plus />Agregar respuesta</button>
      </div>
      <p>Una respuesta puede tener varias preguntas. En <strong>Otras formas de preguntar</strong> agregá las frases que usa la gente. Si desactivás la respuesta, Coco lo explica con cortesía y sigue atendiendo el chat.</p>
      <div className="cc-filters" aria-label="Ver preguntas">
        {["Respuestas","Para revisar","Actividad"].map(f=><button key={f} aria-pressed={filter===f} onClick={()=>select(f)}>
          {f}{f==="Para revisar" && pending.length>0 ? " ("+pending.length+")" : ""}
        </button>)}
      </div>
      {full && <p className="hint">Llegaste al límite de 20 respuestas personalizadas.</p>}
    </section>
    {filter==="Respuestas" && <>
      {opt.topics.length>0 && <section className="panel cc-section">
        <h3 className="panel-title">Respuestas del Club</h3>
        {opt.topics.map((t,i)=>{
          const original=config.options.topics.findIndex(v=>normalize(v.question)===normalize(t.question));
          return <div className="cc-topic" key={i}>
            <div className="cc-between">
              <Usage value={catalog.custom[original]} />
              <span className="cc-row">
                <Switch label={t.question || "Respuesta "+(i+1)} on={t.enabled!==false} change={()=>edit(i,{enabled:t.enabled===false})} />
                <button className="cc-icon" aria-label={"Quitar respuesta "+(i+1)} onClick={()=>update({topics:opt.topics.filter((_,j)=>j!==i)})}><Trash2 /></button>
              </span>
            </div>
            <input className="input" id={"cc-question-"+i} aria-label={"Pregunta "+(i+1)} maxLength={1000}
              placeholder="Pregunta frecuente" value={t.question} onChange={e=>edit(i,{question:e.target.value})}/>
            <textarea className="textarea" id={"cc-answer-"+i} rows={3} aria-label={"Texto aprobado "+(i+1)} maxLength={1000}
              placeholder="Escribí la respuesta pública que Coco puede enviar" value={t.answer} onChange={e=>edit(i,{answer:e.target.value})}/>
            <Variants question={t.question||"respuesta "+(i+1)} values={t.variants??[]} change={variants=>edit(i,{variants})}/>
          </div>;
        })}
      </section>}
      <section className="panel cc-section">
        <h3 className="panel-title">Respuestas de Coco</h3>
        <p>Para las consultas personales se muestra qué responde Coco, sin incluir los datos de ningún socio.</p>
        {catalog.base.map(t=><div key={t.id} className="cc-topic">
          <div className="cc-between"><strong>{t.question}</strong>
            <Switch label={t.question} on={!disabled.includes(t.id)} change={()=>update({
              disabled:disabled.includes(t.id) ? disabled.filter(id=>id!==t.id) : [...disabled,t.id],
            })}/>
          </div>
          <p>{t.answer}</p>
          {publicAnswers.map(key=>key===t.id && config.options.answers?.[key] &&
            <div key={key}>{opt.answers?.[key] ?
              <button className="cc-link" onClick={()=>{
                const answers={...opt.answers};
                delete answers[key];
                update({answers});
              }}>Restaurar respuesta original</button> :
              <small>Al guardar se restaurará la respuesta original de Coco.</small>}</div>)}
          <Variants question={t.question} values={variantsFor(t.id)} change={values=>editBase(t.id,values)}/>
          <Usage value={t}/>
        </div>)}
      </section>
    </>}
    {filter==="Para revisar" && <section className="panel cc-section">
      <h3 className="panel-title">Preguntas sin respuesta aprobada</h3>
      <p>Asociá cada pregunta a una respuesta existente o prepará una nueva. Guardá el catálogo para confirmar los cambios. Evitá incluir información personal.</p>
      {!pending.length && <p className="cc-inset">Todavía no hay preguntas nuevas para revisar.</p>}
      {pending.map(p=><div key={p.question} className="cc-topic">
        <div className="cc-between"><strong>{p.question}</strong><Usage value={p}/></div>
        <p>Coco respondió «{p.answer}»</p>
        <label><span className="label">Asociar a una respuesta existente</span>
          <select className="input" aria-label={"Asociar "+p.question} value="" onChange={e=>associate(e.target.value,p.question)}>
            <option value="">Elegí la pregunta principal</option>
            {opt.topics.map((t,i)=><option key={i} disabled={!t.question.trim() || (t.variants?.length||0)>=12} value={"club:"+i}>{t.question}</option>)}
            {catalog.base.map(t=><option key={t.id} disabled={variantsFor(t.id).length>=12} value={"base:"+t.id}>{t.question}</option>)}
          </select>
        </label>
        <button className="btn btn-sm btn-quiet" disabled={busy||full} onClick={()=>add(p.question)}>Preparar respuesta nueva</button>
      </div>)}
    </section>}
    {filter==="Actividad" && <section className="panel cc-section">
      <h3 className="panel-title">Respuestas de cortesía y avisos</h3>
      <p>Se cuentan los envíos automáticos desde la incorporación del catálogo. Las simulaciones y las conversaciones privadas no se copian acá.</p>
      {!catalog.system.length && <p className="cc-inset">Todavía no se enviaron avisos.</p>}
      {catalog.system.map(t=><div key={t.id} className="cc-topic">
        <div className="cc-between"><strong>{t.question}</strong><Usage value={t}/></div>
        <p>{t.answer}</p>
      </div>)}
    </section>}
    <div className="cc-save panel">
      {error ? <span role="alert">{error}</span> : <span>{dirty ? "Tenés cambios sin guardar." : "El catálogo se actualiza con las consultas nuevas."}</span>}
      <button type="button" className="btn" disabled={busy || !dirty} onClick={save}><Save />Guardar catálogo</button>
    </div>
  </div>;
}
