import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { forbidden } from "@/lib/errors";
import { fail } from "@/lib/http";
import { assertPost, privateJson } from "@/lib/coco/quality-server";
import { choice, reserveVisit } from "@/lib/coco/visit-server";

const request = choice.extend({ expectedAccount: z.string().min(1).max(100) });

export async function POST(req: Request) {
  try {
    assertPost(req);
    const session = await requireMember();
    const input = request.parse(await req.json());
    if (input.expectedAccount !== session.memberId) throw forbidden("Cambió la cuenta. Volvé a abrir tu portal.");
    const result = await reserveVisit(
      async () => ({ id: session.id, memberId: session.memberId, channel: "WEB", version: session.tokenVersion }),
      input,
    );
    return privateJson(result);
  } catch (error) {
    return fail(error);
  }
}
