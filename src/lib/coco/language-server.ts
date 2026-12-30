import "server-only";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { base64url, CompactEncrypt, compactDecrypt, importSPKI } from "jose";
import { prisma } from "@/lib/db";
import { expressionKey, isMeaning, type Interpretation, type Meaning } from "./language";
import { z } from "zod";
import { memberTopics } from "./web";

// El servidor usa el buzón cifrado ya instalado. La acción no está expuesta
// en /api/coco. La consulta de catálogo lleva un tema y/o la huella de la
// frase. Cada aclaración usa una referencia diferente por expresión.
type Vote = { member: string; meaning: Meaning | null; at: number };
type Lookup = { match?: string; topic: string | null };
const publication = z.object({
  paused:z.boolean().optional(),
  topic:z.enum(memberTopics).exclude(["armar"]).optional(),
  reply:z.object({title:z.string().max(1000),text:z.string().max(1000)}).optional(),
});
type Result = Interpretation & {lesson?:z.infer<typeof publication>};
export async function sharedExpression(key?: string, vote?: Vote, lookup?: Lookup): Promise<Result | undefined> {
  if (key ? expressionKey(key) !== key : !lookup || vote) return;
  const id = randomUUID();
  let submitted = false;
  try {
    const [relay] = await prisma.$queryRaw<{ ready: boolean }[]>
      `SELECT to_regclass('coco_rele.nodo') IS NOT NULL AS ready`;
    if (!relay?.ready) return;
    const [node] = await prisma.$queryRaw<{ key: string }[]>`SELECT clave AS key FROM coco_rele.nodo WHERE id=1`;
    if (!node) return;
    const publicKey = await importSPKI(node.key, "RSA-OAEP-256");
    const secret = randomBytes(32);
    const signal = vote && {
      origin: createHmac("sha256", process.env.AUTH_SECRET!)
        .update(JSON.stringify(["coco-expresion", key, vote.member])).digest("hex"),
      meaning: vote.meaning,
      at: vote.at,
    };
    const body = { action: "vocabulary", key, signal, lookup };
    const packet = { id, body, key: base64url.encode(secret) };
    const envelope = await new CompactEncrypt(new TextEncoder().encode(JSON.stringify(packet)))
      .setProtectedHeader({ alg: "RSA-OAEP-256", enc: "A256GCM" }).encrypt(publicKey);
    await prisma.$executeRaw`INSERT INTO coco_rele.buzon (id,actor,nombre,rol,accion,sobre)
      VALUES (${id}::uuid,'coco-vocabulario','Portal','OPERADOR','vocabulary',${envelope})`;
    submitted = true;
    for (const delay of [80, 160, 320, 480]) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      const [row] = await prisma.$queryRaw<{ answer: string | null }[]>`
        SELECT respuesta AS answer FROM coco_rele.buzon WHERE id=${id}::uuid`;
      if (!row) return;
      if (!row.answer) continue;
      const { plaintext } = await compactDecrypt(row.answer, secret, {
        keyManagementAlgorithms: ["dir"], contentEncryptionAlgorithms: ["A256GCM"],
      });
      const result = JSON.parse(new TextDecoder().decode(plaintext));
      if (result.id !== id || !result.value) return;
      const { direct, hint, blocked, conflict } = result.value;
      const lesson=publication.safeParse(result.value.lesson);
      if (lesson.success && (lesson.data.paused || lesson.data.reply || lesson.data.topic)) {
        return {lesson:lesson.data,direct:isMeaning(direct)&&direct===lesson.data.topic?direct:undefined};
      }
      if (blocked || conflict) return { blocked: !!blocked, conflict: !!conflict };
      return { direct: isMeaning(direct) ? direct : undefined, hint: isMeaning(hint) ? hint : undefined };
    }
  } catch {
    // La interpretación habitual del portal funciona aunque la Mac no esté conectada.
    return;
  } finally {
    if (submitted) await prisma.$executeRaw`DELETE FROM coco_rele.buzon WHERE id=${id}::uuid`.catch(() => {});
  }
}
