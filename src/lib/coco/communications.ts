export type CommunicationPreference = { enabled: boolean; expires: number; offer: string };
export const alwaysSent = "Los avisos de tus trámites te siguen llegando.";
export const communicationScope = "Incluye la carta del Club y avisos por WhatsApp, correo o teléfono.";
export const changeLabel = (enabled: boolean) => (enabled ? "Desactivar" : "Activar");
export const communicationStatus = (enabled: boolean) =>
  "Tenés " + (enabled ? "activadas" : "desactivadas") + " las comunicaciones opcionales del Club.";

export function communicationPrompt(enabled: boolean) {
  return (
    communicationStatus(enabled) +
    "\n" +
    communicationScope +
    " " +
    alwaysSent +
    "\n\n¿Querés " +
    (enabled ? "desactivarlas" : "activarlas") +
    "? Respondé *" +
    changeLabel(enabled).toUpperCase() +
    "* para confirmar o *DEJAR ASÍ* para mantener tu preferencia."
  );
}

export function communicationReceipt(enabled: boolean) {
  return (
    (enabled ? "Listo, activé tus comunicaciones opcionales." : "Listo, desactivé tus comunicaciones opcionales.") +
    " " +
    alwaysSent
  );
}

// Reconocer una intención solo muestra el estado. Nunca autoriza una escritura.
export function asksCommunications(q: string) {
  if (/\b(otro|otra|ajena|tercero|pedido|turno|vence|repro|entrega|cuota|envio|domicilio|saldo|clave|dni)\b/.test(q))
    return false;
  if (
    /^(?:mis |cambiar |ver |consultar |modificar |editar )?(?:mis )?(?:preferencias?|avisos|notificaciones|comunicaciones|novedades|newsletter)$/.test(
      q,
    )
  )
    return true;
  if (
    /\b(?:preferencias?|configuracion) de (?:mis |las |los )?(?:notificaciones|comunicacion(?:es)?|avisos|contacto)\b/.test(
      q,
    )
  )
    return true;
  if (
    /\b(?:avisos|notificaciones|comunicaciones|mensajes|novedades|correos|mails|newsletter|carta del club)\b/.test(q) &&
    /\b(?:recib\w*|lleg\w*|mand\w*|envi\w*|suscri\w*|baja|activar\w*|desactiv\w*|activos?|activas?|activados?|activadas?|silenciar|quitar|cambio|cambiar|modifi\w*|dejar|mas|preferencias?)\b/.test(
      q,
    )
  )
    return true;
  return /^(?:no quiero que |no )?me (?:escriban|escribas|contacten|contactes) mas$/.test(q);
}

// Solo en respuesta a la última propuesta que COCO entregó en ese chat.
export function communicationChoice(raw: string, normalized: string) {
  if (!/^[\p{L} .,!¡]+$/u.test(raw.trim())) return;
  const q = normalized.replace(/ (?:por favor|porfa|gracias)$/, "");
  if (/^(?:no|cancelar|cancelo|dejar asi|dejalo asi|dejala asi|dejalas asi|mantener|sin cambios|no cambiar)$/.test(q))
    return "keep";
  if (/^(?:confirmo |si )?activar(?: comunicaciones| avisos)?$/.test(q)) return "enable";
  if (/^(?:confirmo |si )?desactivar(?: comunicaciones| avisos)?$/.test(q)) return "disable";
  if (
    /^(?:si|ok|dale|confirmo|cambiar|como la cambio|donde la cambio|como lo cambio|como hago|cambiala|cambialo|y como la cambio)$/.test(
      q,
    )
  )
    return "repeat";
}
