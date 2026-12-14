import "server-only";
import type { Batch, Member, Shipment, ShipmentItem } from "@prisma/client";
import { prisma } from "./db";
import { getClub, limitsFromClub } from "./club";
import { registrarEntrega } from "./preparaciones";
import { dispense } from "./dispensary";
import { conflict, notFound, unprocessable } from "./errors";
import { canDispatch, isItemDelivered, resolveShipmentStatus, shipmentCode, totalGrams } from "./shipment-rules";

/**
 * Traslados: la ONG entrega a pacientes que no pasan por la sede.
 *
 * Reglas que no se negocian:
 * - Un ítem no sale sin **DDJJ firmada** por ese paciente (es lo que se muestra a la autoridad en el aeropuerto).
 * - Entregar **no inventa stock**: cada ítem se entrega con `dispense()`, que aplica todos los controles del
 *   dispensario (REPROCANN, topes, lote liberado, recall, stock) y crea el asiento del libro.
 * - Un traslado no se "marca entregado" a mano: se entrega ítem por ítem y el estado lo escribe el sistema.
 */

export type ShipmentItemView = ShipmentItem & {
  member: Member;
  batch: (Batch & { strain?: { name: string } | null }) | null;
  pickupRequest: { productos: { nombre: string; unidad: string; cantidad: unknown; lote: { codigo: string } }[] } | null;
  dispensation?: { id: string; voidedAt: Date | null } | null;
};

export type ShipmentView = Shipment & {
  items: ShipmentItemView[];
  createdBy: { name: string };
};

export type ShipmentSummary = Shipment & {
  items: { id: string; productosEntregadosAt: Date | null; grams: unknown; dispensationId: string | null; dispensation?: { voidedAt: Date | null } | null }[];
};

export { canDispatch, isItemDelivered, resolveShipmentStatus, shipmentCode, totalGrams } from "./shipment-rules";
export type { DispatchCheck } from "./shipment-rules";

export async function createShipment(input: {
  mode: "AEREO" | "TERRESTRE";
  fromAddress: string;
  toAddress: string;
  carrierName: string;
  carrierDoc?: string | null;
  plannedAt?: Date | null;
  noticeRef?: string | null;
  notes?: string | null;
  createdById: string;
}) {
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const today = await prisma.shipment.count({ where: { createdAt: { gte: dayStart } } });
  return prisma.shipment.create({
    data: {
      code: shipmentCode(new Date(), today),
      mode: input.mode,
      fromAddress: input.fromAddress,
      toAddress: input.toAddress,
      carrierName: input.carrierName,
      carrierDoc: input.carrierDoc ?? null,
      plannedAt: input.plannedAt ?? null,
      noticeRef: input.noticeRef ?? null,
      notes: input.notes ?? null,
      createdById: input.createdById,
    },
  });
}

export async function addShipmentItem(input: {
  shipmentId: string;
  memberId: string;
  batchId?: string;
  grams: number;
  note?: string | null;
  /** Pedido de envío del portal que este ítem cierra al entregarse. */
  pickupRequestId?: string | null;
}) {
  return prisma.$transaction(async tx => {
    const shipment = await tx.shipment.findUnique({ where: { id: input.shipmentId }, include: { items: true } });
    if (!shipment) throw notFound("Traslado inexistente");
    if (shipment.status !== "PREPARACION") throw conflict("SHIPMENT_LOCKED", "El traslado ya salió: no se cambian los pacientes.");

    const member = await tx.member.findUnique({ where: { id: input.memberId } });
    if (!member) throw notFound("Socio inexistente");
    if (input.grams > 0) {
      if (!input.batchId || !await tx.batch.findUnique({ where: { id: input.batchId } }))
        throw notFound("Elegí el lote de flores del traslado.");
    } else if (!input.pickupRequestId || input.batchId) {
      throw unprocessable("SIN_CONTENIDO", "Un envío sin flores requiere un pedido de preparaciones.");
    }
    // Si el ítem viene de un pedido de envío del portal, se verifica que sea del mismo socio,
    // que siga abierto y que los gramos coincidan: el envío cierra esa reserva, no otra.
    let pickupRequestId: string | null = null;
    let pagoComunId: string | null = null;
    if (input.pickupRequestId) {
      const pedido = await tx.pickupRequest.findUnique({ where: { id: input.pickupRequestId }, include: { productos: { select: { id: true } } } });
      if (!pedido) throw notFound("Pedido de envío inexistente");
      if (pedido.deliveryMode === "RETIRO" || (input.grams === 0 && !pedido.productos.length))
        throw conflict("NO_ES_ENVIO", "Elegí un pedido de envío con contenido.");
      if (pedido.productos.length && pedido.status !== "CONFIRMADA")
        throw conflict("RESERVA_NO_CONFIRMADA", "Confirmá el pedido antes de cargarlo en el traslado.");
      if (pedido.memberId !== input.memberId) throw conflict("PICKUP_OTRO_SOCIO", "Ese pedido es de otro socio.");
      if (!["SOLICITADA", "CONFIRMADA"].includes(pedido.status))
        throw conflict("PICKUP_CERRADO", "Ese pedido ya está cerrado.");
      if (Number(pedido.grams) !== Number(input.grams))
        throw conflict(
          "PICKUP_GRAMOS",
          `El pedido es de ${Number(pedido.grams)} g y el ítem de ${input.grams} g: tienen que coincidir.`,
        );
      pagoComunId = pedido.pagoComunId;
      if (pagoComunId && shipment.items.some((item) => item.pagoComunId === pagoComunId))
        throw conflict("PAQUETE_SEPARADO", "Ya hay un paquete de este pago en el traslado. Elegí otro traslado para despacharlo por separado.");
      pickupRequestId = pedido.id;
    }

    if (input.batchId && shipment.items.some((i) => i.memberId === input.memberId && i.batchId === input.batchId)) {
      throw conflict("ITEM_EXISTS", "Ese paciente ya tiene ese lote en este traslado.");
    }

    return tx.shipmentItem.create({
      data: {
        shipmentId: input.shipmentId,
        memberId: input.memberId,
        batchId: input.batchId,
        grams: input.grams,
        note: input.note ?? null,
        pickupRequestId,
        pagoComunId,
      },
    });
  }, { isolationLevel: "Serializable" });
}

export async function setDdjj(input: { itemId: string; signed: boolean; note?: string | null }) {
  const item = await prisma.shipmentItem.findUnique({ where: { id: input.itemId }, include: { shipment: true } });
  if (!item) throw notFound("Ítem inexistente");
  if (item.shipment.status !== "PREPARACION") throw conflict("SHIPMENT_LOCKED", "El traslado ya salió.");
  return prisma.shipmentItem.update({
    where: { id: input.itemId },
    data: { ddjjSignedAt: input.signed ? new Date() : null, ddjjNote: input.note ?? null },
  });
}

export async function dispatchShipment(input: { id: string; actorId: string; ip?: string | null }) {
  const shipment = await prisma.shipment.findUnique({ where: { id: input.id }, include: { items: true } });
  if (!shipment) throw notFound("Traslado inexistente");
  if (shipment.status !== "PREPARACION") throw conflict("SHIPMENT_LOCKED", "El traslado ya fue despachado.");
  const check = canDispatch(shipment.items.map((i) => ({ grams: Number(i.grams), conProductos: !i.batchId && Boolean(i.pickupRequestId), ddjjSignedAt: i.ddjjSignedAt })));
  if (!check.ok) throw unprocessable("SHIPMENT_INCOMPLETE", check.reason);

  return prisma.$transaction(async (tx) => {
    const updated = await tx.shipment.update({
      where: { id: input.id },
      data: { status: "DESPACHADO", departedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        actorId: input.actorId,
        action: "SHIPMENT_DISPATCH",
        entity: "Shipment",
        entityId: input.id,
        ip: input.ip ?? null,
        payload: { code: shipment.code, items: shipment.items.length, grams: totalGrams(shipment.items) },
      },
    });
    return updated;
  });
}

export type DeliveryResult = {
  itemId: string;
  ok: boolean;
  dispensationId?: string;
  error?: string;
  message?: string;
};

/**
 * Entrega el traslado ítem por ítem con el dispensario real. No es atómico a propósito: si un paciente
 * no puede recibir (REPROCANN vencido, tope, lote retirado), los demás igual se registran y el que falló
 * queda informado. Un traslado que no se puede entregar completo **no se puede** dejar a medias sin decirlo.
 */
export async function deliverShipment(input: { id: string; actorId: string; ip?: string | null }): Promise<{
  delivery: DeliveryResult[];
  status: Shipment["status"];
}> {
  const shipment = await prisma.shipment.findUnique({
    where: { id: input.id },
    include: { items: { include: { dispensation: { select: { voidedAt: true } } } } },
  });
  if (!shipment) throw notFound("Traslado inexistente");
  if (shipment.status === "CANCELADO") throw conflict("SHIPMENT_CANCELLED", "El traslado está cancelado.");
  if (shipment.status === "PREPARACION") throw conflict("SHIPMENT_NOT_DISPATCHED", "Primero hay que despachar el traslado.");

  const delivery: DeliveryResult[] = [];
  for (const item of shipment.items) {
    if (isItemDelivered({ dispensationId: item.dispensationId, productosEntregadosAt: item.productosEntregadosAt, dispensationVoidedAt: item.dispensation?.voidedAt ?? null })) {
      delivery.push({ itemId: item.id, ok: true, dispensationId: item.dispensationId ?? undefined });
      continue;
    }
    try {
      if (!item.batchId) {
        const pickupId = item.pickupRequestId;
        if (!pickupId) throw conflict("SIN_PEDIDO", "Falta el pedido de preparaciones.");
        const config = limitsFromClub(await getClub());
        await prisma.$transaction(async tx => {
          await registrarEntrega(tx, pickupId, input.actorId, config, item.id);
          await tx.shipmentItem.update({ where: { id: item.id }, data: { productosEntregadosAt: new Date() } });
        }, { isolationLevel: "Serializable" });
        delivery.push({ itemId: item.id, ok: true });
        continue;
      }
      // Si la entrega anterior se anuló, este es otro intento: se libera el vínculo y cambia la clave.
      const attempt = item.dispensationId ? item.attempt + 1 : item.attempt;
      if (item.dispensationId) {
        await prisma.shipmentItem.update({ where: { id: item.id }, data: { dispensationId: null, attempt } });
      }
      const result = await dispense({
        memberId: item.memberId,
        batchId: item.batchId,
        grams: Number(item.grams),
        signatureType: "REGISTRO_OPERADOR",
        notes: `Traslado ${shipment.code} a ${shipment.toAddress}`,
        operatorId: input.actorId,
        ip: input.ip ?? null,
        // Dos paquetes hermanos pueden tener el mismo peso y lote. Cada ítem tiene su propia clave.
        confirmDuplicate: Boolean(item.pagoComunId),
        idempotencyKey: `ship-${item.id}-${attempt}`,
        // Entregar el envío cierra el pedido del portal, igual que en el mostrador:
        // un pedido no pasa a RETIRADA si no nació de una entrega real.
        pickupId: item.pickupRequestId ?? undefined,
        shipmentItemId: item.id,
      });
      await prisma.shipmentItem.update({ where: { id: item.id }, data: { dispensationId: result.dispensation.id, attempt } });
      delivery.push({ itemId: item.id, ok: true, dispensationId: result.dispensation.id });
    } catch (error) {
      const e = error as { code?: string; message?: string; status?: number };
      delivery.push({ itemId: item.id, ok: false, error: e.code ?? "ERROR", message: e.message });
    }
  }

  const fresh = await prisma.shipment.findUnique({
    where: { id: input.id },
    include: { items: { include: { dispensation: { select: { voidedAt: true } } } } },
  });
  const allDelivered = Boolean(
    fresh &&
      fresh.items.length > 0 &&
      fresh.items.every((i) => isItemDelivered({ dispensationId: i.dispensationId, productosEntregadosAt: i.productosEntregadosAt, dispensationVoidedAt: i.dispensation?.voidedAt ?? null })),
  );
  const status: Shipment["status"] = allDelivered ? "ENTREGADO" : "DESPACHADO";
  const updated = await prisma.shipment.update({
    where: { id: input.id, status: { in: ["DESPACHADO", "ENTREGADO"] } },
    data: { status, deliveredAt: allDelivered ? new Date() : null },
  });
  await prisma.auditLog.create({
    data: {
      actorId: input.actorId,
      action: "SHIPMENT_DELIVER",
      entity: "Shipment",
      entityId: input.id,
      ip: input.ip ?? null,
      payload: { code: shipment.code, delivered: delivery.filter((d) => d.ok).length, failed: delivery.filter((d) => !d.ok).length },
    },
  });
  return { delivery, status: updated.status };
}

export async function cancelShipment(input: { id: string; actorId: string; reason: string; ip?: string | null }) {
  const { updated, liberados } = await prisma.$transaction(async (tx) => {
    const shipment = await tx.shipment.findUnique({ where: { id: input.id }, include: { items: true } });
    if (!shipment) throw notFound("Traslado inexistente");
    if (shipment.items.some(i => i.dispensationId || i.productosEntregadosAt))
      throw conflict("SHIPMENT_HAS_DELIVERIES", "El traslado ya tiene entregas registradas.");
    const libres = await tx.shipmentItem.updateMany({
      where: { shipmentId: shipment.id, pickupRequestId: { not: null } },
      data: { pickupRequestId: null, pagoComunId: null },
    });
    const row = await tx.shipment.update({
      where: { id: input.id },
      data: { status: "CANCELADO", notes: [shipment.notes, `Cancelado: ${input.reason}`].filter(Boolean).join("\n") },
    });
    await tx.auditLog.create({
      data: {
        actorId: input.actorId,
        action: "SHIPMENT_CANCEL",
        entity: "Shipment",
        entityId: input.id,
        ip: input.ip ?? null,
        payload: { reason: input.reason, pedidosLiberados: libres.count },
      },
    });
    return { updated: row, liberados: libres.count };
  }, { isolationLevel: "Serializable" });
  return { ...updated, pedidosLiberados: liberados };
}

export async function listShipments(): Promise<ShipmentSummary[]> {
  const rows = await prisma.shipment.findMany({
    include: { items: { select: { id: true, grams: true, productosEntregadosAt: true, dispensationId: true, dispensation: { select: { voidedAt: true } } } } },
    orderBy: [{ plannedAt: "desc" }, { createdAt: "desc" }],
    take: 80,
  });
  // El estado que se devuelve es el real: si una entrega se anuló, el traslado no está entregado.
  return rows.map((s) => ({
    ...s,
    status: resolveShipmentStatus(
      s.status,
      s.items.map((i) => ({ dispensationId: i.dispensationId, productosEntregadosAt: i.productosEntregadosAt, dispensationVoidedAt: i.dispensation?.voidedAt ?? null })),
    ) as Shipment["status"],
  }));
}

export async function shipmentDetail(id: string): Promise<ShipmentView | null> {
  return prisma.shipment.findUnique({
    where: { id },
    include: {
      items: {
        include: { pickupRequest: { select: { productos: { select: { nombre: true, unidad: true, cantidad: true, lote: { select: { codigo: true } } } } } }, member: true, batch: { include: { strain: true } }, dispensation: { select: { id: true, voidedAt: true } } },
        orderBy: { createdAt: "asc" },
      },
      createdBy: { select: { name: true } },
    },
  });
}
