"use client";

import { useEffect, useRef, useState } from "react";
import { AudioLines, CircleHelp, FileImage, Maximize2, Mic, Play, RefreshCw, X, ZoomIn, ZoomOut } from "lucide-react";
import type { ChatAttachment } from "@/lib/coco/admin";
import { cocoApi } from "@/lib/coco/client";
import "./chat-media.css";

type Props = { chatId:string; messageId:string; file:ChatAttachment };
const stateText={
  pending:"Preparando el archivo…",
  private:"Contenido temporal o de una sola visualización. Abrilo en WhatsApp.",
  expired:"El archivo ya venció. Podés buscarlo en el teléfono del Club.",
  large:"Supera los 16 MB. Abrilo en el teléfono del Club.",
  failed:"No se pudo guardar el archivo. Revisalo en WhatsApp.",
};
const kindText={audio:"Audio",voice:"Nota de voz",image:"Imagen"};
const expiresFormat=new Intl.DateTimeFormat("es-AR",{day:"numeric",month:"long",hour:"2-digit",minute:"2-digit",timeZone:"America/Argentina/Buenos_Aires"});
const sizeLabel=(n:number)=>n<1048576?Math.max(1,Math.round(n/1024))+" KB":(n/1048576).toLocaleString("es-AR",{maximumFractionDigits:1})+" MB";

async function readPart(chatId:string,messageId:string,part:number){
 const result=await cocoApi<{data:string}>("/api/coco",{body:{action:"media",chatId,messageId,part}});
 if(!result.data||result.data.length>700000)throw Error("Archivo inválido");
 return Uint8Array.from(atob(result.data),ch=>ch.charCodeAt(0));
}

function Preview({chatId,messageId}:{chatId:string;messageId:string}){
 const box=useRef<HTMLSpanElement>(null);
 const [src,setSrc]=useState("");
 useEffect(()=>{
   const node=box.current;
   if(!node)return;
   let active=true,url="";
   const load=async()=>{
     try{
       const part=await readPart(chatId,messageId,-1);
       if(!active)return;
       url=URL.createObjectURL(new Blob([part],{type:"image/jpeg"}));setSrc(url);
     }catch{/* El botón sigue permitiendo abrir la foto completa. */}
   };
   const watcher=new IntersectionObserver(([entry])=>{
     if(entry.isIntersecting){watcher.disconnect();void load()}
   });
   watcher.observe(node);
   return ()=>{active=false;watcher.disconnect();if(url)URL.revokeObjectURL(url)};
 },[chatId,messageId]);
 return <span ref={box} className="cm-preview">
    {src?
      // eslint-disable-next-line @next/next/no-img-element -- Solo existe en la memoria de este navegador.
      <img src={src} alt="Vista previa de la foto" />:<span><FileImage/>Abrir imagen</span>}
    <span className="cm-expand"><Maximize2/></span>
 </span>
}

function Viewer({src,close}:{src:string;close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [zoom,toggle]=useState(false);
 useEffect(()=>{
    const el=dialog.current;
    el?.showModal();
    return ()=>el?.close();
 },[]);
 return <dialog ref={dialog} aria-label="Imagen de WhatsApp" className="cm-view" onCancel={close} onClick={e=>{if(e.target===dialog.current)close()}}>
  <div className="cm-actions">
   <button type="button" onClick={()=>toggle(!zoom)} aria-label={zoom?"Ajustar a la pantalla":"Ampliar imagen"}>{zoom?<ZoomOut/>:<ZoomIn/>}</button>
   <button type="button" onClick={close} aria-label="Cerrar imagen"><X/></button>
  </div>
  <div className="cm-frame" data-zoom={zoom}>
   {/* eslint-disable-next-line @next/next/no-img-element -- Archivo privado descifrado localmente. */}
   <img src={src} alt="Foto de WhatsApp ampliada" onClick={()=>toggle(!zoom)} />
  </div>
 </dialog>
}

function Ready({chatId,messageId,file}:Props){
 const image=file.kind==="image";
 const [progress,setProgress]=useState<number|null>(null);
 const [failed,fail]=useState(false);
 const [src,setSrc]=useState("");
 const active=useRef(true);
 const running=useRef(false);
 const url=useRef("");
 function release(){
    if(url.current)URL.revokeObjectURL(url.current);
    url.current="";
 }
 useEffect(()=>{
    active.current=true;
    return ()=>{active.current=false;release()};
 },[]);
 function close(){release();setSrc("")}
 async function open(){
   if(running.current || !file.parts || file.parts>24)return;
   running.current=true;
   fail(false);setProgress(0);
   try{
     const chunks:BlobPart[]=[];
     let total=0;
     for(let part=0;part<file.parts;part++){
       const bytes=await readPart(chatId,messageId,part);
       if(!active.current)return;
       total+=bytes.length;chunks.push(bytes);
       setProgress(Math.floor((part+1)*100/file.parts));
     }
     if(total!==file.size)throw Error("Archivo incompleto");
     url.current=URL.createObjectURL(new Blob(chunks,{type:image?"image/jpeg":"audio/mpeg"}));
     setSrc(url.current);
   }catch{if(active.current)fail(true)}
   finally{running.current=false;if(active.current)setProgress(null)}
 }
 const description=failed?"Reintentar":image?"Abrir imagen":file.kind==="voice"?"Reproducir nota de voz":"Reproducir audio";
 return <>
   {image?<button type="button" aria-label={description} disabled={progress!==null} className="cm-photo" onClick={open}><Preview chatId={chatId} messageId={messageId}/></button>
     :src?<audio controls preload="auto" aria-label={kindText[file.kind]} src={src}
       onCanPlay={e=>{if(e.currentTarget.dataset.started)return;e.currentTarget.dataset.started="1";void e.currentTarget.play().catch(()=>{})}}
       onPlay={e=>{for(const other of document.querySelectorAll<HTMLAudioElement>(".cm-attachment audio"))if(other!==e.currentTarget)other.pause()}}
       onError={()=>{close();fail(true)}}/>
     :<button type="button" className="cm-listen" disabled={progress!==null} onClick={open} aria-label={description}>
       <span>{failed?<RefreshCw/>:<Play fill="currentColor"/>}</span>{description}</button>}
   {image && src && <Viewer src={src} close={close}/>}
   {progress!==null && <small role="status">Cargando… {progress}%</small>}
   {failed&&<small role="alert">No se pudo abrir. Volvé a intentar.</small>}
 </>;
}

export function ChatMedia({chatId,messageId,file}:Props){
 const [expired,setExpired]=useState(false);
 useEffect(()=>{
   if(!file.expires)return;
   const cutoff=file.expires;
   let timer:ReturnType<typeof setTimeout>;
   function check(){
     const wait=cutoff-Date.now();
     if(wait<=0)setExpired(true);
     else timer=setTimeout(check,Math.min(wait,86400000));
   }
   check();
   return ()=>clearTimeout(timer);
 },[file.expires]);
 const state=expired?"expired":file.state;
 const Icon=file.kind==="image"?FileImage:file.kind==="voice"?Mic:AudioLines;
 return <div className="cm-attachment">
   <div className="cm-title"><Icon/>{kindText[file.kind]}{state==="ready"&&file.size&&<small>{sizeLabel(file.size)}</small>}</div>
   {state==="ready"?<Ready file={file} messageId={messageId} chatId={chatId}/>:<div className="cm-note"><CircleHelp/>{stateText[state]}</div>}
   {state==="ready" && file.speech && <div className="cm-speech" aria-live="polite">
     {file.speech==="ready" && file.transcript ? <>
       <small>Transcripción automática</small>
       <p dir="auto">{file.transcript}</p>
     </> : <span>{file.speech==="pending" ? "Transcribiendo el audio…" :
       file.speech==="unclear" ? "No se entendió bien la voz. Escuchá el audio para verificarlo." :
       "No se pudo transcribir. Podés escuchar el audio."}</span>}
   </div>}
   {state!=="expired"&&state!=="private"&&file.caption&&<p>{file.caption}</p>}
   {state==="ready" && file.expires && <small>Disponible hasta el {expiresFormat.format(file.expires)}</small>}
 </div>
}
