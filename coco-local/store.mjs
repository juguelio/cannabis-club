import { DatabaseSync } from "node:sqlite";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from "node:crypto";
import { settings, formsFor, handoff, isClubTopic, normalize, onDuty, operatorActions } from "../src/lib/coco/rules.ts";
import { knowledge } from "../src/lib/coco/knowledge.ts";
import { contextLifetime, orderClarification } from "../src/lib/coco/portal.ts";
import { resumenNombresDisponibles } from "../src/lib/variedad-rules.ts";
import { instruction, publicTopics, redact, replyFor, resolve } from "./socios.mjs";
import { pairedQueries, portalLink, registered, topicFor } from "./dialogo.mjs";
import { canInterpret, pickupFollowUp, portalReply } from "./portal.mjs";
import {previousOffer,visitContinuation,visitReply} from "./turnos.mjs";
import {communicationReply,upgradeCommunications} from "./avisos.mjs";
import {communicationChoice} from "../src/lib/coco/communications.ts";
import { conversation, publicText } from "./history.mjs";
import { initLearning, observe, observation, draftSent, deliveryFailed, feedbackView, rate, decide, safeTopic } from "./learning.mjs";
import { dashboard } from "./weekly.mjs";
import { initLibrary, libraryChanges, recordLibrary, restoreLibrary } from "./library.mjs";
import { decideExpression, interpretExpression, learn, localTopic, portalExpression, previousExpression } from "./language.mjs";
import { MediaStore, isAudio } from "./media-store.mjs";

import { catalog, categoryOf, register, privateCatalog, declined, unknown, attachment, unavailable, repeated } from "./catalog.mjs";

// El motivo de una respuesta puntual nunca debe bloquear la conversación siguiente.
const transient = new Set(["Consulta reservada","Revisar en el teléfono","Revisar adjunto","Sin respuesta aprobada","Respuesta ya enviada",
  "Borrador para revisar","Mensaje anterior","Fuera de horario","Verificar el motor local","Motor sin conexión"]);
const iso = n => new Date(n).toISOString();
const allowed = new Set(operatorActions);
class Invalid extends Error {}
const assert = (ok, message = "Hay cambios nuevos. Actualizá el chat antes de continuar.") => {
  if (!ok) throw new Invalid(message);
};
function clean(body) {
  assert(typeof body === "string" && body.trim() && body.length <= 4000, "Revisá el texto del mensaje.");
  return body.trim();
}

export class Store {
  online = false;
  chats = new Map();
  constructor(filename, key) {
    this.key = Buffer.from(key, "base64");
    this.db = new DatabaseSync(filename);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS local(id TEXT PRIMARY KEY, data BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS msg(seq INTEGER PRIMARY KEY, id TEXT UNIQUE, chat TEXT, remote TEXT UNIQUE, status TEXT, data BLOB);
      CREATE INDEX IF NOT EXISTS by_chat ON msg(chat,seq);
      CREATE TABLE IF NOT EXISTS catalog(id TEXT PRIMARY KEY, data BLOB NOT NULL, updated INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY, at INT, action TEXT, actor TEXT, chat TEXT);
      UPDATE msg SET status='unknown' WHERE status='sending';
    `);
    initLearning(this);
    initLibrary(this);
    this.media = new MediaStore(this);
    const saved = this.db.prepare("SELECT * FROM local").all();
    this.cfg = { revision: 0, options: settings.parse({}), paused: true };
    for (const row of saved) {
      const data = this.open(row.data, row.id);
      if (row.id === "cfg") this.cfg = data;
      else this.chats.set(row.id, data);
    }
    // El modo global anterior nunca otorga permisos. Tampoco se reenvían trabajos pendientes al reiniciar.
    this.cfg.options.mode = "draft";
    this.cfg.options.disabled ??= [];
    upgradeCommunications(this.cfg.options);
    for (const c of this.chats.values()) {
      // Los avisos de versiones anteriores se mostraban como una pausa del
      // chat. No se vuelve a responder el mensaje que originó ese aviso.
      const obsolete = c.mode==="auto" && !c.ownerId && !c.draft &&
        ["Consulta reservada","Revisar en el teléfono","Sin respuesta aprobada","Respuesta ya enviada"].includes(c.handoff);
      if (!obsolete && !c.due && !c.review) continue;
      if (obsolete) {
        const row = this.db.prepare("SELECT data FROM msg WHERE id=? AND chat=?").get(c.last,c.id);
        const last = row && this.open(row.data,c.last);
        if (last?.source==="in" && !last.control) {
          const reason = handoff(last.body,this.cfg.options,topicFor(last.body,null,this.cfg.options));
          c.handoff = reason && !transient.has(reason) ? reason : null;
        }
      }
      c.due = 0; c.review = false; this.save(c);
    }
  }
  hash(value) {
    return createHmac("sha256", this.key).update("coco/" + value).digest("hex");
  }
  seal(value, id) {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.key, iv);
    c.setAAD(Buffer.from(id));
    return Buffer.concat([iv, c.update(JSON.stringify(value)), c.final(), c.getAuthTag()]);
  }
  open(bytes, id) {
    const d = createDecipheriv("aes-256-gcm", this.key, bytes.subarray(0,12));
    d.setAAD(Buffer.from(id));
    d.setAuthTag(bytes.subarray(-16));
    return JSON.parse(Buffer.concat([d.update(bytes.subarray(12,-16)), d.final()]).toString());
  }
  // La transcripción solo vive en la copia de siete días. Se lee al usarla,
  // sin persistirla en msg, la vista previa de la lista ni el catálogo.
  message(row) {
    const m=this.open(row.data,row.id);
    if(!isAudio(m.fileKind) || m.privateMedia)return m;
    const file=this.media.info(row.id,m.fileKind);
    if(file.state==="ready" && file.speech==="ready" && file.transcript) {
      return {...m,body:file.transcript,media:false,voice:true,expires:file.expires};
    }
    return {...m,voice:true,waiting:file.state==="pending" || file.speech==="pending"};
  }
  save(row = this.cfg) {
    row.revision++;
    const id = row.id || "cfg";
    this.db.prepare("INSERT OR REPLACE INTO local VALUES(?,?)").run(id, this.seal(row, id));
    if (row.id) this.chats.set(id, row);
  }
  mode(c) {
    if (!c || !["auto","draft"].includes(c.mode)) return "off";
    if (c.test) return c.mode;
    if (!this.canSend(c) || !c.device || c.device !== this.channel.device ||
        c.id !== this.hash(c.line + "/" + c.peer) || !/^\d{7,15}@s\.whatsapp\.net$/.test(c.peer) ||
        (c.target !== c.peer && !/^\d{5,22}@lid$/.test(c.target))) return "off";
    return c.mode;
  }
  selectMode(c, mode, actorId) {
    assert(["off","draft","auto"].includes(mode), "Modo de chat inválido.");
    if (mode !== "off") {
      assert(!c.ownerId || c.ownerId === actorId, "Este chat lo está atendiendo otra persona.");
      assert(!c.ownerId || this.mode(c) === "off", "Usá Devolver a Coco para retomar el modo de este chat.");
      assert(c.test || (this.canSend(c) && this.channel.device &&
        /^\d{7,15}@s\.whatsapp\.net$/.test(c.peer) && c.id === this.hash(c.line + "/" + c.peer) &&
        (c.target === c.peer || /^\d{5,22}@lid$/.test(c.target))),
        "Verificá la conexión y el número de este contacto.");
    }
    this.transaction(() => {
      if (mode !== "off") Object.assign(c,{ preferred:mode, owner:null, ownerId:null });
      Object.assign(c,{ mode, visit:undefined, communications:undefined, device: mode === "off" || c.test ? null : this.channel.device,
        enabledAt: Date.now(), draft:null, due:0, review:false });
      if (!c.ownerId) c.handoff = null;
      this.save(c);
      this.cfg.paused = !Array.from(this.chats.values()).some(x => !x.test && this.mode(x)!=="off");
      this.save();
    });
  }
  pause() {
    this.transaction(() => {
      this.cfg.paused = true;
      this.save();
      for (const c of this.chats.values()) if (c.due || c.review || c.mode === "auto" || c.mode === "draft") {
        Object.assign(c,{ mode:"off", device:null, due:0, review:false });
        this.save(c);
      }
    });
  }
  transaction(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const value = fn();
      this.db.exec("COMMIT");
      return value;
    } catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }
  measure(fn) {
    // Una falla de estadísticas no cambia el estado de una entrega.
    try { fn(); } catch { console.warn("No se pudo registrar la medición de Coco."); }
  }
  record(c, m, status, remote = null, id = randomUUID()) {
    this.db.prepare("INSERT INTO msg(id,chat,remote,status,data) VALUES(?,?,?,?,?)").run(id,c.id,remote,status,this.seal(m,id));
    c.at = Math.max(c.at || 0, m.time);
    c.preview = m.body.slice(0,150);
    c.last = id;
    c.failed = false;
    this.save(c);
    return id;
  }
  async accept(event, line) {
    const op = !event.status && !event.echo && !event.media && instruction(event.body);
    if (!op) return this.receive(event,line);
    const id = this.receive({ ...event, control:true, body:"Solicitud de desvinculación." }, line);
    if (!id || Date.now()-event.at > 180000 || event.at > Date.now()+5000) return;
    const c = this.chats.get(id);
    // El socio puede desactivar la opción incluso con la atención pausada.
    try {
      await resolve(this,c,"desvincular");
    } catch {
      if (!c.ownerId) { c.handoff="Revisar la conexión del portal"; this.save(c); }
    }
  }
  receive(event, line, testId) {
    const test = line === "test";
    const remote = this.hash(line + "/" + event.id);
    if (event.status) {
      const row = this.db.prepare("SELECT chat,id,status,data FROM msg WHERE remote=?").get(remote);
      if (!row || ["failed","read"].includes(row.status) || (row.status === "delivered" && event.status === "sent")) return;
      this.db.prepare("UPDATE msg SET status=? WHERE id=?").run(event.status, row.id);
      const c = this.chats.get(row.chat);
      if (event.status==="failed") this.measure(()=>deliveryFailed(this,row.id,this.open(row.data,row.id).draftId));
      if (event.status === "failed" && c?.last === row.id) {
        c.failed = true; c.handoff = "Falló la entrega"; c.unread++; this.save(c);
      }
      return;
    }
    if (this.db.prepare("SELECT 1 FROM msg WHERE remote=?").get(remote)) return;
    event = { ...event, body:redact(event.body), name:redact(event.name || "") };
    const id = test ? testId || randomUUID() : this.hash(line + "/" + event.peer);
    const c = this.chats.get(id) || { id, line, test, peer: event.peer, name: "", unread: 0, revision: 0, at: 0 };
    if (testId) assert(c.test && this.chats.has(id), "Solo podés simular mensajes en una prueba.");
    if (test && !testId) c.mode = "draft";
    const o = this.cfg.options;
    const old = Date.now() - event.at > 180000 || event.at < c.at - 1000;
    if (!event.echo) {
      c.unread++;
      if (event.name) c.name = event.name;
    }
    c.target = event.target;
    c.draft = null;
    delete c.draftLanguage;
    c.due = 0;
    c.review = false;
    const topic = event.media ? null : topicFor(event.body,null,o);
    const reason = isAudio(event.attachment?.kind) && event.attachment.state==="pending" ? null
      : event.media ? (event.attachment?.state==="pending" ? "Revisar adjunto" : "Revisar en el teléfono")
      : handoff(event.body,o,topic);
    if (!c.ownerId && !event.control) {
      const mode = this.mode(c);
      const held = mode !== "off" && transient.has(c.handoff) ? null : c.handoff;
      const silent = old ? "Mensaje anterior" : !c.test && !onDuty(o,new Date()) ? "Fuera de horario" : null;
      const routeDraft = mode==="draft" && reason==="Consulta reservada" && (isClubTopic(topic) || canInterpret(event.body,o));
      c.handoff = event.echo ? "Respuesta desde el celular" : held ||
        (routeDraft || (mode === "auto" && transient.has(reason)) ? null : reason) || silent;
      if (!c.handoff && mode !== "off" && event.at >= (c.enabledAt || 0)) c.due = Date.now() + (c.test ? 0 : o.delay * 1000);
    }
    this.transaction(() => {
      const file = !test && event.media ? event.attachment : undefined;
      const messageId=this.record(c, { time: event.at, source: event.echo ? "phone" : "in", body: event.body,
        fileKind:file?.kind, privateMedia:file?.state==="private"||undefined,
        media:!!event.media, control:!!event.control }, event.echo ? "sent" : "received", remote);
      if(file)this.media.add(messageId,event.at,file);
      if (!test) { this.cfg.lastEventAt = iso(Date.now()); this.db.prepare("UPDATE local SET data=? WHERE id=?").run(this.seal(this.cfg,"cfg"),"cfg"); }
    });
    if (!test && !event.echo && !event.control && !old && this.mode(c)!=="off" &&
        ["Pidió atención humana","Derivación configurada"].includes(reason)) {
      this.measure(()=>observe(this,c.last,{kind:"handoff",at:Date.now(),routed:!c.due && !!(c.ownerId || c.handoff)}));
    }
    return id;
  }
  canSend(c) {
    return c.test || (this.channel.real && this.channel.state === "connected" && c.line === this.channel.own);
  }
  snapshot(b, actor) {
    const limited = actor.role === "OPERADOR";
    const config = {
      revision: this.cfg.revision, paused: this.cfg.paused, online: this.online, modelName: this.modelName, demo: !this.channel.real,
      options: limited ? { mode: this.cfg.options.mode } : this.cfg.options,
      lastEventAt: this.cfg.lastEventAt, ...this.channel.view(actor),
    };
    if (!limited && b.catalog === "1") config.catalog = {...catalog(this),changes:libraryChanges(this)};
    if (!limited && b.learning === "1") config.learning = dashboard(this);
    const modes = Array.from(this.chats.values()).filter(c => !c.test).map(c => this.mode(c));
    config.automatic = modes.filter(m => m === "auto").length;
    config.drafting = modes.filter(m => m === "draft").length;
    config.paused = !config.automatic && !config.drafting;
    const offset = this.db.prepare("SELECT seq FROM msg WHERE chat=? AND id=?").get(b.chat || "",b.before || "")?.seq ?? Number.MAX_SAFE_INTEGER;
    const rows = this.db.prepare("SELECT * FROM msg WHERE chat=? AND seq<? ORDER BY seq DESC LIMIT 61").all(b.chat || "",offset);
    const messages = rows.slice(0,60).reverse().map(m => {
      const d = this.open(m.data,m.id);
      delete d.expression;
      const reviewable=!this.chats.get(b.chat)?.test && ["sent","delivered","read"].includes(m.status) &&
        (d.source==="coco" || (d.source==="admin" && !!d.draftId));
      return { ...d, id: m.id, status: m.status, at: iso(d.time),reviewable,
        attachment:this.media.info(m.id,d.fileKind,d.privateMedia),
        feedback:reviewable ? feedbackView(this,d.draftId || m.id) : undefined };
    });
    const count = Math.max(1,Math.min(500,parseInt(b.page,10) || 1)) * 80;
    const visible = Array.from(this.chats.values()).sort((a,b) => b.at-a.at).slice(0,count);
    const selected=this.chats.get(b.chat);
    if (selected && !visible.includes(selected)) visible.push(selected);
    const chats = visible.map(c => {
      const peer = c.peer.endsWith("@s.whatsapp.net") ? c.peer.split("@")[0] : "";
      const last = c.id === b.chat ? messages.at(-1) : null;
      return { id:c.id, name:c.name || peer || "Contacto de WhatsApp", peer, test:c.test, revision:c.revision, lastAt:iso(c.at),
        mode:this.mode(c), preferred:c.preferred || "draft", canSuggest:last?.source==="in" && !last.control && last.id===c.last,
        unread:c.unread, handoff:c.handoff, owner:c.owner, mine:c.ownerId === actor.id, queued:!!c.due,
        memory:c.id===b.chat && !b.before ? conversation(this,c,"",this.cfg.options,true).memory : undefined,
        draftId:c.id===b.chat && c.draft && !c.test ? c.draftId : undefined,
        feedback:c.id===b.chat && c.draft && c.draftId && !c.test ? feedbackView(this,c.draftId) : undefined,
        draft:c.id === b.chat ? c.draft : null, canSend:this.canSend(c), preview:c.preview, failed:c.failed };
    });
    return { config, messages, chats, selected:b.chat, older:rows.length>60, more:this.chats.size>count };
  }
  async send(c, body, author, source, id, topic, category, firstTopic, expression) {
    if (source==="coco") assert(this.mode(c)==="auto" && !c.review && !c.ownerId && !c.handoff && c.due);
    assert(this.canSend(c), "La línea no está disponible para este chat.");
    assert(!this.db.prepare("SELECT 1 FROM msg WHERE id=?").get(id), "El envío ya se registró.");
    const draftId=source==="admin" && c.draft && !c.test ? c.draftId : undefined;
    const unchanged=body===c.draft;
    const approved=draftId && unchanged && c.draftLanguage?.id===draftId ? c.draftLanguage : undefined;
    if (approved) {
      expression=approved.expression;
      topic=approved.topic;
    }
    delete c.draftLanguage;
    c.due = 0; c.draft = null; c.review = false; c.unread = 0;
    this.transaction(() => this.record(c, { time:Date.now(), source, author, body, topic, firstTopic, expression, draftId,
      category:category ? safeTopic(category) : undefined }, c.test ? "test" : "sending", null, id));
    if (c.test) return;
    try {
      const provider = await this.channel.send(c.target,body,c.line);
      this.db.prepare("UPDATE msg SET remote=?, status='sent' WHERE id=?").run(this.hash(c.line + "/" + provider),id);
      if (draftId) this.measure(()=>draftSent(this,draftId,unchanged));
      if (approved?.correction && Date.now()-approved.at<=contextLifetime) {
        this.measure(()=>learn(this,approved.correction.key,"wa/"+c.id,approved.correction.meaning,approved.at));
      }
    } catch {
      this.db.prepare("UPDATE msg SET status='unknown' WHERE id=?").run(id);
      if (c.last === id) { c.failed=true; c.handoff="Verificar envío"; c.unread++; this.save(c); }
      throw new Invalid("WhatsApp no confirmó el envío. Verificá el celular antes de repetirlo.");
    }
  }
  updateOptions(options,actor,undo=false) {
    if(actor)recordLibrary(this,options,actor,undo);
    this.cfg.options=options;
    this.save();
    // Invalida el resultado en curso sin pausar los chats ni reenviar mensajes.
    for (const chat of this.chats.values()) if (chat.due || chat.draft) {
      chat.draft=null;
      if (chat.handoff==="Borrador para revisar") chat.handoff=null;
      this.save(chat);
    }
  }
  async execute(id, b, actor) {
    try {
      if (b.action==="vocabulary") return {value:portalExpression(this,b,actor,assert)};
      assert(actor.role === "ADMIN" || (actor.role === "OPERADOR" && allowed.has(b.action)), "No tenés acceso a esta operación.");
      if (b.action==="media") {
        const value=this.media.get(b);
        assert(value,"El archivo venció o ya no está disponible.");
        if(b.part===0)this.db.prepare("INSERT INTO audit VALUES(?,?,?,?,?)").run(id,Date.now(),b.action,actor.id,b.chatId);
        return {value};
      }
      if (b.action === "inbox") {
        const selected = this.chats.get(b.chat);
        const member = selected && await resolve(this,selected,"cuenta").catch(() => null);
        const value = this.snapshot(b, actor);
        const row = selected && value.chats.find(chat => chat.id === b.chat);
        if (row && !selected.test && member) row.recognized = member === "propia";
        return { value };
      }
      this.db.prepare("INSERT INTO audit VALUES(?,?,?,?,?)").run(id,Date.now(),b.action,actor.id,b.action==="feedback" ? null : b.chatId || null);
      const c = this.chats.get(b.chatId);
      if (b.action==="feedback") {
        const feedback=this.transaction(()=>rate(this,c,b,assert));
        return {value:{feedback}};
      }
      if (b.action==="decide") {
        this.transaction(()=>{
          if (b.expression!==undefined) return decideExpression(this,b,assert);
          const options=decide(this,b,assert);
          if (options) this.updateOptions(options,actor);
        });
        return {value:{}};
      }
      if (b.action === "simulate") {
        if (b.chatId) assert(c?.test,"Solo podés simular dentro de una prueba.");
        const chatId = this.receive({ id, at:Date.now(), body:clean(b.body), peer:"", name:"Prueba interna", echo:false }, "test", b.chatId);
        if (b.simulator===true && !b.chatId) {
          const test=this.chats.get(chatId);
          assert(test?.test);
          test.mode="auto";
          if (transient.has(test.handoff)) test.handoff=null;
          if (!test.handoff) test.due=Date.now();
          this.save(test);
        }
        return { value: { chatId } };
      }
      if (b.action === "qr") {
        assert(this.channel.real, "La prueba no admite números reales.");
        assert(!this.channel.child, "Ya hay una sesión o una vinculación en curso.");
        this.channel.begin(actor);
      } else if (b.action === "cancelQR") {
        assert(this.channel.owner === actor.id, "Solo puede cancelar quien inició la vinculación.");
        this.channel.cancel(actor);
      } else if (["configure","pause"].includes(b.action)) {
        assert(b.revision === this.cfg.revision);
        if (b.action === "configure") {
          const o = settings.safeParse(b.restore ? restoreLibrary(this,b.restore,assert) : b.options);
          assert(o.success, o.error?.issues[0]?.code==="custom" ? o.error.issues[0].message : "Revisá el horario y los datos de las respuestas.");
          assert(o.data.mode === "draft", "Actualizá la página. El automático se habilita por chat.");
          this.transaction(()=>this.updateOptions(o.data,actor,!!b.restore));
        } else {
          assert(b.paused === true, "Elegí el chat que querés activar.");
          this.pause();
        }
      } else {
        assert(c, "La conversación no está disponible.");
        if (b.action === "read") {
          if (b.revision === c.revision && c.unread) {
            c.unread = 0;
            this.db.prepare("UPDATE local SET data=? WHERE id=?").run(this.seal(c,c.id),c.id);
          }
          return { value:{} };
        }
        assert(b.revision === c.revision);
        if (b.action === "chatMode") {
          assert(b.configRevision === this.cfg.revision);
          this.selectMode(c,b.mode,actor.id);
        } else if (b.action === "suggest") {
          assert(!c.ownerId || c.ownerId === actor.id, "El chat ya está asignado.");
          const row = this.db.prepare("SELECT data FROM msg WHERE id=?").get(c.last);
          const last = row && this.open(row.data,c.last);
          assert(last?.source==="in" && !last.control, "No hay una consulta pendiente.");
          assert(!c.due && this.canSend(c), "Esperá a que termine el procesamiento.");
          c.draft = null; c.review = true; c.due = Date.now(); this.save(c);
        } else if (b.action === "take") {
          assert(!c.ownerId || c.ownerId === actor.id || (actor.role === "ADMIN" && b.transfer === true), "El chat ya está asignado.");
          Object.assign(c,{ ownerId:actor.id, owner:actor.name, handoff:"Atención manual", visit:undefined,communications:undefined,review:false, due:0, unread:0 });
          this.save(c);
        } else if (b.action === "release") {
          assert(c.ownerId === actor.id, "Tomá el chat primero.");
          Object.assign(c,{ ownerId:null, owner:null, handoff:null, review:false, due:0, draft:null, enabledAt:Date.now() });
          this.save(c);
        } else if (b.action === "removeTest") {
          assert(c.test, "Solo podés borrar una prueba.");
          this.transaction(() => {
            this.db.prepare("DELETE FROM msg WHERE chat=?").run(c.id);
            this.db.prepare("DELETE FROM local WHERE id=?").run(c.id);
            this.chats.delete(c.id);
          });
        } else if (b.action === "send") {
          assert(c.ownerId === actor.id, "Tomá el chat primero.");
          assert(typeof b.requestId === "string" && /^[a-f0-9-]{36}$/.test(b.requestId));
          await this.send(c, clean(b.body), actor.name, "admin", b.requestId);
        } else throw new Invalid("Acción no disponible.");
      }
      return { value:{} };
    } catch (e) {
      return { error: e instanceof Invalid ? e.message : "Verificá el estado del chat antes de volver a intentar." };
    }
  }
  // Recuperación puntual autorizada en la Mac. No se repasan ni reenvían
  // conversaciones antiguas por el solo hecho de tener una transcripción.
  recoverable({messageId,replyId,expires,topic}){
    if(!Number.isSafeInteger(expires) || expires<=Date.now() || expires>Date.now()+300000)return;
    const c=Array.from(this.chats.values()).find(chat=>chat.last===replyId);
    if(!c || c.test || c.ownerId || c.handoff || c.due || c.review || c.draft || this.mode(c)!=="auto"
        || !onDuty(this.cfg.options,new Date()))return;
    const [reply,row]=this.db.prepare("SELECT id,status,data FROM msg WHERE chat=? ORDER BY seq DESC LIMIT 2").all(c.id);
    if(reply?.id!==replyId || row?.id!==messageId || row.status!=="received" ||
       !["sent","read","delivered"].includes(reply.status))return;
    const prior=this.open(reply.data,reply.id);
    const last=this.message(row);
    if(prior.source!=="coco" || prior.category!=="adjunto" || last.source!=="in" || !last.voice || last.media ||
       last.control || !last.expires || last.time<(c.enabledAt||0) || !["disponibilidad","pedidos","reprocann"].includes(topic)
       || registered(last.body,this.cfg.options)!==topic || this.cfg.options.disabled.includes(topic))return;
    return {c,last};
  }
  async generate(respond, interpretPortal, approval) {
    if (this.working) return;
    const due = Array.from(this.chats.values()).filter(x => x.due && x.due <= Date.now()).sort((a,b) => Number(a.test)-Number(b.test) || a.due-b.due);
    let c,last;
    if(approval){
      const recovery=this.recoverable(approval);
      if(!recovery)return;
      ({c,last}=recovery);
      c.due=Date.now();
    }
    for(const candidate of approval ? [] : due){
      const row=this.db.prepare("SELECT id,data FROM msg WHERE chat=? AND id=?").get(candidate.id,candidate.last);
      if(!row)continue;
      const input=this.message(row);
      // Mientras se descarga o transcribe un audio los demás chats siguen su curso.
      if(input.waiting && candidate.due>=Date.now()-180000)continue;
      c=candidate;
      last=input;
      break;
    }
    if (!c) return;
    const review = !!c.review;
    const mode = review ? "draft" : this.mode(c);
    const settingsNow=this.cfg.options;
    const webOnly=Object.keys(settingsNow.channels||{}).filter(key=>settingsNow.channels[key]==="web");
    const options = { ...settingsNow, mode, disabled:[...settingsNow.disabled,...webOnly] };
    const rev = c.revision;
    const defer = reason => {
      if (!c.ownerId) c.handoff = reason;
      c.due = 0; c.review = false; this.save(c);
    };
    const eligible = () => this.canSend(c) && (review ? c.review :
      mode !== "off" && this.mode(c) === mode && !c.ownerId && !c.handoff && (c.test || onDuty(options,new Date())));
    if (c.due < Date.now()-180000 || !eligible()) return defer("Revisión pendiente");
    if (last.source !== "in" || last.control) return defer("Atención del equipo");
    const metricText=last.voice ? "" : last.body;
    const media = last.media || last.body === "Mensaje sin texto. Revisalo en el teléfono de la asociación.";
    const restricted = handoff(last.body,options,topicFor(last.body,null,options));
    if (!review && restricted && restricted !== "Consulta reservada") {
      if(last.voice)this.measure(()=>observe(this,c.last,{kind:"handoff",at:Date.now(),routed:true}));
      return defer(restricted);
    }
    const active = () => this.chats.has(c.id) && c.revision === rev && !!c.due && (!last.expires || last.expires>Date.now())
      && (!approval || (approval.expires>Date.now() && c.last===approval.replyId));
    const disabled = key => options.disabled.includes(key) || (["armar","historial"].includes(key) && options.disabled.includes("pedidos"));
    const plan = async () => {
      if (media) return {answer:last.voice ? "No pude entender bien el audio. ¿Me lo mandás de nuevo o me escribís la consulta?" : attachment,category:"adjunto"};
      if (last.voice && /\bdesvincular\b/i.test(last.body))return {answer:"Para desactivar el reconocimiento de tu número, escribí DESVINCULAR en el chat.",category:"avisos"};
      const route = registered(last.body,options);
      const previous=previousOffer(this,c,"communications");
      const choice=previous && communicationChoice(last.body,normalize(last.body));
      if (!restricted && (route==="avisos" || choice) && !/\b(?:otro|otra|ajena)\b/.test(normalize(last.body))) {
        if(disabled("avisos"))return {answer:declined,category:"avisos"};
        const allowed=()=>active() && eligible() && !c.ownerId && !c.handoff && this.cfg.options===settingsNow;
        return communicationReply(this,c,previous,choice,allowed,mode==="auto"&&!approval,last.voice);
      }
      const availability = async () => {
        const names = await resolve(this,c,"disponibilidad").catch(()=>null);
        // Solo una lista vacía confirmada significa que no hay stock.
        const valid = Array.isArray(names) && names.every(n=>typeof n==="string" && n.trim() && !/[\r\n]/.test(n));
        const answer = valid ? resumenNombresDisponibles(names) + "\n" + portalLink("stock") : privateCatalog;
        return answer.length<=4000 ? answer : privateCatalog;
      };
      const canLearn=!last.voice && (!restricted || restricted==="Consulta reservada");
      const correction=canLearn && previousExpression(this,c,last.body);
      if (route === "disponibilidad" && !correction) {
        if (disabled(route)) return {answer:declined,category:route};
        return {answer:await availability(),category:route,topic:route};
      }
      const query = publicText(last.body);
      const history = conversation(this,c,query,options);
      if (!restricted && !route && history.topic==="avisos" && /^(?:donde|como) (?:la|lo|las|los) (?:cambio|modifico)$/.test(normalize(last.body))) {
        if(disabled("avisos"))return {answer:declined,category:"avisos"};
        return communicationReply(this,c,null,null,()=>active()&&eligible()&&!c.ownerId&&!c.handoff,mode==="auto"&&!approval,last.voice);
      }
      const intent = history.topic==="armar" && pickupFollowUp(last.body) ? "armar" : topicFor(last.body,history.topic,options);
      const matchExpression=route===undefined && !intent && !restricted && !last.voice && interpretExpression(this,last.body);
      if (matchExpression?.answer && !correction) {
        if (matchExpression.expression.hint && disabled(localTopic(matchExpression.expression.hint))) return {answer:declined,category:"tema"};
        return matchExpression;
      }
      const learned=correction?.meaning || matchExpression?.direct;
      if (learned && typeof route!=="number") {
        const topic=localTopic(learned);
        if (disabled(topic)) return {answer:declined,category:topic};
        // Solo cambia la intención. El acceso se resuelve de nuevo por el
        // número actual, con las mismas validaciones que la consulta directa.
        const answer=topic==="disponibilidad" ? await availability() :
          (await replyFor(this,c,last.body,history,topic))?.text;
        if (!answer) return {answer:unavailable,category:"temporal"};
        return {answer,category:topic,topic,correction,expression:matchExpression?.expression};
      }
      const pair = typeof route!=="number" && (!restricted || restricted==="Consulta reservada") &&
        pairedQueries(last.body,history.topic,options);
      if (pair) {
        const blocked=pair.find(({topic})=>disabled(topic));
        if (blocked) return {answer:declined,category:blocked.topic};
        const answers=[];
        for (const {topic,part} of pair) {
          if (!active()) return;
          if (isClubTopic(topic)) answers.push(options.clubAnswers?.[topic]||knowledge[topic].text);
          else {
            if (handoff(part,options,topic)) return {answer:declined,category:"reservada"};
            const result=topic==="disponibilidad" ? await availability() : (await replyFor(this,c,part,history))?.text;
            if (!result) return {answer:unavailable,category:"temporal"};
            answers.push(result);
          }
        }
        const catalogAt=pair.findIndex(q=>q.topic==="disponibilidad");
        if (catalogAt>=0 && answers.join("\n\n").length>4000) answers[catalogAt]=privateCatalog;
        return {answer:answers.join("\n\n"),category:pair[1].topic,topic:pair[1].topic,firstTopic:pair[0].topic};
      }
      const topics = [...options.topics,...publicTopics.map(t=>({...t,answer:options.answers?.[t.id] || t.answer,variants:formsFor(t.id,options).slice(1)}))];
      const exact = typeof route === "number" ? options.topics[route] : route && topics.find(t=>t.id===route);
      const off = t => t.draft || t.channel==="web" || t.enabled===false || disabled(t.id);
      if (intent==="aclarar_pedido" && (!restricted || restricted==="Consulta reservada")) {
        if (disabled("pedidos")) return {answer:declined,category:"pedidos"};
        return {answer:orderClarification,category:"tema",topic:intent};
      }
      if (intent === "aclarar" && disabled("reprocann")) return {answer:declined,category:"reprocann"};
      if (intent && disabled(intent)) return {answer:declined,category:intent};
      // Solo estos textos fijos pueden explicar importes y requisitos generales.
      // Ni el modelo ni las respuestas libres reciben esa excepción.
      if (isClubTopic(intent) && (!restricted || restricted==="Consulta reservada")) {
        return {answer:options.clubAnswers?.[intent]||knowledge[intent].text,category:intent,topic:intent};
      }
      if (exact && off(exact)) return {answer:declined,category:categoryOf(exact)};
      if (exact?.membersOnly && await resolve(this,c,"cuenta").catch(()=>null)!=="propia") {
        return {answer:"Para ver esta información, escribime desde el número que registraste en el Club.",category:"reservada"};
      }
      const prev=previousOffer(this,c);
      const visitActive=()=>active() && eligible() && !disabled("turnos") && !c.ownerId && !c.handoff;
      if (!restricted && !exact && (intent==="turnos" || (!intent && visitContinuation(last.body,prev)))) {
        if(disabled("turnos"))return {answer:declined,category:"turnos"};
        return visitReply(this,c,last.body,intent?undefined:prev,visitActive,mode==="auto",last.voice);
      }
      // Antes del rechazo genérico, interpretar pedidos y preguntas libres.
      // Las respuestas configuradas, las pausas y la atención humana prevalecen.
      if (!exact && (!intent || intent==="armar") && (!restricted || restricted==="Consulta reservada") &&
          canInterpret(last.body,options)) {
        const reply=await portalReply(this,c,options,query,intent,interpretPortal,active);
        if (!active()) return;
        if(reply?.topic==="turnos" && !restricted && !disabled("turnos"))
          return visitReply(this,c,last.body,undefined,visitActive,mode==="auto");
        if (reply) return reply;
      }
      const fallback = (answer,category) => ({
        answer:history.retried && history.repeats(answer,true)
          ? "Con esa pregunta no pude avanzar. Escribí «menú» para ver las opciones o «operador» si preferís que te atienda el equipo."
          : answer, category,
      });
      if (restricted) return fallback(review ? "Gracias por escribirnos. El equipo del Club va a revisar tu consulta." : declined,"reservada");
      const fixed = exact ? null : await replyFor(this,c,last.body,history);
      if (!active()) return;
      if (fixed?.text) {
        const category = fixed.topic || "orientacion";
        if (disabled(category) || (category==="orientacion" && disabled("iniciar_inscripcion"))) {
          return {answer:declined,category};
        }
        if (category==="saludo" && history.repeats(fixed.text)) return {answer:"¡Hola! Contame, ¿en qué te doy una mano?",category};
        if (category==="gracias" && history.repeats(fixed.text)) return {answer:"¡Un gusto ayudarte!",category};
        return {answer:fixed.text,category,topic:fixed.topic};
      }
      let match = exact;
      let draft;
      if (!match) {
        if (!this.online) return fallback(unavailable,"temporal");
        // Se mantienen las preguntas inactivas para reconocer variantes, sin ofrecer
        // su respuesta como material de redacción ni habilitar el envío.
        const choices = topics.map(t=>off(t)||t.membersOnly ? {...t,answer:""} : t);
        const result = await respond({...options,topics:choices,query,context:history.context});
        draft = result?.draft;
        match = topics[result?.topic];
      }
      if (match && (off(match)||(!exact&&match.membersOnly))) return {answer:declined,category:categoryOf(match)};
      const answer = match?.answer || (mode==="draft" ? draft : null);
      if (!answer) return fallback(unknown,"desconocida");
      if (handoff(answer,options,null,true)==="Consulta reservada") return {answer:declined,category:"reservada"};
      if (history.repeats(answer,!!exact)) return {answer:repeated,category:"repetida"};
      return {answer,category:match ? categoryOf(match) : "borrador"};
    };
    this.working = true;
    try {
      const started=performance.now();
      const response = await plan().catch(()=>({answer:unavailable,category:"temporal"}));
      const elapsed=performance.now()-started;
      if (!active() || !response) return;
      if (approval && response.topic!==approval.topic)return;
      if (!eligible()) return defer("Revisión pendiente");
      if (mode === "draft") {
        c.draft = response.answer;
        c.draftId=randomUUID();
        c.draftLanguage=!c.test && (response.expression || response.correction) ? {
          id:c.draftId,expression:response.expression,correction:response.correction,topic:response.topic,at:last.time,
        } : undefined;
        this.measure(()=>observation(this,c,c.draftId,"draft",response.category,metricText,elapsed,response.answer));
        return defer(c.handoff || "Borrador para revisar");
      }
      const ref=randomUUID();
      const enabledAt=c.enabledAt;
      await this.send(c,response.answer,options.name,"coco",ref,response.topic,response.category,response.firstTopic,response.expression);
      if (response.correction && !c.test && !last.voice && c.enabledAt===enabledAt && !c.ownerId && this.mode(c)==="auto") {
        this.measure(()=>learn(this,response.correction.key,"wa/"+c.id,response.correction.meaning,last.time));
      }
      if(c.last===ref && c.enabledAt===enabledAt && !c.ownerId && this.mode(c)==="auto" && (response.visit || c.visit || response.communications || c.communications)){
        c.visit=response.visit ? {...response.visit,id:ref,device:c.device,enabledAt}:undefined;
        c.communications=response.communications ? {...response.communications,id:ref,device:c.device,enabledAt}:undefined;
        this.save(c);
      }
      this.measure(()=>observation(this,c,ref,"auto",response.category,metricText,elapsed,response.answer));
      if (!c.test) this.measure(()=>register(this,response.category,metricText));
    } catch {
      // Un envío incierto nunca genera un segundo intento ni un mensaje de error al socio.
      if (active()) defer("Verificar envío");
    } finally {
      if(approval && c.revision===rev && c.last===approval.replyId)c.due=0;
      this.working = false;
    }
  }
}
