import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ROLES_AGENDA } from "@/lib/roles";
import { fail, json } from "@/lib/http";
import { prisma } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { validarCambioFranja } from "@/lib/appointments";

const Body = z.object({
  capacity: z.number().int().min(1).max(20).optional(),
  active: z.boolean().optional(),
  startMin: z.number().int().min(0).max(1439).optional(),
  endMin: z.number().int().min(1).max(1440).optional(),
  slotMin: z.number().int().min(5).max(120).optional(),
});

/**
 * El club mueve la apertura, el cierre y la separación entre turnos desde Configuración › Agenda,
 * sin pasar por nosotros. Los turnos ya tomados no se borran: la franja sólo define qué horarios
 * se ofrecen de acá en adelante.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireUser(ROLES_AGENDA);
    const { id } = await ctx.params;
    const body = Body.parse(await req.json());
    const exists = await prisma.scheduleRule.findUnique({ where: { id } });
    if (!exists) throw notFound("Franja inexistente");

    const otras = await prisma.scheduleRule.findMany({
      where: { weekday: exists.weekday, NOT: { id } },
      select: { startMin: true, endMin: true },
    });
    const problema = validarCambioFranja(exists, body, otras);
    if (problema) throw badRequest(problema.code, problema.message);

    let rule;
    try {
      rule = await prisma.scheduleRule.update({ where: { id }, data: body });
    } catch (error) {
      // El índice único (weekday, startMin) choca si otra franja del día ya abre a esa hora.
      if ((error as { code?: string }).code === "P2002") {
        throw conflict("FRANJA_EXISTENTE", "Otra franja de ese día ya empieza a esa hora.");
      }
      throw error;
    }

    await prisma.auditLog.create({
      data: {
        actorId: session.id,
        action: "SCHEDULE_RULE_UPDATE",
        entity: "ScheduleRule",
        entityId: id,
        payload: {
          weekday: exists.weekday,
          from: {
            startMin: exists.startMin,
            endMin: exists.endMin,
            slotMin: exists.slotMin,
            capacity: exists.capacity,
            active: exists.active,
          },
          to: body,
        },
      },
    });
    return json({ rule });
  } catch (error) {
    return fail(error);
  }
}
