import "server-only";
import type { Prisma } from "@prisma/client";
import { dayKeyOf, labelOf, labelToMinutes } from "./appointments";
import { AppError, conflict } from "./errors";
import { createPickup } from "./pickups";
import { round2 } from "./pickup-rules";

type Tx = Prisma.TransactionClient;

/** Sólo un impedimento de negocio permite conservar la prueba sin crear la reserva. */
export class SinReserva extends Error {}

function explicarImpedimento(codigo: string) {
  switch (codigo) {
    case "NO_STOCK":
    case "ITEMS_INACTIVA":
    case "ITEMS_INEXISTENTES":
      return "Ya no quedan suficientes gramos de las variedades que elegiste.";
    case "STOCK_INSUFICIENTE":
    case "PRODUCTO_INACTIVO":
      return "Ya no hay stock suficiente de las preparaciones que elegiste.";
    case "SLOT_FULL":
    case "PAST":
    case "NO_SLOT":
    case "DAY_CLOSED":
    case "SLOT_REQUIRED":
    case "DUPLICATE_DAY":
    case "PEDIDO_DUPLICADO":
      return "El turno original ya no está disponible.";
    case "MONTHLY_LIMIT":
    case "ORDER_LIMIT":
      return "El pedido supera tu cupo disponible.";
    default:
      return "El club necesita revisar las condiciones del pedido.";
  }
}

// Al vencer se libera appointmentId. Para reservas anteriores al cambio se conserva
// el horario elegido en el evento de creación.
async function horarioOriginal(tx: Tx, id: string) {
  const eventos = await tx.auditLog.findMany({
    where: { entity: "PickupRequest", entityId: id, action: { in: ["PICKUP_EXPIRE", "PICKUP_CREATE"] } },
    orderBy: { createdAt: "desc" }, select: { payload: true },
  });
  for (const { payload } of eventos) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) continue;
    if (typeof payload.horario === "string") {
      const at = new Date(payload.horario);
      return { dayKey: dayKeyOf(at), startMin: labelToMinutes(labelOf(at))! };
    }
    if (typeof payload.dayKey === "string" && typeof payload.startMin === "number")
      return { dayKey: payload.dayKey, startMin: payload.startMin };
  }
  return {};
}

/** El cliente sólo manda el id. La selección, la entrega y los importes salen del pedido del socio. */
export async function repetirPedido(tx: Tx, titularId: string, memberId: string) {
  const filas = await tx.pickupRequest.findMany({
    where: { OR: [{ id: titularId }, { pagoComunId: titularId }] },
    orderBy: { numeroPaquete: "asc" },
    include: {
      items: { orderBy: { id: "asc" } },
      productos: { include: { lote: { select: { productoId: true } } } },
      shipmentItem: { select: { id: true } },
    },
  });
  const principal = filas.find((p) => p.id === titularId);
  if (!principal || filas.some((p) => p.memberId !== memberId || p.status !== "VENCIDA" || p.shipmentItem ||
      p.dispensationId || p.fulfilledAt || p.items.some((i) => i.dispensationId) || p.productos.some((l) => l.entregadoAt)))
    throw conflict("PEDIDO_CERRADO", "No se puede repetir este pedido. Si ya transferiste, comunicate con el club.");

  const variedades = new Map<string, number>();
  const productos = new Map<string, number>();
  for (const p of filas) {
    for (const i of p.items)
      variedades.set(i.strainId, round2((variedades.get(i.strainId) ?? 0) + Number(i.grams)));
    for (const l of p.productos)
      productos.set(l.lote.productoId, round2((productos.get(l.lote.productoId) ?? 0) + Number(l.cantidad)));
  }
  const horario = principal.deliveryMode === "RETIRO" ? await horarioOriginal(tx, titularId) : {};
  try {
    const { pickup, paquetes } = await createPickup({
      memberId,
      grams: round2(filas.reduce((n, p) => n + Number(p.grams), 0)),
      items: Array.from(variedades, ([strainId, grams]) => ({ strainId, grams })),
      productos: Array.from(productos, ([productoId, cantidad]) => ({ productoId, cantidad })),
      mode: principal.deliveryMode,
      zona: principal.deliveryZona ?? undefined,
      direccion: principal.deliveryAddress ?? undefined,
      notes: principal.notes ?? undefined,
      ...horario,
    }, { tx, reemplazaId: titularId });

    // Un cambio de tarifa o de cantidad de envíos requiere conciliación. Se revierte
    // la reserva completa antes de enviar el comprobante del monto original al club.
    if (paquetes.length !== filas.length || paquetes.some((p, i) =>
      String(p.aporteEstimado) !== String(filas[i].aporteEstimado) ||
      String(p.deliveryCostoArs) !== String(filas[i].deliveryCostoArs) || !p.grams.equals(filas[i].grams)))
      throw new SinReserva("Cambiaron los importes o los paquetes del pedido original.");
    return pickup.id;
  } catch (error) {
    if (error instanceof AppError && [400, 409, 422].includes(error.status))
      throw new SinReserva(explicarImpedimento(error.code));
    throw error;
  }
}
