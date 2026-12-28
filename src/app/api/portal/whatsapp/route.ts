import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { body, route } from "@/lib/api";
import { conflict, forbidden } from "@/lib/errors";
import { audit } from "@/lib/audit";

const RequestBody = z.discriminatedUnion("accion", [
  z.strictObject({ accion: z.literal("iniciar"), acepto: z.literal(true) }),
  z.strictObject({ accion: z.literal("quitar") }),
]);

const reply = (data: unknown) => Response.json(data, {
  headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
});

// Siempre se identifica al socio por su sesión del portal. El cliente no elige un teléfono ni un legajo.
export const GET = route(async () => {
  const me = await requireMember();
  const [info] = await prisma.$queryRaw<unknown[]>`
    SELECT right(h.tel,4) AS fin, l.linea, v.confirmado,
           v.vence, v.socio IS NOT NULL AS existe
    FROM (SELECT 1) AS ancla
    LEFT JOIN coco_rele.habilitados h ON h.usuario=${me.id} AND h.socio=${me.memberId}
      AND h.version=${me.tokenVersion}
    LEFT JOIN coco_rele.linea l ON l.linea IS DISTINCT FROM h.tel
    LEFT JOIN coco_rele.vinculo v ON v.socio=${me.memberId} AND v.usuario=${me.id}
      AND v.version=${me.tokenVersion} AND v.vence>now()
  `;
  return reply(info);
});

export const POST = route(async (req) => {
  const me = await requireMember();
  const origin = req.headers.get("origin");
  if (!origin || new URL(origin).host !== req.headers.get("host") || req.headers.get("sec-fetch-site")==="cross-site"
    || req.headers.get("content-type")?.split(";")[0] !== "application/json") throw forbidden();
  const input = await body(req, RequestBody);
  if (input.accion === "quitar") {
    await prisma.$executeRaw`DELETE FROM coco_rele.vinculo WHERE socio=${me.memberId} AND usuario=${me.id}`;
    await audit({ action: "WHATSAPP_QUITAR", entity: "Member", entityId: me.memberId, actorId: me.id });
    return reply({ ok: true });
  }
  const code = randomBytes(12).toString("hex");
  const digest = createHash("sha256").update(code).digest("hex");
  const [request] = await prisma.$queryRaw<{ linea: string; vence: Date }[]>`
    INSERT INTO coco_rele.vinculo AS v (socio,usuario,version,linea,prueba,vence)
      SELECT h.socio,h.usuario,h.version,l.linea,${digest},now()+interval '10 minutes'
      FROM coco_rele.habilitados h CROSS JOIN coco_rele.linea l
      WHERE h.usuario=${me.id} AND h.socio=${me.memberId} AND h.version=${me.tokenVersion} AND l.linea<>h.tel
    ON CONFLICT (socio) DO UPDATE SET prueba=excluded.prueba, sesion=NULL, confirmado=NULL,
      usuario=excluded.usuario, version=excluded.version, linea=excluded.linea, creado=now(), vence=excluded.vence
      WHERE v.vence<=now() OR (v.confirmado IS NULL AND v.creado<now()-interval '15 seconds')
    RETURNING linea,vence
  `;
  if (!request) throw conflict("VINCULO_NO_DISPONIBLE", "No pudimos generar el código. Revisá el teléfono guardado y el estado de la conexión. Si acabás de pedir uno, esperá 15 segundos.");
  await audit({ action: "WHATSAPP_SOLICITAR", entity: "Member", entityId: me.memberId, actorId: me.id, payload: { version: 1 } });
  return reply({ ...request, mensaje: "VINCULAR " + code });
});
