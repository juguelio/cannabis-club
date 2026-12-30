import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { AppError, forbidden } from "@/lib/errors";
import { assertPost, privateJson } from "@/lib/coco/quality-server";
import { changeCommunications, communicationPreference, confirmation } from "@/lib/coco/communications-server";

const request = z.union([
  z.strictObject({ action: z.literal("consultar") }),
  confirmation.extend({ action: z.literal("cambiar") }),
]);
type Pass = { socio: string; usuario: string; version: number; identidad: Uint8Array };

// La Mac pide un pase nuevo incluso al confirmar. Nunca se acepta una cuenta
// indicada en la conversación ni la identidad de una consulta anterior.
async function validate(tx: Prisma.TransactionClient, id: string, p: Pass) {
  const [current] = await tx.$queryRaw<{ ok: boolean }[]>`
    SELECT true AS ok FROM coco_rele.habilitados h CROSS JOIN coco_rele.linea l
    WHERE h.socio=${p.socio} AND h.usuario=${p.usuario} AND h.version=${p.version}
      AND sha256(convert_to(${id}::text||'/'||l.linea||'/'||h.tel,'UTF8'))=${Buffer.from(p.identidad)}::bytea
      AND NOT EXISTS (SELECT FROM coco_rele.exclusion e WHERE e.socio=h.socio)
  `;
  if (!current?.ok) throw forbidden();
  return { id: p.usuario, memberId: p.socio, version: p.version, channel: "whatsapp" as const };
}

export async function POST(req: Request) {
  try {
    assertPost(req);
    const token = z.uuid().safeParse(req.headers.get("authorization")?.match(/^Bearer ([a-f0-9-]+)$/)?.[1]);
    if (!token.success) throw forbidden();
    const id = token.data;
    const cmd = request.parse(await req.json());
    const operation = cmd.action === "consultar" ? cmd.action : cmd.enabled ? "activar" : "desactivar";
    const [pass] = await prisma.$queryRaw<Pass[]>`
      DELETE FROM coco_rele.pase_avisos WHERE id=${id}::uuid AND vence>clock_timestamp() AND operacion=${operation}
        RETURNING socio,usuario,version,identidad
    `;
    if (!pass) throw forbidden();
    if (cmd.action === "consultar") {
      const actor = await validate(prisma, id, pass);
      return privateJson(await communicationPreference(actor.memberId, actor.version));
    }
    return privateJson(await changeCommunications((tx) => validate(tx, id, pass), cmd));
  } catch (e) {
    const status = e instanceof AppError ? e.status : e instanceof z.ZodError ? 400 : 503;
    return Response.json({ error: "COCO_AVISOS" }, { status, headers: { "Cache-Control": "private, no-store" } });
  }
}
