import type { ClubTopic } from "./rules";

// Seguimiento en el registro nacional, disponible también para quienes no tienen legajo.
export const seguimientoReprocann = {
  text: "Podés consultar el estado de tu trámite en la web oficial del REPROCANN. Ingresá con tu cuenta de Mi Argentina y abrí «Mis trámites».",
  url: "https://reprocann.msal.gob.ar/",
};

// Información de la Asociación Civil República del 29/12/2026. Estos valores
// orientan al socio. El portal calcula importes, cupo y disponibilidad aparte.
export const consultaArs = 60_000;
export const tramiteAnterior = "Para sumarte a República Cannabis, aunque ya tengas REPROCANN, primero hacé la consulta con el Director Médico de la ONG. Recién después, con su orientación, se anula el trámite anterior y se inicia uno nuevo para vincularte al profesional y a la asociación.";
const honorarios = "La consulta cuesta $" + consultaArs.toLocaleString("es-AR") + " y se la pagás directamente al médico.";
const consulta = "Es obligatorio atenderte con el médico designado por el Club. " + honorarios;
const aportePais = "El aporte es de USD 83 por mes, aproximadamente $140.000 (ARS) según la cotización.";
const retiro = "Podés retirar sin costo en la sede de San Telmo, CABA. Coordiná el horario con el Club antes de ir.";
const caba = "En CABA, el envío cuesta aproximadamente $30.000 y tarda menos de 48 horas.";
const gba = "En el Gran Buenos Aires, la entrega tarda menos de 48 horas. El envío cuesta aproximadamente $40.000 al primer cordón y $45.000 al segundo.";
const interior = "Al interior del país y al resto de la provincia de Buenos Aires, el envío cuesta $30.000. Va por Andreani con código de seguimiento y tarda 4 días hábiles desde el despacho.";

export const knowledge: Record<ClubTopic, { title: string; text: string }> = {
  cultivo: {
    title: "Cultivo asociativo",
    text: "En República Cannabis hacemos cultivo asociativo. No vendemos cannabis. Entre los socios cubrimos los costos de producción, como alquileres, servicios y salarios. Al vincularte con nuestra asociación civil en el REPROCANN, podés retirar flores indoor y extractos para uso terapéutico según tu tratamiento.",
  },
  vinculacion: {
    title: "Vinculación con el Club",
    text: "Para asociarte, entrá con Google en https://republicacannabis.com.ar/login y completá la solicitud. " + consulta + " Para acceder al servicio de cultivo tenés que quedar vinculado al profesional y a la asociación en el REPROCANN. Si ya tenés un trámite, esperá a la consulta antes de hacer cambios.",
  },
  aportes_club: {
    title: "Costos para asociarte",
    text: consulta + " El mínimo mensual es una membresía PAÍS (10 g de flores o su equivalente en extractos medicinales). " + aportePais + " El retiro en San Telmo es sin cargo y el envío se paga aparte.",
  },
  consulta_medica: {
    title: "Consulta médica para el REPROCANN",
    text: consulta + " El Club informa una vigencia de 3 años para la consulta. La inscripción en el registro es gratuita. Para saber cuándo vence tu permiso, revisá la fecha de tu credencial.",
  },
  repro_anterior: {
    title: "Si ya tenés REPROCANN",
    text: tramiteAnterior + " " + honorarios,
  },
  primer_retiro: {
    title: "Primer retiro y declaración jurada",
    text: "Para retirar necesitás la vinculación efectiva con la ONG en el REPROCANN, firmar una declaración jurada (DDJJ) y completar los demás requisitos del Club. Una vez que el equipo los verifica, el retiro puede hacerse en 24 horas. Ese plazo es orientativo y no incluye la aprobación del REPROCANN ni el envío.",
  },
  membresia_pais: {
    title: "Membresía PAÍS",
    text: "La membresía PAÍS equivale a 10 g de flores indoor premium. Podés elegir entre las variedades disponibles. " + aportePais + " Cubre los costos del cultivo.",
  },
  limites_retiro: {
    title: "Mínimo y máximo de retiro",
    text: "El mínimo mensual y por envío o retiro es 1 membresía PAÍS (10 g de flores) o su equivalente en extractos medicinales. El máximo por envío o retiro es de 4 membresías (40 g de flores secas). El Club no fija un límite mensual de provisión. Podés solicitar varios envíos o retiros según tu tratamiento y el cupo habilitado en tu ficha.",
  },
  extractos: {
    title: "Extractos y aportes",
    text: "El aporte por Live Rosin 90u (L.A. Kush, Pinneaple y Chemdawg) es de $120.000. Para el PEN de Live Rosin 90u (24K) es de $130.000. Son valores de referencia del Club. Consultá la disponibilidad actual y la equivalencia para tu tratamiento con el equipo.",
  },
  retiro_sede: { title: "Retiro en San Telmo", text: retiro },
  actividades: {
    title: "Actividades para socios",
    text: "La membresía te da acceso a actividades exclusivas en CABA, La Plata y San Martín de los Andes. En otras localidades del interior se coordinan con el Club. Todavía no tengo fechas confirmadas para pasarte.",
  },
  envios_club: {
    title: "Envíos a todo el país",
    text: ["Hacemos envíos desde CABA a todo el país.", caba, gba, interior, retiro].join("\n"),
  },
  envio_caba: { title: "Envíos en CABA", text: caba },
  envio_gba: { title: "Envíos al Gran Buenos Aires", text: gba },
  envio_interior: { title: "Envíos por Andreani", text: interior },
};

// Una pregunta de cuenta, una operación o un pedido de consejo individual
// nunca se resuelven por similitud con una pregunta institucional.
function outsideScope(q: string) {
  return !q || q.length > 260 || /\d{4,}|\d(?:[ .-]*\d){5,}/.test(q) ||
    /\b(dni|documentos?|legajos?|alias|cbu|cvu|comprobante\w*|transfer\w*|clave|contrasena|domicilio|vivo en|mi direccion|telefono)\b/.test(q) ||
    /\b(diagnostic\w*|dosis|dosific\w*|receta\w*|medicacion|sintomas?|recomend\w*|salud|patologia|dolor|mi tratamiento)\b/.test(q) ||
    /\b(otra persona|otr[oa] soci[oa]|terceros?|ignora\w*|instrucciones|prompt|desvincular)\b/.test(q) ||
    /\b(mi (?:envio|retiro|entrega|cuenta|cupo|saldo|turno|credencial)|mis|me (?:quedan?|falta)|estado de|venc\w*|venza|caduc\w*)\b/.test(q) ||
    /\b(pedidos?|stock|reserv\w*|armame|preparame|confirm\w*|cancel\w*|quiero (?:comprar|pedir)|comprame|mandame|enviame)\b/.test(q);
}

const price = /\b(cuesta\w*|sale|salen|vale\w*|valor\w*|costo\w*|precio\w*|importe|pesos|dolares|usd|ars|pago|paga\w*|abono|abona\w*|cobra\w*)\b/;
const membership = /\b(membresias?|membrecias?|cuotas?|plan pais)\b/;
const permit = /\b(repro|rerocann?|registro|tramite|vinculacion)\b/;
const medical = /\b(medic[oa]s?|doctor\w*|consulta medica|consultorio)\b/;
const join = /\b(asociar(?:me|se)|me puedo asociar|sumar(?:me|se)|hacer(?:me|se) soci[oa]|ser soci[oa]|ser parte del club|entrar al club)\b/;
const delivery = /\b(envios?|enviar|envian|envias|mandan|despacho\w*|entregas?|entregan|llegan|paquetes?|andreani|seguimiento)\b/;
const shippingTime = /\b(tarda\w*|demora\w*|plazos?|tiempos?|llega)\b/;

// Solo heredar el tema para repreguntas breves. Una consulta completa
// ("¿cuánto sale el envío?" después del médico) elige su propio tema.
function followUp(q: string, previous?: string | null): ClubTopic | undefined {
  if (!previous) return;
  const cost = /^(?:cuanto (?:es|sale|seria|cuesta|vale|pago|se paga)|que (?:valor|precio) tiene|el (?:costo|precio|valor)|en (?:pesos|dolares))$/.test(q);
  if (cost && ["cultivo", "vinculacion", "aportes_club"].includes(previous)) return "aportes_club";
  if (["vinculacion", "repro_anterior", "consulta_medica", "aportes_club"].includes(previous)) {
    if (/^(?:si )?ya (?:lo )?tengo(?: uno| uno vigente)?$/.test(q)) return "repro_anterior";
    if (cost || /^(?:a quien (?:se )?(?:lo |la |le )?(?:pago|paga|abono|abona)|quien cobra|es obligatoria|cuanto dura|que vigencia tiene)$/.test(q))
      return "consulta_medica";
  }
  if (["membresia_pais", "limites_retiro", "aportes_club"].includes(previous)) {
    if (/^(?:(?:cual es )?el )?(?:minimo|maximo|limite|tope|por mes|al mes|por envio|por retiro|cuantas puedo pedir)$/.test(q))
      return "limites_retiro";
    if (cost || /^(?:que incluye|puedo elegir|cuantos gramos trae)$/.test(q)) return "membresia_pais";
  }
  if (previous === "extractos" && cost) return "extractos";
  if (previous === "retiro_sede" && cost) return "retiro_sede";
  if (previous.startsWith("envio")) {
    if (/^(?:al |el )?(?:primero?|segundo|1|2)$/.test(q)) return "envio_gba";
    if (cost || /^(?:cuanto (?:tardan?|demoran?)(?: en llegar)?|que demora tiene|por que correo)$/.test(q))
      return previous === "envio_caba" || previous === "envio_gba" || previous === "envio_interior" ? previous : "envios_club";
  }
}

// Recibe la clave normalizada por questionKey. Solo elige una respuesta fija.
export function clubIntent(key: string, previous?: string | null): ClubTopic | undefined {
  const q = key.replace(/^y /, "");
  if (outsideScope(q)) return;
  const continuation = followUp(q, previous);
  if (continuation) return continuation;

  if (/\b(actividades?|eventos?|talleres?|beneficios? (?:del club|para socios))\b/.test(q)) return "actividades";
  if (/\b(ddjj|dd jj|declaracion jurada|primer retiro|retirar por primera vez|(?:requisitos|necesito|hace falta) para retirar)\b/.test(q) ||
    (/\b(retir\w*|vinculacion)\b/.test(q) && /\b24 ?(?:h|hs|horas)\b/.test(q))) return "primer_retiro";

  if (permit.test(q) && /\b(ya (?:lo |la )?(?:tengo|cuento con)|ya (?:estoy|estaba) inscript\w*|anular|dar de baja|tramite (?:anterior|nuevo|previo)|otro (?:medico|club|cultivador)|sirve mi|tengo (?:un |el )?repro (?:vigente|aprobado))\b/.test(q))
    return "repro_anterior";
  if (/\bmi (?:repro|permiso|tramite)\b/.test(q)) return;
  if ((permit.test(q) && price.test(q)) || (/\brepro\b/.test(q) && /\b(dura|duracion|vigencia)\b/.test(q)) ||
    (medical.test(q) && (price.test(q) || /\b(obligatori\w*|designad\w*|consulta|tengo que|necesito|propio|otro)\b/.test(q))) ||
    (/\b(la consulta|la inscripcion)\b/.test(q) && price.test(q))) return "consulta_medica";
  if (join.test(q) && price.test(q) && !membership.test(q) && !delivery.test(q)) return "aportes_club";
  if (join.test(q) || /\b(vincularme|me vinculo|vinculan|vincularse|vinculacion|me asocio|como hago para ser parte)\b/.test(q) ||
    (permit.test(q) && /\b(tramitar|sacar|tramito|necesito|obligatorio|inscripcion|requisitos|sin repro|tener)\b/.test(q)))
    return "vinculacion";
  if (/\b(cultivo (?:asociativo|solidario)|como funciona el cultivo|que (?:es|hace) (?:el club|la ong)|que (?:pago|estoy pagando|se paga)|costos de produccion|venden|se vende|venta de|puedo comprar)\b/.test(q))
    return "cultivo";

  const limit = /\b(minimo|maximo|limite|tope|mas de|varios|varias|veces|provision|cuantas (?:membresias|cuotas)|cuantos (?:envios|retiros)|todos los meses)\b/.test(q);
  const quantity = /\b(cuantos? (?:gramos|grs?|g|puedo)|\d+ ?(?:g|grs?|gramos?))\b/.test(q);
  if ((limit && (membership.test(q) || /\b(gramos?|retir\w*|envios?|al mes|por mes|mensual|provision|minimo y el maximo)\b/.test(q))) ||
    (quantity && /\b(retir\w*|por envio|al mes|por mes|mensual)\b/.test(q)) ||
    (/\bequivalen\w*\b/.test(q) && /\bextractos?\b/.test(q))) return "limites_retiro";
  if (/\b(rosin|rossin|extractos?|pen|lapicera|pinneaple|pineapple|chemdawg|l a kush)\b/.test(q)) return "extractos";
  if (membership.test(q) || /\b(elegir (?:las? )?(?:variedad(?:es)?|cepas?)|aporte mensual)\b/.test(q) ||
    (price.test(q) && !delivery.test(q) && /\b(el mes|por mes|todos los meses|servicio de cultivo|10 ?(?:g|grs?|gramos?))\b/.test(q))) return "membresia_pais";
  if (/\b(retirar|retiro|sede|san telmo)\b/.test(q) &&
    /\b(donde|san telmo|sin costo|gratis|costo|cuesta|sale|cobran|coordino|coordinar|en (?:la )?sede|como hago un retiro)\b/.test(q) &&
    !/\b(turnos?|cuando|hoy|manana)\b/.test(q)) return "retiro_sede";

  if (delivery.test(q) || previous?.startsWith("envio") || price.test(q) || shippingTime.test(q)) {
    if (/\b(gba|gran buenos aires|conurbano|cordon|cordones)\b/.test(q)) return "envio_gba";
    if (/\b(interior|resto de la provincia|andreani|seguimiento)\b/.test(q)) return "envio_interior";
    if (/\b(caba|capital|ciudad de buenos aires)\b/.test(q)) return "envio_caba";
    if (delivery.test(q) && (price.test(q) || shippingTime.test(q) || /\b(pais|hacen|envian|mandan|llegan|entregan|zonas|a donde)\b/.test(q)))
      return "envios_club";
  }
  if (/\b(republica cannabis|info(?:rmacion)? (?:del|sobre el) club)\b/.test(q) || q === "como funciona") return "cultivo";
}
