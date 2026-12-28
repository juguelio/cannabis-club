// Compartido por el portal y el puente de WhatsApp. El enlace solo elige
// una consulta. La identidad y los permisos siempre salen de la sesión.
export const memberTopics = [
  "armar", "pedidos", "cupo", "stock", "permiso", "pagos", "cuenta", "turnos", "envios", "club", "datos",
] as const;
export type MemberTopic = (typeof memberTopics)[number];
export const memberPrompt: Record<MemberTopic, string> = {
  armar: "Armar un pedido",
  pedidos: "Mis pedidos",
  cupo: "¿Cuánto cupo me queda?",
  stock: "Stock disponible",
  permiso: "Mi REPROCANN",
  pagos: "Mis comprobantes",
  cuenta: "Mi saldo",
  turnos: "Mis turnos",
  envios: "Envíos",
  club: "Horarios y contacto",
  datos: "Mis datos",
};

export type PortalTarget = { tema: MemberTopic; gramos?: string; variedad?: string };
export type PortalParams = Partial<Record<keyof PortalTarget | "preparar", string | string[]>>;
const validGrams = (value: unknown): value is string => typeof value === "string" && /^[1-9]\d{0,2}$/.test(value);
const validKey = (value: unknown): value is string => typeof value === "string" && /^(?=.*[a-z])[a-z0-9]{2,60}$/.test(value);

export function varietyKey(name: string) {
  const key = name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
  return validKey(key) ? key : undefined;
}

// Solo se enlazan nombres del catálogo autorizado presentes en el mensaje.
// Una coincidencia ambigua se deja para que el socio elija en la pantalla.
export function mentionedVariety(text: string, names: string[]) {
  const words = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]+/g) ?? [];
  const keys = new Set<string>();
  for (let start = 0; start < words.length; start++) {
    for (let end = start + 1; end <= Math.min(start + 6, words.length); end++) {
      keys.add(words.slice(start, end).join(""));
    }
  }
  const matches = names.map(varietyKey).filter((key) => key && keys.has(key));
  return matches.length === 1 ? matches[0] : undefined;
}

export function portalTarget(params: Partial<Record<keyof PortalParams, unknown>> | URLSearchParams): PortalTarget | undefined {
  const single = (key: keyof PortalParams) => {
    if (!(params instanceof URLSearchParams)) return params[key];
    const values = params.getAll(key);
    return values.length > 1 ? values : values[0];
  };
  const raw = single("tema") ?? (single("preparar") === "1" ? "armar" : undefined);
  const tema = memberTopics.find((topic) => topic === raw);
  if (!tema) return;
  const gramos = single("gramos");
  const variedad = single("variedad");
  if (tema !== "armar" || !validGrams(gramos)) return { tema };
  return validKey(variedad) ? { tema, gramos, variedad } : { tema, gramos };
}

export function portalSearch(target?: PortalTarget) {
  if (!target) return "";
  const order = target.tema === "armar" && validGrams(target.gramos);
  return "?tema=" + target.tema + (order ? "&gramos=" + target.gramos : "")
    + (order && validKey(target.variedad) ? "&variedad=" + target.variedad : "");
}

export function memberHome(target?: PortalTarget) {
  return target ? "/portal/coco" + portalSearch(target) : "/portal";
}

// Contar cantidades con unidad, sin confundirlas con números de una variedad.
export function requestedGrams(raw: string) {
  const amounts = [...raw.matchAll(/(?:^|\s)(\d+)\s*(?:g|grs?|gramos?)\b/gi)];
  if (amounts.length !== 1 || !validGrams(amounts[0][1])) return;
  const before = raw.slice(0, amounts[0].index);
  if (/\b\d+\s*(?:a|o|y|al|[-/.,+])?\s*$/i.test(before)) return;
  return amounts[0][1];
}

export const orderAction = /\b(?:armar|armarme|armame|armas|arma|preparar|prepararme|preparame|preparas|hacer|crear|realizar|iniciar|nuevo|empezar)\b/;

function wantsOrder(q: string) {
  const action = orderAction.exec(q);
  if (action && /\bpedido\b/.test(q.slice(action.index))) return true;
  if (/\bborrador\b/.test(q) || ((action || /\bpedir\b/.test(q)) && requestedGrams(q))) return true;
  return /\bpedido nuevo\b|^(?:(?:me pasas |pasame )?el (?:link|enlace) para |quiero |quisiera |puedo |podria |necesito )?(?:pedir|un pedido)(?: (?:de )?\d{1,3} ?(?:g|grs?|gramos?))?(?: a mi nombre)?$/.test(q);
}

// Intenciones de socio que se pueden abrir directamente en el portal.
export function memberIntent(q: string, previous?: string): MemberTopic | undefined {
  if (wantsOrder(q)) return "armar";
  if (/\b(repro|permiso|credencial)\b/.test(q) || (previous === "permiso" && /\b(vence|dias|cuanto)\b/.test(q)))
    return "permiso";
  if (/\b(cupo|tope|limite|cuanto me queda|cuanto puedo pedir|cuanto me falta|cuantos gramos (?:puedo pedir|me quedan))\b/.test(q)) return "cupo";
  if (/\b(comprobantes?|pagar|pagos?|transferencias?)\b/.test(q)) return "pagos";
  if (/\b(saldo|cuenta|aportes?|debo|deuda)\b/.test(q)) return "cuenta";
  if (/\b(mis datos|domicilio|direccion|telefono|celu|me mude|cambie de casa)\b/.test(q)) return "datos";
  if (/\b(envios?|entregas?|cobertura|despacho|zona de envio)\b/.test(q)) return "envios";
  if (!/\b(pedidos?|reservas?|retiros?)\b/.test(q) && /\b(turnos?|agenda|citas?)\b/.test(q)) return "turnos";
}
