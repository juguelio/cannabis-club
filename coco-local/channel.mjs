import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import QRCode from "qrcode";

const root = "/opt/hermes/scripts/whatsapp-bridge";
const saved = "/datos/dispositivo";
const peerPattern = /^\d{5,22}@(s\.whatsapp\.net|lid)$/;
const phone = id => String(id || "").split(/[:@]/)[0].replace(/\D/g, "");

export function parseEvent(e, own) {
  if (e.isGroup || !peerPattern.test(e.chatId) || !e.messageId || String(e.messageId).length > 180) return;
  if (e.event === "delivery_status") {
    const status = { read: "read", played: "read", delivered: "delivered", server_ack: "sent", error: "failed" }[e.status];
    if (status) return { id: e.messageId, status };
    return;
  }
  // En un chat @lid, Hermes puede resolver el teléfono mediante el identificador alternativo de WhatsApp.
  // Dos números reales distintos en el mismo evento no constituyen una identidad comprobable.
  const resolved = /^\d{6,16}@s\.whatsapp\.net$/.test(e.senderId);
  if (resolved && e.chatId.endsWith("@s.whatsapp.net") && e.senderId !== e.chatId) return;
  const peer = resolved ? e.senderId : e.chatId;
  if (phone(peer) === own || e.botIds?.includes(e.chatId)) return;
  const stamp = Number(e.timestamp?.low ?? e.timestamp) * 1000;
  if (!Number.isFinite(stamp) || stamp < 1e12 || stamp > Date.now() + 300000) return;
  const media = !!(e.hasMedia || e.mediaType || !e.body?.trim());
  const echo = !!e.fromOwner;
  const attachment=e.hasMedia && ["image","audio","voice"].includes(e.cocoAttachment?.kind)
    ? e.cocoAttachment : undefined;
  const label=attachment?.kind==="image"?"Imagen":attachment?.kind==="voice"?"Nota de voz":"Audio";
  return { id: e.messageId, peer, target: e.chatId, echo, media, at: Math.min(stamp, Date.now()),
    name: echo ? "" : String(e.senderName || "").trim().slice(0, 96),
    attachment,
    body: attachment ? label : media ? "Mensaje sin texto. Revisalo en el teléfono de la asociación." : e.body.trim().slice(0, 8000) };
}

export class Channel {
  state = "idle";
  qr = null;
  child = null;
  own = "";
  owner = null;
  constructor(real, onPause, onEvent) {
    this.real = real;
    this.onPause = onPause;
    this.onEvent = onEvent;
    if (real && existsSync(saved)) {
      const id = readFileSync(saved, "utf8").trim();
      if (/^[0-9a-f-]{36}$/.test(id)) this.start(id);
    }
    this.poll = setInterval(() => this.drain(), 1100);
  }
  view(actor) {
    const mine = this.owner === actor.id;
    return { state: this.state, qr: mine ? this.qr : null,
      phone: this.own ? "•••• " + this.own.slice(-4) : undefined,
      error: this.owner && !mine ? "Otra persona del equipo está vinculando la línea." : this.error };
  }
  begin(actor) {
    if (!this.real) throw new Error("demo");
    if (this.child || this.state === "connected") throw new Error("activo");
    this.onPause();
    this.owner = actor.id;
    this.start(randomUUID());
  }
  cancel(actor) {
    if (!this.owner || this.owner !== actor.id || this.own) throw new Error("ocupado");
    this.stop();
  }
  stop(error) {
    clearTimeout(this.expiry);
    const previous = this.child;
    this.child = null;
    this.own = "";
    this.owner = null;
    this.error = error;
    this.state = error ? "error" : "idle";
    this.qr = null;
    if (previous) previous.kill("SIGTERM");
    this.onPause();
  }
  start(id) {
    this.device = id;
    const session = "/datos/wa-" + id;
    mkdirSync(session, { recursive: true, mode: 0o700 });
    this.state = "starting";
    this.error = null;
    this.token = randomBytes(32).toString("hex");
    const child = spawn(process.execPath, ["bridge.js", "--mode","bot","--port","3399","--session",session,"--pair-json"], {
      cwd: root, stdio: ["ignore", "pipe", "ignore"],
      env: { PATH: process.env.PATH, HOME: "/tmp", WHATSAPP_MODE: "bot", WHATSAPP_GROUP_POLICY: "disabled",
        WHATSAPP_ALLOWED_USERS: "*", WHATSAPP_FORWARD_OWNER_MESSAGES: "true", WHATSAPP_SEND_READ_RECEIPTS: "false",
        WHATSAPP_REPLY_PREFIX: "", WHATSAPP_SEND_TIMEOUT_MS: "6500", HERMES_WHATSAPP_BRIDGE_TOKEN: this.token },
    });
    this.child = child;
    this.expiry = setTimeout(() => {
      if (this.child === child && !this.own) this.stop("La vinculación venció. Generá otro código.");
    }, 150000);
    const fail = () => {
      if (this.child === child) this.stop("La sesión de WhatsApp se cerró. Revisá el teléfono y volvé a vincular.");
    };
    child.once("exit", fail);
    child.once("error", fail);
    // El proceso del puente puede imprimir datos de la sesión. Nunca reenviar su salida a los registros.
    createInterface({ input: child.stdout }).on("line", async line => {
      if (this.child !== child) return;
      try {
        const event = JSON.parse(line);
        if (event.event === "qr") {
          if (!this.owner || this.own) return fail();
          const png = await QRCode.toDataURL(event.qr, { errorCorrectionLevel: "M", margin: 4, width: 360 });
          if (this.child === child && !this.own) { this.qr = png; this.state = "qr"; }
        } else if (event.event === "connected") {
          const number = phone(event.user?.id);
          if (!number) return fail();
          clearTimeout(this.expiry);
          // Una nueva vinculación invalida los permisos. La misma sesión puede
          // recuperar exclusivamente las selecciones guardadas para ese dispositivo.
          if (this.owner || (this.own && number !== this.own)) this.onPause();
          this.qr = null;
          this.owner = null;
          this.own = number;
          this.state = "connected";
          writeFileSync(saved + ".new", id, { mode: 0o600 });
          renameSync(saved + ".new", saved);
        } else if (event.event === "error") fail();
      } catch { /* Ignorar líneas de diagnóstico del puente. */ }
    });
  }
  async call(path, payload) {
    const res = await fetch("http://127.0.0.1:3399/" + path, {
      method: payload ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(payload ? 7500 : 3500),
      headers: { Authorization: "Bearer " + this.token, "Content-Type": "application/json" },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    if (!res.ok) throw Error("bridge");
    return res.json();
  }
  async drain() {
    if (!this.child || !this.own || this.reading) return;
    const child = this.child;
    this.reading = true;
    try {
      const health = await this.call("health");
      if (this.child !== child) return;
      if (health.status !== "connected") throw Error("conexión");
      this.state = "connected";
      const events = await this.call("messages");
      if (this.child !== child) return;
      for (const raw of events) {
        if (this.child !== child) return;
        const parsed = parseEvent(raw, this.own);
        if (parsed) await this.onEvent(parsed, this.own);
      }
    } catch {
      if (this.child === child) {
        if (this.state === "connected") this.onPause();
        this.state = "reconnecting";
      }
    } finally { this.reading = false; }
  }
  async send(target, body, line) {
    if (!this.real || this.state !== "connected" || line !== this.own || !peerPattern.test(target)) throw Error("sin conexión");
    const result = await this.call("send", { chatId: target, message: body });
    if (!result.success || !result.messageId) throw Error("sin confirmación");
    return result.messageId;
  }
}
