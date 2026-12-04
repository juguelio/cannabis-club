export const seleccionPreparacion = { nombre: true, unidad: true, cantidad: true } as const;

export function etiquetaPreparacion(p: { nombre: string; cantidad: unknown; unidad: string }) {
  return `${p.nombre} · ${Number(p.cantidad).toLocaleString("es-AR")} ${p.unidad === "unidad" ? "un." : "g"}`;
}
