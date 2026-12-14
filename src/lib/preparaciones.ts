import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { conflict, notFound, unprocessable } from "./errors";
import { getClub, limitsFromClub } from "./club";
import { evaluateDispensation } from "./limits";
import { preciosDeClub } from "./precios";
import { round2 } from "./pickup-rules";

type Tx = Prisma.TransactionClient;
export type SeleccionProducto = { productoId: string; cantidad: number };

export async function inventarioProductos(tx: Tx = prisma) {
  const [club, lotes, ocupados] = await Promise.all([
    tx.club.findUniqueOrThrow({ where: { id: "singleton" }, select: { precios: true } }),
    tx.loteProducto.findMany({ orderBy: [{ creado: "asc" }, { id: "asc" }] }),
    tx.reservaProducto.groupBy({ by: ["loteId"], _sum: { cantidad: true }, where: {
      OR: [{ entregadoAt: { not: null } }, { pickup: { status: { in: ["SOLICITADA", "CONFIRMADA"] } } }],
    } }),
  ]);
  const usado = new Map(ocupados.map(r => [r.loteId, Number(r._sum.cantidad)]));
  return preciosDeClub(club).productos.flatMap(p => {
    if (!p.activo || !p.id || !p.unidad) return [];
    const lotesProducto = lotes.filter(l => l.productoId === p.id && l.unidad === p.unidad).map(l => ({
      id: l.id, codigo: l.codigo, libre: round2(Number(l.cantidad) - (usado.get(l.id) ?? 0)),
      cantidad: Number(l.cantidad), reservado: round2(usado.get(l.id) ?? 0),
      thcPct: l.thcPct == null ? null : Number(l.thcPct), descripcion: l.descripcion,
      fotoVersion: l.fotoVersion, creado: l.creado.toISOString(),
    }));
    return [{ id: p.id, nombre: p.nombre, unidad: p.unidad, precioArs: p.precioArs,
      libre: round2(lotesProducto.reduce((n,l) => n + l.libre, 0)), lotes: lotesProducto }];
  });
}

export function asignarLotes(productos: Awaited<ReturnType<typeof inventarioProductos>>, seleccion: SeleccionProducto[]) {
  if (new Set(seleccion.map(s => s.productoId)).size !== seleccion.length)
    throw conflict("PRODUCTO_REPETIDO", "Unificá las cantidades de cada producto.");
  return seleccion.flatMap(s => {
    const p = productos.find(p => p.id === s.productoId);
    if (!p) throw conflict("PRODUCTO_INACTIVO", "El producto ya no está disponible.");
    if (!Number.isFinite(s.cantidad) || s.cantidad <= 0 || s.cantidad !== round2(s.cantidad) ||
        (p.unidad === "unidad" && !Number.isInteger(s.cantidad)))
      throw unprocessable("CANTIDAD_INVALIDA", `Revisá la cantidad de ${p.nombre}.`);
    if (s.cantidad > p.libre) throw conflict("STOCK_INSUFICIENTE", `Stock insuficiente de ${p.nombre}.`);
    let pendiente = s.cantidad;
    return p.lotes.flatMap(l => {
      const cantidad = Math.min(l.libre, pendiente);
      if (cantidad <= 0) return [];
      pendiente = round2(pendiente - cantidad);
      return [{ nombre: p.nombre, unidad: p.unidad, cantidad, aporte: p.precioArs, loteId: l.id }];
    });
  });
}

export async function entregarPreparaciones(id: string, actorId: string) {
  const config = limitsFromClub(await getClub());
  return prisma.$transaction(tx => registrarEntrega(tx, id, actorId, config), { isolationLevel: "Serializable" });
}

export async function retiroEnMostrador(input: { memberId: string; intento: string; productoId: string; cantidad: number }, actorId: string) {
  const config = limitsFromClub(await getClub());
  const id = createHash("sha256").update(JSON.stringify(["mostrador", actorId, input.intento, input.memberId, input.productoId, input.cantidad])).digest("hex");
  return prisma.$transaction(async tx => {
    const previo = await tx.pickupRequest.findUnique({ where: { id }, select: { status: true } });
    if (previo?.status === "RETIRADA") return { ok: true };
    const lineas = asignarLotes(await inventarioProductos(tx), [input]);
    await tx.pickupRequest.create({ data: { id, memberId: input.memberId, grams: 0, status: "CONFIRMADA",
      confirmedAt: new Date(), aporteEstimado: lineas.reduce((n, l) => n + round2(l.cantidad * l.aporte), 0),
      notes: "Retiro directo en el dispensario", productos: { create: lineas } } });
    return registrarEntrega(tx, id, actorId, config);
  }, { isolationLevel: "Serializable" });
}

export async function registrarEntrega(tx: Tx, id: string, actorId: string, config: ReturnType<typeof limitsFromClub>, shipmentItemId?: string) {
  const p = await tx.pickupRequest.findUnique({ where: { id }, include: { member: true, shipmentItem: { select: { id: true, shipment: { select: { status: true } } } }, productos: { include: { lote: true } } } });
  if (!p || !p.productos.length) throw notFound("Reserva de preparaciones inexistente.");
  if (p.deliveryMode !== "RETIRO" && (!shipmentItemId || p.shipmentItem?.id !== shipmentItemId || p.shipmentItem.shipment.status !== "DESPACHADO"))
    throw conflict("REQUIERE_TRASLADO", "Registrá la entrega desde su traslado despachado.");
  const pendientes = p.productos.filter(l => !l.entregadoAt);
  if (!pendientes.length) return { ok: true };
  if (p.status !== "CONFIRMADA") throw conflict("RESERVA_NO_CONFIRMADA", "Confirmá la reserva antes de registrar el retiro.");
  if (p.member.verificationStatus !== "VERIFICADO") throw conflict("LEGAJO_PENDIENTE", "Revisá la verificación del socio.");
  for (const l of pendientes) {
    const decision = evaluateDispensation({ member: { ...p.member, monthlyForecastG: null }, config, grams: 0,
      fueraDelCupo: true, usage: { monthGrams: 0, dayGrams: 0 }, thcPct: l.lote.thcPct == null ? null : Number(l.lote.thcPct) });
    if (!decision.ok) throw unprocessable(decision.code, decision.message);
  }
  const at = new Date();
  const ids = pendientes.map(l => l.id);
  const cambio = await tx.reservaProducto.updateMany({ where: { id: { in: ids }, entregadoAt: null }, data: { entregadoAt: at } });
  if (cambio.count !== ids.length) throw conflict("ENTREGA_SIMULTANEA", "Actualizá la reserva para ver la entrega.");
  for (const l of pendientes) {
    const amountArs = round2(Number(l.cantidad) * Number(l.aporte));
    if (amountArs > 0) await tx.accountEntry.create({ data: { memberId: p.memberId, kind: "CARGO", concept: "APORTE_CULTIVO",
      amountArs, createdById: actorId, note: `${l.nombre} · ${l.cantidad} ${l.unidad} · lote ${l.lote.codigo} · retiro ${id}` } });
  }
  if (Number(p.grams) === 0) {
    await tx.pickupRequest.update({ where: { id }, data: { status: "RETIRADA", fulfilledAt: at } });
    if (p.appointmentId) await tx.appointment.update({ where: { id: p.appointmentId }, data: { status: "ATENDIDO", attendedAt: at } });
  }
  await tx.auditLog.create({ data: { actorId, entity: "PickupRequest", entityId: id, action: "ENTREGA_PRODUCTOS", payload: { lineas: ids } } });
  return { ok: true };
}
