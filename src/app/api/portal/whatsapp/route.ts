import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { body, route } from "@/lib/api";
import { forbidden } from "@/lib/errors";
import { audit } from "@/lib/audit";

const RequestBody = z.strictObject({ accion: z.enum(["quitar", "permitir"]) });
const reply = (data: unknown) => Response.json(data, { headers: { "Cache-Control": "private, no-store" } });

// El portal solo gestiona la preferencia de su titular. No expone búsquedas por teléfono.
export const GET = route(async () => {
  const me = await requireMember();
  const [info] = await prisma.$queryRaw<unknown[]>`
    SELECT right(h.tel,4) AS fin, l.linea, e.socio IS NOT NULL AS excluido
    FROM (SELECT 1) AS ancla
    LEFT JOIN coco_rele.habilitados h ON h.usuario=${me.id} AND h.socio=${me.memberId}
      AND h.version=${me.tokenVersion}
    LEFT JOIN coco_rele.linea l ON l.linea IS DISTINCT FROM h.tel
    LEFT JOIN coco_rele.exclusion e ON e.socio=${me.memberId}
  `;
  return reply(info);
});

export const POST = route(async (req) => {
  const me = await requireMember();
  const origin = req.headers.get("origin");
  if (!origin || new URL(origin).host !== req.headers.get("host") || req.headers.get("sec-fetch-site")==="cross-site"
    || req.headers.get("content-type")?.split(";")[0] !== "application/json") throw forbidden();
  const { accion } = await body(req, RequestBody);
  const off = accion === "quitar";
  if (off) {
    await prisma.$executeRaw`INSERT INTO coco_rele.exclusion (socio) VALUES (${me.memberId}) ON CONFLICT DO NOTHING`;
  } else {
    await prisma.$executeRaw`DELETE FROM coco_rele.exclusion WHERE socio=${me.memberId}`;
  }
  await audit({ action: off ? "WHATSAPP_QUITAR" : "WHATSAPP_PERMITIR", entity: "Member", entityId: me.memberId, actorId: me.id });
  return reply({ ok: true });
});
