import pg from "pg";
import { CompactEncrypt, base64url, compactDecrypt, importPKCS8 } from "jose";
import { setTimeout as wait } from "node:timers/promises";

// Una sola conexión directa, sin exponer HTTP en la Mac ni guardar claves de administradores en el contenedor.
export async function listen(config, handle, connected) {
  const secret = await importPKCS8(config.privateKey, "RSA-OAEP-256");
  const processRequest = async (db, row) => {
    const { plaintext } = await compactDecrypt(row.sobre, secret,
      { keyManagementAlgorithms: ["RSA-OAEP-256"], contentEncryptionAlgorithms: ["A256GCM"] });
    const packet = JSON.parse(new TextDecoder().decode(plaintext));
    const { id, body } = packet;
    const key = base64url.decode(packet.key);
    if (id !== row.id || key.length !== 32 || !body || body.action !== row.accion) return;
    const actor = { id: row.actor, name: row.nombre, role: row.rol };
    const response = await handle(id, body, actor);
    const answer = await new CompactEncrypt(new TextEncoder().encode(JSON.stringify({ id, ...response })))
      .setProtectedHeader({ alg: "dir", enc: "A256GCM" }).encrypt(key);
    await db.query("UPDATE coco_rele.buzon SET respuesta=$1 WHERE id=$2 AND respuesta IS NULL AND vence>now()", [answer, id]);
  };
  for (;;) {
    const db = new pg.Client({ ...config.database, ssl: { rejectUnauthorized: true }, keepAlive: true,
      keepAliveInitialDelayMillis: 10000, connectionTimeoutMillis: 12000, query_timeout: 12000, application_name: "coco-atencion" });
    let stopped = false, reading = false, rerun = false, disconnect;
    const poll = async () => {
      if (reading) { rerun = true; return; }
      reading = true;
      try {
        do {
          rerun = false;
          const { rows } = await db.query("SELECT * FROM coco_rele.buzon WHERE respuesta IS NULL AND vence > clock_timestamp() + interval '1 second' ORDER BY vence LIMIT 25");
          await Promise.all(rows.map(row => processRequest(db, row).catch(() => {})));
        } while (rerun && !stopped);
      } catch { stopped = true; }
      finally { reading = false; }
    };
    db.on("error", () => { stopped = true; });
    db.on("end", () => { stopped = true; });
    db.on("notification", () => { void poll(); });
    try {
      await db.connect();
      await db.query("LISTEN coco_club_v1");
      disconnect = connected?.(db);
      await poll();
      console.log("Conexión del Club disponible");
      while (!stopped) {
        for (let n = 0; n < 30 && !stopped; n++) await wait(1000);
        if (!stopped) await poll();
      }
    } catch { console.warn("Reintentando la conexión con el Club"); }
    finally { disconnect?.(); await db.end().catch(() => {}); }
    await wait(2000);
  }
}
