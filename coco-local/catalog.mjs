import { clubTopics, formsFor, normalize, phrases, questionKey } from "../src/lib/coco/rules.ts";
import { knowledge } from "../src/lib/coco/knowledge.ts";
import { publicTopics, reprocannPublico } from "./socios.mjs";
import { linkReplies, portalLink } from "./dialogo.mjs";

export const privateCatalog = "Si ya sos socio, entrá con tu cuenta para ver la disponibilidad de hoy.\n" + portalLink("stock");
export const declined = "Disculpá, de ese tema no puedo hablar por acá. Si querés, podés preguntarme por otra cosa.";
export const unknown = "Por ahora no tengo información confirmada sobre eso. Si querés, podés hacerme otra pregunta o pedirme hablar con el equipo.";
export const attachment = "No puedo interpretar este archivo. ¿Me escribís tu consulta o me mandás una nota de voz?";
export const unavailable = "En este momento no puedo verificar eso. ¿Me lo volvés a preguntar en un ratito?";
export const repeated = "Eso es todo lo que tengo confirmado sobre ese tema. Si necesitás más detalles, podés pedirme hablar con el equipo.";

const base = [
  ["saludo",phrases.saludo[0],"Saluda por el nombre de pila si el número corresponde a un socio verificado."],
  ["cuenta",phrases.cuenta[0],"Explica las opciones de consulta del socio."],
  ...Object.entries(linkReplies).map(([id,[tema,text]])=>[id,phrases[id][0],text+"\n"+portalLink(tema)]),
  ["pedidos",phrases.pedidos[0],"Resume la cantidad de pedidos activos, confirmados y pendientes de la cuenta."],
  ["disponibilidad",phrases.disponibilidad[0],"Informa solo los nombres de las variedades con stock libre a socios habilitados. Si no se puede verificar el acceso, remite al portal privado."],
  ["reprocann",phrases.reprocann[0],"Para socios verificados informa el estado, la fecha y los días que quedan según la ficha del Club. En atención general responde así.\n"+reprocannPublico],
  ["datos",phrases.datos[0],"Guía a Mis datos para que el socio confirme el cambio con su sesión."],
  ["avisos",phrases.avisos[0],"Muestra si las comunicaciones opcionales están activadas. Solo las cambia si el socio confirma. Los avisos de trámites se mantienen."],
  ["orientacion",phrases.orientacion[0],"Orienta sobre la inscripción en la web y el teléfono registrado."],
  ["gracias",phrases.gracias[0],"¡De nada! Si necesitás algo más, acá estoy."],
  ...publicTopics.map(t=>[t.id,t.question,t.answer]),
  ...clubTopics.map(id=>[id,phrases[id][0],knowledge[id].text]),
];
const builtins = new Set(base.map(([key])=>key));

// Para preguntas nuevas solo se conservan frases públicas con vocabulario
// acotado. Si contienen algo más, se cuenta el caso sin copiar el mensaje.
const words = new Set(("a al que cuando como cual cuales cuantos donde en desde hasta de del para por con sin es son hay el la los las un una y se puedo puede pueden podrian me quiero saber necesito quisiera consultar informacion sobre tienen tiene aceptan atienden abren cierran abre cierra dias dia horarios horario hora horas sabados domingos lunes martes miercoles jueves viernes feriados fin semana hoy manana tarde noche todos club asociacion atencion presencial secretaria oficina sede sucursal queda direccion llegar estacionamiento contacto correo mail email comunicar comunicarme telefono turnos turno previo sacar pedir solicitar hace falta alta tramite inscripcion asociarme inscribirme socio socia socios socias requisitos edad minima solicitud completar demora tarda tiempo revision formulario estado registro registrarme pagina web portal entrar ingreso acceder acceso iniciar sesion ayuda problemas google novedad novedades actividades eventos talleres reuniones gracias hola buen buenas tardes buenos che onda laburan labura laburando andan abren arrancan arranca arrancar finde abierto abierta abiertos abiertas estan ta tan hay anotarse anoto sumo sumarme se hacer paso pasa papeles piden hace tardan celu celu numero anotarme tengo dale porfa coco q ke x favor dnd xq pq").split(" "));

export function safeQuestion(input) {
  if (input.length>120 || !/^[\p{L}\s¿?¡!.,]+$/u.test(input)) return "";
  const q=normalize(input);
  if (!q || !q.split(" ").every(w=>words.has(w))) return "";
  const display=input.toLocaleLowerCase("es-AR").replace(/[^a-záéíóúüñ]+/g," ").trim();
  if (normalize(display)!==q) return "";
  return "¿"+display[0].toLocaleUpperCase("es-AR")+display.slice(1)+"?";
}
const customKey = question => "pregunta/"+normalize(question);
const maxEntries = 150;
const fallback = [
  ["reservada","Consultas fuera de alcance",declined],
  ["adjunto","Archivos o mensajes sin texto",attachment],
  ["desconocida","Otras consultas sin respuesta",unknown],
  ["repetida","Preguntas ya respondidas",repeated],
  ["temporal","Información temporalmente no disponible",unavailable],
  ["tema","Preguntas ambiguas","Pide más contexto para entender la pregunta."],
  ["aclarar","Consultas que requieren aclaración","Pide más contexto antes de consultar la cuenta."],
];

export function register(store, category, question) {
  // Este conteo es independiente de los chats y no incluye el remitente,
  // identificadores de mensajes, nombres, textos de respuestas ni fechas de socios.
  const safe = category==="desconocida" ? safeQuestion(question) : "";
  const key = safe ? customKey(safe) : category;
  const id = store.hash("catalog/"+key);
  const before = store.db.prepare("SELECT data FROM catalog WHERE id=?").get(id);
  const count = before ? store.open(before.data,id).count : 0;
  const value = {count:count+1,question:safe,at:Date.now()};
  store.db.prepare("INSERT OR REPLACE INTO catalog(id,data,updated) VALUES(?,?,?)").run(id,store.seal(value,id),value.at);
  store.db.prepare("DELETE FROM catalog WHERE id IN (SELECT id FROM catalog ORDER BY updated DESC LIMIT -1 OFFSET ?)").run(maxEntries);
}

export function catalog(store) {
  const options=store.cfg.options;
  const known=new Set();
  const rows=store.db.prepare("SELECT * FROM catalog ORDER BY updated DESC").all();
  const counts=new Map(rows.map(r=>[r.id,store.open(r.data,r.id)]));
  const usage=(key,forms=[])=>{
    const keys=new Set([key,...forms.map(customKey)]);
    const normalized=new Set(forms.map(questionKey));
    for (const row of counts.values()) if (row.question && normalized.has(questionKey(row.question))) keys.add(customKey(row.question));
    let count=0, at=0;
    for (const value of keys) {
      const id=store.hash("catalog/"+value);
      known.add(id);
      const stat=counts.get(id);
      if (stat) {count+=stat.count; at=Math.max(at,stat.at);}
    }
    return {count,at:at||null};
  };
  return {
    base:base.map(([id,question,answer])=>({id,question,answer:options.clubAnswers?.[id] || options.answers?.[id] || answer,...usage(id,formsFor(id,options))})),
    system:fallback.map(([id,question,answer])=>({id,question,answer,...usage(id)})).filter(t=>t.count),
    custom:options.topics.map(t=>usage(customKey(t.question),[t.question,...(t.variants||[])])),
    pending:[...counts].flatMap(([id,item])=>item.question&&!known.has(id)?[{...item,answer:unknown}]:[]),
  };
}

export function categoryOf(topic) {
  return topic?.id && builtins.has(topic.id) ? topic.id : customKey(topic.question);
}
