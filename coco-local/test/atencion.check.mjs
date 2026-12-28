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
    state:"connected", real:true, own:line, device:"sesion-de-prueba",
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
test("operación puede tomar y revisar chats pero no habilitar a Coco ni administrar", async () => {
  const {store,call,incoming} = fixture();
  const id = incoming("Consulta de prueba");
  assert.equal((await call("qr",{},operador)).error,undefined);
  const snap = (await call("inbox",{chat:id},operador)).value;
  assert.equal(snap.messages[0].body,"Consulta de prueba");
  assert.deepEqual(Object.keys(snap.config.options),["mode"]);
  for (const action of ["chatMode","simulate","pause","configure","removeTest"]) {
    assert.ok((await call(action,{ chatId:id,mode:"auto" },operador)).error);
  }
  const action=(name,extra={})=>call(name,{chatId:id,revision:store.chats.get(id).revision,...extra},operador);
  assert.ok((await action("suggest")).value);
  await store.generate();
  const c=store.chats.get(id);
  assert.match(c.draft,/asociarte/);
  assert.equal(store.mode(c),"off");
  const send={body:"Revisado",requestId:randomUUID()};
  assert.ok((await action("send",send)).error);
  assert.ok((await action("take")).value);
  let sent=0;
  store.channel.send=async(target,body)=>{assert.equal(target,peer);assert.equal(body,send.body);sent++;return randomUUID();};
  assert.ok((await action("send",send)).value);
  assert.ok((await action("send",send)).error);
  assert.equal(sent,1);
  assert.ok((await action("release")).value);
  assert.equal(store.mode(c),"off");
});
test("ningún chat recibe por defecto y solo el seleccionado admite automático para mensajes futuros",async()=>{
  const {store,call,incoming}=fixture();
  const second="5491100000001@s.whatsapp.net";
  const a=incoming("Hola");
  const b=incoming("Hola",{peer:second,target:second});
  const sent=[];
  store.channel.send=async(target)=>{sent.push(target);return randomUUID();};
  const set=(mode)=>call("chatMode",{mode,chatId:a,revision:store.chats.get(a).revision,configRevision:store.cfg.revision});
  assert.ok((await call("pause",{paused:false})).error);
  assert.ok((await set("auto")).value);
  await store.generate();
  assert.deepEqual(sent,[]);
  incoming("Hola",{peer:second,target:second});
  incoming("Hola");
  await store.generate();
  await store.generate();
  assert.deepEqual(sent,[peer]);
  assert.equal(store.mode(store.chats.get(b)),"off");
  assert.ok((await set("off")).value);
  incoming("Hola");
  await store.generate();
  assert.deepEqual(sent,[peer]);
  assert.ok((await set("draft")).value);
  incoming("Hola");
  await store.generate();
  assert.ok(store.chats.get(a).draft);
  assert.deepEqual(sent,[peer]);
  assert.ok((await call("pause",{paused:true})).value);
  assert.equal(store.mode(store.chats.get(a)),"off");
});
test("pausar un chat durante la generación cancela el envío y cambiar de sesión invalida la selección",async()=>{
  const {store,call,incoming}=fixture();
  const id=incoming("Hola");
  const c=store.chats.get(id);
  store.cfg.options.topics=[{question:"Ingreso",answer:"Ingresá desde la web."}];
  store.selectMode(c,"auto");
  let sent=0;
  store.channel.send=async()=>{sent++;return randomUUID();};
  incoming("¿Cómo inicio el alta?");
  await store.generate(async()=>{
    assert.ok((await call("chatMode",{chatId:id,revision:c.revision,configRevision:store.cfg.revision,mode:"off"})).value);
    return {topic:0};
  });
  assert.equal(sent,0);
  store.selectMode(c,"auto");
  store.channel.device="otra sesion";
  incoming("Hola");
  assert.equal(store.mode(c),"off");
  assert.equal(c.due,0);
});
test("no duplica avisos, guarda el mensaje cifrado y pausa por respuesta desde el celular", async () => {
  const {store,incoming}=fixture();
  const id=incoming("Mensaje de prueba",{id:"a"});
  incoming("Mensaje de prueba",{id:"a"});
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM msg").get().n,1);
  assert.ok(!Buffer.from(store.db.prepare("SELECT data FROM msg").get().data).includes("Mensaje de prueba"));
  assert.equal(store.chats.get(id).due,0);
  store.selectMode(store.chats.get(id),"draft");
  incoming("Nuevo mensaje");
  assert.ok(store.chats.get(id).due);
  incoming("Contestó el club",{echo:true});
  const c=store.chats.get(id);
  assert.equal(c.due,0);
  assert.equal(c.handoff,"Respuesta desde el celular");
});
test("la intervención manual y la pausa general invalidan respuestas en curso",async()=>{
  for (const action of ["take","pause"]) {
    const {call,store,incoming}=fixture();
    store.selectMode(store.chats.get(incoming("Hola")),"draft");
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
  await call("configure",{options:{mode:"draft",delay:0,topics:[{question:"¿Cómo inicio el alta?",answer:"Ingresá a la web del Club."}]}});
  store.selectMode(store.chats.get(incoming("Hola")),"auto");
  const id=incoming("Necesito enviar mi documento");
  assert.equal(store.chats.get(id).due,0);
  const {chatId}=(await call("simulate",{body:"¿Cómo inicio el alta?"})).value;
  store.selectMode(store.chats.get(chatId),"auto");
  await call("simulate",{chatId,body:"¿Cómo inicio el alta?"});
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
    const {store,incoming}=fixture();
    const actions=[];
    store.accounts={run:async(...args)=>{ actions.push(args); return answer; }};
    store.selectMode(store.chats.get(incoming("Inicial")),"draft");
    const id=incoming(query);
    await store.generate(()=>{throw Error("La respuesta de cuenta no pasa por el modelo");});
    assert.match(store.chats.get(id).draft,expected);
    assert.deepEqual(actions,[[scope,line,peer.split("@")[0]]]);
  }
});
test("la marca en la bandeja se revalida para el equipo",async()=>{
  const {store,incoming,call}=fixture();
  const id=incoming("Hola");
  let checks=0;
  store.accounts={run:async()=> ++checks===1 ? "propia" : "publico"};
  assert.equal((await call("inbox",{chat:id},operador)).value.chats[0].recognized,true);
  checks=0;
  assert.equal((await call("inbox",{chat:id})).value.chats[0].recognized,true);
  assert.equal((await call("inbox",{chat:id})).value.chats[0].recognized,false);
});
test("una prueba interna y un remitente sin teléfono nunca consultan cuentas",async()=>{
  const {store,incoming,call}=fixture();
  store.accounts={run:async()=>{throw Error("No debe consultar");}};
  const {chatId}=(await call("simulate",{body:"MI CUENTA"})).value;
  const id=incoming("MIS AVISOS",{peer:"1234567@lid",target:"1234567@lid"});
  assert.equal(store.mode(store.chats.get(id)),"off");
  await call("suggest",{chatId:id,revision:store.chats.get(id).revision});
  await store.generate();
  await store.generate();
  for (const key of [id,chatId]) assert.match(store.chats.get(key).draft,/asociarte/);
});

test("el botón devuelve el chat propio sin desplazar a otro operador",async()=>{
  const {store,call,incoming}=fixture();
  const id=incoming("Hola");
  const c=store.chats.get(id);
  const act=(action,who)=>call(action,{chatId:id,revision:c.revision,configRevision:store.cfg.revision,mode:"auto"},who);
  assert.ok((await act("take",operador)).value);
  assert.ok((await act("chatMode",admin)).error);
  assert.equal(c.ownerId,operador.id);
  assert.ok((await act("release",operador)).value);
  assert.ok((await act("take",admin)).value);
  assert.ok((await act("chatMode",admin)).value);
  assert.equal(c.ownerId,null);
  assert.equal(c.due,0);
  assert.equal(store.mode(c),"auto");
  assert.ok((await act("take",admin)).value);
  assert.ok((await act("chatMode",admin)).error);
  incoming("Hola mientras atiende el equipo");
  assert.equal(c.due,0);
  assert.ok((await act("release",admin)).value);
  assert.equal(c.due,0);
  incoming("Hola");
  assert.ok(c.due);
});
