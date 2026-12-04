import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { z } from "zod";
import { body, route } from "@/lib/api";
import { clientIp } from "@/lib/http";
import { badRequest } from "@/lib/errors";
import { preciosDeClub, validarPrecios } from "@/lib/precios";

/**
 * Precios y aportes del club: membresías, envíos y productos.
 * Guardar acá también deja el `aportePorGramo` que usa la cuenta corriente en cada entrega.
 */
export const PATCH = route(async (req) => {
  const actor = await requireUser(["ADMIN"]);
  // La forma fina la valida `validarPrecios`, que es pura y testeable; acá sólo se pide un objeto.
  const input = await body(req, z.record(z.string(), z.unknown()));
  const r = validarPrecios(input);
  if (!r.ok) throw badRequest("PRECIOS_INVALIDOS", r.error);

  const anterior = await prisma.club.findUniqueOrThrow({ where: { id: "singleton" }, select: { precios: true } });
  const previos = preciosDeClub(anterior).productos;
  for (const producto of r.precios.productos) {
    producto.id ??= previos.find(p => p.nombre === producto.nombre)?.id ?? crypto.randomUUID();
    if (!z.uuid().safeParse(producto.id).success) throw badRequest("ID_PRODUCTO", "Identificador de producto inválido.");
  }
  if (new Set(r.precios.productos.map(p => p.id)).size !== r.precios.productos.length)
    throw badRequest("ID_PRODUCTO", "Hay productos repetidos.");

  const club = await prisma.club.update({
    where: { id: "singleton" },
    data: { precios: r.precios, aportePorGramo: r.aportePorGramo },
    select: { precios: true, aportePorGramo: true },
  });
  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: "CLUB_UPDATE",
      entity: "Club",
      entityId: "singleton",
      ip: clientIp(req),
      payload: { precios: true, aportePorGramo: r.aportePorGramo == null ? null : Number(r.aportePorGramo) },
    },
  });
  return { ok: true, precios: club.precios, aportePorGramo: club.aportePorGramo == null ? null : Number(club.aportePorGramo) };
});
