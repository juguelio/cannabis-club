// Proceso corto y limitado. Recibe la referencia por stdin, nunca como
// argumento, y no escribe al disco ni registra claves o direcciones.
import { createHash } from "node:crypto";
import { validPath } from "./bridge-attachment.mjs";

try {
  let json="";
  for await (const b of process.stdin) {
    json+=b;
    if(json.length>6200)throw Error();
  }
  const {key,sha,path,size,type}=JSON.parse(json);
  const mediaKey=Buffer.from(key,"base64");
  if(mediaKey.length!==32||!validPath(path)||!["image","audio"].includes(type)||
     !Number.isSafeInteger(size)||size<=0||size>16*1024*1024)throw Error();
  const {downloadContentFromMessage}=await import("/opt/hermes/scripts/whatsapp-bridge/node_modules/@whiskeysockets/baileys/lib/index.js");
  const request=globalThis.fetch;
  // Solamente el CDN de WhatsApp. No seguir redirecciones ni URLs de terceros.
  globalThis.fetch=(input,init)=>{
    const address=new URL(input);
    if(address.origin!=="https://mmg.whatsapp.net"||address.username||address.password)throw Error();
    return request(address,{...init,redirect:"error",signal:AbortSignal.timeout(18000)});
  };
  const stream=await downloadContentFromMessage({mediaKey,directPath:path},type,{host:"mmg.whatsapp.net"});
  const hash=createHash("sha256");
  const parts=[];
  let bytes=0;
  for await(const part of stream){
    bytes+=part.length;
    if(bytes>size)throw Error();
    hash.update(part);
    parts.push(part);
  }
  if(bytes!==size || hash.digest("base64")!==sha)throw Error();
  process.stdout.write(Buffer.concat(parts));
} catch {
  process.exitCode=1;
}
