import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireMember, requireUser } from "@/lib/auth";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { fail } from "@/lib/http";
import { canConsult, memberAnswer } from "./member";
import { internalAnswer } from "./internal";
import { adminTopics, memberTopics, type Answer } from "./web";
import { allowed, safeQuestion, suggest, type Scope, type QualityAnswer } from "./quality";
import { expressionKey, hintQuestion, isMeaning, meaningQuestion } from "./language";
import { sharedExpression } from "./language-server";
import { contextLifetime } from "./portal";

export const normalized = z
  .string()
  .min(4)
  .max(90)
  .refine((q) => safeQuestion(q) === q);
const request = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("ask"),
    question: normalized.nullable(),
    match: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    topic: z.string().max(24).nullable(),
    repeated: z.boolean(),
  }),
  z.strictObject({
    action: z.literal("rate"),
    ticket: z.uuid(),
    vote: z.enum(["good", "bad"]),
    wanted: z.string().max(24).optional(),
  }),
]);
export function assertPost(req: Request) {
  const origin = req.headers.get("origin");
  if (
    req.headers.get("sec-fetch-site") === "cross-site" ||
    (origin && new URL(origin).host !== req.headers.get("host")) ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    Number(req.headers.get("content-length")) > 3000
  )
    throw forbidden();
}
export const privateJson = (value: unknown) =>
  Response.json(value, { headers: { "Cache-Control": "private, no-store" } });
const invalid = () => badRequest("COCO_TEMA", "Esa consulta no está disponible en este perfil.");

// La clave se deriva de un ticket aleatorio y de la sesión. Dos turnos de la misma
// persona no comparten ningún identificador en la tabla de calidad.
function eventId(ticket: string, user: string, scope: Scope) {
  return createHmac("sha256", process.env.AUTH_SECRET!)
    .update(JSON.stringify(["coco-web", scope, user, ticket]))
    .digest("hex");
}
export async function qualityRequest(req: Request, scope: Scope) {
  try {
    assertPost(req);
    const session = scope === "ADMIN" ? await requireUser(["ADMIN"]) : await requireMember();
    const payload = await req.json().catch(() => null);
    const { expectedAccount, ...rest } = z
      .object({ expectedAccount: z.string().max(100).optional() })
      .passthrough()
      .parse(payload);
    if (scope === "SOCIO") {
      if (!session.memberId || session.memberId !== expectedAccount || !(await canConsult(session.memberId)))
        throw forbidden();
    } else if (expectedAccount !== undefined) throw forbidden();
    const input = request.parse(rest);
    if (input.action === "rate") {
      if (input.wanted !== undefined && (input.vote !== "bad" || !allowed(scope, input.wanted))) throw invalid();
      const [changed] = await prisma.cocoWebEvent.updateManyAndReturn({
        where: { id: eventId(input.ticket, session.id, scope), scope, outcome: { not: "error" } },
        data: { vote: input.vote, wanted: input.wanted ?? null },
        select: { question: true, topic: true, revision: true, createdAt: true },
      });
      if (!changed) throw notFound("No encontramos esa respuesta.");
      if (scope === "SOCIO" && !changed.revision && changed.question && Date.now() - changed.createdAt.getTime() <= contextLifetime &&
          (!changed.topic || isMeaning(changed.topic))) {
        const key = expressionKey(changed.question);
        if (key) await sharedExpression(key, {
          member: session.memberId!, meaning: isMeaning(input.wanted) ? input.wanted : null,
          at: changed.createdAt.getTime(),
        });
      }
      return privateJson({ ok: true });
    }

    const { question, repeated } = input;
    if (input.topic !== null && !allowed(scope, input.topic)) throw invalid();
    // Los accesos directos y las consultas que incluyen una referencia privada
    // no se pueden reasignar. Una regla nunca equivale a una respuesta precargada.
    const rule = question
      ? await prisma.cocoWebRule.findUnique({ where: { scope_question: { scope, question } } }).catch(() => null)
      : null;
    const key = scope === "SOCIO" && !rule && question && input.topic === null ? expressionKey(question) : undefined;
    const chosen = rule?.state === "approved" && allowed(scope, rule.topic) ? rule.topic : input.topic;
    const learned = scope==="SOCIO" && (key || input.match || chosen) ? await sharedExpression(key,undefined,{
      match:rule?.state==="approved"?undefined:input.match, topic:chosen,
    }) : undefined;
    const lesson=learned?.lesson;
    const topic = lesson?.topic ?? (lesson?.reply ? null : chosen ?? learned?.direct ?? null);
    const ticket = randomUUID();
    async function record(outcome: string) {
      return prisma.cocoWebEvent
        .create({
          data: {
            id: eventId(ticket, session.id, scope),
            scope,
            question,
            topic,
            outcome,
            repeated,
            revision: rule?.revision ?? 0,
          },
          select: { id: true },
        })
        .then(() => ticket)
        .catch(() => undefined);
    }
    if (lesson?.paused) return privateJson({answer:{title:"Tema en pausa",text:"Esta consulta está en pausa. Podés pedir ayuda al equipo del Club."}});
    const clarify = !!key && !topic && !lesson?.reply && !learned?.blocked;
    const suggestion = clarify ? learned?.hint : question ? suggest(question, scope) : null;
    let answer: Answer;
    try {
      if(lesson?.reply) answer=lesson.reply;
      else if (topic === null) {
        answer = {
          title: "¿Qué querés consultar?",
          text: clarify ? (learned?.hint ? hintQuestion(learned.hint) : meaningQuestion)
            : suggestion
            ? "No estoy seguro de haber entendido. Podés probar con esta opción o elegir otro tema."
            : "Todavía no reconozco esa pregunta. Elegí el tema que más se acerque o escribilo de otra forma.",
        };
      } else if (scope === "ADMIN") answer = await internalAnswer({ topic: z.enum(adminTopics).parse(topic) });
      else answer = await memberAnswer(session.memberId!, z.enum(memberTopics).parse(topic));
    } catch (error) {
      await record("error");
      throw error;
    }
    const response: QualityAnswer = {
      answer,
      topic: topic ?? undefined,
      ticket: await record(topic || lesson?.reply ? "answer" : "miss"),
      unknown: !topic && !lesson?.reply,
      clarify,
      interpreted: !!learned?.direct,
      suggestion: topic || lesson?.reply ? undefined : (suggestion ?? undefined),
    };
    return privateJson(response);
  } catch (error) {
    return fail(error);
  }
}
