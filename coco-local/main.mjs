import { readFileSync, existsSync, unlinkSync } from "node:fs";
import { Channel } from "./channel.mjs";
import { Store } from "./store.mjs";
import { listen } from "./relay.mjs";
import { ready, respond, interpretPortal, modelName } from "./model.mjs";
import { Accounts } from "./socios.mjs";
import { weekly } from "./weekly.mjs";
import { transcribe } from "./attachment.mjs";

process.umask(0o077);
const config = JSON.parse(readFileSync("/run/secrets/coco", "utf8"));
const store = new Store("/datos/club.sqlite",config.storageKey);
store.media.enableSpeech(transcribe);
setInterval(()=>store.measure(()=>store.media.purge()),60*1000);
store.accounts = new Accounts();
store.channel = new Channel(config.live === true, () => store.pause(), (e, line) => store.accept(e,line));
const check = async () => {
  store.online = await ready();
  store.modelName = store.online ? modelName() : undefined;
};
await check();
setInterval(check, 30000);
const closeWeeks = () => weekly(store,respond).catch(()=>console.warn("No se pudo preparar el informe semanal de Coco."));
void closeWeeks();
setInterval(closeWeeks, 30*60*1000);
setInterval(() => { void store.generate(respond,interpretPortal); },1000);
// Una autorización local cifrada caduca en minutos y se consume antes del
// intento. Se espera al primer ciclo del puente para detectar mensajes nuevos.
const request="/datos/retomar-voz";
if(config.live===true && existsSync(request)){
  try {
    const approval=store.open(readFileSync(request),"retomar-voz");
    unlinkSync(request);
    let readyAt;
    const timer=setInterval(()=>{
      if(!Number.isSafeInteger(approval.expires) || approval.expires<=Date.now() || approval.expires>Date.now()+300000){
        clearInterval(timer);return;
      }
      if(store.channel.state!=="connected" || !store.accounts.db){readyAt=undefined;return}
      readyAt??=Date.now()+5500;
      if(Date.now()<readyAt || store.working || store.channel.reading || store.media.speechQueue.has(approval.messageId))return;
      clearInterval(timer);
      void store.generate(respond,interpretPortal,approval).catch(()=>console.warn("No se retomó la nota de voz."));
    },1000);
  }catch{console.warn("No se pudo validar la autorización local de voz.")}
}
await listen(config,(id,body,actor) => store.execute(id,body,actor), db => store.accounts.connect(db,store.channel));
