import { etiquetaPreparacion } from "./producto-etiqueta";
import { prisma } from "./db";
import { estadoDePago, type EstadoPago } from "./comprobante-rules";
import { dayKeyOf, labelOf } from "./appointments";
import { permiteRepetir, plazoComprobante } from "./pedido-vencimiento";
import type { ModoEntrega } from "./entrega";

/**
 * Un pedido con lo justo para mostrarlo en su propia página.
 *
 * El paso del pago y la pantalla de cierre se pueden recargar, compartir y volver a abrir: los datos
 * salen de la base, no del carrito del navegador. Si el socio cierra la pestaña y entra después, el
 * pedido sigue ahí con lo que efectivamente se reservó.
 */
export type PedidoSocio = {
  ahoraServidor: number;
  id: string;
  status: string;
  mode: ModoEntrega;
  grams: number;
  pesosPaquetes: number[];
  aporte: number | null;
  envio: number;
  total: number;
  /** «12/11 · 10:00» para retiro, «CABA · 48 h» para envío. */
  cuando: string | null;
  direccion: string | null;
  items: { nombre: string; gramos: number; monto: number | null }[];
  preparaciones: { id: string; etiqueta: string; monto: number }[];
  pago: EstadoPago;
  pagoMotivo: string | null;
  enTraslado: boolean;
  vence: number | null;
  puedeRepetir: boolean;
  repetido: boolean;
  motivoSinReserva: string | null;
  createdAt: string;
};

export async function pedidoDelSocio(id: string, memberId: string): Promise<PedidoSocio | null> {
  const origen = await prisma.pickupRequest.findFirst({ where: { id, memberId }, select: { pagoComunId: true } });
  if (!origen) return null;
  const p = await prisma.pickupRequest.findFirst({
    where: { id: origen.pagoComunId ?? id, memberId },
    select: {
      id: true,
      status: true,
      deliveryMode: true,
      grams: true,
      aportePorGramo: true,
      aporteEstimado: true,
      deliveryZona: true,
      deliveryDemora: true,
      deliveryCostoArs: true,
      deliveryAddress: true,
      paquetes: { orderBy: { numeroPaquete: "asc" }, select: {
        shipmentItem: { select: { id: true } }, grams: true, aporteEstimado: true, deliveryCostoArs: true, items: { select: { strainName: true, grams: true } },
      } },
      createdAt: true,
      reemplazaId: true,
      reemplazo: { select: { id: true } },
      shipmentItem: { select: { id: true } },
      appointment: { select: { scheduledAt: true } },
      items: { select: { strainName: true, grams: true } },
      productos: true,
      paymentProofs: { select: { status: true, createdAt: true, reviewedAt: true, motivo: true, motivoSinReserva: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!p) return null;

  const porGramo = p.aportePorGramo == null ? null : Number(p.aportePorGramo);
  const filas = p.paquetes.length ? p.paquetes : [p];
  const aporte = p.aporteEstimado == null ? null : filas.reduce((n, fila) => n + Number(fila.aporteEstimado), 0);
  const envio = filas.reduce((n, fila) => n + Number(fila.deliveryCostoArs), 0);
  const variedades = new Map<string, number>();
  for (const fila of filas) {
    for (const item of fila.items) variedades.set(item.strainName, (variedades.get(item.strainName) ?? 0) + Number(item.grams));
  }
  const ultimo = p.paymentProofs[p.paymentProofs.length - 1];
  const pago = estadoDePago(p.paymentProofs);
  const enTraslado = filas.some((fila) => !!fila.shipmentItem);
  const appt = p.appointment?.scheduledAt ?? null;

  return {
    ahoraServidor: Date.now(),
    id: p.id,
    status: p.status,
    mode: p.deliveryMode as ModoEntrega,
    grams: filas.reduce((n, fila) => n + Number(fila.grams), 0),
    pesosPaquetes: filas.map((fila) => Number(fila.grams)),
    aporte,
    envio,
    total: Math.round(((aporte ?? 0) + envio) * 100) / 100,
    cuando: appt
      ? `${dayKeyOf(appt).split("-").reverse().slice(0, 2).join("/")} · ${labelOf(appt)}`
      : p.deliveryZona
        ? `${p.deliveryZona}${p.deliveryDemora ? ` · ${p.deliveryDemora}` : ""}`
        : null,
    direccion: p.deliveryAddress,
    items: Array.from(variedades, ([nombre, gramos]) => ({
      nombre, gramos,
      monto: porGramo == null ? null : Math.round(porGramo * gramos * 100) / 100,
    })),
    preparaciones: p.productos.map(l => ({ id: l.id, etiqueta: etiquetaPreparacion(l), monto: Math.round(Number(l.cantidad) * Number(l.aporte) * 100) / 100 })),
    pago,
    pagoMotivo: ultimo?.motivo ?? null,
    enTraslado,
    vence: plazoComprobante(p.createdAt, ultimo, enTraslado),
    puedeRepetir: !enTraslado && permiteRepetir(p.status, pago, !!p.reemplazo),
    repetido: !!p.reemplazaId,
    motivoSinReserva: ultimo?.motivoSinReserva ?? null,
    createdAt: p.createdAt.toISOString(),
  };
}
