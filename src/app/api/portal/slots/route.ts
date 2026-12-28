import { requireMember } from "@/lib/auth";
import { fail, json } from "@/lib/http";
import { prisma } from "@/lib/db";
import { addDaysKey, buildSlots, calendarDays, dayKeyOf, slotInstant, type Rule } from "@/lib/appointments";
import { closedDayKeys } from "@/lib/closed-days";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const OPEN_DAYS = 10;

/** Grilla pública del socio: sólo horas libres, sin datos de otros turnos. */
export async function GET(req: Request) {
  try {
    const member = await requireMember();
    const url = new URL(req.url);
    const date = url.searchParams.get("date");
    const day = date && DAY.test(date) ? date : dayKeyOf(new Date());

    const today = dayKeyOf(new Date());
    const closed = await closedDayKeys(today, OPEN_DAYS + 1);
    const isClosed = closed.has(day);

    const [rules, appointments] = await Promise.all([
      prisma.scheduleRule.findMany({ orderBy: [{ weekday: "asc" }, { startMin: "asc" }] }),
      prisma.appointment.findMany({
        where: { scheduledAt: { gte: slotInstant(day, 0), lt: slotInstant(addDaysKey(day, 1), 0) } },
        select: { id: true, memberId: true, scheduledAt: true, status: true },
      }),
    ]);

    // Un día cerrado no ofrece horarios: el club no atiende, aunque la franja exista.
    const slots = isClosed ? [] : buildSlots(rules as Rule[], day, appointments);
    const mine = appointments.filter((a) => a.memberId === member.memberId && a.status !== "CANCELADO");
    // En el borrador, si hay un turno propio, el socio tiene que poder revisar
    // el horario real de retiro antes de confirmar. No se ofrecen otros ese día.
    const current = url.searchParams.get("coco") === "1" && mine.find(a =>
      a.status === "PENDIENTE" || a.status === "CONFIRMADO");
    const reserved = current && slots.find(s => !s.past && Date.parse(s.at) === current.scheduledAt.getTime());
    const ownSlot = reserved && current && !(await prisma.pickupRequest.findUnique({
      where: { appointmentId: current.id }, select: { id: true },
    })) ? reserved.startMin : null;

    // El selector muestra la semana completa: los días sin atención van atenuados, no escondidos.
    const days = calendarDays(rules as Rule[], closed, today, 7);

    return json({
      day,
      slots: slots.map((s) => ({ startMin: s.startMin, label: s.label, at: s.at, free: s.free, past: s.past, full: s.full })),
      days,
      closed: isClosed,
      alreadyBookedToday: mine.length > 0,
      ...(url.searchParams.get("coco") === "1" ? { ownSlot } : {}),
    });
  } catch (error) {
    return fail(error);
  }
}
