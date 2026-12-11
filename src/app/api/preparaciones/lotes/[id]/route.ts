import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { body, route } from "@/lib/api";
import { conflict, notFound } from "@/lib/errors";
import { validarCambioLote, normalizarDescripcion } from "@/lib/lote-producto";

/**
 * Corregir los datos que el club cargó a mano en un lote de «Pens y extracciones».
 *
 * Se puede cambiar el código, el THC y la descripción. La **cantidad no** se toca desde acá: los gramos que
 * entran al stock son un asiento y se corrigen con un ajuste, no reescribiendo el número.
 */
const cambio = z.object({
  codigo: z.string().max(120).optional(),
  thcPct: z.number().min(0).max(100).nullable().optional(),
  descripcion: z.string().max(2000).nullable().optional(),
});

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireUser(["ADMIN", "OPERADOR"]);
  const data = await body(req, cambio);

  const problema = validarCambioLote(data);
  if (problema) throw conflict("LOTE_INVALIDO", problema);

  const lote = await prisma.loteProducto.findUnique({
    where: { id },
    select: { id: true, codigo: true, thcPct: true, descripcion: true, productoId: true },
  });
  if (!lote) throw notFound("Ese lote no existe.");

  const descripcion = normalizarDescripcion(data.descripcion);
  const despues = {
    codigo: data.codigo?.trim() ?? lote.codigo,
    thcPct: data.thcPct === undefined ? (lote.thcPct == null ? null : Number(lote.thcPct)) : data.thcPct,
    descripcion: descripcion === undefined ? lote.descripcion : descripcion,
  };

  try {
    await prisma.$transaction(async (tx) => {
      await tx.loteProducto.update({ where: { id }, data: despues });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: "LOTE_EDITADO",
          entity: "LoteProducto",
          entityId: id,
          payload: {
            antes: { codigo: lote.codigo, thcPct: lote.thcPct == null ? null : Number(lote.thcPct), descripcion: lote.descripcion },
            despues,
          },
        },
      });
    });
  } catch (error) {
    // El código es único entre todos los lotes: si choca, decirlo en vez de devolver un P2002 críptico.
    if (typeof error === "object" && error && "code" in error && (error as { code?: string }).code === "P2002")
      throw conflict("CODIGO_EN_USO", `Ya hay un lote con el código ${despues.codigo}. Elegí otro.`);
    throw error;
  }

  return { ok: true, ...despues };
});
