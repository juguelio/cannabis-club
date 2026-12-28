import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { audit } from "./audit";
import { badRequest, conflict, notFound } from "./errors";
import { encryptDoc, decryptDoc, MAX_DOC_BYTES, sha256 } from "./docs-crypto";
import {
  analizarMonto,
  estadoDePago,
  puedeSubirComprobante,
  recuperaAlAprobar,
  type EstadoPago,
} from "./comprobante-rules";
import { confirmarEnTransaccion, expireStale, vencerReservasDelPago } from "./pickups";
import { MENSAJE_VENCIDO } from "./pedido-vencimiento";
import { repetirPedido, SinReserva } from "./repetir-pedido";
import { importesPaquete, totalDelGrupo } from "./pago-paquetes";
import { MENSAJE_ARCHIVO_GRANDE } from "@/lib/limites-subida";

/**
 * Comprobante del aporte: el socio transfiere y sube la foto; el club lo mira y decide.
 *
 * Nada acá cobra: no hay pasarela, no hay conciliación automática. El archivo cifrado es la prueba, la
 * aprobación es un acto del club y las dos cosas quedan auditadas.
 */

const PROOF_SELECT = {
  id: true,
  pickupId: true,
  montoArs: true,
  referencia: true,
  mime: true,
  size: true,
  sha256: true,
  status: true,
  motivo: true,
  motivoSinReserva: true,
  reviewedAt: true,
  createdAt: true,
} as const;

export async function subirComprobante(input: {
  pickupId: string;
  memberId: string;
  actorId: string;
  monto: number | null;
  referencia?: string | null;
  mime: string;
  bytes: Buffer;
  repetir?: boolean;
  ip?: string | null;
}) {
  if (!input.bytes.length) throw badRequest("ARCHIVO_VACIO", "El archivo llegó vacío.");
  if (input.bytes.length > MAX_DOC_BYTES) throw badRequest("ARCHIVO_GRANDE", MENSAJE_ARCHIVO_GRANDE);
  if (input.monto != null && (!Number.isFinite(input.monto) || input.monto <= 0))
    throw badRequest("MONTO_INVALIDO", "Poné el monto que transferiste, en pesos.");

  const origen = await prisma.pickupRequest.findFirst({
    where: { id: input.pickupId, memberId: input.memberId }, select: { pagoComunId: true, status: true },
  });
  if (!origen) throw notFound("Pedido inexistente");
  const { data, iv, tag } = encryptDoc(input.bytes);
  const huella = sha256(input.bytes);

  const titularId = origen.pagoComunId ?? input.pickupId;
  if (input.repetir && origen.status === "VENCIDA") await expireStale();

  const guardar = (motivoSinReserva: string | null) => prisma.$transaction(async (tx) => {
    const { motivo } = await vencerReservasDelPago(tx, titularId, input.memberId);
    const pedido = await tx.pickupRequest.findFirstOrThrow({
      where: { id: titularId, memberId: input.memberId },
      select: {
        ...importesPaquete, deliveryMode: true, status: true,
        reemplazo: { select: { id: true } },
        paquetes: { select: importesPaquete },
        paymentProofs: { select: { status: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
      },
    });
    const estadoPago = estadoDePago(pedido.paymentProofs);
    if (pedido.reemplazo)
      throw conflict("PEDIDO_YA_REPETIDO", "Ya recibimos un comprobante para este pedido. Revisá Mis pedidos.");

    const permiso = puedeSubirComprobante({ pickupStatus: pedido.status, estadoPago, repetir: input.repetir });
    if (!permiso.ok) {
      if (motivo) return null; // confirmar el vencimiento antes de informar el conflicto
      throw conflict(permiso.codigo, permiso.mensaje);
    }
    const tardio = !!permiso.tardio;
    let pickupId = titularId;
    if (tardio && !motivoSinReserva) {
      // Las pestañas de una versión anterior pueden enviar el archivo sin pedir otra reserva.
      if (input.repetir) pickupId = await repetirPedido(tx, titularId, input.memberId);
      else motivoSinReserva = "El comprobante llegó después de que venció la reserva.";
    }

    const proof = await tx.paymentProof.create({
      data: {
        pickupId, motivoSinReserva,
        montoArs: input.monto,
        referencia: input.referencia?.slice(0, 80) ?? null,
        mime: input.mime, size: input.bytes.length, sha256: huella,
        iv, tag, data, uploadedById: input.actorId,
      },
      select: PROOF_SELECT,
    });
    const esperado = totalDelGrupo(pedido, pedido.paquetes);
    await tx.auditLog.create({ data: {
      actorId: input.actorId, action: "PAYMENT_PROOF_UPLOAD", entity: "PaymentProof",
      entityId: proof.id, ip: input.ip ?? null,
      payload: {
        pickupId, monto: input.monto, size: proof.size, mime: proof.mime, sha256: huella,
        esperado: esperado.esperado, aporte: esperado.aporte, envio: esperado.envio,
        tardio, ...(tardio ? { pedidoVencido: titularId, motivoSinReserva } : {}),
      },
    } });
    const analisis = analizarMonto({ monto: input.monto, esperado: esperado.esperado });
    return { comprobante: proof, ...analisis, esperadoDelPedido: esperado, tardio };
  }, { isolationLevel: "Serializable", timeout: 15000 });

  // Una reserva fallida puede haber creado turno o paquetes. Primero se revierte
  // todo y luego se vuelve a bloquear y comprobar el pedido para guardar sólo la prueba.
  let motivoSinReserva: string | null = null;
  for (let intento = 0; ; intento++) {
    try {
      const resultado = await guardar(motivoSinReserva);
      if (!resultado) throw conflict("PEDIDO_VENCIDO", MENSAJE_VENCIDO);
      return resultado;
    } catch (error) {
      if (error instanceof SinReserva && !motivoSinReserva) {
        motivoSinReserva = error.message;
        continue;
      }
      // SELECT FOR UPDATE informa el conflicto de serialización como SQLSTATE 40001.
      if (error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === "P2034" || error.code === "P2002" || (error.code === "P2010" && error.meta?.code === "40001"))) {
        if (intento < 3) continue;
        throw conflict("ESTADO_CAMBIO", "El estado del pedido cambió. Revisá Mis pedidos antes de volver a intentarlo.");
      }
      throw error;
    }
  }
}

export async function decidirComprobante(input: {
  id: string;
  actorId: string;
  decision: "APROBAR" | "RECHAZAR";
  motivo?: string | null;
  ip?: string | null;
}) {
  // Repetir el pedido puede fallar por stock, cupo o turno: ahí se reintenta la transacción entera
  // con el motivo, para que no quede en el camino la reserva que alcanzó a crear `repetirPedido`.
  let sinReserva: string | null = null;
  for (let intento = 0; ; intento++) {
    try {
      return await decidirEnTransaccion(input, sinReserva);
    } catch (error) {
      if (error instanceof SinReserva && !sinReserva) {
        sinReserva = error.message;
        continue;
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === "P2034" || error.code === "P2002" || (error.code === "P2010" && error.meta?.code === "40001"))) {
        if (intento < 3) continue;
        throw conflict("ESTADO_CAMBIO", "El estado del pedido cambió. Revisá Mis pedidos antes de volver a intentarlo.");
      }
      throw error;
    }
  }
}

async function decidirEnTransaccion(input: {
  id: string;
  actorId: string;
  decision: "APROBAR" | "RECHAZAR";
  motivo?: string | null;
  ip?: string | null;
}, sinReserva: string | null) {
  return prisma.$transaction(async (tx) => {
    const proof = await tx.paymentProof.findUnique({
      where: { id: input.id },
      select: {
        id: true,
        status: true,
        pickupId: true,
        montoArs: true,
        motivoSinReserva: true,
        pickup: { select: { id: true, status: true, pagoComunId: true, memberId: true } },
      },
    });
    if (!proof) throw notFound("Comprobante inexistente");
    if (proof.status !== "EN_REVISION")
      throw conflict("COMPROBANTE_YA_RESUELTO", "Ese comprobante ya fue aprobado o rechazado.");

    const motivo = input.motivo?.trim() || null;
    // Rechazar sin decir por qué deja al socio subiendo la misma foto otra vez.
    if (input.decision === "RECHAZAR" && (!motivo || motivo.length < 5))
      throw badRequest("MOTIVO_REQUERIDO", "Contá por qué se rechaza: el socio lo va a leer.");

    // Un comprobante en revisión sobre un pedido ya vencido no lo confirma nadie: el pedido está
    // fuera de estado y el socio no tiene botón para recuperarlo. Aprobar hace lo mismo que el
    // comprobante tardío (pedido nuevo con `reemplazaId`) y, si no se puede reservar, deja el
    // motivo en Aportes en vez de aprobar en el aire.
    let destinoId = proof.pickupId;
    let motivoSinReserva = proof.motivoSinReserva;
    let recuperado = false;
    if (input.decision === "APROBAR" && recuperaAlAprobar({ pickupStatus: proof.pickup.status, motivoSinReserva })) {
      if (sinReserva) motivoSinReserva = sinReserva;
      else {
        destinoId = await repetirPedido(tx, proof.pickup.pagoComunId ?? proof.pickupId, proof.pickup.memberId);
        recuperado = true;
      }
    }

    const actualizado = await tx.paymentProof.update({
      where: { id: proof.id, status: "EN_REVISION" },
      data: {
        status: input.decision === "APROBAR" ? "APROBADO" : "RECHAZADO",
        pickupId: destinoId,
        motivoSinReserva,
        reviewedById: input.actorId,
        reviewedAt: new Date(),
        motivo: input.decision === "RECHAZAR" ? motivo : null,
      },
      select: PROOF_SELECT,
    });

    await tx.auditLog.create({ data: {
      actorId: input.actorId,
      action: input.decision === "APROBAR" ? "PAYMENT_PROOF_APPROVE" : "PAYMENT_PROOF_REJECT",
      entity: "PaymentProof",
      entityId: proof.id,
      ip: input.ip ?? null,
      payload: {
        pickupId: destinoId,
        monto: proof.montoArs ? Number(proof.montoArs) : null,
        motivo,
        ...(recuperado ? { pedidoVencido: proof.pickupId, recuperado: true } : {}),
        ...(motivoSinReserva && motivoSinReserva !== proof.motivoSinReserva ? { motivoSinReserva } : {}),
      },
    } });
    let confirmado = false;
    if (input.decision === "APROBAR" && !motivoSinReserva) {
      const pendientes = await tx.pickupRequest.findMany({
        where: {
          ...(recuperado
            ? { OR: [{ id: destinoId }, { pagoComunId: destinoId }] }
            : proof.pickup.pagoComunId ? { pagoComunId: proof.pickupId } : { id: proof.pickupId }),
          status: "SOLICITADA",
        },
        select: { id: true },
      });
      for (const p of pendientes) await confirmarEnTransaccion(tx, { id: p.id, actorId: input.actorId });
      confirmado = pendientes.length > 0;
    }
    return { comprobante: actualizado, confirmado, recuperado };
  }, { isolationLevel: "Serializable", timeout: 15000 });
}

/** Un aviso por comprobante pendiente. Desaparece al resolverlo desde Aportes. */
export function comprobantesSinReserva() {
  return prisma.paymentProof.count({ where: { status: "EN_REVISION", motivoSinReserva: { not: null } } });
}

/** La cola del club: comprobantes esperando decisión, con lo que hace falta para decidir. */
export async function comprobantesEnRevision() {
  const proofs = await prisma.paymentProof.findMany({
    where: { status: "EN_REVISION" },
    orderBy: { createdAt: "asc" },
    select: {
      ...PROOF_SELECT,
      pickup: {
        select: {
          id: true,
          grams: true,
          status: true,
          deliveryMode: true,
          aporteEstimado: true,
          deliveryCostoArs: true,
          deliveryZona: true,
          deliveryAddress: true,
          paquetes: { select: importesPaquete },
          appointment: { select: { scheduledAt: true } },
          member: { select: { id: true, legajo: true, firstName: true, lastName: true, email: true, phone: true } },
        },
      },
    },
  });

  return proofs.map((p) => {
    const { paquetes, ...pickup } = p.pickup;
    const esperado = totalDelGrupo(pickup, paquetes);
    const monto = p.montoArs ? Number(p.montoArs) : null;
    return {
      ...p,
      montoArs: monto,
      pickup: {
        ...pickup,
        grams: paquetes.length ? paquetes.reduce((n, item) => n + Number(item.grams), 0) : Number(pickup.grams),
        aporteEstimado: esperado.aporte,
        deliveryCostoArs: esperado.envio,
      },
      // El desglose va con el número: la cola mostraba «declaró $224 de $199» sobre un pago perfecto.
      esperado,
      analisis: analizarMonto({ monto, esperado: esperado.esperado }),
    };
  });
}

/** Abre un comprobante para verlo: descifra en memoria y deja el asiento de que alguien lo miró. */
export async function comprobanteParaVer(input: { id: string; actorId: string; ip?: string | null }) {
  const proof = await prisma.paymentProof.findUnique({
    where: { id: input.id },
    select: { id: true, mime: true, iv: true, tag: true, data: true, pickupId: true },
  });
  if (!proof) throw notFound("Comprobante inexistente");

  await audit({
    actorId: input.actorId,
    action: "PAYMENT_PROOF_VIEW",
    entity: "PaymentProof",
    entityId: proof.id,
    ip: input.ip ?? null,
    payload: { pickupId: proof.pickupId, mime: proof.mime },
  });

  return { mime: proof.mime, bytes: decryptDoc(proof) };
}

/** Estado de pago de los pedidos de un socio, para mostrarlo en el portal sin traer los archivos. */
export async function estadosDePagoPorPedido(pickupIds: string[]): Promise<Map<string, EstadoPago>> {
  if (!pickupIds.length) return new Map();
  const pedidos = await prisma.pickupRequest.findMany({
    where: { id: { in: pickupIds } },
    select: { id: true, paymentProofs: { select: { status: true, createdAt: true } },
      pagoComun: { select: { paymentProofs: { select: { status: true, createdAt: true } } } } },
  });
  return new Map(pedidos.map((p) => [p.id, estadoDePago(p.pagoComun?.paymentProofs ?? p.paymentProofs)]));
}
