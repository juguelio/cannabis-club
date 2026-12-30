// Las únicas interpretaciones que se pueden aprender entre conversaciones son
// consultas de lectura. Una asociación no contiene la respuesta ni una cuenta.
export const meanings = {
  stock: "el stock disponible",
  pedidos: "el estado de tus pedidos activos",
  historial: "el historial de pedidos",
} as const;
export type Meaning = keyof typeof meanings;
export const isMeaning = (value: unknown): value is Meaning =>
  typeof value === "string" && Object.hasOwn(meanings, value);
export type Interpretation = { direct?: Meaning; hint?: Meaning; blocked?: boolean; conflict?: boolean };
export type Expression = Interpretation & {
  key: string;
  ask?: boolean;
  revision: number;
  manual?: Meaning;
  votes: Partial<Record<Meaning, number>>;
};

// Lista cerrada de palabras públicas. No alcanza con que una consulta contenga
// una de ellas. Tiene que coincidir la expresión completa, incluidos los bordes.
const anchors = new Set((
  "cartelera pizarra lista listado carta menu cartas listas listita grilla vitrina muestrario mostrador surtido " +
  "seleccion opciones novedades productos florcitas sabores gustos material mercaderia tanda tandas cosecha cosechas " +
  "linea lineas ingreso ingresos lote lotes frascos frasco frasquito frasquitos tarros tarro potes pote bolsa bolsita " +
  "bolsitas bolson paquete paquetes paquetito paquetitos caja cajita combo combos elegidos encargo encargos orden " +
  "ordenes reserva reservas movimiento movimientos historico registros detalle detalles dispo remanente inventario " +
  "reposicion cositas alternativas preparaciones vuelta vueltas exhibidor canasta carrito basket remito remitos " +
  "guardado guardados apartado apartados separado separados armado armados pedi encargue reserve aparte separe " +
  "elegi solicite trajeron entraron llegaron pinta vidriera cartita menucito tablita cataloguito " +
  "novedad surtidos cosita variedadcitas bolsos paquetin cartilla tablon pizarrita oferta ofertas " +
  "cosechita encomendado encomienda encomiendas despachos reparto existencias remesa remesas bandeja"
).split(" "));
const words = new Set([...anchors, ...(
  "variedades cepas flores nuevo nueva nuevos nuevas pendiente pendientes preparado listos listo anteriores " +
  "pasadas pasados espera ultima ultimo ultimas ultimos estado estados curso marcha camino mes dia semana " +
  "temporada club para pedir ver elegir encargar retirar sacar llevar hoy ahora disponible disponibles " +
  "libre libres lo que deje hice habia tengo hay tienen queda quedan entro llego ofrecen manejan " +
  "sale de del el la los las mi mis en al a se esta estan tenes viene va como onda rico buena ricas bueno buenas " +
  "pasado este ayer reciente recientes"
).split(" ")]);

function clean(raw: string) {
  if (!raw || raw.length > 150 || /[^a-zA-ZáéíóúüñÁÉÍÓÚÜÑ¿?¡!.,\s]/u.test(raw) || /\p{L}\.\p{L}/u.test(raw)) return "";
  return raw.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z]+/g, " ").trim()
    .replace(/\b(?:q|ke)\b/g, "que").replace(/\b(?:pa|pra)\b/g, "para")
    .replace(/^(?:(?:che|coco|hola|buenas|buen dia|porfa|por favor|disculpa|y) )+/, "")
    .replace(/(?: (?:porfa|por favor|gracias|coco|dale))+$/, "");
}
function core(q: string) {
  return q.replace(/^(?:(?:me (?:podes |podrias )?(?:pasas|mandas|mostras|compartis|decis|mostra|pasar|mostrar|mandar)|mostrame|pasame|mandame|decime|compartime|(?:quiero|queria|puedo|podria|quisiera|necesito) (?:ver|consultar|saber)|ver|consultar|tenes|tienen) )+/, "")
    .replace(/^(?:como (?:va|van|viene|vienen|esta|estan|sigue|anda|andan)|que (?:onda|paso|pasa)(?: con)?|en que (?:quedo|anda|esta)|hay novedades de|que (?:hay|tienen|tenes) en) /, "")
    .replace(/^(?:el|la|los|las) /, "")
    .replace(/(?: (?:del club|de hoy|del dia|para hoy|hoy|ahora))+$/, "");
}

// Distintas maneras de pedir la misma cosa comparten una clave corta. Se
// conservan posesivos y calificativos como «anteriores» para evitar confusiones.
export function expressionKey(raw: string): string | undefined {
  const key = core(clean(raw));
  const tokens = key.split(" ");
  if (key.length < 4 || key.length > 64 || tokens.length > 8 ||
      !(tokens.some((w) => anchors.has(w)) || /^que (?:hay|tienen|queda) de (?:rico|bueno)$/.test(key)) ||
      !tokens.every((w) => words.has(w)) || core(key) !== key) return;
  return key;
}

// Giros inequívocos del Club. No usar coincidencias parciales para abrir datos.
export function familiarMeaning(raw: string): Meaning | undefined {
  const q = clean(raw);
  if (!q) return;
  const text = core(q);
  if (/^(?:dispo|disponibilidad|stok|stoc|inventario|catalogo(?: de (?:flores|variedades))?|(?:menu|lista|listado|carta) de (?:flores|variedades|cepas|geneticas)|(?:cepas|geneticas|variedades) disponibles)$/.test(text) ||
      /^(?:que (?:cepas|geneticas|variedades|flores|opciones|sabores) (?:hay|quedan|tenes|tienen|manejan)|que (?:hay|tenes|tienen|queda) (?:de (?:dispo|stock|flores|geneticas|variedades|cepas)|para (?:elegir|pedir|encargar))|(?:hay|me pasas|tenes|tienen) (?:la )?dispo)(?: disponibles?)?(?: hoy| ahora)?$/.test(q)) return "stock";
  if (/^(?:(?:mi )?(?:ultimo|anterior) (?:pedido|encargo|retiro)|(?:mis )?(?:ordenes|encargos|pedidos|retiros) (?:anteriores|pasados|finalizados)|historial de (?:encargos|ordenes|retiros))$/.test(text)) return "historial";
  if (/^(?:(?:el )?estado de )?(?:mi (?:encargo|orden)|mis (?:ordenes|encargos)|lo que (?:pedi|encargue|reserve))(?: (?:activo|activos|pendiente|pendientes))?$/.test(text) ||
      /^(?:ya )?(?:salio|esta (?:list[oa]|confirmad[oa])|despacharon|prepararon) (?:mi (?:orden|encargo|pedido)|lo que (?:pedi|encargue))$/.test(q)) return "pedidos";
}

export const meaningQuestion = "¿Querés ver el stock disponible, tus pedidos activos o el historial de pedidos?";
export function hintQuestion(hint: Meaning) {
  const target = meanings[hint].replace(/^el /, "al ");
  return "¿Te referís " + target + "? Podés decirme «sí» o aclarar si buscás stock, tus pedidos activos o el historial.";
}
export function correctsMeaning(text: string) {
  return /^(?:no |me refiero al? |quise decir |hablo del? )/.test(clean(text));
}
export function clarification(raw: string, hint?: Meaning): Meaning | undefined {
  const text = clean(raw);
  if (hint && /^(?:si|exacto|eso|tal cual|dale)$/.test(text)) return hint;
  const q = text.replace(/^(?:no |si )?(?:(?:me refiero al?|quise decir|queria decir|queria ver|quiero ver|digo|hablo del?|pregunto por) )?/, "");
  if (/^(?:el |la |las )?(?:stock|dispo|disponibilidad|variedades|cepas|catalogo|stock disponible)$/.test(q)) return "stock";
  if (/^(?:mi pedido|mis pedidos|el pedido|pedidos?|pedidos activos|mis pedidos activos|los activos|estado de mi pedido)$/.test(q)) return "pedidos";
  if (/^(?:(?:el |mi )?historial(?: de pedidos)?|(?:mis |los )?pedidos anteriores|los anteriores)$/.test(q)) return "historial";
}

export function interpretation(votes: Expression["votes"], manual?: Meaning, blocked?: boolean): Interpretation {
  if (blocked) return { blocked: true };
  if (manual) return { direct: manual };
  const options = (Object.keys(meanings) as Meaning[]).filter((topic) => votes[topic]);
  if (options.length > 1) return { conflict: true };
  if (!options.length) return {};
  const choice = options[0];
  return votes[choice]! >= 2 ? { direct: choice } : { hint: choice };
}
