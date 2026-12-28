import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import { forbidden, conflict, unprocessable } from "../errors";
import { closedDayKeys, isClosedDay } from "../closed-days";
import {
  addDaysKey,
  buildSlots,
  calendarDays,
  dayKeyOf,
  evaluateBooking,
  labelOf,
  minutesToLabel,
  slotInstant,
  weekdayOfKey,
} from "../appointments";
import { visitDate, type VisitChoice, type VisitWeek, type VisitReceipt } from "./visits";

const daysAhead = 7;
export const choice = z.strictObject({
  date: z.iso.date(),
  startMin: z.number().int().min(0).max(1439),
  confirmed: z.literal(true),
});
const rulesOrder = [{ weekday: "asc" }, { startMin: "asc" }] as const;
const taken = {
  id: true,
  memberId: true,
  scheduledAt: true,
  status: true,
  dispensationId: true,
  pickup: { select: { id: true } },
} as const;

// Una lectura para toda la semana. El socio recibe solo sus turnos y los
// minutos que puede elegir. El resto de la agenda no sale del servidor.
export async function visitWeek(memberId: string): Promise<VisitWeek> {
  const now = new Date(),
    today = dayKeyOf(now);
  const [rules, closed, rows] = await Promise.all([
    prisma.scheduleRule.findMany({ orderBy: [...rulesOrder] }),
    closedDayKeys(today, daysAhead),
    prisma.appointment.findMany({
      where: {
        scheduledAt: { gte: slotInstant(today, 0), lt: slotInstant(addDaysKey(today, daysAhead), 0) },
        OR: [{ status: { not: "CANCELADO" } }, { memberId }],
      },
      select: taken,
    }),
  ]);
  const days = calendarDays(rules, closed, today, daysAhead);
  return {
    days: days.map(({ key: date, label, estado }, i) => {
      const title = (i === 0 ? "Hoy" : i === 1 ? "Mañana" : label) + " " + visitDate(date);
      const current = rows.filter((a) => dayKeyOf(a.scheduledAt) === date);
      const own = current.find((a) => a.memberId === memberId && a.status !== "CANCELADO");
      if (own)
        return {
          date,
          label: title,
          state: "mine",
          slots: [],
          mine: { time: labelOf(own.scheduledAt), status: own.status },
        };
      if (estado === "cerrado" || estado === "sin-franja") return { date, label: title, state: "closed", slots: [] };
      // No reutilizar turnos con historial de un pedido o una entrega.
      const held = new Set(
        current
          .filter((a) => a.memberId === memberId && (a.pickup || a.dispensationId))
          .map((a) => a.scheduledAt.getTime()),
      );
      const slots = buildSlots(rules, date, current, now)
        .filter((s) => !s.past && !s.full && !held.has(Date.parse(s.at)))
        .map((s) => s.startMin);
      return { date, label: title, state: slots.length ? "open" : "full", slots };
    }),
  };
}

export type Visitor = { memberId: string; id: string; channel: "WEB" | "WHATSAPP"; version?: number };
export type VisitTx = Prisma.TransactionClient;

export async function reserveVisit(
  check: (tx: VisitTx) => Promise<Visitor>,
  input: VisitChoice,
): Promise<VisitReceipt> {
  const { date, startMin } = input;
  const takenSlot = () => conflict("SLOT_FULL", "Ese horario dejó de estar disponible. Elegí otro turno.");
  try {
    return await prisma.$transaction(
      async (tx) => {
        const actor = await check(tx);
        const memberId = actor.memberId;
        const today = dayKeyOf(new Date());
        if (date < today || date >= addDaysKey(today, daysAhead))
          throw unprocessable("NO_SLOT", "Elegí un horario de los próximos 7 días.");
        const account = await tx.user.findFirst({
          where: {
            id: actor.id,
            memberId,
            role: "SOCIO",
            active: true,
            mustChangePassword: false,
            tokenVersion: actor.version,
            member: { status: "ACTIVO", verificationStatus: "VERIFICADO" },
          },
          select: { id: true },
        });
        if (!account) throw forbidden("Para reservar necesitás una cuenta activa y verificada.");
        if (await isClosedDay(tx, date)) throw unprocessable("DAY_CLOSED", "Ese día la sede está cerrada.");
        const rules = await tx.scheduleRule.findMany({
          where: { weekday: weekdayOfKey(date), active: true },
          orderBy: [...rulesOrder],
        });
        const rows = await tx.appointment.findMany({
          where: {
            scheduledAt: { gte: slotInstant(date, 0), lt: slotInstant(addDaysKey(date, 1), 0) },
            OR: [{ status: { not: "CANCELADO" } }, { memberId }],
          },
          select: taken,
        });
        const mine = rows.filter((r) => r.memberId === memberId);
        const at = slotInstant(date, startMin);
        const same = mine.find((a) => a.scheduledAt.getTime() === at.getTime());
        const time = minutesToLabel(startMin);
        if (same && (same.status === "PENDIENTE" || same.status === "CONFIRMADO") && at > new Date())
          return { date, time, status: same.status, existing: true };
        if (same && (same.pickup || same.dispensationId)) throw takenSlot();
        const result = evaluateBooking({
          dayKey: date,
          startMin,
          rules,
          appointments: rows,
          memberAppointments: mine,
          member: { status: "ACTIVO" },
        });
        if (!result.ok) {
          if (result.code === "SLOT_FULL") throw takenSlot();
          if (result.code === "DUPLICATE_DAY")
            throw conflict(result.code, "Ya tenés un turno ese día. Podés consultar Mis turnos.");
          throw unprocessable(result.code, result.message);
        }
        const rule = rules.find(
          (r) =>
            r.startMin <= startMin && r.endMin >= startMin + r.slotMin && (startMin - r.startMin) % r.slotMin === 0,
        );
        if (!rule) throw takenSlot();
        const data = {
          status: "PENDIENTE" as const,
          channel: actor.channel,
          createdById: actor.id,
          operatorId: null,
          durationMin: rule.slotMin,
          notes: "Visita a la sede reservada con Coco",
        };
        const appointment =
          same?.status === "CANCELADO"
            ? await tx.appointment.update({
                where: { id: same.id, status: "CANCELADO" },
                data: { ...data, canceledAt: null, cancelReason: null },
                select: { id: true },
              })
            : await tx.appointment.create({
                data: { ...data, memberId, scheduledAt: result.at },
                select: { id: true },
              });
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            action: "APPOINTMENT_CREATE",
            entity: "Appointment",
            entityId: appointment.id,
            payload: {
              memberId,
              scheduledAt: result.at.toISOString(),
              channel: actor.channel,
              source: "COCO",
              reactivated: !!same,
            },
          },
        });
        return { date, time, status: "PENDIENTE", existing: false };
      },
      { isolationLevel: "Serializable", timeout: 10000 },
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034", "P2025"].includes(error.code))
      throw takenSlot();
    throw error;
  }
}
