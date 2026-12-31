import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { fail } from "@/lib/http";
import { allowed } from "@/lib/coco/quality";
import { assertPost, normalized, privateJson } from "@/lib/coco/quality-server";
import { summarize } from "@/lib/coco/quality-report";
import { isReview, orderExamples, orderReview, privateReview } from "@/lib/coco/web-review";
import { Prisma } from "@prisma/client";

const scope = z.enum(["ADMIN", "SOCIO"]);
const period = 86400000;
export async function GET(req: Request) {
  try {
    await requireUser(["ADMIN"]);
    const params = new URL(req.url).searchParams;
    const days = Number(z.enum(["7", "30"]).parse(params.get("days") ?? "7"));
    const profile = params.get("scope");
    const filter = profile ? { scope: scope.parse(profile) } : {};
    const now = new Date(),
      from = new Date(now.getTime() - days * period),
      previous = new Date(from.getTime() - days * period);
    const bucket = (gte: Date, lt: Date) =>
      prisma.cocoWebEvent.groupBy({
        by: ["scope", "question", "topic", "outcome", "vote", "wanted", "repeated", "revision"],
        where: { ...filter, createdAt: { gte, lt } },
        _count: { _all: true },
        _max: { createdAt: true },
      });
    const [rows, before, rules] = await Promise.all([
      bucket(from, now),
      bucket(previous, from),
      prisma.cocoWebRule.findMany({ where: filter }),
    ]);
    return privateJson(summarize(rows, before, rules, days, from));
  } catch (error) {
    return fail(error);
  }
}

const decision = z.strictObject({
  scope,
  question: z.union([normalized, z.enum([orderReview, privateReview])]),
  revision: z.number().int().nonnegative(),
  state: z.enum(["approved", "dismissed", "open"]),
  topic: z.string().max(24).optional(),
});
const changed = () =>
  conflict("COCO_REVISION", "Otra persona revisó esta pregunta. Actualizá la lista antes de decidir.");
export async function POST(req: Request) {
  try {
    const user = await requireUser(["ADMIN"]);
    assertPost(req);
    const input = decision.parse(await req.json().catch(() => null));
    const { scope, question, revision, state, topic } = input;
    if (state === "approved" ? isReview(question) || !allowed(scope, topic) : topic !== undefined)
      throw badRequest("COCO_TEMA", "Elegí una consulta disponible para ese perfil.");
    await prisma.$transaction(async (tx) => {
      const key = { scope, question };
      const current = await tx.cocoWebRule.findUnique({ where: { scope_question: key } });
      if ((current?.revision ?? 0) !== revision) throw changed();
      const where = question === orderReview ? { scope, question: { in: Object.keys(orderExamples) } }
        : question === privateReview ? {
          scope, question: null, OR: [{ outcome: { not: "answer" } }, { vote: "bad" }, { repeated: true }],
        } : key;
      if (!current && !(await tx.cocoWebEvent.findFirst({ where, select: { id: true } }))) throw notFound();
      if (!current && state === "open") throw changed();
      const data = { state, topic: topic ?? null };
      if (current) {
        const updated = await tx.cocoWebRule.updateMany({
          where: { ...key, revision },
          data: { ...data, revision: { increment: 1 } },
        });
        if (!updated.count) throw changed();
      } else await tx.cocoWebRule.create({ data: { ...key, ...data } });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: "COCO_WEB_REVIEW",
          entity: "CocoWebRule",
          payload: { scope, question, state, topic: topic ?? null, revision: revision + 1 },
        },
      });
    });
    return privateJson({ ok: true });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return fail(changed());
    return fail(error);
  }
}
