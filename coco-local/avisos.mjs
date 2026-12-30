import { formsFor, questionKey } from "../src/lib/coco/rules.ts";
import {
  communicationPrompt,
  communicationReceipt,
  communicationStatus,
  alwaysSent,
} from "../src/lib/coco/communications.ts";
import { resolve } from "./socios.mjs";
import { portalLink } from "./dialogo.mjs";

const link = portalLink("avisos");
const packet = (answer, communications) => ({ answer, communications, category: "avisos", topic: "avisos" });
const privateHelp =
  "Para ver o cambiar tus comunicaciones, escribime desde el número que registraste en el Club o entrá con tu cuenta.\n" +
  link;
const expired = "La propuesta venció o cambió tu preferencia. Escribime MIS AVISOS para consultar cómo está ahora.";
const valid = (data) =>
  typeof data?.enabled === "boolean" &&
  typeof data.offer === "string" &&
  /^[a-zA-Z0-9_-]{43}$/.test(data.offer) &&
  Number.isSafeInteger(data.expires) &&
  data.expires > Date.now();

// Las dos respuestas de orientación anteriores pasan a una sola consulta de
// cuenta. El texto editable anterior nunca reemplaza la decisión del socio.
export function upgradeCommunications(options) {
  const old = ["cambiar_avisos", "consultar_avisos"];
  const variants = options.variants || {};
  if (variants.avisos || old.some((id) => variants[id])) {
    const items = [...formsFor("avisos", options), ...old.flatMap((id) => variants[id] || [])];
    const seen = new Set();
    variants.avisos = items
      .filter((q) => {
        const key = questionKey(q);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(1);
  }
  for (const id of old) {
    delete variants[id];
    if (options.answers) delete options.answers[id];
  }
  if (options.disabled?.some((k) => old.includes(k))) {
    options.disabled = [...new Set([...options.disabled.filter((k) => !old.includes(k)), "avisos"])];
  }
  return options;
}

export async function communicationReply(store, c, prev, choice, active, auto, voice) {
  if (c.test || !store.channel.real) return packet(privateHelp);
  if (choice === "keep") return packet("Dejamos tu preferencia como está. " + alwaysSent);
  const interactive = auto && !!store.accounts?.communications && active();
  async function portal() {
    // Este camino solo consulta el padrón. La persona confirma en su propia
    // sesión web cuando la conversación es manual o no hay pases disponibles.
    const value = await resolve(store, c, "avisos").catch(() => null);
    if (!["avisos_si", "avisos_no"].includes(value)) return packet(privateHelp);
    return packet(
      communicationStatus(value === "avisos_si") +
        " " +
        alwaysSent +
        "\nPara cambiar tu preferencia, abrí Mis comunicaciones en tu portal.\n" +
        link,
    );
  }
  if (!interactive) return portal();
  const writing = choice === "enable" || choice === "disable";
  if (writing && !valid(prev)) return packet(expired);
  const enabled = choice === "enable";
  const confirm = writing && !voice && enabled !== prev.enabled;
  try {
    const result = await resolve(
      store,
      c,
      confirm
        ? { action: "cambiar", enabled, confirmed: true, offer: prev.offer, expires: prev.expires }
        : { action: "consultar" },
      active,
    );
    if (result === "publico") return packet(privateHelp);
    if (result === "portal") return portal();
    if (result === "vencido") return packet(expired);
    if (!valid(result)) throw Error("Respuesta incompleta");
    if (confirm) {
      if (result.enabled !== enabled) throw Error("Cambio no confirmado");
      return packet(communicationReceipt(enabled) + "\nSi querés revisarlas, escribime MIS AVISOS.");
    }
    const prompt = communicationPrompt(result.enabled);
    const prefix = writing && voice ? "Para confirmar, necesito que me respondas por escrito.\n\n" : "";
    return packet(prefix + prompt, { enabled: result.enabled, offer: result.offer, expires: result.expires });
  } catch {
    if (!confirm && active()) return portal();
    return packet(
      (confirm ? "No pude comprobar si se guardó el cambio." : "No pude consultar tu preferencia.") +
        " Revisá Mis comunicaciones en el portal o escribime MIS AVISOS de nuevo.\n" +
        link,
    );
  }
}
