import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { body, route } from "@/lib/api";
import { badRequest } from "@/lib/errors";
import { preciosDeClub } from "@/lib/precios";

const ingreso = z.object({ productoId: z.uuid(), codigo: z.string().trim().min(1).max(80),
  cantidad: z.number().positive().multipleOf(0.01).max(9999999), thcPct: z.number().min(0).max(100).nullable(), liberado: z.literal(true) });

export const POST = route(async req => {
  const actor = await requireUser(["ADMIN", "OPERADOR"]);
  const data = await body(req, ingreso);
  return prisma.$transaction(async tx => {
    const club = await tx.club.findUniqueOrThrow({ where: { id: "singleton" }, select: { precios: true } });
    const p = preciosDeClub(club).productos.find(p => p.id === data.productoId && p.activo);
    if (!p?.unidad) throw badRequest("PRODUCTO_INVALIDO", "Guardá la forma de entrega del producto en Precios y aportes.");
    if (p.unidad === "unidad" && !Number.isInteger(data.cantidad))
      throw badRequest("UNIDADES_ENTERAS", "Ingresá una cantidad entera de unidades.");
    const lote = await tx.loteProducto.create({ data: { codigo: data.codigo, productoId: data.productoId,
      unidad: p.unidad, cantidad: data.cantidad, thcPct: data.thcPct } });
    await tx.auditLog.create({ data: { actorId: actor.id, entity: "LoteProducto", entityId: lote.id,
      action: "INGRESO_PREPARACION", payload: { ...data, nombre: p.nombre, unidad: p.unidad } } });
    return { id: lote.id };
  });
});
