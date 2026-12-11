/**
 * Reglas de la ficha de un lote de «Pens y extracciones».
 *
 * Lo que el club carga a mano se puede corregir (el código, el THC, la descripción), pero la **cantidad no**:
 * los gramos o unidades que entran al stock son un asiento, y reescribirlos rompe el libro. Si se cargó mal,
 * se corrige con un ajuste, igual que en el resto del club.
 */

export const DESCRIPCION_MAX = 400;
export const CODIGO_MAX = 80;

export type CambioLote = {
  codigo?: string;
  thcPct?: number | null;
  descripcion?: string | null;
};

/** Qué está mal en lo que se quiere guardar, o `null` si está todo bien. */
export function validarCambioLote(cambio: CambioLote): string | null {
  const pidio = cambio.codigo !== undefined || cambio.thcPct !== undefined || cambio.descripcion !== undefined;
  if (!pidio) return "No hay nada para cambiar.";

  if (cambio.codigo !== undefined) {
    const codigo = cambio.codigo.trim();
    if (!codigo) return "El código del lote no puede quedar vacío.";
    if (codigo.length > CODIGO_MAX) return `El código no puede superar los ${CODIGO_MAX} caracteres.`;
  }

  if (cambio.thcPct !== undefined && cambio.thcPct !== null) {
    if (!Number.isFinite(cambio.thcPct) || cambio.thcPct < 0 || cambio.thcPct > 100)
      return "El THC tiene que ser un número entre 0 y 100.";
  }

  if (cambio.descripcion !== undefined && cambio.descripcion !== null) {
    if (cambio.descripcion.trim().length > DESCRIPCION_MAX)
      return `La descripción no puede superar los ${DESCRIPCION_MAX} caracteres.`;
  }

  return null;
}

/** La descripción se guarda sin espacios de sobra, y vacía es «sin descripción», no un texto en blanco. */
export function normalizarDescripcion(descripcion: string | null | undefined) {
  if (descripcion === undefined) return undefined;
  const limpia = (descripcion ?? "").trim();
  return limpia === "" ? null : limpia;
}

/** Cómo se ve la cantidad de un lote según su unidad. */
export function cantidadTexto(cantidad: number, unidad: string) {
  const n = Math.round(cantidad * 100) / 100;
  return `${n.toLocaleString("es-AR")} ${unidad === "unidad" ? (n === 1 ? "un." : "un.") : "g"}`;
}
