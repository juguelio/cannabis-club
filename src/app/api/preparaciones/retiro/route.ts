import { z } from "zod";
import { body, route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { retiroEnMostrador } from "@/lib/preparaciones";

const retiro = z.object({ memberId: z.string().min(1), intento: z.uuid(), productoId: z.uuid(), cantidad: z.number().positive().multipleOf(0.01) });

export const POST = route(async req => {
  const actor = await requireUser(["ADMIN", "OPERADOR", "DISPENSADOR"]);
  return retiroEnMostrador(await body(req, retiro), actor.id);
});
