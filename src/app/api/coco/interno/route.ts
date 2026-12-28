import { requireUser } from "@/lib/auth";
import { forbidden } from "@/lib/errors";
import { fail } from "@/lib/http";
import { adminQuery } from "@/lib/coco/web";
import { internalAnswer } from "@/lib/coco/internal";

export async function POST(req: Request) {
  try {
    await requireUser(["ADMIN"]);
    if (
      req.headers.get("sec-fetch-site") === "cross-site" ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      throw forbidden();
    const query = adminQuery.parse(await req.json());
    return Response.json(await internalAnswer(query), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return fail(error);
  }
}
