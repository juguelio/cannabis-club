import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";

export const maxBytes=16*1024*1024;
export const maxOutput=12*1024*1024;
const download=fileURLToPath(new URL("./download-media.mjs",import.meta.url));

// El límite de tiempo también corta procesos que no lleguen a devolver bytes.
function pipe(command,args,input,limit,timeout=20000,extra={}){
 return new Promise((resolve,reject)=>{
  const child=spawn(command,args,{stdio:["pipe","pipe","ignore"],env:{PATH:process.env.PATH,HOME:"/tmp",...extra},timeout,killSignal:"SIGKILL"});
  const chunks=[];
  let length=0;
  child.once("error",reject);
  child.stdin.on("error",()=>{});
  child.stdout.on("data",chunk=>{
    length+=chunk.length;
    if(length>limit){child.kill("SIGKILL");return}
    chunks.push(chunk);
  });
  child.on("close",code=>{
    if(code!==0 || length<1 || length>limit)reject(Error("No se pudo preparar el archivo."));
    else resolve(Buffer.concat(chunks));
  });
  child.stdin.end(input);
 });
}
const ffmpeg=["-nostdin","-v","error","-max_alloc","67108864","-threads","1","-filter_threads","1",
  "-protocol_whitelist","pipe","-format_whitelist","jpeg_pipe,png_pipe,webp_pipe,ogg,mp3,wav,flac,aac,mov,matroska,amr",
  "-i","pipe:0","-map_metadata","-1","-map_chapters","-1","-threads","1"];
async function jpeg(input,edge,quality){
  const filter="scale=w=min("+edge+"\\,iw):h=min("+edge+"\\,ih):force_original_aspect_ratio=decrease";
  return pipe("ffmpeg",[...ffmpeg,"-map","0:v:0","-frames:v","1","-an","-vf",filter,
    "-c:v","mjpeg","-q:v",String(quality),"-f","image2pipe","pipe:1"],input,edge===360?128*1024:maxOutput);
}
export async function convertMedia(input,kind){
 if(!input.length||input.length>maxBytes)throw Error();
 if(kind==="image"){
   const bytes=await jpeg(input,2560,2);
   return {bytes,thumbnail:await jpeg(bytes,360,5)};
 }
 if(kind!=="voice"&&kind!=="audio")throw Error();
 const bytes=await pipe("ffmpeg",[...ffmpeg,"-map","0:a:0","-vn","-ac","1","-ar","44100","-c:a","libmp3lame","-b:a","64k","-f","mp3","pipe:1"],input,maxOutput,45000);
 if(bytes.length<256)throw Error();
 return {bytes};
}
export async function prepareMedia({kind,ref}){
 const payload=JSON.stringify({...ref,type:kind==="image"?"image":"audio"});
 const raw=await pipe(process.execPath,["--max-old-space-size=128",download],payload,maxBytes,25000);
 return convertMedia(raw,kind);
}

// Un solo proceso por audio. La entrada viaja por stdin, sin rutas, archivos ni claves.
export async function transcribe(bytes){
 const script=fileURLToPath(new URL("./voice.py",import.meta.url));
 const data=await pipe("/opt/hermes/.venv/bin/python",["-I","-B",script],bytes,40000,160000,
   {HF_HUB_OFFLINE:"1",TRANSFORMERS_OFFLINE:"1",OMP_NUM_THREADS:"2",OPENBLAS_NUM_THREADS:"1",TOKENIZERS_PARALLELISM:"false"});
 return JSON.parse(data.toString("utf8"));
}
