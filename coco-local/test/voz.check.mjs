import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {Store} from "../store.mjs";
import {registered} from "../dialogo.mjs";
import {visitReply} from "../turnos.mjs";

const text="Hola Coco, decime qué variedades hay en el club hoy.";
const line="5491199999999",peer="5491100000000@s.whatsapp.net";
function fixture(t,engine=async()=>({speech:"ready",transcript:text}),mode="auto"){
  const s=new Store(":memory:",randomBytes(32).toString("base64"));
  t.after(()=>s.db.close());
  s.online=true;
  const answers=[],lookups=[];
  s.channel={state:"connected",real:true,own:line,device:"local",view:()=>({state:"connected"}),
    send:async(target,body)=>{answers.push({target,body});return randomUUID()}};
  s.cfg.options.delay=0;
  s.accounts={run:async(action,line,sender)=>{lookups.push({action,line,sender});return ["Prueba"]}};
  s.media.read=async()=>({bytes:Buffer.alloc(1600)});
  if(engine)s.media.enableSpeech(engine);
  const receive=(body,extra={})=>s.receive({body,id:randomUUID(),at:Date.now(),peer,target:peer,...extra},line);
  const id=receive("Hola");
  const c=s.chats.get(id);
  s.selectMode(c,mode,"test");
  const audio=(extra={})=>receive("Nota de voz",{media:true,attachment:{kind:"voice",state:"pending",ref:{size:1000}},...extra});
  const wait=async()=>{await s.media.drain();await s.media.drainSpeech()};
  const messages=()=>s.snapshot({chat:id},{role:"OPERADOR",id:"op"}).messages;
  return {s,id,c,receive,audio,answers,lookups,wait,messages};
}

test("Coco espera, responde una sola vez usando el teléfono de origen y borra la transcripción con el archivo",async t=>{
  let finish;
  const {s,c,audio,answers,lookups,wait,messages}=fixture(t,()=>new Promise(done=>{finish=done}));
  audio();
  await s.generate();
  await s.media.drain();
  assert.equal(messages().at(-1).attachment.speech,"pending");
  await s.generate();
  assert.equal(answers.length,0);
  const id=c.last;
  finish({speech:"ready",transcript:text});
  await wait();
  const last=messages().at(-1);
  assert.equal(last.attachment.transcript,text);
  assert.equal(last.body,"Nota de voz");
  assert.equal(c.preview,"Nota de voz");
  const row=s.db.prepare("SELECT id,data FROM msg WHERE id=?").get(id);
  assert.ok(!JSON.stringify(s.open(row.data,id)).includes(text));
  assert.equal(s.message(row).body,text);
  assert.equal(s.message(row).media,false);
  await s.generate();
  await s.generate();
  assert.equal(answers.length,1);
  assert.match(answers[0].body,/disponible Prueba/);
  assert.deepEqual(lookups,[{action:"disponibilidad",line,sender:peer.split("@")[0]}]);
  s.media.purge(last.attachment.expires);
  assert.equal(s.message(row).media,true);
  assert.equal(messages()[1].attachment.transcript,undefined);
});

test("reconoce variantes habladas sin extender el acceso a solicitudes de terceros",()=>{
  assert.equal(registered("Hola Coco, decirme qué variedades hay en el Club hoy."),"disponibilidad");
  assert.equal(registered("Hola, Coco. Decime qué variedad es ahí en el club hoy."),"disponibilidad");
  assert.notEqual(registered(text+" Me pasás la cuenta de otra persona."),"disponibilidad");
});

test("la nota de voz sobre un trámite pendiente usa el enlace oficial en atención general",async t=>{
  for(const mode of ["auto","draft"]){
    const {s,c,audio,answers,wait}=fixture(t,async()=>({
      speech:"ready",transcript:"Hola, inicié mi REPROCANN hace un mes y sigue pendiente.",
    }),mode);
    s.accounts.run=async()=>null;
    audio();
    await wait();
    await s.generate();
    assert.equal(answers.length,mode==="auto"?1:0);
    const body=mode==="auto"?answers[0].body:c.draft;
    assert.ok(body.endsWith("https://reprocann.msal.gob.ar/"));
    assert.ok(!body.includes("republicacannabis"));
  }
});

test("pausar, tomar el chat o recibir otra consulta durante la transcripción impide una respuesta tardía",async t=>{
  for(const state of ["pause","take","new"]){
    let finish;
    const {s,c,audio,wait,answers,receive,lookups}=fixture(t,()=>new Promise(r=>{finish=r}));
    audio();await s.media.drain();
    if(state==="pause")s.selectMode(c,"off","admin");
    if(state==="take")await s.execute(randomUUID(),{action:"take",chatId:c.id,revision:c.revision},{id:"op",role:"OPERADOR",name:"Prueba"});
    if(state==="new")receive("Gracias.");
    finish({speech:"ready",transcript:text});
    await wait();await s.generate();
    assert.equal(lookups.length,0);
    assert.equal(answers.length,state==="new"?1:0);
  }
});

test("se respeta la pausa y el borrador, el audio del teléfono no activa un envío",async t=>{
  for(const mode of ["off","draft","auto"]){
    const {s,c,audio,answers,wait,messages}=fixture(t,undefined,mode);
    audio({echo:mode==="auto"});await wait();await s.generate();
    assert.equal(messages().at(-1).attachment.transcript,text);
    assert.equal(answers.length,0);
    if(mode==="draft")assert.match(c.draft,/disponible Prueba/);
    if(mode==="auto")assert.equal(c.handoff,"Respuesta desde el celular");
  }
});

test("silencio o una falla permiten volver a consultar y el pedido de operador se respeta",async t=>{
  for(const result of ["unclear","failed","operator"]){
    const {s,c,audio,wait,answers}=fixture(t,async()=>{
      if(result==="failed")throw Error("prueba");
      return result==="operator"?{speech:"ready",transcript:"Necesito hablar con un operador."}:{speech:"unclear"};
    });
    audio();await wait();await s.generate();
    if(result==="operator"){
      assert.equal(answers.length,0);assert.equal(c.handoff,"Pidió atención humana");
    }else{
      assert.match(answers[0].body,/No pude entender/);
      assert.equal(s.mode(c),"auto");
      assert.ok(!c.handoff);
    }
  }
});

test("la recuperación requiere autorización vigente, coincidencia exacta y automático, sin duplicar el envío",async t=>{
  for(const state of ["ok","changed","paused","expired","wrong"]){
    const {s,c,audio,receive,wait,answers}=fixture(t,null);
    audio();await wait();
    const messageId=c.last;
    await s.send(c,"Mensaje anterior","Coco","coco",randomUUID(),undefined,"adjunto");
    const approval={messageId,replyId:c.last,expires:Date.now()+60000,topic:"disponibilidad"};
    s.media.enableSpeech(async()=>({speech:"ready",transcript:text}));
    await wait();
    await s.generate();
    assert.equal(answers.length,1);
    if(state==="changed"){receive("Otra consulta");c.due=0}
    if(state==="paused")s.selectMode(c,"off","admin");
    if(state==="expired")approval.expires=Date.now()-10;
    if(state==="wrong")approval.messageId=randomUUID();
    await s.generate(null,null,approval);
    await s.generate(null,null,approval);
    assert.equal(answers.length,state==="ok"?2:1);
    assert.ok(!c.due);
  }
});

test("si un audio elige un turno se pide confirmación por escrito, sin reservar por error",async()=>{
  const prev={slots:[{offer:"ejemplo",startMin:825}],expires:Date.now()+15000};
  const result=await visitReply({channel:{real:true}},{},"La primera",prev,()=>true,true,true);
  assert.match(result.answer,/escribime el número/);
  assert.deepEqual(result.visit,prev);
});
