import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fail, json, clientIp } from "@/lib/http";

const MAX_BYTES = 3 * 1024 * 1024;
const MIMES = ["image/jpeg", "image/png", "image/webp"];

/**
 * Foto del lote de «Pens y extracciones».
 *
 * Mismo criterio que la foto del catálogo: el cuerpo es la imagen cruda (no multipart), así el límite se
 * controla antes de tocar la base. Cada cambio sube `fotoVersion` para invalidar la caché del navegador.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(["ADMIN", "OPERADOR"]);
    const { id } = await params;

    const mime = (req.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!MIMES.includes(mime)) return json({ error: "MIME_INVALIDO", message: "La foto tiene que ser JPG, PNG o WEBP." }, 400);

    const largo = Number(req.headers.get("content-length") ?? 0);
    if (largo > MAX_BYTES) return json({ error: "ARCHIVO_GRANDE", message: "La foto supera los 3 MB." }, 400);

    const bytes = Buffer.from(await req.arrayBuffer());
    if (!bytes.length) return json({ error: "ARCHIVO_VACIO", message: "La foto llegó vacía." }, 400);
    if (bytes.length > MAX_BYTES) return json({ error: "ARCHIVO_GRANDE", message: "La foto supera los 3 MB." }, 400);

    const lote = await prisma.loteProducto.findUnique({ where: { id }, select: { codigo: true } });
    if (!lote) return json({ error: "NO_ENCONTRADO", message: "Ese lote no existe." }, 404);

    const actualizado = await prisma.$transaction(async (tx) => {
      const l = await tx.loteProducto.update({
        where: { id },
        data: { fotoData: bytes, fotoMime: mime, fotoVersion: { increment: 1 } },
        select: { fotoVersion: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: "LOTE_FOTO",
          entity: "LoteProducto",
          entityId: id,
          ip: clientIp(req),
          payload: { codigo: lote.codigo, mime, bytes: bytes.length, version: l.fotoVersion },
        },
      });
      return l;
    });

    return json({ ok: true, version: actualizado.fotoVersion }, 201);
  } catch (error) {
    return fail(error);
  }
}

/** La foto se sirve con la versión en la URL: mientras no cambie, el navegador la guarda y no vuelve a pedirla. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rows = await prisma.$queryRaw<{ fotoMime: string | null; fotoVersion: number; fotoData: Buffer | null }[]>`
    SELECT "fotoMime", "fotoVersion", "fotoData" FROM "LoteProducto" WHERE id = ${id} LIMIT 1
  `;
  const foto = rows[0];
  if (!foto?.fotoData || !foto.fotoMime) return new Response("Sin foto", { status: 404 });

  const cuerpo = Buffer.from(foto.fotoData);
  return new Response(new Uint8Array(cuerpo), {
    headers: {
      "Content-Type": foto.fotoMime,
      "Content-Length": String(cuerpo.length),
      "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

/** Quitar la foto: vuelve el recuadro provisorio. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(["ADMIN", "OPERADOR"]);
    const { id } = await params;
    const lote = await prisma.loteProducto.findUnique({ where: { id }, select: { codigo: true } });
    if (!lote) return json({ error: "NO_ENCONTRADO", message: "Ese lote no existe." }, 404);

    await prisma.$transaction(async (tx) => {
      await tx.loteProducto.update({ where: { id }, data: { fotoData: null, fotoMime: null, fotoVersion: { increment: 1 } } });
      await tx.auditLog.create({
        data: { actorId: user.id, action: "LOTE_FOTO_DELETE", entity: "LoteProducto", entityId: id, ip: clientIp(req), payload: { codigo: lote.codigo } },
      });
    });

    return json({ ok: true });
  } catch (error) {
    return fail(error);
  }
}
