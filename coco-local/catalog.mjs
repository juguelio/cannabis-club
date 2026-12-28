import { normalize } from "../src/lib/coco/rules.ts";
import { publicTopics } from "./socios.mjs";

export const declined = "Disculpá, de ese tema no puedo hablar por acá. Si querés, podés preguntarme por otra cosa.";
export const unknown = "Por ahora no tengo información confirmada sobre eso. Si querés, podés hacerme otra pregunta o pedirme hablar con el equipo.";
export const attachment = "Por acá solo puedo leer mensajes de texto. ¿Me escribís tu consulta, por favor?";
export const unavailable = "En este momento no puedo verificar eso. ¿Me lo volvés a preguntar en un ratito?";
export const repeated = "Eso es todo lo que tengo confirmado sobre ese tema. Si necesitás más detalles, podés pedirme hablar con el equipo.";

const base = [
  ["saludo","Hola, ¿cómo andás?","Saluda por el nombre de pila si el número corresponde a un socio verificado."],
  ["cuenta","¿Qué puedo consultar?","Explica las opciones de consulta del socio."],
  ["pedidos","¿Cómo van mis pedidos?","Resume la cantidad de pedidos activos, confirmados y pendientes de la cuenta."],
  ["reprocann","¿Cuándo vence mi REPROCANN?","Informa el estado, la fecha y los días que quedan según la ficha del Club."],
  ["datos","¿Cómo cambio mi domicilio o mi teléfono?","Guía a Mis datos para que el socio confirme el cambio con su sesión."],
  ["avisos","¿Tengo activados los avisos?","Consulta la preferencia de comunicaciones del socio."],
  ["orientacion","¿Cómo empiezo si todavía no soy socio?","Orienta sobre la inscripción en la web y el teléfono registrado."],
  ["gracias","Muchas gracias","¡De nada! Si necesitás algo más, acá estoy."],
  ...publicTopics.map(t=>[t.id,t.question,t.answer]),
];
const builtins = new Set(base.map(([key])=>key));

// Para preguntas nuevas solo se conservan frases públicas con vocabulario
// acotado. Si contienen algo más, se cuenta el caso sin copiar el mensaje.
const words = new Set(("a al que cuando como cual cuales cuantos donde en desde hasta de del para por con sin es son hay el la los las un una y se puedo puede pueden podrian me quiero saber necesito quisiera consultar informacion sobre tienen tiene aceptan atienden abren cierran abre cierra dias dia horarios horario hora horas sabados domingos lunes martes miercoles jueves viernes feriados fin semana hoy manana tarde noche todos club asociacion atencion presencial secretaria oficina sede sucursal queda direccion llegar estacionamiento contacto correo mail email comunicar comunicarme telefono turnos turno previo sacar pedir solicitar hace falta alta tramite inscripcion asociarme inscribirme socio socia socios socias requisitos edad minima solicitud completar demora tarda tiempo revision formulario estado registro registrarme pagina web portal entrar ingreso acceder acceso iniciar sesion ayuda problemas google novedad novedades actividades eventos talleres reuniones gracias hola buen buenas tardes buenos").split(" "));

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
  const usage=key=>{
    const id=store.hash("catalog/"+key);
    known.add(id);
    const stat=counts.get(id);
    return {count:stat?.count||0,at:stat?.at||null};
  };
  return {
    base:base.map(([id,question,answer])=>({id,question,answer,...usage(id)})),
    system:fallback.map(([id,question,answer])=>({id,question,answer,...usage(id)})).filter(t=>t.count),
    custom:options.topics.map(t=>usage(customKey(t.question))),
    pending:[...counts].flatMap(([id,item])=>item.question&&!known.has(id)?[{...item,answer:unknown}]:[]),
  };
}

export function categoryOf(topic) {
  return topic?.id && builtins.has(topic.id) ? topic.id : customKey(topic.question);
}
