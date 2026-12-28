import { createHmac } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { AppError, forbidden } from "@/lib/errors";
import { assertPost, privateJson } from "@/lib/coco/quality-server";
import { choice, reserveVisit, visitWeek, type Visitor, type VisitTx } from "@/lib/coco/visit-server";
import type { VisitChoice } from "@/lib/coco/visits";

const request = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("agenda") }),
  choice.extend({ action: z.literal("reservar"), expires: z.number().int().positive(), offer: z.string().length(43) }),
]);

// Solo la conexión restringida de la Mac puede crear un pase. Se consume
// antes de reservar, incluso si la reserva falla. Nunca se recibe un teléfono,
// un identificador de socio ni contenido de la conversación por HTTP.
type Pass = { socio: string; usuario: string; version: number; identidad: Uint8Array };
async function validate(tx: VisitTx, id: string, pass: Pass): Promise<Visitor> {
  const [current] = await tx.$queryRaw<{ ok: boolean }[]>`
    SELECT true AS ok FROM coco_rele.habilitados h CROSS JOIN coco_rele.linea l
    WHERE h.socio=${pass.socio} AND h.usuario=${pass.usuario} AND h.version=${pass.version}
      AND sha256(convert_to(${id}::text||'/'||l.linea||'/'||h.tel,'UTF8'))=${Buffer.from(pass.identidad)}::bytea
      AND NOT EXISTS (SELECT FROM coco_rele.exclusion e WHERE e.socio=h.socio)
  `;
  if (!current?.ok) throw forbidden();
  return { id: pass.usuario, memberId: pass.socio, version: pass.version, channel: "WHATSAPP" };
}

// Cada horario ofrecido queda vinculado a la misma cuenta verificada y versión.
function proof(pass: Pass, slot: VisitChoice, expires: number) {
  return createHmac("sha256", process.env.AUTH_SECRET!)
    .update(
      JSON.stringify(["coco-visita-v1", pass.usuario, pass.socio, pass.version, slot.date, slot.startMin, expires]),
    )
    .digest("base64url");
}
export async function POST(req: Request) {
  try {
    assertPost(req);
    const token = z.uuid().safeParse(req.headers.get("authorization")?.match(/^Bearer ([a-f0-9-]+)$/)?.[1]);
    if (!token.success) throw forbidden();
    const cmd = request.parse(await req.json());
    const id = token.data;
    const [pass] = await prisma.$queryRaw<Pass[]>`
     DELETE FROM coco_rele.pase_turno WHERE id=${id}::uuid AND vence>clock_timestamp() AND operacion=${cmd.action}
       RETURNING usuario,socio,version,identidad
   `;
    if (!pass) throw forbidden();
    if (cmd.action === "agenda") {
      const actor = await validate(prisma, id, pass);
      const week = await visitWeek(actor.memberId);
      const expires = Date.now() + 15 * 60 * 1000;
      const offers = week.days.flatMap((d) =>
        d.slots.map((startMin) => proof(pass, { date: d.date, startMin }, expires)),
      );
      return privateJson({ ...week, expires, offers });
    }
    if (cmd.expires < Date.now() || cmd.offer !== proof(pass, cmd, cmd.expires)) throw forbidden();
    return privateJson(await reserveVisit((tx) => validate(tx, id, pass), cmd));
  } catch (e) {
    // Respuesta cerrada también en entornos que todavía no tienen el puente.
    const status = e instanceof AppError ? e.status : e instanceof z.ZodError ? 400 : 503;
    return Response.json(
      { error: e instanceof AppError ? e.code : "COCO_AGENDA" },
      { status, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
