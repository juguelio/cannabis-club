import { normalize } from "../src/lib/coco/rules.ts";

export const welcome = "¡Hola! Para asociarte, entrá en https://republicacannabis.com.ar/login con Google, completá la solicitud y esperá la revisión del Club. Cargá la documentación únicamente en la web. Si ya sos socio, escribí desde el número que registraste en Mis datos.";
const account = "¡Hola! Reconocí tu número en el padrón del Club. Escribí MIS AVISOS para consultar tu preferencia de comunicaciones o DESVINCULAR para desactivar el reconocimiento.";
const answers = {
  propia: account,
  avisos_si: "Tenés activadas las comunicaciones del Club. Podés cambiar tu preferencia en el portal.",
  avisos_no: "Tenés desactivadas las comunicaciones opcionales del Club. Podés cambiar tu preferencia en el portal.",
};

export function instruction(text) {
  return /^desvincular$/i.test(text.trim());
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
    this.refresh = () => { if (last !== channel.own) ping(); };
    ping();
    const timer = setInterval(ping, 20000);
    return () => {
      clearInterval(timer);
      if (this.db === db) { this.db = undefined; this.refresh = undefined; }
    };
  }
  async run(action, line, sender) {
    if (!this.db) throw Error("Servicio de cuenta sin conexión");
    // Si acaba de conectarse, encolar el latido antes de la primera consulta.
    this.refresh?.();
    const { rows } = await this.db.query("SELECT coco_rele.por_numero($1,$2,$3) AS resultado",
      [action, line, sender]);
    return rows[0]?.resultado;
  }
}

export async function resolve(store, c, action) {
  if (c.test || !store.channel.real || !store.canSend(c) || !store.accounts) return "publico";
  // El emisor proviene del evento directo de WhatsApp, nunca del texto o el perfil.
  const match = /^(549?(?:11|[23]\d)\d{8})@s\.whatsapp\.net$/.exec(c.peer);
  if (!match || (c.target !== c.peer && !/^\d{5,22}@lid$/.test(c.target))) return "publico";
  return store.accounts.run(action, c.line, match[1]);
}

export async function replyFor(store, c, message) {
  const action = command(message);
  const status = await resolve(store, c, action || "cuenta");
  if (answers[status]) return answers[status];
  return action || greeting(message) || !enrollment(message) ? welcome : null;
}
