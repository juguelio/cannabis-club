import { qualityRequest } from "@/lib/coco/quality-server";

export async function POST(req: Request) {
  return qualityRequest(req, "ADMIN");
}
