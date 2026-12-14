import { etiquetaPreparacion, seleccionPreparacion } from "./producto-etiqueta";
import { prisma } from "./db";
import { dayKeyOf, labelOf } from "./appointments";
import type { ModoEntrega } from "./entrega";
import { expireStale } from "./pickups";
import { importesPaquete, totalDelGrupo } from "./pago-paquetes";
import {
  columnaDelPedido,
  type ColumnaTablero,
  type ParaPreparar,
  type PedidoTablero,
} from "./tablero-pedidos";

const pagos = {
  select: { id: true, status: true, montoArs: true, motivo: true, createdAt: true },
  orderBy: { createdAt: "asc" },
} as const;

const dosDecimales = (n: number) => Math.round(n * 100) / 100;

/**
 * Los pedidos abiertos (y los cerrados de hoy) con lo que el club necesita para trabajar cada uno.
 *
 * Una sola consulta, sin migración: el estado se deriva del pedido, su último comprobante y el ítem de
 * traslado. Lo cancelado y lo vencido no entran: no son trabajo.
 */
export async function tableroPedidos(): Promise<{
  pedidos: PedidoTablero[];
  paraPreparar: ParaPreparar[];
  /** Instante del render: el tablero mide la antigüedad de cada pedido contra esta hora. */
  ahora: string;
}> {
  // Antes de pintar el tablero se caen los pedidos que ya no están en juego: así el club nunca ve como
  // "pendiente" algo que venció, aunque el cron diario todavía no haya corrido.
  await expireStale().catch(() => undefined);

  const hoy = dayKeyOf(new Date());
  const desde = new Date();
  desde.setHours(0, 0, 0, 0);

  const rows = await prisma.pickupRequest.findMany({
    where: {
      OR: [
        { status: { in: ["SOLICITADA", "CONFIRMADA"] } },
        { status: "RETIRADA", updatedAt: { gte: desde } },
      ],
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      status: true,
      deliveryMode: true,
      grams: true,
      createdAt: true,
      updatedAt: true,
      deliveryZona: true,
      deliveryAddress: true,
      deliveryCostoArs: true,
      aporteEstimado: true,
      appointment: { select: { scheduledAt: true } },
      member: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          legajo: true,
          reprocannStatus: true,
          reprocannExpiresAt: true,
        },
      },
      productos: { select: { ...seleccionPreparacion, entregadoAt: true } },
      items: { select: { strainName: true, grams: true, dispensationId: true } },
      numeroPaquete: true,
      pagoComun: { select: { paquetes: { select: importesPaquete }, paymentProofs: pagos } },
      paymentProofs: pagos,
      shipmentItem: { select: { id: true, dispensationId: true, shipment: { select: { status: true } } } },
      dispensationId: true,
    },
  });

  const pedidos: PedidoTablero[] = [];
  const acumulado = new Map<string, ParaPreparar>();
  for (const p of rows) {
    const ultimo = (p.pagoComun?.paymentProofs ?? p.paymentProofs).at(-1) ?? null;
    const pago =
      ultimo == null
        ? "PENDIENTE"
        : (ultimo.status as "EN_REVISION" | "APROBADO" | "RECHAZADO");
    const traslado = (p.shipmentItem?.shipment?.status ?? null) as
      | "PREPARACION"
      | "DESPACHADO"
      | "ENTREGADO"
      | "CANCELADO"
      | null;
    const salio = Boolean(p.dispensationId || p.shipmentItem?.dispensationId);
    const cerradoHoy =
      (p.status === "RETIRADA" || traslado === "ENTREGADO") && dayKeyOf(p.updatedAt) === hoy;

    const columna = columnaDelPedido({ status: p.status, pago, salio, traslado, cerradoHoy });
    if (!columna) continue;

    if (columna === "A_PREPARAR") {
      const lineas = [
        ...p.items.filter(i => !i.dispensationId).map(i => ({ nombre: i.strainName, unidad: "g", cantidad: Number(i.grams) })),
        ...p.productos.filter(i => !i.entregadoAt).map(i => ({
          nombre: i.nombre, unidad: i.unidad === "unidad" ? "un." : "g", cantidad: Number(i.cantidad),
        })),
      ];
      const contado = new Set<string>();
      for (const linea of lineas) {
        const key = JSON.stringify([linea.nombre, linea.unidad]);
        const suma = acumulado.get(key) ?? { ...linea, cantidad: 0, pedidos: 0 };
        suma.cantidad = dosDecimales(suma.cantidad + linea.cantidad);
        if (!contado.has(key)) suma.pedidos += 1;
        contado.add(key);
        acumulado.set(key, suma);
      }
    }

    const cuando = p.appointment
      ? `${dayKeyOf(p.appointment.scheduledAt).split("-").reverse().slice(0, 2).join("/")} · ${labelOf(p.appointment.scheduledAt)}`
      : p.deliveryZona;

    pedidos.push({
      id: p.id,
      columna,
      mode: p.deliveryMode as ModoEntrega,
      grams: Number(p.grams),
      status: p.status,
      createdAt: p.createdAt.toISOString(),
      cuando,
      member: {
        id: p.member.id,
        nombre: `${p.member.lastName}, ${p.member.firstName}`,
        legajo: p.member.legajo,
        reprocann: p.member.reprocannStatus,
        venceReprocann: p.member.reprocannExpiresAt
          ? p.member.reprocannExpiresAt.toISOString().slice(0, 10)
          : null,
      },
      preparaciones: p.productos.map(etiquetaPreparacion),
      items: p.items.map((i) => ({ nombre: i.strainName, gramos: Number(i.grams) })),
      comprobante: ultimo
        ? {
            id: ultimo.id,
            estado: ultimo.status,
            monto: ultimo.montoArs == null ? null : Number(ultimo.montoArs),
            createdAt: ultimo.createdAt.toISOString(),
            motivo: ultimo.motivo,
          }
        : null,
      paquete: p.numeroPaquete ? `Paquete ${p.numeroPaquete} de ${p.pagoComun?.paquetes.length}` : null,
      esperado: totalDelGrupo(p, p.pagoComun?.paquetes ?? []),
      direccion: p.deliveryAddress,
      zona: p.deliveryZona,
    });
  }

  return {
    pedidos,
    paraPreparar: [...acumulado.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es-AR")),
    ahora: new Date().toISOString(),
  };
}

export type { ColumnaTablero };
