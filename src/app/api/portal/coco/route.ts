import { requireMember } from "@/lib/auth";
import { forbidden } from "@/lib/errors";
import { fail } from "@/lib/http";
import { memberQuery } from "@/lib/coco/web";
import { memberAnswer } from "@/lib/coco/member";

export async function POST(req: Request) {
  try {
    const session = await requireMember();
    if (
      req.headers.get("sec-fetch-site") === "cross-site" ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      throw forbidden();
    const q = memberQuery.parse(await req.json());
    if (q.expectedAccount !== session.memberId) throw forbidden("Cambió la cuenta. Volvé a abrir tu portal.");
    return Response.json(await memberAnswer(session.memberId, q.topic), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return fail(error);
  }
}
