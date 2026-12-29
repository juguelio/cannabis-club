// Se ejecuta dentro del puente de Hermes, antes de que se serialice el evento.
// Solo se entrega una referencia efímera por el canal autenticado de loopback.
// No usar la caché de archivos de Hermes ni copiar el contenido de mensajes citados.
const maxBytes = 16 * 1024 * 1024;
const direct = /^\d{5,22}@(s\.whatsapp\.net|lid)$/;
function encoded(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 32) return;
  return Buffer.from(bytes).toString("base64");
}

export function attachReference(event, msg) {
  if (event.isGroup || !direct.test(event.chatId) || !event.hasMedia) return;
  const kind=event.mediaType==="image"?"image":event.mediaType==="ptt"?"voice":event.mediaType==="audio"?"audio":null;
  if(!kind)return;
  const raw=msg.message;
  // Lista cerrada de mensajes normales. Nunca abrir envoltorios de visualización
  // única, contenido temporal ni otros tipos de WhatsApp.
  const item=kind==="image"?raw?.imageMessage:raw?.audioMessage??raw?.pttMessage;
  const info=item?.contextInfo;
  if (!item || raw.viewOnceMessage || raw.viewOnceMessageV2 || raw.viewOnceMessageV2Extension ||
      raw.ephemeralMessage || item.viewOnce || Number(info?.expiration)>0 || Number(msg.messageContextInfo?.expiration)>0) {
    event.cocoAttachment={kind,state:"private"};
    event.body="";
    return;
  }
  const size=Number(item.fileLength);
  const key=encoded(item.mediaKey);
  const sha=encoded(item.fileSha256);
  let path=item.directPath;
  if(!path && typeof item.url==="string"){
    try{
      const url=new URL(item.url);
      if(url.protocol==="https:" && url.hostname==="mmg.whatsapp.net")path=url.pathname+url.search;
    }catch{/* Sin una ruta válida no se descarga. */}
  }
  const caption=kind==="image" && typeof item.caption==="string"?item.caption.trim().slice(0,2000):"";
  event.cocoAttachment={kind,state:"failed",caption};
  if(size>maxBytes){event.cocoAttachment.state="large";return}
  if(!key || !sha || !validPath(path) || !Number.isSafeInteger(size) || size<=0)return;
  event.cocoAttachment={kind,state:"pending",caption,ref:{key,sha,path,size}};
}

export function validPath(value) {
  return typeof value==="string" && value.length<=4096 && /^\/[a-zA-Z0-9][a-zA-Z0-9._~!$&'()*+,;=:@?%/-]*$/.test(value);
}
