import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Store } from "../store.mjs";
import { attachReference } from "../bridge-attachment.mjs";
import { parseEvent } from "../channel.mjs";

const line="5491199999999";
const peer="5491100000000@s.whatsapp.net";
const week=7*86400000;
const caption="Pie de foto privado";
const imageMessage={
  caption, fileLength:400, fileSha256:randomBytes(32), mediaKey:randomBytes(32),
  directPath:"/v/t62.000/demo?param=ficticio&x=1",
};
function incoming(message={imageMessage},extra={}){
  const e={chatId:peer,hasMedia:true,mediaType:"image",body:caption,
    timestamp:Math.floor(Date.now()/1000),messageId:randomUUID(),...extra};
  attachReference(e,{message});
  return parseEvent(JSON.parse(JSON.stringify(e)),line);
}
function fixture(t){
  const store=new Store(":memory:",randomBytes(32).toString("base64"));
  t.after(()=>store.db.close());
  store.online=true;
  store.channel={state:"connected",real:true,own:line,device:"local",view:()=>({state:"connected"})};
  const call=(b,role="OPERADOR")=>store.execute(randomUUID(),b,{role,id:"test",name:"Prueba"});
  const read=async chat=>(await call({action:"inbox",chat})).value.messages;
  return {store,call,read};
}

test("el puente solo admite chats directos y descarta referencias privadas, externas e incompletas",()=>{
  assert.equal(incoming(undefined,{isGroup:true}),undefined);
  assert.equal(incoming(undefined,{chatId:"000000@g.us"}),undefined);
  for(const message of [
    {viewOnceMessage:{message:{imageMessage}}}, {viewOnceMessageV2:{message:{imageMessage}}},
    {ephemeralMessage:{message:{imageMessage}}}, {imageMessage:{...imageMessage,viewOnce:true}},
    {imageMessage:{...imageMessage,contextInfo:{expiration:86400}}},
  ]){
    const event=incoming(message);
    assert.deepEqual(event.attachment,{kind:"image",state:"private"});
    assert.equal(event.body,"Imagen");
  }
  for(const attrs of [{directPath:"https://example.com/x"}, {directPath:"//example.com/x"},
    {directPath:null,url:"https://example.com/x"}, {mediaKey:null}, {fileSha256:null}, {fileLength:-1}, {fileLength:17*1024*1024}]){
    const event=incoming({imageMessage:{...imageMessage,...attrs}});
    assert.equal(event.attachment.ref,undefined);
    assert.equal(event.attachment.state,attrs.fileLength>16*1024*1024?"large":"failed");
  }
});

test("solo el equipo accede a las partes del mensaje correcto, sin claves, duplicados ni cambios de modo",async t=>{
  const {store,call,read}=fixture(t);
  const bytes=randomBytes(600000);
  const thumbnail=randomBytes(900);
  let downloads=0;
  store.media.read=async()=>{downloads++;return {bytes,thumbnail}};
  const event=incoming();
  const chatId=store.receive(event,line);
  store.receive(event,line);
  const revision=store.chats.get(chatId).revision;
  await store.media.drain();
  const rows=await read(chatId);
  assert.equal(rows.length,1);
  assert.equal(downloads,1);
  const [m]=rows;
  assert.equal(m.body,"Imagen");
  assert.equal(m.attachment.expires,event.at+week);
  assert.equal(m.attachment.parts,2);
  assert.equal(m.attachment.caption,caption);
  for(const value of [event.attachment.ref.key,event.attachment.ref.path,thumbnail.toString("base64")]){
    assert.ok(!JSON.stringify(rows).includes(value));
  }
  const command={action:"media",chatId,messageId:m.id,part:-1};
  assert.equal((await call(command)).value.data,thumbnail.toString("base64"));
  const parts=[];
  for(const part of [0,1]){
    const result=await call({...command,part},part?"ADMIN":"OPERADOR");
    parts.push(Buffer.from(result.value.data,"base64"));
  }
  assert.ok(bytes.equals(Buffer.concat(parts)));
  assert.ok((await call(command,"SOCIO")).error);
  for(const changes of [{chatId:randomUUID()},{messageId:randomUUID()},{part:2},{part:"0"},{part:0.5},{part:-2}]){
    assert.ok((await call({...command,...changes})).error);
  }
  assert.equal(store.chats.get(chatId).revision,revision);
  assert.equal(store.mode(store.chats.get(chatId)),"off");
  const raw=store.db.prepare("SELECT info, data FROM media JOIN media_part USING(message) WHERE part=-1").get();
  assert.ok(!Buffer.from(raw.info).includes(caption));
  assert.ok(!Buffer.from(raw.data).includes(thumbnail.toString("base64")));
  const saved=store.db.prepare("SELECT data FROM msg").get();
  assert.ok(!JSON.stringify(store.open(saved.data,m.id)).includes(caption));
  store.media.purge(event.at+week-1);
  assert.equal((await read(chatId))[0].attachment.state,"ready");
  store.media.purge(event.at+week);
  assert.deepEqual((await read(chatId))[0].attachment,{kind:"image",state:"expired"});
  assert.equal(store.db.prepare("SELECT count(*) n FROM media_part").get().n,0);
  assert.equal(store.db.prepare("SELECT count(*) n FROM media").get().n,0);
  assert.ok((await call(command)).error);
});

test("un audio vencido no se puede abrir ni antes de la limpieza, y los mensajes temporales no se descargan",async t=>{
  const {store,call,read}=fixture(t);
  const kinds=[];
  store.media.read=async({kind})=>{kinds.push(kind);return {bytes:Buffer.alloc(1024)}};
  const chatId=store.receive(incoming({audioMessage:imageMessage},{mediaType:"ptt"}),line);
  store.receive(incoming({audioMessage:imageMessage},{mediaType:"audio",fromOwner:true}),line);
  store.receive(incoming({imageMessage:{...imageMessage,viewOnce:true}}),line);
  store.receive(incoming(undefined,{timestamp:Math.floor((Date.now()-week)/1000)}),line);
  await store.media.drain();
  const rows=await read(chatId);
  assert.deepEqual(kinds,["voice","audio"]);
  assert.deepEqual(rows.map(m=>m.attachment.state),["ready","ready","private","expired"]);
  assert.equal(rows[1].source,"phone");
  assert.equal(rows[0].attachment.caption,"");
  assert.equal(store.db.prepare("SELECT count(*) n FROM media").get().n,2);
  const command={action:"media",chatId,messageId:rows[0].id,part:0};
  assert.ok((await call(command)).value.data);
  store.db.prepare("UPDATE media SET expires=?").run(Date.now());
  assert.ok((await call(command)).error);
  assert.equal((await read(chatId))[0].attachment.state,"expired");
});

test("una descarga fallida no frena el siguiente adjunto ni el automático",async t=>{
  const {store,read}=fixture(t);
  store.media.read=async({kind})=>{if(kind==="image")throw Error("falló");return {bytes:Buffer.alloc(1024)}};
  const chatId=store.receive(incoming(),line);
  const c=store.chats.get(chatId);
  store.selectMode(c,"auto","test");
  store.receive(incoming({audioMessage:imageMessage},{mediaType:"ptt"}),line);
  await store.media.drain();
  const rows=await read(chatId);
  assert.deepEqual(rows.map(m=>m.attachment.state),["failed","ready"]);
  assert.equal(store.mode(c),"auto");
  assert.notEqual(c.handoff,"Revisar adjunto");
});
