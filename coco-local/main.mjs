import { readFileSync } from "node:fs";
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
await listen(config,(id,body,actor) => store.execute(id,body,actor), db => store.accounts.connect(db,store.channel));
