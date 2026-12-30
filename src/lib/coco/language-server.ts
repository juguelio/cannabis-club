import "server-only";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { base64url, CompactEncrypt, compactDecrypt, importSPKI } from "jose";
import { prisma } from "@/lib/db";
import { expressionKey, isMeaning, type Interpretation, type Meaning } from "./language";

// El servidor usa el buzón cifrado ya instalado. La acción no está expuesta
// en /api/coco. Solo se envía una clave de vocabulario y, si hubo aclaración,
// una referencia diferente por expresión para no contar dos veces al socio.
type Vote = { member: string; meaning: Meaning | null; at: number };
export async function sharedExpression(key: string, vote?: Vote): Promise<Interpretation | undefined> {
  if (!key || expressionKey(key) !== key) return;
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
    const body = { action: "vocabulary", key, signal };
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
