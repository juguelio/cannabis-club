/**
 * El aviso de comprobantes sin revisar, calculado sobre lo que el tablero ya cargó.
 *
 * Un pedido en `A_REVISAR` retiene sus gramos hasta que una persona mire el comprobante. Si nadie
 * lo ve, el club cree que tiene stock libre que en realidad está comprometido. Esto lo cuenta en un
 * solo lugar y sin consultar la base: el tablero ya trae cada pedido con su último comprobante.
 *
 * Puro a propósito: sin Prisma ni `server-only`, para poder testearlo con vitest.
 */

export type PedidoParaRevision = {
  id: string;
  grams: number;
  columna: string;
  comprobante: { id: string; estado: string } | null;
};

export type ResumenRevision = {
  /** Comprobantes distintos esperando revisión (un pago común comparte uno entre paquetes). */
  comprobantes: number;
  /** Gramos retenidos por esos pedidos, sumados una vez por pedido. */
  gramos: number;
  /** Pedido del primero de la lista, para abrirlo de un clic. */
  primeroId: string | null;
};

export function resumenRevision(pedidos: PedidoParaRevision[]): ResumenRevision {
  const ids = new Set<string>();
  let gramos = 0;
  let primeroId: string | null = null;

  for (const p of pedidos) {
    if (p.columna !== "A_REVISAR") continue;
    if (p.comprobante?.estado !== "EN_REVISION") continue;
    ids.add(p.comprobante.id);
    gramos += p.grams;
    if (primeroId === null) primeroId = p.id;
  }

  return {
    comprobantes: ids.size,
    gramos: Math.round(gramos * 100) / 100,
    primeroId,
  };
}
