import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { conflict, forbidden } from "@/lib/errors";
import { CONSENT_VERSION, grantConsent, revokeConsent } from "@/lib/privacy";
import type { CommunicationPreference } from "./communications";

export const confirmation = z.strictObject({
  enabled: z.boolean(),
  confirmed: z.literal(true),
  expires: z.number().int().positive(),
  offer: z.string().regex(/^[a-zA-Z0-9_-]{43}$/),
});
export type CommunicationActor = {
  id: string;
  memberId: string;
  version: number;
  channel: "portal" | "whatsapp";
};
type Tx = Prisma.TransactionClient;
const stale = () => conflict("PREFERENCIA_CAMBIO", "Volvé a consultar Mis comunicaciones antes de confirmar.");
const context = (version?: number): "coco_portal" | "coco_whatsapp" =>
  version === undefined ? "coco_portal" : "coco_whatsapp";

// El comprobante está ligado al canal, la cuenta, el consentimiento que se
// mostró y la opción contraria. Solo tiene sentido junto con una sesión o pase.
export async function communicationPreference(
  memberId: string,
  version?: number,
  tx: Tx = prisma,
  expires = Date.now() + 10 * 60_000,
): Promise<CommunicationPreference> {
  const records = await tx.consent.findMany({
    where: { memberId, purpose: "COMUNICACIONES" },
    orderBy: { id: "asc" },
    select: { id: true, version: true, grantedAt: true, revokedAt: true },
  });
  const enabled = records.some((r) => !r.revokedAt);
  const offer = createHmac("sha256", process.env.AUTH_SECRET!)
    .update(
      JSON.stringify([
        "coco-avisos-v1",
        memberId,
        context(version),
        version,
        CONSENT_VERSION,
        records,
        !enabled,
        expires,
      ]),
    )
    .digest("base64url");
  return { enabled, offer, expires };
}

export async function changeCommunications(
  authenticate: (tx: Tx) => Promise<CommunicationActor>,
  cmd: z.infer<typeof confirmation>,
) {
  return prisma
    .$transaction(
      async (tx) => {
        const actor = await authenticate(tx);
        const { memberId, id } = actor;
        const version = actor.channel === "whatsapp" ? actor.version : undefined;
        const user = await tx.user.findFirst({
          where: {
            id,
            memberId,
            role: "SOCIO",
            active: true,
            mustChangePassword: false,
            tokenVersion: actor.version,
            member: { status: "ACTIVO", verificationStatus: "VERIFICADO" },
          },
          select: { id: true },
        });
        if (!user) throw forbidden();
        const before = await communicationPreference(memberId, version, tx, cmd.expires);
        if (
          cmd.expires <= Date.now() ||
          cmd.enabled === before.enabled ||
          !timingSafeEqual(Buffer.from(cmd.offer), Buffer.from(before.offer))
        )
          throw stale();
        const origin = context(version);
        const input = {
          actorId: id,
          memberId,
          purpose: "COMUNICACIONES" as const,
          origin,
          note:
            (cmd.enabled ? "Alta" : "Baja") +
            " confirmada en COCO · " +
            (origin === "coco_portal" ? "Portal" : "WhatsApp"),
        };
        if (cmd.enabled) await grantConsent(input, tx);
        else await revokeConsent(input, tx);
        const current = await communicationPreference(memberId, version, tx);
        if (current.enabled !== cmd.enabled) throw stale();
        return current;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    )
    .catch((e) => {
      if (e instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(e.code)) throw stale();
      throw e;
    });
}
