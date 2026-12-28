import { base64url, CompactEncrypt, compactDecrypt, importSPKI } from "jose";
import { api, ApiError } from "../client";

let publicKey: CryptoKey | undefined;
// Cada petición lleva una clave efímera de respuesta. El servidor del Club no recibe texto ni QR en claro.
export async function cocoApi<T = unknown>(url: string, init?: { body: Record<string, unknown> }): Promise<T> {
  const query = Object.fromEntries(new URL(url, window.location.origin).searchParams);
  const body = init?.body ?? { ...query, action: "inbox" };
  publicKey ??= await importSPKI((await api<{ key: string }>("/api/coco")).key, "RSA-OAEP-256");
  const id = crypto.randomUUID();
  const key = crypto.getRandomValues(new Uint8Array(32));
  const packet = { id, body, key: base64url.encode(key), at: Date.now() };
  const envelope = await new CompactEncrypt(new TextEncoder().encode(JSON.stringify(packet)))
    .setProtectedHeader({ alg: "RSA-OAEP-256", enc: "A256GCM" }).encrypt(publicKey);
  try {
    const { answer } = await api<{ answer: string }>("/api/coco", { body: { id, action: body.action, envelope } });
    const plain = await compactDecrypt(answer, key, { keyManagementAlgorithms: ["dir"], contentEncryptionAlgorithms: ["A256GCM"] });
    const result = JSON.parse(new TextDecoder().decode(plain.plaintext));
    if (result.id !== id) throw Error("Respuesta inválida del motor local.");
    if (result.error) throw new ApiError("COCO", result.error, 409);
    return result.value as T;
  } catch (err) {
    publicKey = undefined;
    if (err instanceof ApiError) throw err;
    throw Error("No se pudo abrir la respuesta de la Mac. Volvé a intentar.");
  }
}
