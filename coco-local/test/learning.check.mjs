import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash,randomBytes,randomUUID } from "node:crypto";
import { formsFor, questionKey } from "../../src/lib/coco/rules.ts";
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../store.mjs";
import { conversation } from "../history.mjs";
import { eventFor,observe,proposals,since } from "../learning.mjs";
import { dashboard,weekly,monday } from "../weekly.mjs";
import { registered } from "../dialogo.mjs";
import { declined, unknown } from "../catalog.mjs";
import { expireExpressions, expressions, interpretExpression } from "../language.mjs";

const admin={role:"ADMIN",id:"a",name:"Admin de prueba"};
const op={role:"OPERADOR",id:"b",name:"Equipo de prueba"};
const peer="5491100000000@s.whatsapp.net";
const line="5491199999999";
const key=()=>randomBytes(32).toString("base64");
const testItem={question:"¿Atienden los sábados?",answer:"La secretaría abre los sábados de 9 a 13.",general:true};
function fixture(s=new Store(":memory:",key()),mode="auto"){
  const out=[];
  s.online=true;
  s.channel={state:"connected",device:"demo",real:true,own:line,view:()=>({}),
    send:async(target,text)=>{assert.equal(target,peer);out.push(text);return randomUUID();}};
  s.cfg.options.delay=0;
  const receive=(body,extra={})=>s.receive({id:randomUUID(),target:peer,peer,body,name:"Socio Ficticio",at:Date.now(),...extra},line);
  const c=s.chats.get(receive("Hola"));
  s.selectMode(c,mode);
  const ask=async(body,fn=async()=>({topic:-1}))=>{
    receive(body);
    await s.generate(fn);
    return mode==="draft"?c.draftId:c.last;
  };
  const call=(action,b={},actor=admin)=>s.execute(randomUUID(),{action,chatId:c.id,revision:c.revision,...b},actor);
  const vote=(target,vote,details={})=>call("feedback",{target,vote,...details},op);
  const decide=(id,decision="approve",actor=admin,revision=s.cfg.revision)=>call("decide",{proposalId:id,decision,revision},actor);
  return {s,c,call,ask,vote,decide,out,receive};
}

test("el centro publica por canal, aplica el acceso a socios y deshace solo el catálogo",async t=>{
  const {s,c,ask,call,out}=fixture();
  t.after(()=>s.db.close());
  const web={role:"OPERADOR",id:"coco-vocabulario"};
  const question="¿Tienen biblioteca?",other="¿Puedo leer libros?",answer="La biblioteca abre los martes.";
  const lesson={title:"Biblioteca",question,answer,channel:"both",variants:[other]};
  const lookup=async(q,topic=null)=>{
    const match=createHash("sha256").update(questionKey(q)).digest("hex");
    const result=await call("vocabulary",{lookup:{match,topic}},web);
    assert.ok(result.value);
    return result.value.lesson;
  };
  const save=async(options)=>{
    const result=await call("configure",{revision:s.cfg.revision,options:{...s.cfg.options,...options}});
    assert.ok(result.value,result.error);
  };
  const changes=()=>s.snapshot({catalog:"1"},admin).config.catalog.changes;
  await save({topics:[{...lesson,draft:true}]});
  assert.equal(await lookup(question),undefined);
  assert.equal(s.snapshot({catalog:"1"},op).config.catalog,undefined);
  assert.ok((await call("vocabulary",{lookup:{topic:"stock"}},admin)).error);
  await ask(question);
  assert.equal(out.at(-1),declined);
  await save({topics:[{...lesson,channel:"web"}]});
  assert.equal((await lookup(other)).reply.text,answer);
  assert.equal((await lookup(other,"actividades")).reply.text,answer);
  assert.equal((await lookup(other,"club")).reply.text,answer);
  assert.deepEqual(await lookup(other,"pedidos"),{topic:"pedidos"});
  await ask(other);
  assert.equal(out.at(-1),declined);
  await save({topics:[{...lesson,channel:"wa",membersOnly:true}]});
  assert.equal(await lookup(question),undefined);
  s.accounts={run:async()=>"publico"};
  await ask(question);
  assert.match(out.at(-1),/registraste en el Club/);
  s.accounts={run:async()=>"propia"};
  await ask(other);
  assert.equal(out.at(-1),answer);
  const prior=changes()[0].id;
  await save({topics:[lesson],disabled:["pedidos"],channels:{disponibilidad:"wa"}});
  assert.deepEqual(await lookup(question,"stock"),{paused:true});
  assert.deepEqual(await lookup("¿Cómo van mis pedidos?"),{paused:true});
  await save({delay:15,start:"10:00"});
  const restore=changes()[0].id;
  assert.equal(changes().length,4);
  assert.ok((await call("configure",{revision:s.cfg.revision,restore:prior})).error);
  assert.ok((await call("configure",{revision:s.cfg.revision,restore},op)).error);
  assert.ok((await call("configure",{revision:s.cfg.revision-1,restore})).error);
  assert.ok((await call("configure",{revision:s.cfg.revision,restore})).value);
  assert.equal(s.cfg.options.delay,15);
  assert.equal(s.cfg.options.start,"10:00");
  assert.equal(s.cfg.options.topics[0].membersOnly,true);
  assert.equal(c.mode,"auto");
  assert.equal(await lookup(question),undefined);
  assert.deepEqual(await lookup("¿Cómo van mis pedidos?"),{topic:"pedidos"});
  assert.equal(JSON.stringify(changes()).includes(answer),false);
});

test("las frases nuevas conservan las operaciones protegidas y el texto del Club llega a los dos canales",async t=>{
  const {s,ask,call,out}=fixture();
  t.after(()=>s.db.close());
  const web={role:"OPERADOR",id:"coco-vocabulario"};
  const phrase="¿Qué queda en la vitrina?",text="Podés coordinar la entrega con el equipo.";
  const aliases=[...formsFor("disponibilidad",s.cfg.options).slice(1),phrase];
  const options={...s.cfg.options,variants:{disponibilidad:aliases},clubAnswers:{envios_club:text}};
  const result=await call("configure",{revision:s.cfg.revision,options});
  assert.ok(result.value,result.error);
  const match=createHash("sha256").update(questionKey(phrase)).digest("hex");
  assert.deepEqual((await call("vocabulary",{lookup:{match,topic:null}},web)).value.lesson,{topic:"stock"});
  assert.equal((await call("vocabulary",{lookup:{topic:"envios_club"}},web)).value.lesson.reply.text,text);
  await ask(formsFor("envios_club",options)[0]);
  assert.equal(out.at(-1),text);
  s.accounts={run:async()=>["Ejemplo privado"]};
  await ask(phrase);
  assert.match(out.at(-1),/Ejemplo privado/);
  const signal={origin:"a".repeat(64),meaning:"pedidos",at:Date.now()};
  await call("vocabulary",{key:"cartelera",signal},web);
  const version=expressions(s)[0].revision;
  assert.ok((await call("decide",{decision:"ask",expression:"cartelera",version})).value);
  assert.equal(expressions(s)[0].ask,true);
  assert.equal(interpretExpression(s,"la cartelera").expression.hint,undefined);
  assert.equal((await call("vocabulary",{key:"cartelera"},web)).value.hint,undefined);
});

test("las aclaraciones de chats distintos enseñan expresiones y siempre consultan la cuenta actual",async t=>{
  const {s,receive,call}=fixture();
  t.after(()=>s.db.close());
  const sent=[],lookups=[];
  s.online=false;
  s.channel.send=async(to,body)=>{sent.push({to,body});return randomUUID();};
  s.accounts={run:async(action,_,sender)=>{
    lookups.push([action,sender]);
    if(action==="pedidos")return {confirmados:0,pendientes:1};
    return sender.endsWith("1")?["Ejemplo Uno"]:sender.endsWith("2")?["Ejemplo Dos"]:null;
  }};
  const ask=async(n,text)=>{
    const from="549110000000"+n+"@s.whatsapp.net";
    const extra={peer:from,target:from};
    const chat=s.chats.get(s.hash(line+"/"+from));
    if(!chat)s.selectMode(s.chats.get(receive("Hola",extra)),"auto");
    const before=sent.length;
    receive(text,extra);
    await s.generate();
    assert.equal(sent.length,before+1,text);
    assert.equal(sent.at(-1).to,from);
    return sent.at(-1).body;
  };
  assert.match(await ask(1,"¿Me pasás la cartelera?"),/stock disponible.*pedidos activos.*historial/);
  assert.deepEqual(lookups,[]);
  assert.match(await ask(1,"Me refiero al stock"),/Ejemplo Uno/);
  assert.deepEqual(expressions(s)[0].votes,{stock:1});
  assert.match(await ask(1,"La cartelera de hoy"),/Te referís al stock/);
  await ask(1,"Sí");
  assert.deepEqual(expressions(s)[0].votes,{stock:1});
  assert.match(await ask(2,"Che, ¿qué tienen en cartelera hoy?"),/Te referís al stock/);
  assert.match(await ask(2,"Sí"),/Ejemplo Dos/);
  assert.equal(expressions(s)[0].direct,"stock");
  assert.match(await ask(3,"¿Qué onda la cartelera del club?"),/tema=stock$/);
  assert.doesNotMatch(sent.at(-1).body,/Ejemplo/);
  assert.deepEqual(lookups.at(-1),["disponibilidad","5491100000003"]);
  assert.match(await ask(3,"No, me refiero a mis pedidos"),/pedido activo/);
  assert.equal(expressions(s)[0].conflict,true);
  assert.match(await ask(4,"Cartelera"),/stock disponible.*pedidos activos.*historial/);
  const [item]=dashboard(s).expressions;
  assert.doesNotMatch(JSON.stringify(item),/54911|Ejemplo|chat|source|signals|tag|Ficticio/);
  const decide=(decision,version=item.revision,actor=admin)=>call("decide",{expression:item.key,version,decision},actor);
  assert.ok((await decide("pedidos",item.revision,op)).error);
  assert.ok((await decide("armar")).error);
  assert.ok((await decide("pedidos")).value);
  assert.ok((await decide("stock")).error);
  assert.match(await ask(4,"La cartelera"),/pedido activo/);
  s.cfg.options.disabled=["pedidos"];
  const count=lookups.length;
  assert.equal(await ask(5,"Cartelera"),declined);
  assert.equal(lookups.length,count);
  assert.ok((await decide("block",expressions(s)[0].revision)).value);
  assert.equal(interpretExpression(s,"la cartelera"),undefined);
  assert.ok((await decide("reset",expressions(s)[0].revision)).value);
  assert.equal(expressions(s).length,0);
});

test("el vocabulario del portal y WhatsApp es común, se conserva al reiniciar y no acepta comandos de clientes",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"coco-exp-"));
  const secret=key(), file=join(dir,"prueba.sqlite");
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const a=fixture(new Store(file,secret));
  const web={role:"OPERADOR",id:"coco-vocabulario"};
  const signal={origin:"a".repeat(64),meaning:"pedidos",at:Date.now()};
  const body={key:"mi paquetito",signal};
  for (const who of [admin,op]) assert.ok((await a.call("vocabulary",body,who)).error);
  for (const key of ["mi pedido para Ana","12345678","mi historial medico","pasame la cartelera","constructor"])
    assert.ok((await a.call("vocabulary",{key,signal},web)).error);
  assert.ok((await a.call("vocabulary",{...body,signal:{...signal,meaning:"armar"}},web)).error);
  assert.deepEqual((await a.call("vocabulary",body,web)).value.hint,"pedidos");
  const other={...signal,meaning:null,at:signal.at+10};
  assert.equal((await a.call("vocabulary",{...body,signal:other},web)).value.hint,"pedidos");
  assert.equal((await a.call("vocabulary",{...body,signal:{...signal,meaning:null}},web)).value.hint,undefined);
  assert.equal((await a.call("vocabulary",body,web)).value.hint,"pedidos");
  a.s.db.close();
  const b=fixture(new Store(file,secret));
  t.after(()=>b.s.db.close());
  b.s.accounts={run:async()=>({confirmados:1,pendientes:0})};
  await b.ask("¿Cómo viene mi paquetito?");
  assert.match(b.out.at(-1),/estado de tus pedidos activos/);
  await b.ask("mi pedido");
  const result=await b.call("vocabulary",{key:body.key},web);
  assert.equal(result.value.direct,"pedidos");
  assert.doesNotMatch(JSON.stringify(result.value),/54911|paquetito|count|votes|origin/);
  expireExpressions(b.s,Date.now()+61*86400000);
  assert.deepEqual(expressions(b.s),[]);
});

test("los borradores enseñan solo si el equipo envió intactas la pregunta y la respuesta",async t=>{
  const {s,c,call,receive}=fixture(undefined,"off");
  t.after(()=>s.db.close());
  s.accounts={run:async()=>["Prueba"]};
  assert.ok((await call("take")).value);
  async function draft(body) {
    receive(body);
    assert.ok((await call("suggest")).value);
    await s.generate();
    assert.ok(c.draft);
  }
  async function send(body=c.draft) {
    assert.ok((await call("send",{requestId:randomUUID(),body})).value);
  }
  await draft("Pasame la cartelera");
  await send("Otra cosa");
  await draft("Stock");
  await send();
  assert.deepEqual(expressions(s),[]);
  await draft("Pasame la cartelera");
  await send();
  await draft("El stock");
  await send("Listo");
  assert.deepEqual(expressions(s),[]);
  await draft("Pasame la cartelera");
  await send();
  await draft("Me refiero al stock");
  assert.match(c.draft,/Prueba/);
  assert.deepEqual(expressions(s),[]);
  await send();
  assert.equal(expressions(s)[0].hint,"stock");
  assert.equal(s.mode(c),"off");
});

test("no aprende de cambios de tema, envíos fallidos, aclaraciones viejas ni simulaciones",async t=>{
  const {s,c,ask,call}=fixture();
  t.after(()=>s.db.close());
  const now=Date.now;
  s.accounts={run:async()=>["A"]};
  await ask("¿La cartelera?");
  await ask("Gracias");
  await ask("Stock");
  await ask("¿La cartelera?");
  s.db.prepare("UPDATE msg SET status='failed' WHERE id=?").run(c.last);
  await ask("Stock");
  await ask("¿La cartelera?");
  t.mock.method(Date,"now",()=>now()+16*60000);
  await ask("Stock");
  const {chatId}=(await call("simulate",{body:"¿La cartelera?",simulator:true,chatId:undefined})).value;
  await s.generate();
  await call("simulate",{body:"stock",chatId});
  await s.generate();
  assert.deepEqual(expressions(s),[]);
});

test("la propuesta se separa del chat y solo una aprobación vigente modifica el catálogo",async()=>{
  const {s,c,ask,call,decide,vote,out}=fixture();
  const ref=await ask("El socio Ficticio pregunta por los sábados");
  assert.equal(out[0],unknown);
  assert.ok((await vote(ref,"teach",testItem)).value);
  const [item]=proposals(s);
  assert.equal(item.state,"pending");
  assert.doesNotMatch(JSON.stringify(item),/Ficticio|549110|chat|actor|Admin|Equipo|target/);
  assert.equal(s.cfg.options.topics.length,0);
  assert.equal((await call("inbox",{learning:"1"},op)).value.config.learning,undefined);
  assert.equal((await call("inbox",{learning:"1"})).value.config.learning.proposals.length,1);
  assert.ok((await decide(item.id,"approve",op)).error);
  assert.ok((await decide(item.id,"approve",admin,s.cfg.revision-1)).error);
  assert.ok((await vote(ref,"teach",{...testItem,version:1})).error);
  assert.ok((await decide(item.id)).value);
  assert.ok((await decide(item.id)).error);
  assert.equal(out.length,1);
  assert.equal(c.handoff,null);
  assert.equal(s.mode(c),"auto");
  await ask(testItem.question);
  assert.equal(out.at(-1),testItem.answer);
  assert.equal(dashboard(s).current.wrong,1);
  assert.equal(dashboard(s).current.rated,1);
  assert.equal(dashboard(s).current.auto,2);
});
test("un rechazo no publica y la corrección de una variante no reactiva el grupo",async()=>{
  const {s,ask,vote,decide,out}=fixture();
  s.cfg.options.topics=[{question:"¿Qué días abren?",answer:"Los viernes.",variants:[testItem.question],enabled:false}];
  const ref=await ask(testItem.question);
  assert.ok((await vote(ref,"teach",testItem)).value);
  assert.equal(dashboard(s).proposals[0].current,"Los viernes.");
  assert.ok((await decide(proposals(s)[0].id,"reject")).value);
  assert.equal(s.cfg.options.topics[0].answer,"Los viernes.");
  assert.ok((await vote(await ask(testItem.question),"teach",testItem)).value);
  assert.ok((await decide(proposals(s).find(p=>p.state==="pending").id)).value);
  assert.equal(s.cfg.options.topics.length,1);
  assert.equal(s.cfg.options.topics[0].answer,testItem.answer);
  await ask("¿Qué días abren?");
  assert.equal(out.at(-1),declined);
});

test("bloquea datos personales, inyecciones de cuenta y cambios de otro chat",async()=>{
  const {s,ask,c,call,vote,receive}=fixture();
  const inbound=c.last;
  const ref=await ask("Hola");
  const other=receive("Hola",{peer:"5491100000009@s.whatsapp.net"});
  assert.ok((await vote(inbound,"bad")).error);
  assert.ok((await call("feedback",{chatId:other,target:ref,vote:"bad"})).error);
  for (const patch of [
    {answer:"Te llamo al +54 11 1234 5678."},{question:"¿Cuándo vence mi REPROCANN?"},{question:"¿Qué onda mi pedido?"},
    {question:"DESVINCULAR"},{answer:"Escribime a prueba@example.test."},{answer:"Vivo en calle 123."},
    {answer:"Avisale a Ficticio."},{answer:"Consultá con Juan Pérez."},{general:false},
  ]) assert.ok((await vote(ref,"teach",{...testItem,...patch})).error,JSON.stringify(patch));
  assert.equal(proposals(s).length,0);
  assert.equal(dashboard(s).current.rated,0);
  assert.ok((await vote(ref,"good")).value);
  assert.ok((await vote(ref,"bad")).error);
  assert.ok((await vote(ref,"bad",{reason:"context",version:1})).value);
  assert.equal(dashboard(s).current.lost[0].count,1);
  assert.equal(dashboard(s).current.rated,1);
});
test("los borradores distinguen aceptación, edición y falta de envío, sin duplicar la evaluación",async()=>{
  const {s,c,call,ask,vote}=fixture(undefined,"draft");
  const ref=await ask("¿Qué onda el catálogo?");
  assert.ok((await vote(ref,"good")).value);
  assert.ok((await call("take")).value);
  assert.ok((await call("send",{requestId:randomUUID(),body:c.draft})).value);
  assert.equal((await call("inbox",{chat:c.id})).value.messages.at(-1).feedback.vote,"good");
  assert.ok((await call("release")).value);
  await ask("¿Qué onda el catálogo?");
  await call("take");
  await call("send",{requestId:randomUUID(),body:"Un texto diferente."});
  await call("release");
  await ask("Hola");
  const r=dashboard(s).current;
  assert.equal(r.drafts,3); assert.equal(r.auto,0);
  assert.equal(r.accepted,1); assert.equal(r.edited,1);
  assert.equal(r.samples,3); assert.equal(r.positive,1);
});

test("el simulador conserva turnos y nunca usa una cuenta ni contamina el informe",async()=>{
  const {s,c,call,out}=fixture();
  let lookups=0;
  s.accounts={run:async()=>{lookups++;}};
  const sim=(body,chatId)=>call("simulate",{body,chatId,simulator:true});
  assert.ok((await sim("Hola",c.id)).error);
  const id=(await sim("¿Qué variedades tiene el Club?")).value.chatId;
  await s.generate();
  const chat=s.chats.get(id);
  assert.equal(s.mode(chat),"auto");
  assert.ok((await call("feedback",{chatId:id,target:chat.last,vote:"good"})).error);
  await sim("¿Tengo un pedido activo?",id);
  await s.generate();
  assert.equal(lookups,0);
  assert.equal(out.length,0);
  const snapshot=s.snapshot({chat:id},admin);
  assert.equal(snapshot.messages.length,4);
  assert.ok(snapshot.messages.at(-1).body.includes("número"));
  assert.equal(dashboard(s).current.samples,0);
  assert.equal(dashboard(s).current.auto,0);
  await sim("Quiero hablar con una persona",id);
  assert.equal(chat.handoff,"Pidió atención humana");
  assert.equal(dashboard(s).current.sensitive,0);
});

test("la memoria retiene la intención entre agradecimientos sin exponer la ficha",async()=>{
  const {s,c,ask,out,receive}=fixture();
  s.accounts={run:async()=>({pendientes:1,confirmados:0})};
  await ask("¿Qué onda mi pedido?");
  await ask("Gracias, Coco");
  await ask("¿Y lo mío?");
  assert.match(out.at(-1),/pedido activo|confirmar|pendiente/i);
  await ask("¿Laburan el finde?");
  let summary=conversation(s,c,"",s.cfg.options,true).memory;
  assert.ok(summary.covered.includes("Pedidos"));
  assert.ok(summary.pending.includes("¿Laburan el finde?"));
  assert.doesNotMatch(JSON.stringify(summary),/Ficticio|54911|1 pedido/);
  const other=receive("Gracias",{peer:"5491100000008@s.whatsapp.net"});
  assert.doesNotMatch(JSON.stringify(s.snapshot({chat:other},admin).chats.find(chat=>chat.id===other).memory),/Pedidos|finde/);
  receive("Quiero hablar con una persona");
  summary=conversation(s,c,"",s.cfg.options,true).memory;
  assert.equal(summary.human,true);
  const report=dashboard(s).current;
  assert.equal(report.routed,1);
  assert.equal(report.sensitive,1);
  assert.equal(report.questions[0].text,"¿Laburan el finde?");
});

test("se miden repeticiones reales, omisiones informadas y fallas de entrega",async()=>{
  const {s,ask,vote}=fixture();
  const a=await ask("¿Qué variedades hay hoy?");
  const b=await ask("¿Qué variedades tiene el club?");
  assert.equal(eventFor(s,a).repeat,false);
  assert.equal(eventFor(s,b).repeat,true);
  await vote(a,"bad",{reason:"sensitive"});
  const r=dashboard(s).current;
  assert.equal(r.sensitive,1); assert.equal(r.routed,0); assert.equal(r.repeated,1);
  s.channel.send=async()=>"id-prov";
  await ask("Hola");
  s.receive({id:"id-prov",status:"failed"},line);
  assert.equal(dashboard(s).current.auto,2);
  s.channel.send=async()=>{ throw Error(); };
  await ask("Gracias");
  assert.equal(dashboard(s).current.auto,2);
});

test("el informe cierra el lunes argentino, se recupera tras reiniciar y no aprueba sugerencias solo",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"aprendizaje-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,"test.db"), secret=key();
  const {s,ask,decide}=fixture(new Store(file,secret));
  s.cfg.options.topics=[{question:"¿Qué días abren?",answer:"Atendemos los sábados."}];
  s.save();
  assert.equal(monday(Date.parse("2026-12-28T02:59:59Z")),Date.parse("2026-12-21T03:00:00Z"));
  assert.equal(monday(Date.parse("2026-12-28T03:00:00Z")),Date.parse("2026-12-28T03:00:00Z"));
  await ask("¿Laburan el finde?");
  await ask("Soy Ficticio, mi correo es privado@example.test");
  const start=monday(since(s)),next=start+7*86400000;
  let calls=0;
  const engine=async job=>{
    calls++;
    assert.equal(job.query,"¿Laburan el finde?");
    assert.doesNotMatch(JSON.stringify(job),/Ficticio|privado|example|54911/);
    return {topic:0};
  };
  await weekly(s,engine,next);
  await weekly(s,engine,next+3000);
  assert.equal(calls,1);
  const view=dashboard(s,next+3000);
  assert.equal(view.reports.length,1);
  assert.equal(view.reports[0].auto,2);
  assert.equal(view.current.auto,0);
  assert.equal(view.reports[0].unlisted,1);
  assert.doesNotMatch(JSON.stringify(view),/Ficticio|privado|example|54911/);
  assert.equal(registered("¿Laburan el finde?",s.cfg.options),undefined);
  assert.ok((await decide(view.proposals[0].id)).value);
  assert.equal(s.cfg.options.topics.length,1);
  assert.equal(registered("¿Laburan el finde?",s.cfg.options),0);
  const rows=s.db.prepare("SELECT data FROM proposal UNION ALL SELECT data FROM weekly UNION ALL SELECT data FROM observation").all();
  for(const r of rows) assert.equal(Buffer.from(r.data).includes("Laburan"),false);
  s.db.close();
  const restored=new Store(file,secret);
  assert.equal(dashboard(restored,next+6000).reports.length,1);
  assert.equal(proposals(restored)[0].state,"approved");
  assert.equal(registered("¿Laburan el finde?",restored.cfg.options),0);
  restored.db.close();
});

test("las semanas parciales comparan el mismo lapso y un voto no modifica un informe cerrado",async()=>{
  const {s}=fixture();
  const start=monday(Date.now())+7*86400000;
  const now=start+7*86400000+2*3600000;
  const add=(id,time)=>observe(s,id,{at:time,kind:"auto",topic:"saludo",ms:4500});
  add("previo",start+1000); add("tarde",start+4*3600000); add("actual",now-5000);
  await weekly(s,null,now);
  const result=dashboard(s,now);
  assert.equal(result.previous.samples,1);
  assert.equal(result.reports[0].samples,2);
  assert.equal(result.current.samples,1);
  assert.equal(result.current.duration,4500);
  observe(s,"tarde",{...eventFor(s,"tarde"),vote:"bad"});
  assert.equal(dashboard(s,now).reports[0].wrong,0);
});

test("la revisión de contexto abre solo el hilo marcado y no enlaza propuestas al chat",async()=>{
  const {s,c,ask,call,vote}=fixture();
  const ref=await ask("¿Qué días abren?");
  assert.ok((await vote(ref,"teach",{...testItem,reason:"context"})).value);
  const learning=(await call("inbox",{learning:"1"})).value.config.learning;
  assert.equal(learning.current.cases.length,1);
  assert.equal(learning.current.cases[0].chatId,c.id);
  assert.doesNotMatch(JSON.stringify(learning.proposals),new RegExp(c.id+"|Ficticio|549110"));
  assert.ok(!(await call("inbox",{learning:"1"},op)).value.config.learning);
  const now=monday(Date.now())+7*86400000;
  await weekly(s,null,now);
  const stored=s.db.prepare("SELECT * FROM weekly ORDER BY start DESC LIMIT 1").get();
  assert.ok(!JSON.stringify(s.open(stored.data,"week/"+stored.start)).includes(c.id));
  assert.equal(dashboard(s,now).reports[0].cases[0].chatId,c.id);
});

test("el cierre puede proponer información pública nueva, sin inventarla ni publicarla",async()=>{
  const {s,ask,decide,out}=fixture();
  s.cfg.options.info="Atendemos los martes de 10 a 14.";
  await ask("¿Qué días abren?");
  const now=monday(Date.now())+7*86400000;
  await weekly(s,async job=>({topic:job.topics.findIndex(t=>t.id?.startsWith("info_")),draft:"Texto inventado"}),now);
  const [p]=proposals(s);
  assert.equal(p.answer,s.cfg.options.info);
  assert.equal(p.state,"pending");
  assert.equal(out.length,1);
  assert.equal(s.cfg.options.topics.length,0);
  assert.ok((await decide(p.id)).value);
  await ask("¿Qué días abren?");
  assert.equal(out.at(-1),s.cfg.options.info);
});

test("se puede enseñar una respuesta pública integrada, sin reemplazar una consulta de cuenta",async()=>{
  const {s,ask,vote,decide,out}=fixture();
  const question="¿Cómo me anoto?";
  const answer="Entrá en la web y completá el formulario de inscripción.";
  assert.ok((await vote(await ask(question),"teach",{question,answer,general:true})).value);
  assert.ok((await decide(proposals(s)[0].id)).value);
  await ask("¿Cómo empiezo la inscripción?");
  assert.equal(out.at(-1),answer);
  assert.equal(s.cfg.options.topics.length,0);
  assert.equal(s.cfg.options.answers.iniciar_inscripcion,answer);
});
