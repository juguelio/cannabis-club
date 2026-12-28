/**
 * Reservas de retiro del portal del socio.
 *
 * Regla que manda: esto NO es una venta. El socio reserva gramos de la producción del club y
 * paga un aporte de cultivo prorrateado cuando retira, en el club, con REPROCANN a la vista.
 * La reserva no habilita la entrega: el dispensario vuelve a validar todo.
 */
import { seleccionPreparacion, etiquetaPreparacion } from "./producto-etiqueta";
import { asignarLotes, inventarioProductos, type SeleccionProducto } from "./preparaciones";
import { createHash, randomUUID } from "node:crypto";
import { armarPaquetes, MAX_GRAMOS_PAQUETE } from "./paquetes";
import { cache } from "react";
import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { badRequest, conflict, notFound, unprocessable } from "./errors";
import { isClosedDay } from "./closed-days";
import { CLUB_ID, getClub, limitsFromClub, OMIT_IMAGES } from "./club";
import { balanceOf, periodOf } from "./account";
import { memberUsage, memberUsageAt } from "./dispensary";
import { evaluateEnvio, evaluatePickup, round2 } from "./pickup-rules";
import { gramosPorEnvio, preciosDeClub } from "./precios";
import { leerCobro, type EstadoPago } from "./comprobante-rules";
import { addDaysKey, dayKeyOf, evaluateBooking, labelOf, slotInstant, type Rule } from "./appointments";
import { puedeConfirmarSinComprobante } from "./comprobante-reglas";
import { inicioPlazo, permiteRepetir, plazoComprobante, vencimiento, MINUTOS_SIN_COMPROBANTE, DIAS_SIN_RETIRAR } from "./pedido-vencimiento";
import { daysToExpiry } from "./labels";
import { availableStock, stockPorVariedad } from "./stock";
import { faltaDomicilioParaEnvio } from "./verificacion-rules";
import { faltaParaMinimo, zonaPorCp } from "./envios";
import { esDespacho, type ModoEntrega } from "@/lib/entrega";

type Tx = Prisma.TransactionClient | typeof prisma;

const OPEN_STATUSES = ["SOLICITADA", "CONFIRMADA"] as const;

const stockTotal = (tx: Tx) => availableStock(tx);

function ageYears(birth: Date, now = new Date()) {
  let a = now.getUTCFullYear() - birth.getUTCFullYear();
  if (now.getUTCMonth() < birth.getUTCMonth() || (now.getUTCMonth() === birth.getUTCMonth() && now.getUTCDate() < birth.getUTCDate())) a -= 1;
  return a;
}

function limitsForMember(
  member: { birthDate: Date | null; reprocannStatus: string; reprocannExpiresAt: Date | null },
  config: ReturnType<typeof limitsFromClub>,
) {
  // Sin fecha de nacimiento no hay edad: no se asume mayor de edad (el socio todavía no se validó).
  const isMinor = member.birthDate ? ageYears(member.birthDate) < config.edadLimiteMenor : false;
  const birthMissing = member.birthDate === null;
  const days = daysToExpiry(member.reprocannExpiresAt);
  const reprocannOk =
    !config.requiereReprocann ||
    (member.reprocannStatus === "VIGENTE" && (days == null || days >= 0));
  return {
    isMinor,
    birthMissing,
    monthLimitG: isMinor ? Math.min(config.limiteMenorG, config.limiteMensualG) : config.limiteMensualG,
    perOrderLimitG: config.limitePorPedidoG,
    thcMaxPct: isMinor ? config.thcMaxMenor : null,
    reprocannOk,
    reprocannDays: days,
  };
}

export type PortalOverview = Awaited<ReturnType<typeof portalOverview>>;

/**
 * Todo lo que el portal necesita del socio. Una vez por request (layout y página lo piden los dos) y
 * en una sola tanda de consultas en paralelo: con la base a un viaje de distancia, cada `await`
 * encadenado suma ese viaje entero a la pantalla.
 */
export const portalOverview = cache(readPortalOverview);

async function readPortalOverview(memberId: string) {
  // El club ya está en caché del request casi siempre; la zona horaria hace falta para el uso del mes.
  const [club] = await Promise.all([getClub(), expireStale()]);

  const [member, usage, pending, stockFisico, reservadoGlobal, pickups, porEstado, comprobantes, asientos] = await Promise.all([
    prisma.member.findUnique({ where: { id: memberId } }),
    memberUsage(prisma, memberId, club.timezone),
    prisma.pickupRequest.findMany({
      where: { memberId, status: { in: [...OPEN_STATUSES] } },
      select: { grams: true },
    }),
    stockTotal(prisma),
    prisma.pickupRequest.aggregate({ where: { status: { in: [...OPEN_STATUSES] } }, _sum: { grams: true } }),
    prisma.pickupRequest.findMany({
      where: { memberId },
      orderBy: { createdAt: "desc" },
      take: 12,
      include: {
        appointment: { select: { scheduledAt: true } }, productos: { select: seleccionPreparacion },
        shipmentItem: { select: { id: true } },
        reemplazo: { select: { id: true } },
        pagoComun: { select: {
          createdAt: true, reemplazo: { select: { id: true } },
          paquetes: { where: { shipmentItem: { isNot: null } }, select: { id: true }, take: 1 },
        } },
      },
    }),
    // Cuántos pedidos tiene en total, no cuántos entran en la lista: el portal muestra los últimos 12
    // y sería mentira presentar ese recorte como el historial completo.
    prisma.pickupRequest.groupBy({
      by: ["status"],
      where: { memberId },
      _count: { _all: true },
    }),
    // Estado del comprobante por pedido: el portal muestra si falta transferir, si está en revisión o si
    // el club lo aprobó. Los archivos no viajan acá, sólo el estado. Se piden los del socio en la misma
    // tanda (en vez de esperar la lista de pedidos) y abajo se cruzan con los 12 que se muestran.
    prisma.paymentProof.findMany({
      where: { pickup: { memberId } },
      select: { pickupId: true, status: true, createdAt: true, reviewedAt: true, motivo: true, motivoSinReserva: true },
      orderBy: { createdAt: "asc" },
    }),
    // Estado de cuenta: el socio ve lo que debe o lo que tiene a favor, sin editar nada.
    prisma.accountEntry.findMany({
      where: { memberId },
      select: { kind: true, amountArs: true, concept: true, occurredAt: true },
    }),
  ]);
  if (!member) throw notFound("Socio inexistente");

  const config = limitsFromClub(club);
  const limits = limitsForMember(member, config);
  const precios = preciosDeClub(club);
  const ultimos = new Map(comprobantes.map((c) => [c.pickupId, c]));

  const pendingGrams = round2(pending.reduce((a, p) => a + Number(p.grams), 0));
  const stock = round2(Math.max(0, stockFisico - Number(reservadoGlobal._sum.grams ?? 0)));
  const disponibleMes = round2(Math.max(0, limits.monthLimitG - usage.monthGrams - pendingGrams));
  // Sin tope diario: un pedido nuevo puede ser de hasta el tope por pedido, aunque ya haya retirado hoy.
  const topePorPedido = round2(limits.perOrderLimitG);
  const candidates: { key: "mes" | "dia" | "stock"; value: number }[] = [
    { key: "mes", value: disponibleMes },
    ...(precios.envios.length ? [] : [{ key: "dia" as const, value: topePorPedido }]),
    { key: "stock", value: stock },
  ];
  const binding = candidates.reduce((a, b) => (b.value < a.value ? b : a));
  const tope = round2(Math.max(0, binding.value));
  const aportePorGramo = club.aportePorGramo == null ? null : Number(club.aportePorGramo);

  const saldo = balanceOf(asientos);
  const periodoActual = periodOf(new Date());
  const aporteMes = asientos
    .filter((a) => a.concept === "APORTE_CULTIVO" && periodOf(a.occurredAt) === periodoActual)
    .reduce((acc, a) => acc + Number(a.amountArs), 0);

  return {
    ahoraServidor: Date.now(),
    member: {
      id: member.id,
      legajo: member.legajo,
      firstName: member.firstName,
      lastName: member.lastName,
      status: member.status,
      reprocannStatus: member.reprocannStatus,
      reprocannNumber: member.reprocannNumber,
      reprocannExpiresAt: member.reprocannExpiresAt ? member.reprocannExpiresAt.toISOString() : null,
      reprocannOk: limits.reprocannOk,
      reprocannDays: limits.reprocannDays,
      consumptionType: member.consumptionType,
      monthlyForecastG: member.monthlyForecastG == null ? null : Number(member.monthlyForecastG),
      address: member.address,
      locality: member.locality,
      province: member.province,
      postalCode: member.postalCode,
    },
    club: {
      nombre: club.nombre,
      timezone: club.timezone,
      aportePorGramo,
      // Envío: zonas con su costo y demora, y cuántos gramos entran en una caja.
      envios: precios.envios,
      topeEnvioG: Math.min(MAX_GRAMOS_PAQUETE, gramosPorEnvio(precios), limits.perOrderLimitG),
      // El piso del envío y la zona que le corresponde a su código postal, para que el socio lo sepa
      // antes de armar el pedido y no al confirmar.
      minimoEnvioG: precios.minimoEnvioG,
      cobertura: zonaPorCp(member.postalCode, precios.envios),
      // A dónde transferir el aporte: lo carga el club, no se inventa acá.
      cobro: leerCobro(club.cobro),
    },
    cuenta: { saldo, periodo: periodoActual, aportesDelMes: Math.round(aporteMes * 100) / 100 },
    limits: {
      monthLimitG: limits.monthLimitG,
      perOrderLimitG: limits.perOrderLimitG,
      isMinor: limits.isMinor,
      thcMaxPct: limits.thcMaxPct,
    },
    usage,
    pendingGrams,
    disponibleMes,
    topePorPedido,
    stock,
    /** Cuánto puede reservar ahora mismo (el mínimo de los tres topes). */
    tope,
    /** Qué tope está limitando la reserva ahora mismo (para explicarlo en pantalla). */
    topeMotivo: binding.key,
    /** Aporte estimado si reserva el tope. */
    aporteEstimadoTope: aportePorGramo == null ? null : round2(aportePorGramo * tope),
    pickups: pickups.map((p) => {
      const ultimo = ultimos.get(p.pagoComunId ?? p.id);
      const pago: EstadoPago = ultimo?.status ?? "PENDIENTE";
      const titular = p.pagoComun ?? p;
      const enTraslado = !!p.shipmentItem || !!p.pagoComun?.paquetes.length;
      const abierto = p.status === "SOLICITADA" || p.status === "CONFIRMADA";
      return {
        id: p.id,
        pagoComunId: p.pagoComunId,
        numeroPaquete: p.numeroPaquete,
        preparaciones: p.productos.map(etiquetaPreparacion).join(" · "),
        grams: Number(p.grams),
        status: p.status,
        createdAt: p.createdAt.toISOString(),
        pickupAt: p.appointment?.scheduledAt.toISOString() ?? null,
        appointmentId: p.appointmentId,
        pickupLabel: p.appointment
          ? `${dayKeyOf(p.appointment.scheduledAt).split("-").reverse().slice(0, 2).join("/")} · ${labelOf(p.appointment.scheduledAt)}`
          : null,
        aporteEstimado: p.aporteEstimado == null ? null : Number(p.aporteEstimado),
        cancelReason: p.cancelReason,
        deliveryMode: p.deliveryMode,
        deliveryZona: p.deliveryZona,
        deliveryCostoArs: p.deliveryCostoArs == null ? null : Number(p.deliveryCostoArs),
        pago,
        pagoMotivo: ultimo?.motivo ?? null,
        vence: abierto ? plazoComprobante(titular.createdAt, ultimo, enTraslado) : null,
        puedeRepetir: !enTraslado && permiteRepetir(p.status, pago, !!titular.reemplazo),
        reemplazado: !!titular.reemplazo,
        motivoSinReserva: ultimo?.motivoSinReserva ?? null,
      };
    }),
    // Totales reales por estado (todos, activos, cerrados) y cuántos pedidos hay por detrás de la lista.
    pickupTotals: {
      todos: porEstado.reduce((n, r) => n + r._count._all, 0),
      activos: porEstado
        .filter((r) => (OPEN_STATUSES as readonly string[]).includes(r.status))
        .reduce((n, r) => n + r._count._all, 0),
      cerrados: porEstado
        .filter((r) => !(OPEN_STATUSES as readonly string[]).includes(r.status))
        .reduce((n, r) => n + r._count._all, 0),
    },
    /** El panel lista los últimos `take`; el total real está en `pickupTotals`. */
    pickupsLimit: 12,
  };
}

/** Alta de reserva: crea turno + reserva en la misma transacción. */
export async function createPickup(input: {
  memberId: string;
  grams: number;
  /** RETIRO (default) trae turno; ENVIO viaja al domicilio; SUCURSAL va a la sucursal de Andreani. */
  mode?: ModoEntrega;
  intento?: string;
  assisted?: { totalArs: number; shippingPending: boolean };
  dayKey?: string;
  startMin?: number;
  zona?: string;
  postalCode?: string;
  direccion?: string;
  notes?: string;
  /**
   * Qué variedades y cuántos gramos de cada una. Es opcional para no romper los llamados viejos,
   * pero el portal siempre lo manda: el club prepara el combo que el socio eligió.
   */
  productos?: SeleccionProducto[];
  items?: { strainId: string; grams: number }[];
}, repeticion?: { tx: Prisma.TransactionClient; reemplazaId: string }) {
  // Al repetir se usa la misma transacción serializable que guarda el comprobante.
  const club = repeticion
    ? await repeticion.tx.club.findUniqueOrThrow({ where: { id: CLUB_ID }, omit: OMIT_IMAGES })
    : (await Promise.all([getClub(), expireStale()]))[0];
  const config = limitsFromClub(club);
  const modo = input.mode ?? "RETIRO";
  // Envío a domicilio y envío a sucursal comparten todo: no ocupan turno, piden domicilio y
  // cuentan como despacho. Cambia sólo a dónde llega.
  const esEnvio = esDespacho(modo);
  const precios = preciosDeClub(club);

  const conProductos = Boolean(input.productos?.length);
  if (conProductos && input.grams > 0 && !input.items?.length) throw badRequest("SIN_VARIEDADES", "Elegí las variedades del retiro.");
  // El intento acompaña al borrador privado durante toda la confirmación.
  // Un reintento después de un corte de red no reserva dos veces, tampoco en retiro.
  const idIntento = input.intento && input.assisted ? createHash("sha256")
    .update(JSON.stringify(["coco",input.memberId,input.intento])).digest("hex")
    : input.intento && (esEnvio || conProductos) ? createHash("sha256")
    .update(JSON.stringify([input.memberId, input.intento, input.mode, input.grams, input.items, input.zona, input.direccion, input.notes, ...(conProductos ? [input.productos, input.dayKey, input.startMin] : [])]))
    .digest("hex") : undefined;
  const reservar = async (tx: Prisma.TransactionClient) => {
      if (idIntento) {
        const previo = await tx.pickupRequest.findUnique({ where: { id: idIntento }, include: { items: true } });
        if (previo) {
          const paquetes = previo.pagoComunId
            ? await tx.pickupRequest.findMany({ where: { pagoComunId: previo.id }, select: { id: true, grams: true, aporteEstimado: true, deliveryCostoArs: true }, orderBy: { numeroPaquete: "asc" } })
            : [previo];
          return { pickup: previo, paquetes, appointment: null };
        }
      }
      const member = await tx.member.findUnique({ where: { id: input.memberId } });
      if (!member) throw notFound("Socio inexistente");

      // Sin DNI y REPROCANN validados en la plataforma no se reserva: el pedido nacería para ser
      // rechazado en la entrega. El socio lo ve en el portal, y acá está la puerta del servidor.
      if (member.verificationStatus !== "VERIFICADO")
        throw conflict(
          "VERIFICACION_PENDIENTE",
          member.verificationStatus === "EN_REVISION"
            ? "Tu legajo está en revisión: cuando el club valide tu DNI y tu REPROCANN vas a poder pedir."
            : "Antes de pedir tenés que validar tu DNI y tu REPROCANN en tu portal.",
        );

      // Un envío sin domicilio completo no sale: el padrón importado tiene 8 legajos sin localidad o sin
      // código postal, y el paquete no se despacha con media dirección. Se completa en la validación.
      if (esEnvio && faltaDomicilioParaEnvio(member))
        throw conflict(
          "ENVIO_SIN_DOMICILIO",
          "Para pedir un envío necesitamos tu domicilio y código postal: completalos en «Mis datos», en tu portal.",
        );

      const limits = limitsForMember(member, config);
      // El cupo se mide en la fecha del retiro, no con el consumo de hoy (R04 del REA).
      // Un envío no tiene fecha de retiro: se mide con el consumo de ahora.
      if (!esEnvio) {
        if (!input.dayKey || input.startMin == null)
          throw unprocessable("SLOT_REQUIRED", "Elegí día y horario para retirar en el club.");
        if (await isClosedDay(tx, input.dayKey))
          throw unprocessable("DAY_CLOSED", "Ese día el dispensario no atiende: elegí otra fecha.");
      }
      const at = esEnvio ? new Date() : slotInstant(input.dayKey!, input.startMin!);
      const [usage, pendingRows, stockFisico, reservadoGlobal, dayRows] = await Promise.all([
        memberUsageAt(tx, member.id, club.timezone, at),
        tx.pickupRequest.findMany({ where: { memberId: member.id, status: { in: [...OPEN_STATUSES] } }, select: { grams: true } }),
        stockTotal(tx),
        tx.pickupRequest.aggregate({ where: { status: { in: [...OPEN_STATUSES] } }, _sum: { grams: true } }),
        esEnvio
          ? Promise.resolve([] as { id: string; memberId: string; scheduledAt: Date; status: string }[])
          : tx.appointment.findMany({
              where: { scheduledAt: { gte: slotInstant(input.dayKey!, 0), lt: slotInstant(addDaysKey(input.dayKey!, 1), 0) } },
              select: { id: true, memberId: true, scheduledAt: true, status: true },
            }),
      ]);

      // El detalle tiene que cerrar con el total: si el socio eligió 10 g de una cepa y 5 de otra,
      // la reserva son 15 g. Un desfasaje acá es un pedido que el club no puede armar.
      const items = input.items?.filter((i) => i.grams > 0) ?? [];
      let cepaPorId = new Map<string, string>();
      if (items.length) {
        const suma = round2(items.reduce((a, i) => a + i.grams, 0));
        if (suma !== round2(input.grams))
          throw badRequest(
            "ITEMS_NO_CIERRAN",
            "Los gramos de las variedades no coinciden con el total del pedido. Volvé a armarlo.",
          );
        if (new Set(items.map((i) => i.strainId)).size !== items.length)
          throw badRequest("ITEMS_REPETIDOS", "Hay una variedad repetida en el pedido.");

        const cepas = await tx.strain.findMany({
          where: { id: { in: items.map((i) => i.strainId) } },
          select: { id: true, name: true, active: true },
        });
        if (cepas.length !== items.length)
          throw badRequest("ITEMS_INEXISTENTES", "Alguna de las variedades elegidas ya no está en el catálogo.");
        const inactiva = cepas.find((c) => !c.active);
        if (inactiva) throw badRequest("ITEMS_INACTIVA", `La variedad ${inactiva.name} ya no está disponible.`);
        const libres = await stockPorVariedad(tx);
        if (items.some((i) => i.grams > (libres.get(i.strainId) ?? 0)))
          throw unprocessable("NO_STOCK", "Ya no quedan suficientes gramos de una de las variedades elegidas.");
        cepaPorId = new Map(cepas.map((c) => [c.id, c.name]));
      }

      const lineas = conProductos ? asignarLotes(await inventarioProductos(tx), input.productos!) : [];
      if (esEnvio && lineas.some(l => l.unidad !== "unidad"))
        throw badRequest("RETIRO_PRODUCTOS", "Las extracciones por gramo se retiran en el club.");
      if (esEnvio && conProductos && zonaPorCp(input.postalCode ?? member.postalCode, precios.envios).estado !== "CUBIERTA")
        throw unprocessable("SIN_COBERTURA", "El club no tiene cobertura para ese código postal.");
      const soloProductos = lineas.length > 0 && input.grams === 0;
      const totalProductos = lineas.reduce((n, l) => n + round2(l.aporte * l.cantidad), 0);
      const pendingGrams = round2(pendingRows.reduce((a, p) => a + Number(p.grams), 0));
      // Lo que se puede prometer es el stock físico menos lo que ya está reservado por cualquiera:
      // dos socios no pueden reservar el mismo saldo (R04 del REA).
      const reservado = round2(Number(reservadoGlobal._sum.grams ?? 0));
      const stock = round2(Math.max(0, stockFisico - reservado));
      const capacidad = Math.min(MAX_GRAMOS_PAQUETE, gramosPorEnvio(precios), limits.perOrderLimitG);
      const paquetes = esEnvio && !soloProductos ? armarPaquetes(input.grams, items, capacidad) : [{ grams: input.grams, items }];
      if (!paquetes.length) throw badRequest("PAQUETE_INVALIDO", "Revisá los gramos y la capacidad de envío.");
      // El envío tiene sus propias condiciones: zona del club, dirección y tope por caja.
      let envio: { costoArs: number; demora: string; transportista?: string; aConfirmar: boolean } | null = null;
      if (esEnvio) {
        const decisionEnvio = evaluateEnvio({
          grams: paquetes[0].grams,
          direccion: input.direccion ?? "",
          zona: input.zona ?? "",
          zonas: precios.envios,
          topeEnvioG: Math.min(MAX_GRAMOS_PAQUETE, gramosPorEnvio(precios), limits.perOrderLimitG),
        });
        if (!decisionEnvio.ok) throw unprocessable(decisionEnvio.code, decisionEnvio.message);
        const falta = faltaParaMinimo(input.grams, precios.minimoEnvioG);
        if (!soloProductos && falta > 0)
          throw unprocessable(
            "ENVIO_MINIMO",
            `El envío sale desde ${precios.minimoEnvioG} g: te faltan ${falta} g. Si no llegás, podés retirar en el club.`,
          );
        envio = decisionEnvio;
      }

      if (input.assisted) {
        // El socio revisó un importe concreto. Recalcularlo del lado del servidor
        // evita aceptar en silencio un cambio de precios o de tarifa del envío.
        const flete = envio && !envio.aConfirmar ? envio.costoArs * paquetes.length : 0;
        const previsto = round2(Number(club.aportePorGramo ?? 0) * input.grams + totalProductos + flete);
        if (round2(input.assisted.totalArs) !== previsto || input.assisted.shippingPending !== !!envio?.aConfirmar)
          throw conflict("APORTE_ACTUALIZADO", "Cambió el importe. Volvé al borrador y revisá el total antes de confirmar.");
      }

      // Si ya tiene un turno abierto ese día, la reserva se cuelga de él:
      // no tiene sentido mandar al socio a sacar dos turnos para el mismo retiro.
      const existing = esEnvio
        ? undefined
        : dayRows.find((r) => r.memberId === member.id && ["PENDIENTE", "CONFIRMADO"].includes(r.status));

      let appointment: { id: string } | null = existing ?? null;
      if (input.assisted && existing && at.getTime() <= Date.now())
        throw conflict("PAST", "Ese horario ya pasó. Elegí otra fecha.");
      if ((repeticion || input.assisted) && existing && existing.scheduledAt.getTime() !== at.getTime())
        throw conflict("DUPLICATE_DAY", "Ya tenés otro horario para ese día.");

      // Un turno no puede sostener dos pedidos: el índice de `PickupRequest.appointmentId` es único y,
      // más importante, el socio estaría reservando dos veces lo mismo. Se dice con esas palabras en
      // vez de dejar que reviente la base con un «ya existe un registro».
      if (appointment) {
        const yaTiene = await tx.pickupRequest.findFirst({
          where: { appointmentId: appointment.id, status: { in: ["SOLICITADA", "CONFIRMADA"] } },
          select: { id: true },
        });
        if (yaTiene) {
          throw unprocessable(
            "PEDIDO_DUPLICADO",
            "Ya tenés un pedido para ese día y horario. Podés verlo en «Mis pedidos».",
          );
        }
      }

      if (!esEnvio && !appointment) {
        const rules = (await tx.scheduleRule.findMany({ orderBy: [{ weekday: "asc" }, { startMin: "asc" }] })) as Rule[];
        const slot = evaluateBooking({
          dayKey: input.dayKey!,
          startMin: input.startMin!,
          rules,
          appointments: dayRows,
          memberAppointments: dayRows.filter((r) => r.memberId === member.id),
          member: { status: member.status },
        });
        if (!slot.ok) throw unprocessable(slot.code, slot.message);

        // Un turno cancelado sigue ocupando el lugar: el índice único es (memberId, scheduledAt) y no
        // distingue estados. Si el socio vuelve a elegir esa hora, se reactiva el turno que había
        // cancelado en vez de intentar crear otro y chocar contra la base.
        const cancelado = await tx.appointment.findFirst({
          where: { memberId: member.id, scheduledAt: slot.at, status: "CANCELADO" },
          select: { id: true },
        });
        if (cancelado) {
          await tx.pickupRequest.updateMany({
            where: { appointmentId: cancelado.id },
            data: { appointmentId: null },
          });
        }
        appointment = cancelado
          ? await tx.appointment.update({
              where: { id: cancelado.id },
              data: { status: "PENDIENTE", canceledAt: null, cancelReason: null, channel: "WEB", notes: "Reserva de retiro del portal" },
            })
          : await tx.appointment.create({
              data: {
                memberId: member.id,
                scheduledAt: slot.at,
                status: "PENDIENTE",
                channel: "WEB",
                notes: "Reserva de retiro del portal",
              },
            });
      }

      const aportePorGramo = club.aportePorGramo == null ? null : new Prisma.Decimal(Number(club.aportePorGramo).toFixed(2));
      const grupo = paquetes.length > 1 ? idIntento ?? randomUUID() : null;
      const creados = [];
      let yaReservado = 0;
      for (const [indice, paquete] of paquetes.entries()) {
        const decision = evaluatePickup({
          grams: paquete.grams,
          soloPreparaciones: lineas.length > 0 && paquete.grams === 0,
          memberActive: member.status === "ACTIVO",
          reprocannOk: limits.reprocannOk,
          monthLimitG: limits.monthLimitG,
          monthUsedG: usage.monthGrams,
          pendingGrams: round2(pendingGrams + yaReservado),
          perOrderLimitG: esEnvio ? capacidad : limits.perOrderLimitG,
          dayUsedG: usage.dayGrams,
          stockG: round2(stock - yaReservado),
        });
        if (!decision.ok) throw unprocessable(decision.code, decision.message);

        const pickup = await tx.pickupRequest.create({
          data: {
            memberId: member.id,
            id: indice === 0 ? grupo ?? idIntento : undefined,
            reemplazaId: indice === 0 ? repeticion?.reemplazaId : undefined,
            ...(grupo ? { pagoComunId: grupo, numeroPaquete: indice + 1 } : {}),
            grams: new Prisma.Decimal(paquete.grams.toFixed(2)),
            status: "SOLICITADA",
            appointmentId: appointment?.id ?? null,
            deliveryMode: modo,
            deliveryAddress: esEnvio ? (input.direccion ?? "").trim() : null,
            deliveryZona: esEnvio ? (input.zona ?? null) : null,
            deliveryDemora: envio?.demora ?? null,
            deliveryTransportista: envio?.transportista ?? null,
            deliveryCostoArs: envio && !envio.aConfirmar ? new Prisma.Decimal(envio.costoArs.toFixed(2)) : null,
            aportePorGramo,
            aporteEstimado: aportePorGramo == null && !(indice === 0 && lineas.length) ? null : round2(Number(aportePorGramo) * paquete.grams + (indice === 0 ? totalProductos : 0)),
            productos: indice === 0 && lineas.length ? { create: lineas } : undefined,
            limitSnapshot: {
              checkedAt: new Date().toISOString(),
              mode: modo,
              ...(envio ? { envio: { zona: input.zona, costoArs: envio.costoArs, demora: envio.demora, aConfirmar: envio.aConfirmar } } : {}),
              grams: paquete.grams,
              monthLimitG: limits.monthLimitG,
              monthUsedG: usage.monthGrams,
              pendingGrams: round2(pendingGrams + yaReservado),
              perOrderLimitG: esEnvio ? capacidad : limits.perOrderLimitG,
              dayUsedG: usage.dayGrams,
              stockG: round2(stock - yaReservado),
              stockFisicoG: stockFisico,
              reservadoGlobalG: reservado,
              remainingAfterG: decision.remainingAfterG,
            } as Prisma.InputJsonValue,
            notes: input.notes,
            items: paquete.items.length
              ? {
                  create: paquete.items.map((i) => ({
                    strainId: i.strainId,
                    strainName: cepaPorId.get(i.strainId) ?? "Variedad",
                    grams: new Prisma.Decimal(i.grams.toFixed(2)),
                  })),
                }
              : undefined,
          },
          include: { items: true },
        });

        await tx.auditLog.create({
          data: {
            actorId: null,
            action: "PICKUP_CREATE",
            entity: "PickupRequest",
            entityId: pickup.id,
            payload: { memberId: member.id, grams: paquete.grams, dayKey: input.dayKey, startMin: input.startMin, reemplazaId: repeticion?.reemplazaId,
              ...(input.assisted ? { origen: "COCO_PORTAL" } : {}) },
          },
        });

        yaReservado = round2(yaReservado + paquete.grams);
        creados.push(pickup);
      }
      return { pickup: creados[0], paquetes: creados, appointment };
  };
  return repeticion ? reservar(repeticion.tx) : prisma.$transaction(reservar, { isolationLevel: "Serializable", timeout: 15000 });
}

export async function cancelPickup(input: { id: string; actorId: string | null; reason: string; memberId?: string }) {
  const pickup = await prisma.pickupRequest.findUnique({ where: { id: input.id } });
  if (!pickup) throw notFound("Reserva inexistente");
  if (input.memberId && pickup.memberId !== input.memberId) throw notFound("Reserva inexistente");
  if (!OPEN_STATUSES.includes(pickup.status as (typeof OPEN_STATUSES)[number])) {
    throw conflict("PICKUP_NOT_OPEN", "Esa reserva ya está cerrada.");
  }

  if (pickup.pagoComunId) {
    if (!input.reason.trim()) throw unprocessable("CANCEL_REASON_REQUIRED", "Indicá el motivo de la cancelación.");
    const grupo = pickup.pagoComunId;
    return prisma.$transaction(async (tx) => {
      const hermanos = await tx.pickupRequest.findMany({
        where: { pagoComunId: grupo },
        select: { id: true, status: true, shipmentItem: { select: { shipment: { select: { status: true } } } } },
      });
      if (hermanos.some((p) => !OPEN_STATUSES.some((estado) => estado === p.status) ||
          (p.shipmentItem && p.shipmentItem.shipment.status !== "CANCELADO")))
        throw conflict("GRUPO_EN_DESPACHO", "Algún paquete ya está cerrado o en un traslado. Revisá los despachos del grupo antes de cancelar.");
      await tx.pickupRequest.updateMany({ where: { pagoComunId: grupo }, data: {
        status: "CANCELADA", canceledAt: new Date(), cancelReason: input.reason.trim(),
      } });
      await tx.auditLog.createMany({ data: hermanos.map((p) => ({
        action: "PICKUP_CANCEL", actorId: input.actorId, entity: "PickupRequest", entityId: p.id,
        payload: { reason: input.reason.trim(), pagoComunId: grupo },
      })) });
      return tx.pickupRequest.findUniqueOrThrow({ where: { id: pickup.id } });
    }, { isolationLevel: "Serializable" });
  }

  // Una reserva cargada en un traslado no se cancela por acá: si el paquete ya viaja, liberar el
  // cupo deja stock reservado a la vista y un envío que llega sin asiento. Se cancela el traslado.
  const enTraslado = await prisma.shipmentItem.findFirst({
    where: { pickupRequestId: pickup.id, shipment: { status: { in: ["PREPARACION", "DESPACHADO", "ENTREGADO"] } } },
    select: { shipment: { select: { code: true, status: true } } },
  });
  if (enTraslado)
    throw conflict(
      "PICKUP_EN_TRASLADO",
      `Está cargada en el traslado ${enTraslado.shipment.code} (${enTraslado.shipment.status.toLowerCase()}): no se cancela desde acá.`,
    );
  if (!input.reason.trim()) throw unprocessable("CANCEL_REASON_REQUIRED", "Hace falta el motivo de la cancelación.");

  return prisma.$transaction(async (tx) => {
    const updated = await tx.pickupRequest.update({
      where: { id: pickup.id, status: { in: [...OPEN_STATUSES] }, productos: { none: { entregadoAt: { not: null } } } },
      data: {
        status: "CANCELADA",
        canceledAt: new Date(),
        cancelReason: input.reason.trim(),
        // Se suelta el turno: `PickupRequest.appointmentId` es único y el horario tiene que quedar
        // libre para que el socio pueda volver a pedirlo.
        appointmentId: null,
      },
    });
    if (pickup.appointmentId) {
      await tx.appointment.update({
        where: { id: pickup.appointmentId },
        data: { status: "CANCELADO", canceledAt: new Date(), cancelReason: `Reserva cancelada: ${input.reason.trim()}` },
      });
    }
    await tx.auditLog.create({
      data: {
        actorId: input.actorId,
        action: "PICKUP_CANCEL",
        entity: "PickupRequest",
        entityId: pickup.id,
        payload: { reason: input.reason.trim() },
      },
    });
    return updated;
  });
}

/** El comprobante y el vencimiento se deciden bajo el mismo bloqueo del pedido que recibe el pago. */
export async function vencerReservasDelPago(tx: Prisma.TransactionClient, titularId: string, memberId?: string) {
  const socio = memberId ? Prisma.sql`AND "memberId" = ${memberId}` : Prisma.empty;
  const filas = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "PickupRequest" WHERE id = ${titularId} ${socio} FOR UPDATE`;
  if (!filas.length) throw notFound("Pedido inexistente");
  const pedido = await tx.pickupRequest.findUniqueOrThrow({
    where: { id: titularId },
    include: {
      shipmentItem: { select: { id: true } },
      paquetes: { select: { id: true, status: true, appointmentId: true, shipmentItem: { select: { id: true } } } },
      appointment: { select: { scheduledAt: true } },
      paymentProofs: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, createdAt: true, reviewedAt: true } },
    },
  });
  const paquetes = pedido.paquetes.length ? pedido.paquetes : [pedido];
  const ultimo = pedido.paymentProofs.at(0) ?? null;
  const pago = ultimo?.status ?? "PENDIENTE";
  const sinPago = pago === "PENDIENTE" || pago === "RECHAZADO";
  // Un pago abierto cubre el grupo completo, incluso si el club ya inició uno de los traslados.
  if (sinPago && paquetes.some((p) => p.shipmentItem)) return { vencidos: 0, motivo: null };
  const ahora = Date.now();
  const minutos = (ahora - pedido.createdAt.getTime()) / 60000;
  // El reloj del rechazo se cuenta desde el comprobante, no desde el pedido: si el club rechaza sobre el
  // final del plazo, el socio tiene que poder subir otro sin que el pedido se le caiga en la mano.
  const minutosComprobante = ultimo ? (ahora - inicioPlazo(pedido.createdAt, ultimo).getTime()) / 60000 : null;
  let vencidos = 0;
  let motivo: string | null = null;
  for (const p of paquetes) {
    const regla = vencimiento({ status: p.status, pago, minutos, minutosComprobante, enTraslado: !!p.shipmentItem });
    if (!regla.vence) continue;
    const actualizado = await tx.pickupRequest.updateMany({
      where: { id: p.id, status: { in: [...OPEN_STATUSES] }, shipmentItem: null, productos: { none: { entregadoAt: { not: null } } } },
      data: { status: "VENCIDA", canceledAt: new Date(), cancelReason: regla.motivo, appointmentId: null },
    });
    if (!actualizado.count) continue;
    if (p.appointmentId) await tx.appointment.updateMany({ where: { id: p.appointmentId }, data: { status: "CANCELADO" } });
    await tx.auditLog.create({ data: {
      action: "PICKUP_EXPIRE", entity: "PickupRequest", entityId: p.id,
      payload: { motivo: regla.motivo, turnoLiberado: !!p.appointmentId, horario: pedido.appointment?.scheduledAt.toISOString() },
    } });
    motivo = regla.motivo;
    vencidos++;
  }
  return { vencidos, motivo };
}

export async function expireStale() {
  const ahora = Date.now();
  const sinComprobante: Prisma.PaymentProofListRelationFilter = { none: { status: { in: ["APROBADO", "EN_REVISION"] } } };
  const candidatos = await prisma.pickupRequest.findMany({
    where: {
      status: { in: [...OPEN_STATUSES] }, shipmentItem: null,
      // Dos ventanas, y la regla pura decide en cada caso. La segunda incluye a los comprobantes
      // EN_REVISION a propósito: esperar al club no puede congelar stock para siempre.
      OR: [
        { createdAt: { lte: new Date(ahora - MINUTOS_SIN_COMPROBANTE * 60000) }, paymentProofs: sinComprobante,
          OR: [{ pagoComunId: null }, { pagoComun: { paymentProofs: sinComprobante } }] },
        { createdAt: { lte: new Date(ahora - DIAS_SIN_RETIRAR * 86400000) } },
      ],
    },
    select: { id: true, pagoComunId: true },
  });
  let vencidos = 0;
  for (const id of new Set(candidatos.map((p) => p.pagoComunId ?? p.id))) {
    const resultado = await prisma.$transaction((tx) => vencerReservasDelPago(tx, id));
    vencidos += resultado.vencidos;
  }
  return { vencidos };
}

export async function listPickups(soloMostrador = false) {
  await expireStale();
  const rows = await prisma.pickupRequest.findMany({
    where: { status: { in: [...OPEN_STATUSES] }, ...(soloMostrador && { deliveryMode: "RETIRO", member: { status: "ACTIVO" } }) },
    orderBy: { createdAt: "asc" },
    take: soloMostrador ? undefined : 40,
    include: {
      member: true,
      productos: { include: { lote: { select: { codigo: true } } } },
      appointment: { select: { scheduledAt: true } },
      // El desglose por variedad es lo que el mostrador imputa: sin esto la reserva dice «15 g» y no «de qué».
      // El id y la genética son lo que permite imputar cada variedad contra un lote de ESA genética.
      items: { select: { id: true, strainId: true, strainName: true, grams: true }, orderBy: { strainName: "asc" } },
    },
  });
  return rows.map((p) => ({
    id: p.id,
    memberId: p.memberId,
    legajo: p.member.legajo,
    memberName: `${p.member.lastName}, ${p.member.firstName}`,
    grams: Number(p.grams),
    productos: p.productos.map(l => ({ nombre: l.nombre, cantidad: Number(l.cantidad), unidad: l.unidad, codigo: l.lote.codigo, entregado: !!l.entregadoAt })),
    items: p.items.map((i) => ({ id: i.id, strainId: i.strainId, strainName: i.strainName, grams: Number(i.grams) })),
    status: p.status,
    aporteEstimado: p.aporteEstimado == null ? null : Number(p.aporteEstimado),
    appointmentId: p.appointmentId,
    pickupLabel: p.appointment
      ? `${dayKeyOf(p.appointment.scheduledAt).split("-").reverse().slice(0, 2).join("/")} · ${labelOf(p.appointment.scheduledAt)}`
      : null,
    pickupAt: p.appointment?.scheduledAt.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
    deliveryMode: p.deliveryMode,
    deliveryZona: p.deliveryZona,
    deliveryAddress: p.deliveryAddress,
    deliveryCostoArs: p.deliveryCostoArs == null ? null : Number(p.deliveryCostoArs),
  }));
}

/**
 * El mostrador sólo puede CONFIRMAR una reserva (o cancelarla con motivo).
 * "Retirada" no es un botón: lo marca la entrega real, en la misma transacción.
 */
type Confirmacion = {
  id: string;
  actorId: string;
  /** Excepción de ADMIN: confirmar sabiendo que el comprobante falta, con el motivo por escrito. */
  sinComprobante?: { rol: string; motivo: string } | null;
};
export function confirmPickup(input: Confirmacion) {
  return prisma.$transaction((tx) => confirmarEnTransaccion(tx, input));
}

export async function confirmarEnTransaccion(tx: Prisma.TransactionClient, input: Confirmacion) {
  const pickup = await tx.pickupRequest.findUnique({ where: { id: input.id } });
  if (!pickup) throw notFound("Reserva inexistente");
  if (pickup.status !== "SOLICITADA") throw conflict("PICKUP_NOT_PENDING", "Esa reserva ya fue confirmada o cerrada.");

  // Sin comprobante no se confirma: el club estaría dando por pagado un aporte que no puede rendir.
  // Un comprobante rechazado tampoco cuenta; hay que subir uno nuevo.
  const comprobante = await tx.paymentProof.findFirst({
    where: { pickupId: pickup.pagoComunId ?? pickup.id, status: { in: ["EN_REVISION", "APROBADO"] } },
    select: { id: true },
  });
  if (!comprobante) {
    // La excepción no es «un botón para saltear»: exige ADMIN, motivo escrito y queda en la auditoría.
    const forzado = input.sinComprobante;
    if (!puedeConfirmarSinComprobante(forzado?.rol, forzado?.motivo)) {
      throw conflict(
        "SIN_COMPROBANTE",
        "El pedido no tiene comprobante de la transferencia. Pedile al socio que lo suba antes de confirmar.",
      );
    }
  }
  const updated = await tx.pickupRequest.update({
    where: { id: pickup.id },
    data: { status: "CONFIRMADA", confirmedAt: new Date() },
  });
  if (pickup.appointmentId) {
    const appt = await tx.appointment.findUnique({ where: { id: pickup.appointmentId }, select: { status: true } });
    if (appt?.status === "PENDIENTE")
      await tx.appointment.update({ where: { id: pickup.appointmentId }, data: { status: "CONFIRMADO", operatorId: input.actorId } });
  }
  await tx.auditLog.create({
    data: { actorId: input.actorId, action: "PICKUP_CONFIRM", entity: "PickupRequest", entityId: pickup.id },
  });
  if (!comprobante) {
    await tx.auditLog.create({
      data: {
        actorId: input.actorId,
        action: "PICKUP_CONFIRM_SIN_COMPROBANTE",
        entity: "PickupRequest",
        entityId: pickup.id,
        payload: { motivo: input.sinComprobante?.motivo?.trim() ?? null },
      },
    });
  }
  return updated;
}
