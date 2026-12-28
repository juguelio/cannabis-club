import "server-only";
import { prisma } from "./db";
import { audit } from "./audit";
import { badRequest, conflict, notFound } from "./errors";
import { encryptDoc, decryptDoc, MAX_DOC_BYTES, sha256 } from "./docs-crypto";
import {
  analizarMonto,
  estadoDePago,
  puedeSubirComprobante,
  type EstadoPago,
} from "./comprobante-rules";
import { confirmarEnTransaccion, vencerReservasDelPago } from "./pickups";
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
  ip?: string | null;
}) {
  if (!input.bytes.length) throw badRequest("ARCHIVO_VACIO", "El archivo llegó vacío.");
  if (input.bytes.length > MAX_DOC_BYTES) throw badRequest("ARCHIVO_GRANDE", MENSAJE_ARCHIVO_GRANDE);
  if (input.monto != null && (!Number.isFinite(input.monto) || input.monto <= 0))
    throw badRequest("MONTO_INVALIDO", "Poné el monto que transferiste, en pesos.");

  const origen = await prisma.pickupRequest.findFirst({
    where: { id: input.pickupId, memberId: input.memberId }, select: { pagoComunId: true },
  });
  if (!origen) throw notFound("Pedido inexistente");
  const { data, iv, tag } = encryptDoc(input.bytes);
  const huella = sha256(input.bytes);

  const resultado = await prisma.$transaction(async (tx) => {
    const titularId = origen.pagoComunId ?? input.pickupId;
    const { motivo } = await vencerReservasDelPago(tx, titularId, input.memberId);
    // Recién vencido por falta de comprobante: el socio que ya transfirió todavía puede subirlo. La prueba
    // entra a revisión y decide el club; el pedido sigue vencido, con su stock y su turno ya liberados.
    if (motivo) {
      const recien = await tx.pickupRequest.findUnique({
        where: { id: titularId },
        select: { status: true, paymentProofs: { select: { status: true, createdAt: true } } },
      });
      const tardio = recien?.status === "VENCIDA" && estadoDePago(recien.paymentProofs) === "PENDIENTE";
      if (!tardio) return { vencido: true, motivo } as const;
    }
    const pickup = await tx.pickupRequest.findUnique({
      where: { id: titularId },
      select: {
        id: true,
        memberId: true,
        status: true,
        grams: true,
        aporteEstimado: true,
        deliveryMode: true,
        deliveryCostoArs: true,
        paquetes: { select: importesPaquete },
        paymentProofs: { select: { status: true, createdAt: true } },
      },
    });
    // Un socio no puede subir comprobantes de pedidos ajenos: se responde como si no existiera.
    if (!pickup || pickup.memberId !== input.memberId) throw notFound("Pedido inexistente");

    const estadoPago = estadoDePago(pickup.paymentProofs);
    const permiso = puedeSubirComprobante({ pickupStatus: pickup.status, estadoPago });
    if (!permiso.ok) throw conflict(permiso.codigo, permiso.mensaje);

    const proof = await tx.paymentProof.create({
      data: {
        pickupId: pickup.id,
        montoArs: input.monto,
        referencia: input.referencia?.slice(0, 80) ?? null,
        mime: input.mime,
        size: input.bytes.length,
        sha256: huella,
        iv,
        tag,
        data,
        uploadedById: input.actorId,
      },
      select: PROOF_SELECT,
    });
    return { vencido: false, pickup, proof } as const;
  });
  if (resultado.vencido) throw conflict("PEDIDO_VENCIDO", resultado.motivo);
  const { pickup, proof } = resultado;

  const esperado = totalDelGrupo(pickup, pickup.paquetes);

  await audit({
    actorId: input.actorId,
    action: "PAYMENT_PROOF_UPLOAD",
    entity: "PaymentProof",
    entityId: proof.id,
    ip: input.ip ?? null,
    payload: {
      pickupId: pickup.id,
      monto: input.monto,
      size: proof.size,
      mime: proof.mime,
      sha256: huella,
      esperado: esperado.esperado,
      aporte: esperado.aporte,
      envio: esperado.envio,
      tardio: pickup.status === "VENCIDA",
    },
  });

  const analisis = analizarMonto({
    monto: input.monto,
    esperado: esperado.esperado,
  });

  return { comprobante: proof, ...analisis, esperadoDelPedido: esperado, tardio: pickup.status === "VENCIDA" };
}

export async function decidirComprobante(input: {
  id: string;
  actorId: string;
  decision: "APROBAR" | "RECHAZAR";
  motivo?: string | null;
  ip?: string | null;
}) {
  return prisma.$transaction(async (tx) => {
    const proof = await tx.paymentProof.findUnique({
      where: { id: input.id },
      select: {
        id: true,
        status: true,
        pickupId: true,
        montoArs: true,
        pickup: { select: { id: true, status: true, pagoComunId: true } },
      },
    });
    if (!proof) throw notFound("Comprobante inexistente");
    if (proof.status !== "EN_REVISION")
      throw conflict("COMPROBANTE_YA_RESUELTO", "Ese comprobante ya fue aprobado o rechazado.");

    const motivo = input.motivo?.trim() || null;
    // Rechazar sin decir por qué deja al socio subiendo la misma foto otra vez.
    if (input.decision === "RECHAZAR" && (!motivo || motivo.length < 5))
      throw badRequest("MOTIVO_REQUERIDO", "Contá por qué se rechaza: el socio lo va a leer.");

    const actualizado = await tx.paymentProof.update({
      where: { id: proof.id, status: "EN_REVISION" },
      data: {
        status: input.decision === "APROBAR" ? "APROBADO" : "RECHAZADO",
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
      payload: { pickupId: proof.pickupId, monto: proof.montoArs ? Number(proof.montoArs) : null, motivo },
    } });
    let confirmado = false;
    if (input.decision === "APROBAR") {
      const pendientes = await tx.pickupRequest.findMany({
        where: { ...(proof.pickup.pagoComunId ? { pagoComunId: proof.pickupId } : { id: proof.pickupId }), status: "SOLICITADA" },
        select: { id: true },
      });
      for (const p of pendientes) await confirmarEnTransaccion(tx, { id: p.id, actorId: input.actorId });
      confirmado = pendientes.length > 0;
    }
    return { comprobante: actualizado, confirmado };
  }, { isolationLevel: "Serializable", timeout: 15000 });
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
