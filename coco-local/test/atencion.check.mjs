import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Store } from "../store.mjs";
import { parseEvent } from "../channel.mjs";

const admin = { id:"admin1", role:"ADMIN", name:"Administración" };
const operador = { id:"op1", role:"OPERADOR", name:"Operación" };
const line = "5491199999999";
const peer = "5491100000000@s.whatsapp.net";
function fixture() {
  const store = new Store(":memory:",randomBytes(32).toString("base64"));
  store.online = true;
  store.channel = {
    state:"connected", real:true, own:line,
    view: () => ({state:"connected"}), begin: () => store.pause(),
    send: async () => { throw Error("Este test no usa el teléfono"); },
  };
  store.cfg.options.delay = 0;
  return {
    store,
    call: (action, values = {}, who = admin) => store.execute(randomUUID(),{ action, revision:store.cfg.revision, ...values },who),
    incoming: (body, extra = {}) => store.receive({id:randomUUID(), body, target:peer, peer, at:Date.now(), ...extra},line),
  };
}
test("operación vincula y no puede acceder al texto, tomar chats, editar o reanudar", async () => {
  const {store,call,incoming} = fixture();
  const id = incoming("Privado de prueba");
  assert.equal((await call("qr",{},operador)).error,undefined);
  assert.equal(store.cfg.paused,true);
  const snap = (await call("inbox",{chat:id},operador)).value;
  assert.equal(snap.chats.length+snap.messages.length,0);
  assert.equal(JSON.stringify(snap).includes("Privado de prueba"),false);
  for (const action of ["take","send","simulate","pause","configure","read"]) {
    assert.ok((await call(action,{ chatId:id },operador)).error);
  }
});
test("no duplica avisos, guarda el mensaje cifrado y pausa por respuesta desde el celular", async () => {
  const {store,call,incoming}=fixture();
  await call("pause",{paused:false});
  const id=incoming("Mensaje de prueba",{id:"a"});
  incoming("Mensaje de prueba",{id:"a"});
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM msg").get().n,1);
  assert.ok(!Buffer.from(store.db.prepare("SELECT data FROM msg").get().data).includes("Mensaje de prueba"));
  assert.ok(store.chats.get(id).due);
  incoming("Contestó el club",{echo:true});
  const c=store.chats.get(id);
  assert.equal(c.due,0);
  assert.equal(c.handoff,"Respuesta desde el celular");
});
test("la intervención manual y la pausa general invalidan respuestas en curso",async()=>{
  for (const action of ["take","pause"]) {
    const {call,store,incoming}=fixture();
    await call("pause",{paused:false});
    const chatId=incoming("¿En qué horario reciben solicitudes de alta?");
    const c=store.chats.get(chatId);
    await store.generate(async()=>{
      await call(action,action==="take"?{chatId,revision:c.revision}:{paused:true});
      return {draft:"No usar"};
    });
    assert.equal(c.draft,null);
    assert.equal(c.due,0);
  }
});
test("solo el responsable responde y una prueba nunca llega al puente real", async () => {
  const {call,store}=fixture();
  const {chatId}=(await call("simulate",{body:"Hola"})).value;
  const c=store.chats.get(chatId);
  await call("take",{chatId,revision:c.revision});
  const send={ chatId,body:"Hola",requestId:randomUUID(),revision:c.revision };
  assert.ok((await call("send",send,{...admin,id:"admin2"})).error);
  assert.ok((await call("send",send)).value);
  assert.ok((await call("send",send)).error);
  assert.equal((await call("inbox",{chat:chatId})).value.messages.at(-1).status,"test");
});
test("los mensajes reservados quedan excluidos y en automático solo se usa el texto aprobado", async () => {
  const {call,store,incoming}=fixture();
  await call("configure",{options:{mode:"auto",delay:0,topics:[{question:"¿Cómo inicio el alta?",answer:"Ingresá a la web del Club."}]}});
  await call("pause",{paused:false});
  const id=incoming("Necesito enviar mi documento");
  assert.equal(store.chats.get(id).due,0);
  const {chatId}=(await call("simulate",{body:"¿Cómo inicio el alta?"})).value;
  await store.generate(async()=>({topic:0,draft:"Texto alternativo"}));
  assert.equal((await call("inbox",{chat:chatId})).value.messages.at(-1).body,"Ingresá a la web del Club.");
});
test("el adaptador excluye grupos y adjuntos, y reconoce mensajes escritos en el teléfono",()=>{
  const base={chatId:peer,messageId:"id",body:"texto",timestamp:Math.floor(Date.now()/1000)};
  assert.equal(parseEvent({...base,isGroup:true},line),undefined);
  assert.equal(parseEvent({...base,chatId:"status@broadcast"},line),undefined);
  assert.equal(parseEvent({...base,fromOwner:true},line).echo,true);
  assert.equal(parseEvent({...base,hasMedia:true,body:"adjunto confidencial"},line).body.includes("confidencial"),false);
  assert.equal(parseEvent({...base,senderId:"5491100000001@s.whatsapp.net"},line),undefined);
  assert.equal(parseEvent({...base,chatId:"1234567@lid",senderId:peer},line).peer,peer);
});
test("desvincular sigue disponible en pausa, sin usar códigos ni el número escrito en el texto",async()=>{
  const {store}=fixture();
  const actions=[];
  store.accounts={run:async(...args)=>{actions.push(args);return "baja";}};
  const e={peer,target:peer,at:Date.now(),id:randomUUID(),body:"DESVINCULAR"};
  await store.accept(e,line);
  await store.accept(e,line);
  await store.accept({...e,id:randomUUID(),echo:true},line);
  await store.accept({...e,id:randomUUID(),at:Date.now()-240000},line);
  await store.accept({...e,id:randomUUID(),peer:"5491100000001@lid"},line);
  await store.accept({...e,id:randomUUID(),peer:"1100000000@s.whatsapp.net",target:"1100000000@s.whatsapp.net"},line);
  await store.accept({...e,id:randomUUID(),body:"DESVINCULAR 5491100000001"},line);
  await store.accept({...e,id:randomUUID(),body:"VINCULAR abcdef1234567890abcdef12"},line);
  assert.deepEqual(actions,[["desvincular",line,peer.split("@")[0]]]);
  assert.equal(store.cfg.paused,true);
});
test("el mensaje de bienvenida y los avisos dependen solo del teléfono que envió el mensaje",async()=>{
  for (const [query,expected,scope,answer] of [
    ["Hola",/Reconocí tu número/,"cuenta","propia"],["Hola",/asociarte/,"cuenta","publico"],
    ["MI CUENTA de otro socio",/asociarte/,"cuenta","publico"],["MIS AVISOS",/activadas/,"avisos","avisos_si"],
    ["MI CUENTA",/Reconocí tu número/,"cuenta","propia"],["MI CUENTA",/asociarte/,"cuenta","publico"],
  ]) {
    const {store,incoming,call}=fixture();
    const actions=[];
    store.accounts={run:async(...args)=>{ actions.push(args); return answer; }};
    await call("pause",{paused:false});
    const id=incoming(query);
    await store.generate(()=>{throw Error("La respuesta de cuenta no pasa por el modelo");});
    assert.match(store.chats.get(id).draft,expected);
    assert.deepEqual(actions,[[scope,line,peer.split("@")[0]]]);
  }
});
test("la marca en la bandeja se vuelve a consultar y solo la puede ver ADMIN",async()=>{
  const {store,incoming,call}=fixture();
  const id=incoming("Hola");
  let checks=0;
  store.accounts={run:async()=> ++checks===1 ? "propia" : "publico"};
  assert.equal((await call("inbox",{chat:id},operador)).value.chats.length,0);
  assert.equal(checks,0);
  assert.equal((await call("inbox",{chat:id})).value.chats[0].recognized,true);
  assert.equal((await call("inbox",{chat:id})).value.chats[0].recognized,false);
});
test("una prueba interna y un remitente sin teléfono nunca consultan cuentas",async()=>{
  const {store,incoming,call}=fixture();
  store.accounts={run:async()=>{throw Error("No debe consultar");}};
  await call("pause",{paused:false});
  const {chatId}=(await call("simulate",{body:"MI CUENTA"})).value;
  const id=incoming("MIS AVISOS",{peer:"1234567@lid",target:"1234567@lid"});
  await store.generate();
  await store.generate();
  for (const key of [id,chatId]) assert.match(store.chats.get(key).draft,/asociarte/);
});
