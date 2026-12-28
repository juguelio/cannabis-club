import { readFileSync } from "node:fs";
import { Channel } from "./channel.mjs";
import { Store } from "./store.mjs";
import { listen } from "./relay.mjs";
import { ready, respond } from "./model.mjs";
import { Accounts } from "./socios.mjs";

process.umask(0o077);
const config = JSON.parse(readFileSync("/run/secrets/coco", "utf8"));
const store = new Store("/datos/club.sqlite",config.storageKey);
store.accounts = new Accounts();
store.channel = new Channel(config.live === true, () => store.pause(), (e, line) => store.accept(e,line));
const check = async () => { store.online = await ready(); };
await check();
setInterval(check, 30000);
setInterval(() => { void store.generate(respond); },1000);
await listen(config,(id,body,actor) => store.execute(id,body,actor), db => store.accounts.connect(db,store.channel));
