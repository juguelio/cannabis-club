"use client";

import { useState } from "react";
import { Check, PencilLine, ThumbsDown, ThumbsUp } from "lucide-react";
import type { Feedback } from "@/lib/coco/admin";
import { Dialog } from "../dialog";
import type { Action } from "./inbox";

type Props = { chatId:string; target:string; feedback?:Feedback; busy:boolean; act:Action };
const reasons = [
  ["other","La respuesta es incorrecta o incompleta"],
  ["context","Perdió el contexto"],
  ["repeat","Repitió una respuesta"],
  ["sensitive","Debió derivar la consulta al equipo"],
];

export function FeedbackButtons({ chatId, target, feedback, busy, act }:Props) {
  const [saved,setSaved]=useState<Feedback>();
  const current=(saved?.version??0)>(feedback?.version??0) ? saved : feedback;
  const [mode,setMode]=useState<"teach"|"bad"|null>(null);
  const [reason,setReason]=useState(current?.reason??"other");
  const [question,setQuestion]=useState("");
  const [answer,setAnswer]=useState("");
  const [general,setGeneral]=useState(false);
  const [error,setError]=useState("");
  const teach=mode==="teach";
  const submit=async (vote:"good"|"bad"|"teach")=>{
    const res=await act({action:"feedback",chatId,target,version:current?.version??0,vote,reason,
      ...(vote==="teach" ? {question,answer,general} : {})},
      vote==="teach" ? "Propuesta enviada a revisión" : "Evaluación guardada",vote==="good" ? undefined : setError);
    if (res) {
      setSaved(res.feedback);
      setMode(null);
      setQuestion(""); setAnswer(""); setGeneral(false);
    }
  };
  if (current?.proposed) return <div className="cc-evaluated"><Check />Corrección registrada</div>;
  return <div className="cc-feedback" role="group" aria-label="Evaluar respuesta de Coco">
    <button type="button" disabled={busy || current?.vote==="good"} aria-label="Buena respuesta" title="Buena respuesta"
      aria-pressed={current?.vote==="good"} onClick={()=>submit("good")}><ThumbsUp /></button>
    <button type="button" disabled={busy} aria-label="Respuesta incorrecta" title="Respuesta incorrecta"
      aria-pressed={current?.vote==="bad"} onClick={()=>setMode("bad")}><ThumbsDown /></button>
    <button type="button" disabled={busy} onClick={()=>setMode("teach")}><PencilLine />Corregir y enseñar</button>
    {mode && <Dialog open onClose={()=>{setError("");setMode(null);}} title={teach?"Corregir y enseñar":"Respuesta incorrecta"} labelledBy={"cc-fb-"+target}>
      <form onSubmit={e=>{ e.preventDefault(); void submit(mode); }}>
        <div className="dlg-body cc-fb-form">
          <label><span className="label">¿Qué pasó?</span>
            <select className="input" value={reason} onChange={e=>setReason(e.target.value)}>
              {reasons.map(([value,text])=><option value={value} key={value}>{text}</option>)}
            </select>
          </label>
          {teach ? <>
            <p>Escribí un ejemplo que sirva para cualquier persona. Evitá copiar el chat, nombres, teléfonos, documentos y datos de la cuenta.</p>
            <label><span className="label">Pregunta general</span>
              <input type="text" className="input" required minLength={4} maxLength={120} placeholder="¿Qué días abre la secretaría?"
                value={question} onChange={e=>setQuestion(e.target.value)} /></label>
            <label><span className="label">Respuesta propuesta</span>
              <textarea className="textarea" rows={4} required minLength={4} maxLength={600} placeholder="Redactá una respuesta pública con el tono del Club."
                value={answer} onChange={e=>setAnswer(e.target.value)} /></label>
            <label className="cc-consent"><input type="checkbox" required checked={general} onChange={e=>setGeneral(e.target.checked)} />
              Revisé que el ejemplo no incluya información personal.</label>
            <p>Administración revisará la propuesta antes de que Coco pueda usarla. No se enviará nada al chat.</p>
          </> : <p>Esto registra un error para el informe. No envía mensajes, deriva el chat ni cambia el modo de atención.</p>}
          {error && <p role="alert" className="cc-error">{error}</p>}
        </div>
        <div className="dlg-foot">
          <button type="button" className="btn btn-quiet" disabled={busy} onClick={()=>{setError("");setMode(null);}}>Cancelar</button>
          <button className="btn" type="submit" disabled={busy || (teach && (!general || !question.trim() || !answer.trim()))}>
            {teach?"Proponer corrección":"Marcar incorrecta"}
          </button>
        </div>
      </form>
    </Dialog>}
  </div>;
}
