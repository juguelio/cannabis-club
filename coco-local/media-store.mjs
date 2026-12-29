import {maxBytes,maxOutput,prepareMedia} from "./attachment.mjs";
import {redact} from "./socios.mjs";

// La respuesta cifrada se transmite en partes, siempre con la sesión del
// administrador u operador. Las referencias del CDN nunca salen de la Mac.
export const retentionDays=7;
const chunkSize=512*1024;
const limit=32;
const types=new Set(["image","voice","audio"]);
export const isAudio=kind=>kind==="voice" || kind==="audio";
export class MediaStore {
  constructor(store){
    this.store=store;
    this.db=store.db;
    this.read=prepareMedia;
    this.queue=[];
    this.speechQueue=new Set();
    this.db.exec(`
      PRAGMA foreign_keys=ON;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS media (message TEXT PRIMARY KEY REFERENCES msg(id) ON DELETE CASCADE,
        expires INTEGER NOT NULL, state TEXT NOT NULL, info BLOB NOT NULL);
      CREATE INDEX IF NOT EXISTS media_expires ON media(expires);
      CREATE TABLE IF NOT EXISTS media_part (message TEXT REFERENCES media(message) ON DELETE CASCADE,
        part INTEGER NOT NULL, data BLOB NOT NULL,PRIMARY KEY(message,part));
      UPDATE media SET state='failed' WHERE state='pending';
    `);
    this.purge();
  }
  purge(now=Date.now()){
    const {changes}=this.db.prepare("DELETE FROM media WHERE expires<=?").run(now);
    if(changes)this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  }
  // Al reiniciar se completa la transcripción de los audios vigentes.
  // Esta cola no genera mensajes ni cambia el estado de los chats.
  enableSpeech(recognize){
    this.recognize=recognize;
    const files=this.db.prepare("SELECT message,info FROM media WHERE state='ready' AND expires>? ORDER BY expires DESC");
    for(const {message,info} of files.iterate(Date.now())){
      try{
        const file=this.store.open(info,"media/"+message);
        if(isAudio(file.kind) && (!file.speech || file.speech==="pending"))this.scheduleSpeech(message);
      }catch{ /* Una copia dañada no debe bloquear la bandeja. */ }
    }
  }
  scheduleSpeech(id){
    if(!this.recognize)return;
    this.speechQueue.add(id);
    queueMicrotask(()=>{void this.drainSpeech()});
  }
  async drainSpeech(){
    if(this.speaking)return this.speaking;
    this.speaking=this.runSpeech().finally(()=>{
      this.speaking=null;
      if(this.speechQueue.size)void this.drainSpeech();
    });
    return this.speaking;
  }
  async runSpeech(){
    for(const id of this.speechQueue){
      try{
        const row=this.db.prepare("SELECT info FROM media WHERE message=? AND expires>? AND state='ready'").get(id,Date.now());
        if(!row)continue;
        const file=this.store.open(row.info,"media/"+id);
        if(!isAudio(file.kind) || (file.speech && file.speech!=="pending"))continue;
        let result={speech:"failed"};
        try{
          const parts=[];
          for(const {part,data} of this.db.prepare("SELECT part,data FROM media_part WHERE message=? ORDER BY part").iterate(id)){
            if(part!==parts.length)throw Error();
            parts.push(Buffer.from(this.store.open(data,"media/"+id+"/"+part),"base64"));
          }
          const audio=Buffer.concat(parts);
          if(parts.length!==file.parts || audio.length!==file.size || audio.length>maxOutput)throw Error();
          const answer=await this.recognize(audio);
          const value=answer?.transcript;
          if(answer?.speech==="ready" && typeof value==="string" && value.trim() && value.length<=8000){
            result={speech:"ready",transcript:redact(value.trim())};
          }else if(answer?.speech==="unclear")result={speech:"unclear"};
        }catch{/* El audio sigue disponible aunque no se entienda. */}
        const info=this.store.seal({...file,...result},"media/"+id);
        this.db.prepare("UPDATE media SET info=? WHERE message=? AND expires>? AND state='ready'").run(info,id,Date.now());
      }catch{ /* Una falla de voz no puede detener la recepción. */ }
      finally{this.speechQueue.delete(id)}
    }
  }
  add(id,at,attachment){
    if(!attachment || !types.has(attachment.kind))return;
    const {kind,ref,state}=attachment;
    const expires=at+retentionDays*86400000;
    if(expires<=Date.now()||state==="private")return;
    const pending=state==="pending" && ref && ref.size>0 && ref.size<=maxBytes && this.queue.length<limit;
    const caption=kind==="image" && typeof attachment.caption==="string"?attachment.caption.slice(0,2000):"";
    const info=this.store.seal({kind,caption},"media/"+id);
    this.db.prepare("INSERT INTO media(message,expires,state,info) VALUES(?,?,?,?)")
      .run(id,expires,pending?"pending":state==="large"?"large":"failed",info);
    if(pending){
      this.queue.push({id,kind,ref,caption,expires});
      // Ceder el bucle para que la transacción del mensaje se confirme primero.
      queueMicrotask(()=>{void this.drain()});
    }
  }
  async drain(){
    if(this.working)return this.working;
    this.working=this.run().finally(()=>{this.working=null;if(this.queue.length)void this.drain()});
    return this.working;
  }
  async run(){
    while(this.queue.length){
      const {id,kind,ref,caption,expires}=this.queue.shift();
      try{
        if(expires<=Date.now()||!this.db.prepare("SELECT 1 FROM media WHERE message=?").get(id))continue;
        const {bytes,thumbnail}=await this.read({kind,ref});
        if(!bytes?.length || bytes.length>maxOutput || (kind==="image" && (!thumbnail?.length || thumbnail.length>128*1024)))throw Error();
        if(expires<=Date.now())continue;
        this.store.transaction(()=>{
          const parts=Math.ceil(bytes.length/chunkSize);
          const speech=this.recognize && isAudio(kind) ? "pending" : undefined;
          const info=this.store.seal({kind,caption,parts,size:bytes.length,speech},"media/"+id);
          const changed=this.db.prepare("UPDATE media SET state='ready',info=? WHERE message=? AND state='pending'").run(info,id);
          if(!changed.changes)return;
          const insert=this.db.prepare("INSERT INTO media_part(message,part,data) VALUES(?,?,?)");
          const write=(part,buffer)=>insert.run(id,part,this.store.seal(buffer.toString("base64"),"media/"+id+"/"+part));
          if(kind==="image")write(-1,thumbnail);
          for(let i=0;i<parts;i++)write(i,bytes.subarray(i*chunkSize,(i+1)*chunkSize));
        });
        if(isAudio(kind))this.scheduleSpeech(id);
      }catch{
        try{this.db.prepare("UPDATE media SET state='failed' WHERE message=?").run(id)}catch{/* Nunca frenar la recepción de texto. */}
      }
    }
  }
  info(message,kind,privateMedia){
    if(!types.has(kind))return;
    if(privateMedia)return {kind,state:"private"};
    const row=this.db.prepare("SELECT expires,state,info FROM media WHERE message=? AND expires>?").get(message,Date.now());
    if(!row)return {kind,state:"expired"};
    try{
      const file=this.store.open(row.info,"media/"+message);
      if(this.speechQueue.has(message))file.speech="pending";
      return {...file,state:row.state,expires:row.expires};
    }catch{return {kind,state:"failed"}}
  }
  get({chatId,messageId,part}){
    if(typeof chatId!=="string" || typeof messageId!=="string" || !Number.isInteger(part) || part< -1 || part>=Math.ceil(maxOutput/chunkSize))return;
    const row=this.db.prepare("SELECT p.data FROM media_part p JOIN media f ON f.message=p.message JOIN msg m ON m.id=p.message WHERE p.message=? AND p.part=? AND m.chat=? AND f.state='ready' AND f.expires>?").get(messageId,part,chatId,Date.now());
    if(!row)return;
    return {data:this.store.open(row.data,"media/"+messageId+"/"+part)};
  }
}
