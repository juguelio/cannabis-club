import { requireUser } from "@/lib/auth";
import { route } from "@/lib/api";
import { entregarPreparaciones } from "@/lib/preparaciones";

export const POST = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireUser(["ADMIN", "OPERADOR", "DISPENSADOR"]);
  return entregarPreparaciones(id, actor.id);
});
