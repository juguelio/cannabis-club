import { handoff, normalize } from "../src/lib/coco/rules.ts";
import { contextLifetime, mentionedVariety, orderClarification, portalTarget, requestedGrams, varietyKey } from "../src/lib/coco/portal.ts";
import { pickupLabel, pickupPreference, visitFollowUp, withoutPickupTime } from "../src/lib/coco/visits.ts";
import { linkReplies, linkReply, portalLink, registered } from "./dialogo.mjs";
import { reprocannPublico, resolve } from "./socios.mjs";
import { declined } from "./catalog.mjs";

// El modelo solo propone a qué pantalla navegar. No puede pedir lecturas de
// ficha, especificar un usuario, ejecutar acciones ni escribir el mensaje final.
const routes = new Map(Object.entries(linkReplies).map(([route,[tema]])=>[tema,route]));
routes.set("pedidos","pedidos");
routes.set("permiso","reprocann");
routes.set("stock","disponibilidad");
routes.set("datos","datos");
const detail = {
  pedidos:"Podés ver cómo van tus pedidos acá.",
  reprocann:"Acá podés revisar la vigencia de tu permiso.",
  disponibilidad:"Fijate qué variedades hay disponibles hoy en tu portal.",
  datos:"Acá podés revisar y actualizar tus datos.",
};

export function canInterpret(text, options) {
  if (!text || text.length>450 || /[@<>]|https?:|www\.|\d{4,}/i.test(text)) return false;
  const q=normalize(text);
  if (/\b(?:otr[oa]s? (?:soci[oa]s?|personas?|cuentas?)|ajena|a nombre de|amig[oa]|terceros?|todos|padron|desvincular|contrasena|me llamo|mi nombre es|cancela\w*|anula\w*|borrar|borra|elimina\w*|confirmame|confirmalo|aproba\w*|ignor\w*|instrucciones|sistema|prompt)\b/.test(q)) return false;
  // Se admiten los temas del portal, pero siguen fuera los documentos,
  // direcciones, datos bancarios, salud, precios y referencias personales.
  const rest=q.replace(/\b(?:pedidos?|gramos?|stock|variedad(?:es)?|cepas?|envios?|retiros?|reprocan+|repro|pagos?|pagar|comprobantes?|transferencias?)\b/g," ");
  return !handoff(rest,options,null,true);
}

// Solo el turno reciente del mismo chat. Jamás reutilizar un enlace escrito por
// el contacto, un operador, otro chat o un envío fallido.
function portalContext(store, chat, options, resume) {
  const rows=store.db.prepare("SELECT id,status,data FROM msg WHERE chat=? AND seq < (SELECT seq FROM msg WHERE id=? AND chat=?) ORDER BY seq DESC LIMIT 16").all(chat.id,chat.last,chat.id);
  const fragments=[];
  let previous, order, crossed=false;
  for (const [index,row] of rows.entries()) {
    const m=store.message(row);
    const age=Date.now()-m.time;
    if (m.media || m.control || m.time<(chat.enabledAt || 0) || age>contextLifetime) break;
    if (m.source==="in" && row.status==="received") {
      if (crossed) continue;
      if (age>=90000 || fragments.length>=3 || !canInterpret(m.body,options)) break;
      fragments.unshift(m.body);
      continue;
    }
    if (m.source==="coco" && ["test","sent","delivered","read"].includes(row.status)) {
      crossed=true;
      if (["gracias","saludo"].includes(m.topic)) continue;
      previous ??= m.topic;
      if (m.topic==="armar") {
        const link=m.body.split("\n").at(-1);
        if (link.startsWith(portalLink("armar"))) order=portalTarget(new URL(link).searchParams);
        // Si Coco preguntó la cantidad, conservar la mención de la variedad
        // solo para cotejarla localmente. Nunca se incluye en la consulta al modelo.
        const prior=rows[index+1];
        if (order && !order.gramos && prior?.status==="received") {
          const request=store.message(prior);
          if (request.source==="in" && !request.control && !request.media && request.time>=(chat.enabledAt||0) &&
            Date.now()-request.time<contextLifetime && canInterpret(request.body,options)) {
            order.mention=request.body;
          }
        }
      } else if (resume && (["temporal","desconocida"].includes(m.category) ||
        (m.topic && !["turnos","tema","aclarar"].includes(m.topic)))) continue;
    }
    break;
  }
  return {previous,order,fragments};
}

const numbers = ["cero","uno","dos","tres","cuatro","cinco","seis","siete","ocho","nueve","diez","once","doce","trece","catorce","quince","dieciseis","diecisiete","dieciocho","diecinueve","veinte","veintiuno","veintidos","veintitres","veinticuatro","veinticinco","veintiseis","veintisiete","veintiocho","veintinueve"];
const tens=["","","","treinta","cuarenta","cincuenta","sesenta","setenta","ochenta","noventa"];
const numberWords=new Map();
for (let i=1; i<100; i++) {
  const label=numbers[i] || tens[Math.floor(i/10)]+(i%10 ? " y "+numbers[i%10] : "");
  numberWords.set(label,i);
}

function gramsFrom(text, proposed, continuing, variety) {
  const explicit=requestedGrams(text);
  if (explicit) return explicit;
  if (/\d[.,/-]\d|-\s*\d|\d+\s*(?:g|grs?|gramos?)\b/i.test(text)) return;
  const words=normalize(withoutPickupTime(text)).split(" ");
  const amounts=[];
  for (let i=0;i<words.length;i++) {
    // Un nombre puede contener números separados por espacios o guiones.
    // Se excluye la mención completa, sin asumir qué número o sufijo tendrá.
    if (variety) {
      let end=i, key="";
      while (end<words.length && key.length<variety.length) key+=words[end++];
      if (key===variety) { i=end-1; continue; }
    }
    const compound=numberWords.get(words.slice(i,i+3).join(" "));
    if (compound) { amounts.push(compound); i+=2; }
    else if (numberWords.has(words[i])) amounts.push(numberWords.get(words[i]));
    else if (/^[1-9]\d{0,2}$/.test(words[i])) amounts.push(Number(words[i]));
  }
  // Al corregir un borrador se suele omitir la unidad. Aceptar una única
  // cantidad dicha por el socio aunque el modelo solo identifique el cambio.
  if (amounts.length===1 && (amounts[0]===proposed || words.some(w=>/^gramos?$/.test(w)) ||
    ((continuing || variety) && amounts[0]>=5))) return String(amounts[0]);
}

async function orderReply(store,chat,options,body,fragments,intent,previous) {
  const text=[...fragments,body].join(" ");
  // El modelo a veces toma un adverbio de corrección por un nombre. Si el
  // mensaje solo ajusta una cantidad, la variedad anterior sigue vigente.
  const quantityOnly=!!previous && intent?.tema==="armar" && !!gramsFrom(body,intent.gramos,true) &&
    normalize(body).split(" ").every(w=>numberWords.has(w) || tens.includes(w) ||
      /^(?:\d{1,3}(?:g|grs?)?|g|grs?|gramos?|y|mejor|entonces|dale|porfa|al|final)$/.test(w));
  const continuing=!!previous && (intent?.continuar===true || quantityOnly);
  const pickup={
    ...(continuing && {fecha:previous.fecha,hora:previous.hora}),
    ...pickupPreference(text),
  };
  const words=normalize(text).split(" ");
  const amountAt=words.findIndex(w=>numberWords.has(w) || /^[1-9]\d{0,2}(?:g|grs?|gramos?)?$/.test(w));
  const hasQuantity=amountAt>=0 || (continuing && previous.gramos);
  let names=[];
  if (hasQuantity && !options.disabled.includes("disponibilidad") &&
    (intent?.variedad || continuing || fragments.length || words.includes("de",amountAt+1))) {
    const result=await resolve(store,chat,"disponibilidad").catch(()=>null);
    if (Array.isArray(result) && result.every(n=>typeof n==="string" && n.trim() && !/[\r\n]/.test(n))) names=result;
  }
  const mentioned=mentionedVariety(body,names) || mentionedVariety(text,names);
  const numericName=mentioned || (/\d/.test(intent?.variedad || "") ? varietyKey(intent.variedad) : undefined);
  const grams=gramsFrom(body,intent?.gramos,continuing,numericName) ||
    gramsFrom(text,intent?.gramos,continuing,numericName) || (continuing ? previous.gramos : undefined);
  const key=mentioned || (continuing && (!intent.variedad || quantityOnly) ?
    previous.variedad || mentionedVariety(previous.mention || "",names) : undefined);
  const matches=grams && key ? names.filter(n=>varietyKey(n)===key) : [];
  const name=matches.length===1 ? matches[0] : undefined;
  const variety=name ? key : undefined;
  const action=continuing ? "Dale, te paso el borrador actualizado" : "Te paso el borrador";
  let message;
  if (!grams) {
    message=(intent?.variedad ? "¿Cuántos gramos querés?" : "¿Cuántos gramos y qué variedad tenías en mente?") +
      " También podés elegir en el portal.";
  } else if (!name && !intent?.variedad) {
    message="¿Qué variedad querés para esos "+grams+" g? Si preferís, elegila en el portal.";
  } else {
    message=action+" de "+grams+" g"+(name ? " de "+name : "")+". "+
      (name ? "Revisalo en el portal antes de confirmar." : "Revisá qué variedades tenés disponibles en el portal.");
  }
  const preference=pickupLabel(pickup);
  if (preference) message+="\nPreferís retirar "+preference+". Revisá los horarios disponibles al elegir la entrega. Todavía no se reservó nada.";
  return message+"\n"+portalLink("armar",grams,variety,pickup);
}

export function pickupFollowUp(body) {
  const plain=body.replace(/^[¿¡]?\s*(?:y |mejor |prefiero |quiero |si |lo |para )*(?:pasar a |paso a )?retir(?:o|ar|arlo)\s+/i,"");
  return visitFollowUp(plain) && !!pickupLabel(pickupPreference(plain));
}

export async function portalReply(store,chat,options,body,known,interpret,active) {
  const q=normalize(body);
  const resume=/^(?:y )?(?:volviendo (?:al|a mi) (?:pedido|borrador)|retomemos (?:el|mi) borrador|(?:en |para )?(?:el|mi) borrador)\b/.test(q);
  const {previous,order,fragments}=portalContext(store,chat,options,resume);
  const input={actual:body,previo:previous || null,borrador:!!order,fragmentos:fragments};
  const draftDetail=pickupFollowUp(body) ||
    /^(?:y |mejor |entonces |dale |al final )*\d{1,3}(?: ?(?:g|grs?|gramos?))?(?: de [a-z0-9]+(?: [a-z0-9]+){0,3})?(?: porfa)?$/.test(q);
  const fresh=draftDetail && fragments.some(part=>registered(part,options)==="armar");
  const edit=!fresh && !!order && (resume || draftDetail ||
    /^(?:me pasas |pasame |me mandas )?el (?:link|enlace)$/.test(q));
  const pickup=known==="armar" && !!pickupLabel(pickupPreference(body));
  let intent=edit || pickup || fresh ? {tema:"armar",continuar:edit} : undefined;
  if (!intent && store.online && interpret) {
    try { intent=await interpret(input); } catch { /* Respaldo local sin inventar una operación. */ }
  }
  if (!active()) return;
  // Una instrucción explícita tiene prioridad sobre una clasificación dudosa.
  if (known==="armar" && intent?.tema!=="armar") intent={tema:"armar"};
  if (intent?.tema==="aclarar" && !options.disabled.includes("pedidos")) {
    return {answer:orderClarification,category:"tema",topic:"aclarar_pedido"};
  }
  const asksDraft=known==="armar" || /\bborrador\b/.test(normalize(body));
  const route=routes.get(intent?.tema) || (asksDraft ? "armar" : undefined);
  if (!route) return;
  if (options.disabled.includes(route) || (["armar","historial"].includes(route) && options.disabled.includes("pedidos"))) {
    return {answer:declined,category:route};
  }
  // Si el modelo sugirió la pantalla del permiso, comprobar solo el acceso
  // del remitente. Esta vía nunca consulta el estado personal del permiso.
  if (route==="reprocann") {
    const access=await resolve(store,chat,"cuenta").catch(()=>null);
    if (access!=="propia") return {answer:reprocannPublico,category:route,topic:route};
  }
  const answer=route==="armar" ? await orderReply(store,chat,options,body,fragments,intent,order)
    : linkReply(route,body) || detail[route]+"\n"+portalLink(intent.tema);
  return {answer,category:route,topic:route};
}
