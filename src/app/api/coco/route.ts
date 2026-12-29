import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppError, forbidden } from "@/lib/errors";
import { operatorActions } from "@/lib/coco/rules";

export const runtime = "nodejs";
export const maxDuration = 30;
const noStore = { "Cache-Control": "private, no-store" };
function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: noStore });
}
function failure(e: unknown) {
  if (e instanceof AppError) return reply({ message: e.message }, e.status);
  return reply({ message: "La Mac de COCO no está disponible. Revisá la conexión y el estado de Docker." }, 503);
}
const command = z.object({
  id: z.uuid(), action: z.enum(["inbox", "media", "qr", "cancelQR", "take", "release", "send", "pause", "configure", "read", "removeTest", "simulate", "chatMode", "suggest", "feedback", "decide"]),
  envelope: z.string().min(100).max(180000).regex(/^[A-Za-z0-9_.-]+$/),
});

// La clave privada y el contenido pertenecen únicamente a la Mac y al navegador del equipo.
export async function GET() {
  try {
    await requireUser(["ADMIN", "OPERADOR"]);
    const [row] = await prisma.$queryRaw<{ key: string }[]>`SELECT clave AS key FROM coco_rele.nodo WHERE id = 1`;
    if (!row) throw Error();
    return reply(row);
  } catch (err) { return failure(err); }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["ADMIN", "OPERADOR"]);
    const origin = req.headers.get("origin");
    if ((origin && new URL(origin).host !== req.headers.get("host")) || req.headers.get("sec-fetch-site") === "cross-site") throw forbidden();
    if (req.headers.get("content-type")?.split(";")[0] !== "application/json" || Number(req.headers.get("content-length")) > 185000) throw forbidden();
    const parsed = command.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return reply({ message: "Solicitud de COCO inválida." }, 400);
    const { id, envelope, action } = parsed.data;
    if (user.role === "OPERADOR" && !operatorActions.includes(action)) throw forbidden();
    await prisma.$executeRaw`INSERT INTO coco_rele.buzon (id, actor, nombre, rol, accion, sobre)
      VALUES (${id}::uuid,${user.id},${user.name},${user.role},${action},${envelope})`;
    try {
      const until = Date.now() + 11500;
      let delay = 90;
      while (Date.now() < until) {
        await new Promise(resolve => setTimeout(resolve, delay));
        const [row] = await prisma.$queryRaw<{ answer: string | null }[]>`SELECT respuesta AS answer FROM coco_rele.buzon WHERE id=${id}::uuid`;
        if (!row) break;
        if (row.answer) return reply(row);
        delay = Math.min(delay * 2, 850);
      }
      throw Error();
    } finally {
      await prisma.$executeRaw`DELETE FROM coco_rele.buzon WHERE id=${id}::uuid`.catch(() => {});
    }
  } catch (err) { return failure(err); }
}
