import { createHash } from "node:crypto";
import { normalize } from "../src/lib/coco/rules.ts";

export const welcome = "¡Hola! Para asociarte, entrá en https://republicacannabis.com.ar/login con Google, completá la solicitud y esperá la revisión del Club. Cargá la documentación únicamente en la web. Si ya sos socio, en Mis datos podés vincular tu WhatsApp de forma opcional y después escribir MI CUENTA.";
const account = "Tu WhatsApp está vinculado. Escribí MIS AVISOS para consultar tu preferencia de comunicaciones o DESVINCULAR para quitar el acceso. También podés gestionar la conexión en Mis datos.";
const answers = {
  propia: account,
  avisos_si: "Tenés activadas las comunicaciones del Club. Podés cambiar tu preferencia en el portal.",
  avisos_no: "Tenés desactivadas las comunicaciones opcionales del Club. Podés cambiar tu preferencia en el portal.",
  publico: welcome,
};

export function instruction(text) {
  const code = /^vincular[ \t]+([a-f0-9]{24})$/i.exec(text.trim());
  if (code) return { action: "vincular", digest: createHash("sha256").update(code[1].toLowerCase()).digest("hex") };
  if (/^desvincular$/i.test(text.trim())) return { action: "desvincular" };
  return null;
}

// No registrar ni pasar al modelo códigos que alguien pegue por error.
export const redact = text => text.replace(/\b[a-f0-9]{24}\b/gi, "[código oculto]");
export function command(text) {
  if (/^(mi cuenta|menu|menú|ya soy soci[oa])$/i.test(text.trim())) return "cuenta";
  if (/^mis avisos$/i.test(text.trim())) return "avisos";
  return null;
}
export function enrollment(text) {
  const clean = normalize(text);
  if (/\b(cuentas?|avisos?|telefonos?|vincular|desvincular|usuarios?|permisos?|perfil|padron|listado)\b/.test(clean)) return false;
  return /\b(soci[oa]s?|asociar\w*|asociacion|alta|ingresar|inscri\w*|registro|registrar\w*|sumarme|requisitos?|solicitud|afiliar\w*)\b/.test(clean);
}
export function greeting(text) {
  return /^(hola|hola coco|buen dia|buenos dias|buenas( tardes| noches)?|informacion|info|ayuda|como me asocio|quiero asociarme|quiero ser soci[oa])$/.test(normalize(text));
}

// El cliente de PostgreSQL ya está autenticado como el rol limitado del puente.
export class Accounts {
  connect(db, channel) {
    this.db = db;
    let last;
    const ping = () => {
      const phone = channel.real && channel.state === "connected" ? channel.own : null;
      if (phone === null && last === null) return;
      last = phone;
      db.query("SELECT coco_rele.latido($1)", [phone]).catch(() => { last = undefined; });
    };
    ping();
    const timer = setInterval(ping, 20000);
    return () => {
      clearInterval(timer);
      if (this.db === db) this.db = undefined;
    };
  }
  async run(action, line, sender, key, proof) {
    if (!this.db) throw Error("Servicio de cuenta sin conexión");
    const { rows } = await this.db.query("SELECT coco_rele.cuenta($1,$2,$3,$4,$5) AS resultado",
      [action, line, sender, key, proof || null]);
    return rows[0]?.resultado;
  }
}

export async function resolve(store, c, action, proof) {
  if (c.test || !store.channel.real || !store.canSend(c) || !/^\d{10,15}@s\.whatsapp\.net$/.test(c.peer)) return "publico";
  const sender = c.peer.split("@")[0];
  const key = store.hash("socio/" + c.line + "/" + sender);
  return store.accounts.run(action, c.line, sender, key, proof);
}

export async function replyFor(store, c, message) {
  const action = command(message);
  if (!action) return null;
  const result = await resolve(store, c, action);
  return answers[result] || welcome;
}
