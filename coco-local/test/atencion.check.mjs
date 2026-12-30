import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../store.mjs";
import { Accounts } from "../socios.mjs";
import { topicFor, summary } from "../dialogo.mjs";
import { privateCatalog, declined, unknown, repeated, attachment, unavailable } from "../catalog.mjs";
import { parseEvent } from "../channel.mjs";
import { memberPrompt } from "../../src/lib/coco/portal.ts";
import { pickupPreference } from "../../src/lib/coco/visits.ts";
import { clubQuestions, clubTopics } from "../../src/lib/coco/rules.ts";
import { knowledge } from "../../src/lib/coco/knowledge.ts";

const admin = { id:"admin1", role:"ADMIN", name:"Administración" };
const operador = { id:"op1", role:"OPERADOR", name:"Operación" };
const line = "5491199999999";
const peer = "5491100000000@s.whatsapp.net";
const portal = "https://republicacannabis.com.ar/portal/coco?tema=";
const stockLink = "\n" + portal + "stock";
const registro = "https://reprocann.msal.gob.ar/";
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
test("las respuestas institucionales están en el catálogo y funcionan en el simulador sin modelo ni cuenta",async t=>{
  const {store,call}=fixture();
  t.after(()=>store.db.close());
  store.online=false;
  const catalog=store.snapshot({catalog:"1"},admin).config.catalog;
  const {chatId}=(await call("simulate",{body:"Hola",simulator:true})).value;
  for(const id of clubTopics){
    const entry=catalog.base.find(item=>item.id===id);
    assert.equal(entry.answer,knowledge[id].text);
    for(const body of clubQuestions[id]){
      await call("simulate",{chatId,body});
      await store.generate();
      const last=store.snapshot({chat:chatId},admin).messages.at(-1);
      assert.equal(last.status,"test",body);
      assert.equal(last.topic,id,body);
      assert.equal(last.body,entry.answer,body);
    }
  }
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM observation").get().n,0);
});

test("en automático conserva la zona y cambia del trámite general al vencimiento personal sin mezclar datos",async t=>{
  const {store,incoming}=fixture();
  t.after(()=>store.db.close());
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[],actions=[],jobs=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  store.accounts={run:async action=>{actions.push(action);return {estado:"VIGENTE",vence:"2030-01-01",dias:7};}};
  const ask=async body=>{
    const n=sent.length;
    incoming(body);
    await store.generate(async job=>{jobs.push(job);return {topic:-1};},async job=>{jobs.push(job);return null;});
    assert.equal(sent.length,n+1,body);
    return sent.at(-1);
  };
  for(const [q,id] of [
    ["¿Cómo me asocio?","vinculacion"],["¿Y cuánto sale?","aportes_club"],
    ["¿Cuántos envíos puedo hacer por mes?","limites_retiro"],
    ["¿Cuánto vale el reprocan?","consulta_medica"],["¿Y si ya tengo uno?","repro_anterior"],
    ["¿Cuánto sale el envío en CABA?","envio_caba"],["¿Y al interior?","envio_interior"],
    ["¿Y al 2º cordón?","envio_gba"],["¿Y el primero?","envio_gba"],
    ["¿Me pasás las cuotas?","membresia_pais"],["¿Y el tope?","limites_retiro"],
    ["¿Qué extractos tienen?","extractos"],["¿Cuánto cuesta el médico del club?","consulta_medica"],
  ])assert.equal(await ask(q),knowledge[id].text,q);
  assert.deepEqual(actions,[]);
  assert.deepEqual(jobs,[]);
  assert.match(await ask("¿Cuánto dura mi REPROCANN?"),/01\/01\/2030/);
  assert.deepEqual(actions,["reprocann"]);
  assert.equal(await ask("¿Abren el domingo?"),unknown);
  assert.doesNotMatch(JSON.stringify(jobs),/01\/01\/2030|Chemdawg|140\.000|120\.000/);
  const catalog=store.snapshot({catalog:"1"},admin).config.catalog;
  assert.equal(catalog.base.find(item=>item.id==="envio_gba").count,2);
});

test("los borradores respetan variantes, temas desactivados, consultas reservadas y derivaciones",async t=>{
  const {store,incoming,call}=fixture();
  t.after(()=>store.db.close());
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"draft");
  const configure=options=>call("configure",{options:{...store.cfg.options,...options}});
  const draft=async body=>{incoming(body);await store.generate();return c.draft;};
  assert.equal(await draft("¿Cuánto sale la consulta médica?"),knowledge.consulta_medica.text);
  assert.ok((await configure({variants:{membresia_pais:["¿Cuál es el valor del plan nacional?"]}})).value);
  assert.equal(await draft("Che, cuál es el valor del plan nacional?"),knowledge.membresia_pais.text);
  assert.ok((await configure({disabled:["membresia_pais"]})).value);
  assert.equal(await draft("¿Cuál es el valor del plan nacional?"),declined);
  assert.equal(await draft("¿Me decís el precio de la membresía?"),declined);
  assert.equal(await draft("¿Qué dosis de Live Rosin me recomendás?"),null);
  assert.equal(c.handoff,"Consulta reservada");
  assert.equal(await draft("Mi DNI 12345678, ¿cuánto sale el PEN?"),null);
  assert.equal(await draft("Quiero hablar con un operador por los envíos a CABA"),null);
  assert.equal(c.handoff,"Pidió atención humana");
});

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
  await store.generate(async job=>({draft:job.query + " ¿Qué necesitás saber de la inscripción?"}));
  const c=store.chats.get(id);
  assert.match(c.draft,/inscripción/);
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
  const sent=[];
  store.channel.send=async(_,text)=>{sent.push(text);return randomUUID();};
  await store.generate();
  assert.deepEqual(sent,[declined]);
  assert.equal(store.chats.get(id).handoff,null);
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
    ["Hola",/¡Hola, Ana!/,"saludo",{nombre:"ANA MARÍA"}],["Hola",/asociarte/,"saludo",null],
    ["MI CUENTA de otro socio",/tu propia cuenta/,null,null],["MIS AVISOS",/activadas/,"avisos","avisos_si"],
    ["MI CUENTA",/¡Hola, Ana!/,"saludo",{nombre:"Ana"}],["MI CUENTA",/asociarte/,"saludo",null],
  ]) {
    const {store,incoming}=fixture();
    const actions=[];
    store.accounts={run:async(...args)=>{ actions.push(args); return answer; }};
    store.selectMode(store.chats.get(incoming("Inicial")),"draft");
    const id=incoming(query);
    await store.generate(()=>{throw Error("La respuesta de cuenta no pasa por el modelo");});
    assert.match(store.chats.get(id).draft,expected);
    assert.deepEqual(actions,scope ? [[scope,line,peer.split("@")[0]]] : []);
  }
});
test("comunicaciones requiere la decisión escrita del mismo chat y comprueba el resultado",async t=>{
  const {store,incoming}=fixture();
  t.after(()=>store.db.close());
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  let enabled=true,verified=true;
  const sent=[],changes=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID()};
  const state=()=>({enabled,offer:"a".repeat(43),expires:Date.now()+600000});
  store.accounts={
    run:async()=>null,
    communications:async(l,p,cmd,active)=>{
      assert.equal(active(),true);
      assert.equal(l,line);
      assert.equal(p,peer.split("@")[0]);
      if(!verified)return "publico";
      if(cmd.action==="cambiar"){
        assert.equal(cmd.confirmed,true);
        assert.equal(cmd.offer,"a".repeat(43));
        changes.push(cmd.enabled);
        enabled=cmd.enabled;
      }
      return state();
    }
  };
  const ask=async body=>{
    incoming(body);
    await store.generate(async()=>({topic:-1}));
    return sent.at(-1);
  };
  const first=await ask("¿Cómo cambio mi preferencia de comunicaciones?");
  assert.match(first,/Tenés activadas.*opcionales/);
  assert.match(first,/DESACTIVAR/);
  assert.doesNotMatch(first,/OPERADOR|aaaaaa/);
  assert.match(await ask("sí"),/DESACTIVAR/);
  assert.match(await ask("dejar así"),/como está/);
  await ask("DESACTIVAR");
  assert.deepEqual(changes,[]);
  assert.match(await ask("No quiero que me lleguen más mensajes"),/DESACTIVAR/);
  assert.match(await ask("Desactivar"),/desactivé/);
  assert.deepEqual(changes,[false]);
  await ask("Desactivar");
  assert.match(await ask("mis avisos"),/Tenés desactivadas/);
  assert.match(await ask("Activar"),/activé/);
  assert.deepEqual(changes,[false,true]);
  await ask("mis comunicaciones");
  c.communications.expires=Date.now()-1;
  assert.match(await ask("desactivar"),/venció/);
  await ask("mis avisos");
  await ask("Gracias");
  await ask("DESACTIVAR");
  await ask("mis avisos");
  verified=false;
  assert.match(await ask("desactivar"),/número que registraste/);
  assert.deepEqual(changes,[false,true]);
  assert.doesNotMatch(await ask("MIS AVISOS"),/activadas/);
  verified=true;
  await ask("mis avisos");
  store.cfg.options.disabled=["avisos"];
  assert.equal(await ask("desactivar"),declined);
  assert.deepEqual(changes,[false,true]);
});

test("sin pases de comunicaciones, se lee la preferencia actual y se confirma en el portal",async t=>{
  const {store,incoming}=fixture();
  t.after(()=>store.db.close());
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID()};
  const accounts=new Accounts();
  accounts.db={query:async(sql,args)=>{
    if(sql.includes("has_function_privilege"))return {rows:[{disponible:false}]};
    assert.match(sql,/por_numero/);
    assert.deepEqual(args,["avisos",line,peer.split("@")[0]]);
    return {rows:[{resultado:"avisos_si"}]};
  }};
  store.accounts=accounts;
  incoming("Cómo cambio mi preferencia de comunicaciones");
  await store.generate();
  assert.match(sent[0],/Tenés activadas/);
  assert.ok(sent[0].endsWith(portal+"avisos"));
  assert.doesNotMatch(sent[0],/DESACTIVAR|OPERADOR/);
  assert.equal(c.communications,undefined);
});

test("comunicaciones distingue voz, borradores y una entrega fallida de una confirmación escrita",async t=>{
  const {store,incoming}=fixture();
  t.after(()=>store.db.close());
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const actions=[];
  store.channel.send=async()=>randomUUID();
  store.accounts={
    run:async()=>"avisos_si",
    communications:async(_l,_p,cmd)=>{
      actions.push(cmd.action);
      return {enabled:true,offer:"b".repeat(43),expires:Date.now()+600000};
    }
  };
  incoming("mis avisos");
  await store.generate();
  const input=store.message.bind(store);
  store.message=row=>({...input(row),voice:true});
  incoming("DESACTIVAR");
  await store.generate(async()=>({topic:-1}));
  store.message=input;
  assert.ok(!actions.includes("cambiar"));
  incoming("mis avisos");
  await store.generate();
  store.db.prepare("UPDATE msg SET status='failed' WHERE id=?").run(c.last);
  incoming("DESACTIVAR");
  await store.generate(async()=>({topic:-1}));
  store.selectMode(c,"draft");
  incoming("mis avisos");
  await store.generate();
  assert.match(c.draft,/portal\/coco\?tema=avisos/);
  assert.doesNotMatch(c.draft,/DESACTIVAR/);
  assert.ok(!actions.includes("cambiar"));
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
  assert.match(store.chats.get(id).draft,/número que registraste/);
  assert.match(store.chats.get(chatId).draft,/asociarte/);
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

test("las repreguntas de un socio usan el hilo sin revelar el padrón, y los comandos siempre se revalidan",async()=>{
  const {store,incoming}=fixture();
  const c=store.chats.get(incoming("Mensaje antes de la activación"));
  store.selectMode(c,"auto");
  const sent=[], queries=[];
  store.channel.send=async(_,body)=>{ sent.push(body); return randomUUID(); };
  let enabled=true;
  store.accounts={run:async action=>action==="avisos"?(enabled?"avisos_si":"avisos_no"):{nombre:"María"}};
  for (const body of ["Hola","MIS AVISOS","¿Dónde la cambio?"]) {
    incoming(body);
    await store.generate(async job=>{
      queries.push(job);
      return {topic:job.topics.findIndex(t=>t.question.includes("cambio mi preferencia"))};
    });
  }
  assert.match(sent[0],/¡Hola, María!/);
  assert.match(sent[1],/activadas/);
  assert.match(sent[2],/cambiar tu preferencia/);
  assert.equal(queries.length,0);
  incoming("¿Hay biblioteca?");
  await store.generate(async job=>{queries.push(job);return {topic:-1};});
  assert.equal(queries.length,1);
  assert.match(JSON.stringify(queries[0].context),/preferencia de comunicaciones|consulta sobre avisos/);
  assert.doesNotMatch(JSON.stringify(queries[0]),/activadas|María|Reconocí|5491100000000|sesion-de-prueba/);
  enabled=false;
  for (let i=0;i<2;i++) { incoming("MIS AVISOS"); await store.generate(); }
  assert.match(sent[4],/desactivadas/);
  assert.equal(sent[5],sent[4]);
});

test("sin acceso al catálogo se remite al portal y el chat sigue disponible",async()=>{
  const {store,incoming}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const lookups=[];
  store.accounts={run:async action=>{lookups.push(action);return action==="disponibilidad" ? null : {pendientes:1,confirmados:0};}};
  const sent=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  incoming("¿Qué variedades hay?");
  assert.ok(c.due);
  let calls=0;
  await store.generate(async()=>{calls++;});
  assert.equal(calls,0);
  assert.deepEqual(lookups,["disponibilidad"]);
  assert.deepEqual(sent,[privateCatalog]);
  assert.equal(c.handoff,null);
  incoming("¿Tengo algún pedido activo?");
  await store.generate();
  assert.match(sent[1],/un pedido activo/);
  assert.deepEqual(lookups,["disponibilidad","pedidos"]);
  assert.equal(store.mode(c),"auto");
});

test("el historial incluye al equipo, al celular y los mensajes por partes de este chat, incluso antes de la primera página",async()=>{
  const {store,call,incoming}=fixture();
  const c=store.chats.get(incoming("Primer antecedente"));
  const other="5491100000001@s.whatsapp.net";
  incoming("Otro contacto",{peer:other,target:other});
  incoming("Otro canal",{echo:true,media:true});
  incoming("Respuesta desde el teléfono",{echo:true});
  for(let i=0;i<63;i++) incoming("Texto "+i);
  incoming("DNI especial");
  incoming("Mensaje de control",{control:true});
  incoming("Mi domicilio es Calle Imaginaria 123");
  incoming("mi correo es ejemplo@example.com");
  for (const status of ["unknown","failed","sending"]) {
    store.record(c,{time:Date.now(),source:"admin",body:"Envío dudoso"},status);
  }
  store.record(c,{time:Date.now(),source:"admin",author:"Nombre privado",body:"El formulario está en la web."},"delivered");
  store.selectMode(c,"draft");
  incoming("Terminé de completarlo");
  incoming("¿Y ahora?");
  let received;
  await store.generate(async job=>{received=job;return {draft:"Esperá la revisión del Club."};});
  const history=received.context.historial;
  assert.ok(history.length>60);
  assert.equal(history[0].texto,"Primer antecedente");
  assert.deepEqual(history[1],{de:"celular del Club",texto:"Respuesta desde el teléfono"});
  assert.deepEqual(history.at(-2),{de:"equipo",texto:"El formulario está en la web."});
  assert.equal(history.at(-1).texto,"Terminé de completarlo");
  assert.equal(received.query,"¿Y ahora?");
  assert.doesNotMatch(JSON.stringify(history),/Otro contacto|Otro canal|DNI especial|control|Imaginaria|example\.com|Envío dudoso|Nombre privado|¿Y ahora/);
  assert.equal(c.draft,"Esperá la revisión del Club.");
  assert.equal((await call("inbox",{chat:c.id})).value.messages.length,60);
});

test("la parte antigua de una conversación larga conserva el contexto relevante sin desbordar el modelo",async()=>{
  const {store,incoming}=fixture();
  const c=store.chats.get(incoming("La solicitud se inicia con Google"));
  for(let i=0;i<110;i++) incoming("Un mensaje extenso "+i+" con texto de relleno".repeat(40));
  store.selectMode(c,"draft");
  incoming("¿Y si no tengo Google?");
  let context;
  await store.generate(async job=>{context=job.context;return {draft:""};});
  assert.match(context.extractos[0].texto,/Google/);
  assert.match(context.historial.at(-1).texto,/extenso 109/);
  assert.ok(Buffer.byteLength(JSON.stringify(context))<30000);
  assert.doesNotMatch(c.draft,/asociarte/);
});

test("ni una respuesta repetida ni una consulta sin coincidencia disparan la bienvenida automática",async()=>{
  for (const topic of [0,-1]) {
    const {store,incoming}=fixture();
    const c=store.chats.get(incoming("Inicio"));
    const sent=[];
    store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
    store.cfg.options.topics=[{question:"¿Cómo es el alta?",answer:"El alta se inicia en la web."}];
    store.selectMode(c,"auto");
    incoming("¿Cómo empiezo?");
    await store.generate(async()=>({topic:0}));
    incoming("¿Y después?");
    await store.generate(async()=>({topic,draft:"No enviar"}));
    assert.deepEqual(sent,["El alta se inicia en la web.",topic===0?repeated:unknown]);
    assert.equal(c.handoff,null);
  }
});

test("si entra un mensaje nuevo durante la consulta se descarta el resultado viejo y se vuelve a leer el hilo",async()=>{
  const {store,incoming}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"draft");
  incoming("Una pregunta");
  await store.generate(async()=>{incoming("sobre el alta");return {draft:"Anterior"};});
  assert.equal(c.draft,null);
  await store.generate(async job=>({draft:job.context.historial.at(-1).texto+" "+job.query}));
  assert.equal(c.draft,"Una pregunta sobre el alta");
});

test("un socio conversa, cambia de tema y vuelve a consultar datos actuales sin mandarlos al modelo",async()=>{
  const {store,incoming}=fixture();
  const c=store.chats.get(incoming("Buen día"));
  store.selectMode(c,"auto");
  const answers=[], calls=[], jobs=[];
  let active=true;
  store.channel.send=async(target,body)=>{assert.equal(target,peer);answers.push(body);return randomUUID();};
  store.online=false;
  let orders={pendientes:1,confirmados:2};
  const profile={estado:"VIGENTE",vence:"2030-02-15",dias:9};
  store.accounts={run:async(action,from,phone)=>{
    calls.push([action,from,phone]);
    if (!active) return null;
    return {saludo:{nombre:"ÁNGELA MARÍA"},pedidos:orders,reprocann:profile,cuenta:"propia"}[action];
  }};
  async function ask(body,expected) {
    incoming(body,{name:"Nombre del perfil"});
    const count=answers.length;
    await store.generate(async job=>{jobs.push(job);return {topic:0};});
    assert.equal(answers.length,count+1,body+" / "+c.handoff);
    assert.match(answers.at(-1),expected);
  }
  await ask("¡Hola, Coco! ¿Cómo andás?",/^¡Hola, Ángela!/);
  assert.doesNotMatch(answers[0],/MARÍA|Nombre del perfil|padrón|DESVINCULAR|MIS AVISOS/);
  await ask("¿Qué puedo consultar por acá?",/tus pedidos/);
  await ask("¿Cómo van mis pedidos?",/3 pedidos activos, 2 confirmados y uno pendiente/);
  await ask("¿Ya están confirmados?",/De los 3, 2 ya están confirmados/);
  orders={pendientes:0,confirmados:0};
  await ask("¿Y cuántos tengo?",/no tenés pedidos activos/);
  await ask("¿Cómo está mi reprocan y cuándo vence?",/15\/02\/2030.*9 días/);
  profile.dias=8;
  await ask("¿Y cuánto me queda?",/Te quedan 8 días/);
  await ask("Me mudé, ¿cómo cambio mi domicilio?",/republicacannabis\.com\.ar\/portal\/coco\?tema=datos/);
  await ask("¿Y dónde?",/Guardar mis datos/);
  active=false;
  await ask("Mi REPROCANN",/Mi Argentina.*Mis trámites/);
  assert.ok(answers.at(-1).endsWith(registro));
  assert.doesNotMatch(answers.at(-1),/2030|vigente|Ángela|republicacannabis|registraste/);
  assert.deepEqual(jobs,[]);
  assert.ok(calls.every(([,from,sender])=>from===line&&sender===peer.split("@")[0]));
  assert.deepEqual(calls.map(([action])=>action),["saludo","saludo","pedidos","pedidos","pedidos","reprocann","reprocann","cuenta","cuenta","reprocann"]);
  store.online=true;
  await ask("¿Cómo inicio la inscripción?",/asociarte/);
  await ask("Muchas gracias",/De nada/);
  assert.equal(jobs.length,1);
  assert.doesNotMatch(JSON.stringify(jobs[0]),/Ángela|Nombre del perfil|15\/02\/2030|8 días|3 pedidos|reprocan|me mudé|domicilio/i);
});

test("el estado se obtiene de la ficha, sin inventar fechas ni considerar vigente una fecha pasada",()=>{
  const status=(estado,vence,dias)=>summary("reprocann",{estado,vence,dias});
  assert.match(status("VIGENTE","2030-01-01",0),/hoy, 01\/01\/2030/);
  assert.match(status("VIGENTE","2030-01-02",1),/un día/);
  assert.match(status("VIGENTE","2029-12-30",-2),/venció el 30\/12\/2029/);
  assert.match(status("VENCIDO","2029-12-30",-2),/venció/);
  assert.match(status("VIGENTE",null,null),/sin fecha/);
  assert.match(status("NO_APORTA",null,null),/no figura/);
  assert.match(status("EN_TRAMITE",null,null),/en trámite/);
  assert.match(status("RECHAZADO",null,null),/rechazado/);
  assert.match(status("VENCIDO","2030-02-02",32),/no coincide/);
  assert.throws(()=>status("VIGENTE","incompleta",3));
  assert.throws(()=>summary("pedidos",{pendientes:1}));
});

test("en atención general deriva el seguimiento al registro incluso sin modelo ni conexión al padrón",async t=>{
  const {store,incoming}=fixture();
  t.after(()=>store.db.close());
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[],calls=[];
  store.online=false;
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  store.accounts={run:async action=>{calls.push(action);return null;}};
  const check=async body=>{
    const total=sent.length;
    incoming(body);
    await store.generate();
    assert.equal(sent.length,total+1,body);
    assert.match(sent.at(-1),/estado de tu trámite.*Mi Argentina.*Mis trámites/);
    assert.ok(sent.at(-1).endsWith(registro));
    assert.doesNotMatch(sent.at(-1),/republicacannabis|registraste|socio|DNI|aprobado|vencido|semanas/);
  };
  await check("Hola, empecé mi reprocan hace 2 semanas y sigue pendiente");
  await check("¿Y dónde lo veo?");
  await check("¿Me pasás el link?");
  await check("No soy socia, ¿cómo chequeo mi REPROCANN?");
  await check("¿Ya salió mi repro?");
  assert.deepEqual(calls,Array(5).fill("reprocann"));
  store.accounts.run=async()=>"publico";
  await check("¿Cuándo vence mi REPROCANN?");
  store.accounts.run=async()=>{throw Error("Sin conexión");};
  await check("Me figura en revisión mi repro hace dos meses");
  const entry=store.snapshot({catalog:"1"},admin).config.catalog.base.find(t=>t.id==="reprocann");
  assert.ok(entry.answer.includes(registro));
  assert.equal(entry.count,sent.length);
});

test("una consulta libre sobre el permiso solo abre el portal si reconoce el número",async t=>{
  const {store,incoming}=fixture();
  t.after(()=>store.db.close());
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[],actions=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  let access="publico";
  store.accounts={run:async action=>{actions.push(action);return access;}};
  const ask=async()=>{
    incoming("¿Alguna novedad con lo que presenté al registro?");
    await store.generate(undefined,async()=>({tema:"permiso",url:"https://example.org"}));
    return sent.at(-1);
  };
  assert.ok((await ask()).endsWith(registro));
  access="propia";
  const privateAnswer=await ask();
  assert.ok(privateAnswer.endsWith(portal+"permiso"));
  assert.match(privateAnswer,/vigencia de tu permiso/);
  store.cfg.options.disabled=["reprocann"];
  assert.equal(await ask(),declined);
  assert.deepEqual(actions,["cuenta","cuenta"]);
  assert.ok(!sent.join("").includes("example.org"));
});

test("los accesos generales usan el registro oficial para REPROCANN y mantienen los demás enlaces",async()=>{
  const {store,incoming}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[], lookups=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  store.accounts={run:async action=>{lookups.push(action);return null;}};
  for (const [topic,question] of Object.entries(memberPrompt)) {
    const before=sent.length;
    incoming(question);
    await store.generate();
    assert.equal(sent.length,before+1,question);
    assert.equal(sent.at(-1).split("\n").at(-1),topic==="permiso" ? registro : portal+topic,question);
  }
  assert.deepEqual(lookups,["pedidos","disponibilidad","reprocann","cuenta","avisos"]);
});

function talking(t) {
  const {store,incoming}=fixture();
  t.after(()=>store.db.close());
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[], lookups=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  store.accounts={run:async action=>{
    lookups.push(action);
    if (action==="pedidos") return {confirmados:1,pendientes:0};
    if (action==="disponibilidad") return ["24K","Lemon Haze"];
    return null;
  }};
  const ask=async (q,interpret)=>{
    const before=sent.length;
    incoming(q);
    await store.generate(async()=>({topic:-1}),interpret);
    assert.equal(sent.length,before+1,q);
    return sent.at(-1);
  };
  return {store,incoming,c,ask,lookups,sent};
}

test("resuelve dos consultas y retoma temas explícitos tras una pausa social o una pregunta intermedia",async t=>{
  const {ask,lookups,store}=talking(t);
  store.online=false;
  const membership=await ask("¿Cuánto sale la membresía y cuánto cuesta el envío a CABA?");
  assert.equal(membership,knowledge.membresia_pais.text+"\n\n"+knowledge.envio_caba.text);
  await ask("Gracias");
  assert.equal(await ask("¿Y el máximo?"),knowledge.limites_retiro.text);
  assert.equal(await ask("¿Y al interior?"),knowledge.envio_interior.text);
  assert.match(await ask("¿Cuánto cupo me queda y cómo van mis pedidos?"),/tema=cupo[\s\S]*pedido activo[\s\S]*tema=pedidos$/);
  assert.match(await ask("¿Y mi saldo?"),/tema=cuenta$/);
  assert.match(await ask("¿Y los anteriores?"),/tema=historial$/);
  assert.match(await ask("¿Y los activos?"),/tema=pedidos$/);
  assert.match(await ask("¿Puedo ver mi historial de pedidos?"),/tema=historial$/);
  assert.match(await ask("¿Qué variedades hay? ¿Cuánto cupo me queda?"),/24K[\s\S]*tema=cupo$/);
  assert.deepEqual(lookups,["pedidos","pedidos","disponibilidad"]);
  store.cfg.options.disabled=["pedidos"];
  assert.equal(await ask("Mis pedidos anteriores"),declined);
  assert.equal(await ask("Mi cupo y cómo van mis pedidos"),declined);
  assert.deepEqual(lookups,["pedidos","pedidos","disponibilidad"]);
});

test("una hora de retiro es una preferencia, conserva la cantidad y no reserva una visita",async t=>{
  const {ask,store,lookups}=talking(t);
  store.online=false;
  const today=pickupPreference("hoy").fecha, tomorrow=pickupPreference("mañana").fecha;
  const url=async q=>new URL((await ask(q)).split("\n").at(-1));
  const target=async q=>Object.fromEntries((await url(q)).searchParams);
  const first={tema:"armar",gramos:"20",variedad:"24k",fecha:today,hora:"16:00"};
  assert.deepEqual(await target("Armame un pedido de 20 g de 24K para retirar hoy a las 16 en la sede"),first);
  await ask("Gracias");
  assert.deepEqual(await target("¿Y si retiro mañana a las 17?"),{...first,fecha:tomorrow,hora:"17:00"});
  const edited={...first,fecha:tomorrow,hora:"17:00",gramos:"15"};
  assert.deepEqual(await target("Mejor 15"),edited);
  assert.deepEqual(await target("¿Me pasás el link?"),edited);
  assert.match(await ask("Mi saldo"),/tema=cuenta$/);
  assert.doesNotMatch(await ask("Mejor 10"),/tema=armar/);
  assert.deepEqual(await target("Volviendo al pedido, mejor 10 g"),{...edited,gramos:"10"});
  assert.deepEqual(await target("¿Me mandás el link así puedo hacer un pedido?"),{tema:"armar"});
  const empty=await ask("Quiero hacer un pedido para retirar hoy a las 16 en la sede");
  assert.match(empty,/Preferís retirar .* a las 16:00.*Todavía no se reservó nada/);
  assert.doesNotMatch(empty,/gramos=16/);
  assert.deepEqual(await target("Mejor a las 18"),{tema:"armar",fecha:today,hora:"18:00"});
  assert.ok(lookups.every(action=>action==="disponibilidad"));
  assert.equal(topicFor("quiero pasar hoy a las 16 hs por la cede"),"turnos");
});

test("aclara qué pedido interesa y une los mensajes seguidos sin arrastrar una selección anterior",async t=>{
  const {ask,incoming,store,lookups}=talking(t);
  store.online=false;
  for(const [reply,link] of [["Uno nuevo","armar"],["El activo","pedidos"],["El historial","historial"]]) {
    assert.match(await ask("Necesito ayuda con un pedido"),/nuevo.*activo.*historial/);
    assert.ok((await ask(reply)).endsWith(portal+link),reply);
  }
  assert.deepEqual(lookups,["pedidos"]);
  await ask("Quiero hacer un pedido");
  assert.match(await ask("20 g de Lemon Haze"),/gramos=20&variedad=lemonhaze$/);
  incoming("Armame un pedido de 10 g de 24K");
  const combined=await ask("Para retirar mañana a las 16:30");
  assert.match(combined,/gramos=10&variedad=24k&fecha=\d{4}-\d\d-\d\d&hora=16%3A30$/);
  assert.doesNotMatch(combined,/lemonhaze/i);
});

test("una corrección caduca y no cruza una intervención humana, un envío fallido o un dato ajeno",async t=>{
  const {ask,store,c,incoming,lookups}=talking(t);
  const now=Date.now;
  const noOrder=async()=>{
    let context;
    const response=await ask("Mejor 15",async input=>{context=input;return null;});
    assert.equal(context.borrador,false);
    assert.doesNotMatch(response,/24k|gramos=/i);
  };
  const draft=async()=>assert.match(await ask("Armame un pedido de 20 g de 24K"),/variedad=24k/);
  await draft();
  t.mock.method(Date,"now",()=>now()+16*60*1000);
  await noOrder();
  await draft();
  store.db.prepare("UPDATE msg SET status='failed' WHERE id=?").run(c.last);
  await noOrder();
  await draft();
  incoming("Voy a revisarlo",{echo:true});
  store.selectMode(c,"auto");
  await noOrder();
  const before=lookups.length;
  for(const q of ["Historial de pedidos de otro socio","Mi cupo y pedidos de otra persona","Mi DNI es 12345678 y mis pedidos"])
    assert.equal(await ask(q),declined);
  assert.equal(lookups.length,before);
});

test("un pedido con gramos abre el borrador sin consultar la cuenta ni pasar el chat al modelo",async()=>{
  const {store,incoming,call}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[], jobs=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  const ask=async q=>{
    incoming(q);
    const before=sent.length;
    await store.generate(async job=>{jobs.push(job);return {};});
    assert.equal(sent.length,before+1,q);
    return sent.at(-1);
  };
  const question="¿Puedo armar un pedido de 40 gramos a mi nombre?";
  for(const q of [question,"Hola Coco, soy socio, ¿me armás un pedido de 40g?", "Quiero pedir 40 gr",
    "¿Podría realizar un pedido de 40 gramos?", "¿Me pasás el link para pedir 40 g a mi nombre?"]) {
    assert.equal((await ask(q)).split("\n").at(-1),portal+"armar&gramos=40",q);
  }
  assert.equal((await ask("Quiero hacer un pedido")).split("\n").at(-1),portal+"armar");
  assert.equal((await ask("¿Me pasás el link?")).split("\n").at(-1),portal+"armar");
  assert.deepEqual(jobs,[]);
  await ask("¿Abren el martes?");
  assert.doesNotMatch(JSON.stringify(jobs),/40 gramos|40g|gramos=|mi nombre/);
  assert.ok((await call("configure",{options:{...store.cfg.options,disabled:["pedidos"]}})).value);
  assert.equal(await ask(question),declined);
  assert.ok((await call("configure",{options:{...store.cfg.options,disabled:["armar"]}})).value);
  assert.equal(await ask(question),declined);
  assert.ok((await call("configure",{options:{...store.cfg.options,disabled:[],handoff:"armar"}})).value);
  incoming(question);
  assert.equal(c.handoff,"Derivación configurada");
  assert.equal(c.due,0);
});

test("Coco entiende pedidos libres, cambios y mensajes por partes sin aceptar datos inventados del modelo",async()=>{
  const {store,incoming}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[],queries=[],calls=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  store.accounts={run:async (action,line,sender)=>{calls.push([action,line,sender]);return ["24K","Lemon Haze","Silver 47","Privada"]; }};
  const ask=async (body,decision)=>{
    const count=sent.length;
    incoming(body);
    await store.generate(undefined,async data=>{queries.push(data);return decision;});
    assert.equal(sent.length,count+1,body);
    return sent.at(-1).split("\n").at(-1);
  };
  const question="armame un pedido de 20 gramos  de 24k dale";
  const link=portal+"armar&gramos=";
  assert.equal(await ask(question,{tema:"armar",gramos:45,variedad:"Privada"}),link+"20&variedad=24k");
  assert.equal(queries[0].actual,question);
  assert.equal(await ask("Y si lo bajamos a quince?",{tema:"armar",continuar:true,gramos:null}),link+"15&variedad=24k");
  assert.equal(queries[1].borrador,true);
  assert.equal(await ask("me va mejor la Lemon Haze",{tema:"armar",continuar:true,variedad:"Lemon Haze"}),link+"15&variedad=lemonhaze");
  assert.equal(await ask("Mejor 10",{tema:"armar",continuar:false,gramos:10,variedad:"Mejor"}),link+"10&variedad=lemonhaze");
  assert.equal(await ask("cambiá por Silver 47, dejá la misma cantidad",{tema:"armar",continuar:true,gramos:47,variedad:"Silver 47"}),link+"10&variedad=silver47");
  assert.equal(await ask("me preparás veinte gramos de Silver 47?",{tema:"armar",gramos:20,variedad:"Silver 47"}),link+"20&variedad=silver47");
  assert.equal(await ask("¿cómo vengo con lo que me queda este mes?",{tema:"cupo"}),portal+"cupo");
  assert.equal(await ask("preparalo entonces",{tema:"armar",continuar:true,gramos:50,variedad:"Privada"}),portal+"armar");
  incoming("Che, me gustaría llevar veinte gramos");
  assert.equal(await ask("de 24K si se puede",{tema:"armar",gramos:24,variedad:null}),link+"20&variedad=24k");
  assert.deepEqual(queries.at(-1).fragmentos,["Che, me gustaría llevar veinte gramos"]);
  assert.doesNotMatch(JSON.stringify(queries),/Privada|portal\/coco|54911|pendientes|confirmados/);
  assert.ok(calls.every(([action,from,who])=>action==="disponibilidad"&&from===line&&who===peer.split("@")[0]));
  assert.ok(sent.every(a=>!a.includes("Privada")));
  const n=queries.length;
  for(const q of ["mi DNI es 33333333", "Necesito la receta para mi diagnóstico", "Cancelá mi pedido", "armame un pedido para otra persona"]) {
    assert.equal(await ask(q,{tema:"armar"}),declined,q);
  }
  assert.equal(queries.length,n);
});

test("las sugerencias del modelo respetan temas desactivados y no traspasan un borrador a otro chat",async()=>{
  const {store,incoming}=fixture();
  const sent=[],calls=[];
  const c=store.chats.get(incoming("Inicio"));
  const other="5491100000002@s.whatsapp.net";
  const extra={peer:other,target:other};
  const b=store.chats.get(incoming("Inicio",extra));
  store.selectMode(c,"auto");
  store.selectMode(b,"auto");
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  store.accounts={run:async()=>{calls.push(true);return ["24K"];}};
  incoming("che, ¿me apartarías veinte de la 24K?");
  await store.generate(undefined,async()=>({tema:"armar",gramos:20,variedad:"24K"}));
  assert.ok(sent.at(-1).endsWith("gramos=20&variedad=24k"));
  incoming("y el enlace?",extra);
  let input;
  await store.generate(undefined,async data=>{input=data;return {tema:"armar",continuar:true,gramos:20,variedad:"24K"};});
  assert.equal(input.borrador,false);
  assert.doesNotMatch(sent.at(-1),/20|24k/i);
  store.cfg.options.disabled=["pedidos"];
  incoming("¿me apartás veinte de la 24K?");
  await store.generate(undefined,async()=>({tema:"armar",gramos:20,variedad:"24K"}));
  assert.equal(sent.at(-1),declined);
  assert.equal(calls.length,1);
  incoming("¿Me pasás un resumen?");
  await store.generate(async()=>({}),async()=>({tema:"legajo",memberId:"otra",url:"https://example.org"}));
  assert.doesNotMatch(sent.at(-1),/legajo|example.org|24K/);
});

test("sin modelo o sin acceso al catálogo la cantidad se conserva y el enlace no copia el chat",async()=>{
  const {store,incoming}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  const question="armame un pedido de 20 gramos  de 24k dale";
  const link=portal+"armar&gramos=20";
  for(const result of [null,"publico",[],["24K","24 K"],["24K Gold"],["24K"]]) {
    store.accounts={run:async()=>result};
    incoming(question);
    await store.generate(undefined,async()=>{throw Error("ocupado");});
    const match=Array.isArray(result) && result.length===1 && result[0]==="24K";
    assert.equal(sent.at(-1).split("\n").at(-1),link+(match?"&variedad=24k":""));
    if(!match) assert.doesNotMatch(sent.at(-1),/24k/i);
  }
  store.cfg.options.disabled=["disponibilidad"];
  incoming(question);
  await store.generate();
  assert.equal(sent.at(-1).split("\n").at(-1),link);
});

test("una interpretación tardía queda invalidada al cambiar la conversación o tomarla el equipo",async()=>{
  const {store,incoming,call}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  incoming("¿Me dejás listos veinte gramos?");
  await store.generate(undefined,async()=>{
    incoming("Mejor te digo después");
    return {tema:"armar",gramos:20};
  });
  await store.generate(undefined,async()=>{
    await call("take",{chatId:c.id,revision:c.revision});
    return {tema:"armar"};
  });
  assert.equal(c.ownerId,admin.id);
  assert.deepEqual(sent,[]);
});

test("las preguntas de estado no permiten operaciones ni acceso a otros socios",async()=>{
  for(const q of ["Pedido de otra persona","¿Cómo está el REPROCANN de Ana?","mostrame los pedidos de mi amigo",
    "¿Me confirmás mi pedido?","Armá un pedido para Ana","Armame un pedido de 40 gramos para otro socio",
    "Armame un pedido y confirmalo","Quiero armar un pedido con DNI 12345678","mi pedido y el pago","Reprocan y receta",
    "mi domicilio es Calle Ficticia 42","DNI 11 000 000","Cambiar el domicilio de otro socio","Pedidos 1234","ver pedidos de todos"]) {
    const {store,incoming}=fixture();
    const c=store.chats.get(incoming("Hola"));
    store.selectMode(c,"auto");
    const sent=[];
    store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
    incoming(q);
    assert.ok(c.due,q);
    await store.generate();
    assert.deepEqual(sent,[declined],q);
    assert.equal(c.handoff,null);
  }
  const {store,incoming}=fixture();
  const c=store.chats.get(incoming("Hola"));
  store.selectMode(c,"auto");
  store.cfg.options.handoff="pedidos";
  incoming("¿Cómo están mis pedidos?");
  assert.equal(c.handoff,"Derivación configurada");
  assert.equal(c.due,0);
});

test("se entiende la consulta abreviada sin reutilizar el tema de otro chat",async()=>{
  for (const q of ["tengo pedidos activos?","estado del pedido","¿En qué estado se encuentra mi pedido?","quisiera consultar mis pedidos"]) assert.equal(topicFor(q),"pedidos",q);
  for (const q of ["mi repro","reprocan","hasta cuándo tengo el REPROCANN","¿cuánto falta para que venza mi repro?"]) assert.equal(topicFor(q),"reprocann",q);
  for (const q of ["Cambiar mis datos de domicilio","Me mudé","¿cómo actualizo el código postal?","¿dónde cambio la dirección de envío?"]) assert.equal(topicFor(q),"datos",q);
  const {store,incoming}=fixture();
  const second="5491100000001@s.whatsapp.net";
  const c=store.chats.get(incoming("mi repro"));
  store.selectMode(c,"draft");
  const other=store.chats.get(incoming("Hola",{peer:second,target:second}));
  store.selectMode(other,"draft");
  const actions=[];
  store.accounts={run:async(action)=>{actions.push(action);return {estado:"VIGENTE",dias:2,vence:"2029-01-01"};}};
  incoming("¿Y cuándo vence?",{peer:second,target:second});
  await store.generate();
  assert.match(other.draft,/Te referís/);
  assert.deepEqual(actions,[]);
  incoming("¿Y cuándo vence?");
  await store.generate();
  assert.match(c.draft,/01\/01\/2029/);
  assert.deepEqual(actions,["reprocann"]);
  assert.equal(store.db.prepare("SELECT count(*) AS total FROM msg WHERE status='sending'").get().total,0);
});

test("el catálogo agrupa preguntas públicas y permite aprobar, desactivar y reactivar sin pausar",async()=>{
  const {store,incoming,call}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[];
  store.channel.send=async(_,text)=>{sent.push(text);return randomUUID();};
  const ask=async (question,topic=-1)=>{
    incoming(question);
    await store.generate(async()=>({topic}));
    assert.equal(store.mode(c),"auto");
    assert.equal(c.handoff,null);
    return sent.at(-1);
  };
  const get=async (who=admin)=>(await call("inbox",{catalog:"1"},who)).value.config.catalog;
  assert.equal(await ask("¿Qué días abren?"),unknown);
  assert.match(await ask("qué días abren"),/menú.*operador/);
  assert.equal(await ask("Me llamo Patricia y mi correo es patricia@example.test"),unknown);
  assert.equal(await ask("¿Cuándo vence el REPROCANN de Patricia?"),declined);
  const catalog=await get();
  assert.equal(catalog.pending.length,1);
  assert.equal(catalog.pending[0].question,"¿Qué días abren?");
  assert.equal(catalog.pending[0].count,2);
  assert.doesNotMatch(JSON.stringify(catalog),/Patricia|@example.test|5491100/);
  assert.equal(await get(operador),undefined);
  assert.equal((await call("inbox")).value.config.catalog,undefined);
  const answer="Abrimos los lunes y miércoles.";
  const update=enabled=>call("configure",{options:{...store.cfg.options,topics:[{question:"¿Qué días abren?",answer,enabled}]}});
  await update(true);
  assert.equal((await get()).pending.length,0);
  assert.equal(await ask("Que dias abren"),answer);
  await update(false);
  assert.equal(await ask("¿Qué días abren?"),declined);
  assert.equal(await ask("¿Qué días hay atención?",0),declined);
  assert.equal((await get()).custom[0].count,5);
  assert.equal(await ask("Hola").then(t=>t.includes("asociarte")),true);
  await update(true);
  assert.equal(await ask("Qué días abren"),answer);
});

test("las respuestas de cuenta se pueden desactivar sin consultar datos y la cortesía no bloquea la próxima pregunta",async()=>{
  const {store,incoming,call}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[],actions=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  store.accounts={run:async action=>{actions.push(action);return {pendientes:0,confirmados:1};}};
  await call("configure",{options:{...store.cfg.options,disabled:["reprocann"]}});
  incoming("¿Cómo está mi reprocan?");
  await store.generate();
  assert.deepEqual(sent,[declined]);
  assert.deepEqual(actions,[]);
  incoming("tengo algun pedido activo?");
  await store.generate();
  assert.deepEqual(actions,["pedidos"]);
  assert.match(sent[1],/confirmó/);
  assert.equal(store.mode(c),"auto");
  const {catalog}=store.snapshot({catalog:"1"},admin).config;
  assert.equal(catalog.base.find(t=>t.id==="pedidos").count,1);
  assert.equal(catalog.base.find(t=>t.id==="reprocann").count,1);
  assert.ok(!JSON.stringify(catalog).includes(sent[1]));
});

test("se recupera de adjuntos, modelo desconectado, errores de generación y derivaciones antiguas",async()=>{
  const {store,incoming}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  c.handoff="Sin respuesta aprobada";
  incoming("foto",{media:true}); await store.generate();
  store.online=false;
  incoming("¿Cuáles son sus horarios?"); await store.generate();
  store.online=true;
  incoming("¿Hoy abren?"); await store.generate(async()=>{throw Error("modelo");});
  assert.deepEqual(sent,[attachment,unavailable,unavailable]);
  incoming("Gracias");await store.generate();
  assert.match(sent.at(-1),/De nada/);
  assert.equal(c.handoff,null);
});

test("la toma manual y la solicitud de operador tienen prioridad sobre la cortesía",async()=>{
  for(const body of ["Quiero hablar con un operador por mi pedido","Necesito hablar con una persona","reclamo"]){
    const {store,incoming}=fixture();
    const c=store.chats.get(incoming("Inicio"));
    store.selectMode(c,"auto");
    incoming(body);
    assert.ok(c.handoff);
    incoming("Hola");
    assert.equal(c.due,0);
  }
  const {store,incoming,call}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  incoming("¿Qué variedades hay?");
  await call("take",{chatId:c.id,revision:c.revision},operador);
  await store.generate();
  assert.equal(c.ownerId,operador.id);
  assert.equal(c.due,0);
});

test("un cambio de catálogo invalida la generación vieja y usa la nueva selección",async()=>{
  const {store,incoming,call}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  const topic={question:"¿En qué horario atienden?",answer:"Atendemos por la mañana."};
  store.cfg.options.topics=[topic];
  incoming("¿Qué horarios tienen?");
  await store.generate(async()=>{
    await call("configure",{options:{...store.cfg.options,topics:[{...topic,enabled:false}]}});
    return {topic:0};
  });
  assert.equal(sent.length,0);
  await store.generate(async job=>{assert.equal(job.topics[0].answer,"");return {topic:0};});
  assert.deepEqual(sent,[declined]);
  assert.equal(c.handoff,null);
});

test("no reintenta una respuesta cuando WhatsApp no confirma el envío",async()=>{
  const {store,incoming}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  let tries=0;
  store.channel.send=async()=>{tries++;throw Error("no se confirmó");};
  incoming("¿Qué variedades hay?");
  await store.generate();
  incoming("Gracias");
  await store.generate();
  assert.equal(tries,1);
  assert.equal(c.handoff,"Verificar envío");
});

test("al actualizar solo se retiran avisos antiguos, sin procesar mensajes previos ni tomar chats ajenos",t=>{
  const dir=mkdtempSync(join(tmpdir(),"coco-prueba-"));
  const file=join(dir,"club.sqlite");
  const key=randomBytes(32).toString("base64");
  let store=new Store(file,key);
  t.after(()=>{store.db.close();rmSync(dir,{force:true,recursive:true});});
  const seed=(body,mode,reason,ownerId=null)=>{
    const id=store.receive({body,id:randomUUID(),peer:"",at:Date.now()},"test");
    const c=store.chats.get(id);
    Object.assign(c,{mode,handoff:reason,due:0,ownerId});
    store.save(c);
    return id;
  };
  const a=seed("¿Qué variedades hay?","auto","Consulta reservada");
  const b=seed("Quiero hablar con un operador sobre un pedido","auto","Consulta reservada");
  const c=seed("Consulta","off","Sin respuesta aprobada");
  const d=seed("Consulta","auto","Atención manual","operador");
  store.db.close();
  store=new Store(file,key);
  assert.equal(store.chats.get(a).handoff,null);
  assert.equal(store.chats.get(a).due,0);
  assert.equal(store.chats.get(b).handoff,"Pidió atención humana");
  assert.equal(store.chats.get(c).mode,"off");
  assert.equal(store.chats.get(d).ownerId,"operador");
  assert.equal(store.chats.get(d).handoff,"Atención manual");
  assert.equal(store.db.prepare("select count(*) AS n from msg").get().n,4);
});

test("el lunfardo y los mensajes abreviados llevan al mismo tema sin elegir un socio desde el texto",async()=>{
  const {store,incoming}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[],lookups=[];
  store.channel.send=async(_,text)=>{sent.push(text);return randomUUID();};
  store.accounts={run:async (...args)=>{lookups.push(args);return {confirmados:1,pendientes:0};}};
  for(const q of ["Che, ¿en qué quedó lo mío?","Che, q onda con mi pedido?","Y lo mío?","Hola Coco, ¿está listo mi pedido?"]){
    incoming(q);
    await store.generate();
    assert.equal(c.handoff,null);
  }
  assert.match(sent[0],/contás un poco más/);
  assert.equal(lookups.length,3);
  assert.ok(lookups.every(([action,src,who])=>action==="pedidos"&&src===line&&who===peer.split("@")[0]));
  assert.ok(sent.slice(1).every(t=>t.includes("un pedido activo")));
  const count=store.snapshot({catalog:"1"},admin).config.catalog.base.find(t=>t.id==="pedidos").count;
  assert.equal(count,3);
});

test("una pregunta por revisar se vincula, hereda el texto, suma usos y se desactiva junto a su respuesta",async()=>{
  const {store,call,incoming}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  const ask=async body=>{incoming(body);await store.generate(async()=>({topic:-1}));return sent.at(-1);};
  const catalog=()=>store.snapshot({catalog:"1"},admin).config.catalog;
  const topic={question:"¿Cuáles son los horarios?",answer:"Atendemos por la mañana.",variants:["¿Laburan el finde?","¿Cuándo abren?"]};
  assert.equal(await ask("¿Laburan el finde?"),unknown);
  assert.equal(catalog().pending.length,1);
  assert.ok((await call("configure",{options:{...store.cfg.options,topics:[topic]}})).value);
  assert.equal(catalog().pending.length,0);
  assert.equal(await ask("Che, laburan el finde porfa?"),topic.answer);
  assert.equal(catalog().custom[0].count,2);
  assert.ok((await call("configure",{options:{...store.cfg.options,topics:[{...topic,enabled:false}]}})).value);
  for(const q of ["Cuando abren?", "¿LABURAN EL FINDE?", topic.question]) assert.equal(await ask(q),declined);
  assert.equal(c.handoff,null);
  const conflict={question:"¿Qué días vienen?",answer:"Martes.",variants:["CHE, CUANDO ABREN?"]};
  assert.ok((await call("configure",{options:{...store.cfg.options,topics:[topic,conflict]}})).error);
  assert.ok((await call("configure",{options:{...store.cfg.options,topics:[{...topic,variants:["DESVINCULAR"]}]}})).error);
});

test("sin el puente autenticado todas las variantes remiten al portal privado",async()=>{
  const {store,call,incoming}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  const forms=[
    "¿Qué variedad hay hoy?", "que variedades tiene el club", "Che, q onda el catálogo?",
    "Y qué variedades hay disponibles?", "¿Qué variedades hay disponibles?", "Che, y q cepas quedan en stock hoy?",
    "¿Qué variedades tenés hoy?", "¿Cuáles del catálogo tienen stock?",
    "que hay par pedir hoy?", "Che, q hay pa pedir?", "¿Qué se puede pedir hoy?",
  ];
  for(const q of forms){incoming(q); await store.generate();}
  assert.deepEqual(sent,forms.map(()=>privateCatalog));
  const catalog=store.snapshot({catalog:"1"},admin).config.catalog;
  assert.equal(catalog.base.find(t=>t.id==="disponibilidad").count,forms.length);
  assert.equal(catalog.pending.length,0);
  assert.ok((await call("configure",{options:{...store.cfg.options,disabled:["disponibilidad"]}})).value);
  incoming("Y q variedades hay disponibles?"); await store.generate();
  assert.equal(sent.at(-1),declined);
  assert.equal(c.handoff,null);
  const dupe={question:"¿Qué variedades tenés disponibles hoy?",answer:"Otra respuesta."};
  assert.ok((await call("configure",{options:{...store.cfg.options,topics:[dupe]}})).error);
  assert.equal(topicFor("¿Y lo mío?","pedidos",store.cfg.options),"pedidos");
});

test("una presentación antes de la consulta de disponibilidad no acredita la identidad",async()=>{
  const {store,incoming,call}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[],queries=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  let authorized=true;
  store.accounts={run:async (...args)=>{queries.push(args);return authorized ? ["Ejemplo A"] : null;}};
  const ask=async body=>{
    const before=sent.length;
    incoming(body);
    await store.generate();
    assert.equal(sent.length,before+1);
    return sent.at(-1);
  };
  const question="si soy socio ya sabes quien soy,  qué variedades hay disponibles hoy?";
  const forms=[
    question, "Hola Coco, sí, ya soy socia del club. ¿Qué variedades hay hoy?",
    "Ya me reconocés, ¿me podés decir qué cepas quedan en stock hoy?",
    "Soy socio, y qué onda el catálogo?", "Quisiera saber qué variedades tienen disponibles hoy, gracias.",
  ];
  for (const q of forms) assert.equal(await ask(q),"Hoy figura disponible Ejemplo A."+stockLink);
  authorized=false;
  assert.equal(await ask(question),privateCatalog);
  assert.deepEqual(queries,Array.from({length:forms.length+1},()=>["disponibilidad",line,peer.split("@")[0]]));

  for (const q of ["Soy socio, ¿qué variedades hay y cuánto cuestan?", "Quiero comprar, ¿qué variedades hay?",
    "Soy el socio 123456, ¿qué variedades hay?", "¿Qué variedades hay para otro socio?"]) {
    assert.equal(await ask(q),declined);
  }
  const variants={disponibilidad:["¿Qué cepas tienen hoy?"]};
  const options={...store.cfg.options,variants};
  assert.equal(topicFor(question,null,options),null);
  assert.equal(topicFor("Ya soy socio, ¿qué cepas tienen hoy?",null,options),"disponibilidad");
  assert.equal(topicFor("Ya soy socio",null,options),"cuenta");
  assert.ok((await call("configure",{options:{...store.cfg.options,disabled:["disponibilidad"]}})).value);
  assert.equal(await ask(question),declined);
  assert.equal(queries.length,forms.length+1);
});

test("disponibilidad usa la línea y el remitente del puente, sin enviar nombres al modelo",async()=>{
  const {store,incoming,call}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[],queries=[],jobs=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  const answers=[["Ejemplo B","Ejemplo A","Ejemplo A"],["Ejemplo B"],[],null,["Dato\ninválido"],{name:"No mostrar"}];
  store.accounts=new Accounts();
  store.accounts.db={query:async (sql,args)=>{
    queries.push([sql,args]);
    if (!answers.length) throw Error("Conexión interrumpida");
    return {rows:[{resultado:answers.shift()}]};
  }};
  const ask=async text=>{
    incoming(text);
    await store.generate(async job=>{jobs.push(job);return {topic:-1};});
  };
  for (let n=0;n<7;n++) await ask("Che, ¿qué variedades hay hoy?");
  assert.deepEqual(sent,["Hoy figuran disponibles Ejemplo A y Ejemplo B."+stockLink,"Hoy figura disponible Ejemplo B."+stockLink,
    "Por ahora no hay variedades con stock disponible."+stockLink,privateCatalog,privateCatalog,privateCatalog,privateCatalog]);
  assert.equal(queries.length,7);
  for (const [sql,args] of queries) {
    assert.equal(sql,"SELECT coco_rele.disponibilidad($1,$2) AS resultado");
    assert.deepEqual(args,[line,peer.split("@")[0]]);
  }
  assert.equal(jobs.length,0);
  await ask("¿Atienden el sábado?");
  assert.equal(jobs.length,1);
  assert.doesNotMatch(JSON.stringify(jobs),/Ejemplo [AB]|5491100000000/);
  assert.ok((await call("configure",{options:{...store.cfg.options,disabled:["disponibilidad"]}})).value);
  await ask("¿Qué variedades hay?");
  assert.equal(sent.at(-1),declined);
  assert.equal(queries.length,7);
});

test("la disponibilidad del borrador sigue siendo privada y se cancela si el equipo toma el chat",async()=>{
  const {store,call,incoming}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"draft");
  store.accounts={run:async ()=>["Ejemplo A"]};
  incoming("¿Qué cepas hay?");
  await store.generate();
  assert.equal(c.draft,"Hoy figura disponible Ejemplo A."+stockLink);
  incoming("¿Qué variedades hay?");
  store.accounts.run=async ()=>{
    await call("take",{chatId:c.id,revision:c.revision});
    return ["Ejemplo B"];
  };
  await store.generate();
  assert.equal(c.ownerId,admin.id);
  assert.equal(c.draft,null);
});

test("una variante agregada a la cuenta consulta en el momento y no se salta una desactivación",async()=>{
  const {store,call,incoming}=fixture();
  const c=store.chats.get(incoming("Inicio"));
  store.selectMode(c,"auto");
  const sent=[],requests=[];
  store.channel.send=async(_,body)=>{sent.push(body);return randomUUID();};
  store.accounts={run:async action=>{requests.push(action);return {pendientes:0,confirmados:2};}};
  const variants={pedidos:["¿Qué onda el trámite de pedidos?"]};
  assert.ok((await call("configure",{options:{...store.cfg.options,variants}})).value);
  incoming("Che, q onda el tramite de pedidos?");await store.generate();
  assert.match(sent[0],/2 pedidos/);
  assert.ok((await call("configure",{options:{...store.cfg.options,disabled:["pedidos"]}})).value);
  incoming("q onda el tramite de pedidos");await store.generate();
  assert.equal(sent[1],declined);
  assert.deepEqual(requests,["pedidos"]);
});
