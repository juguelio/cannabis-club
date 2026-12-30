import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { forbidden } from "@/lib/errors";
import { fail } from "@/lib/http";
import { assertPost, privateJson } from "@/lib/coco/quality-server";
import { changeCommunications, confirmation } from "@/lib/coco/communications-server";

const request = confirmation.extend({ expectedAccount: z.string().min(1).max(100) });

export async function POST(req: Request) {
  try {
    assertPost(req);
    const user = await requireMember();
    const cmd = request.parse(await req.json());
    const version = user.tokenVersion;
    if (cmd.expectedAccount !== user.memberId || version === undefined) throw forbidden();
    return privateJson(
      await changeCommunications(
        async () => ({ id: user.id, memberId: user.memberId, version, channel: "portal" as const }),
        cmd,
      ),
    );
  } catch (error) {
    return fail(error);
  }
}
