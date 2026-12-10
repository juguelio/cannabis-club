/**
 * Achicar una foto antes de subirla, en el navegador.
 *
 * Una foto de celular pesa 5–8 MB y el tope del deploy son 4,5 MB (Vercel corta el cuerpo con un 413
 * antes de que corra la ruta). El socio elegía bien la foto y recibía «no pudimos subir el archivo».
 * Acá se decodifica el archivo, se convierte a JPEG (de paso resuelve el HEIC del iPhone) y se achica
 * hasta entrar; el servidor recibe algo chico y legible.
 *
 * Las reglas puras (`necesitaAchicar`, `ladoEscalado`) viven acá y se testean sin navegador.
 */
import { MAX_SUBIDA_BYTES } from "./limites-subida";

export { MAX_SUBIDA_BYTES };

/** Suficiente para leer un DNI o una credencial en pantalla, sin arrastrar 12 megapíxeles. */
export const LADO_MAXIMO_PX = 1800;
export const CALIDADES = [0.85, 0.75, 0.65, 0.55] as const;

export const esHeic = (tipo: string, nombre: string) =>
  /image\/hei[cf]/i.test(tipo) || /\.(heic|heif)$/i.test(nombre);

const EXT_IMAGEN = /\.(jpe?g|png|webp|heic|heif|avif|bmp|tiff?)$/i;

/** Sin MIME (pasa en algunos Android) la extensión decide; lo que termina en .pdf nunca es imagen. */
export const esImagen = (tipo: string, nombre: string) =>
  !/\.pdf$/i.test(nombre) && (tipo.startsWith("image/") || (!tipo && EXT_IMAGEN.test(nombre)));

/** ¿Vale la pena pasarla por el canvas? Las imágenes grandes y los HEIC sí; un PDF chico no. */
export const necesitaAchicar = (bytes: number, tipo: string, nombre: string) =>
  esImagen(tipo, nombre) && (bytes > MAX_SUBIDA_BYTES || esHeic(tipo, nombre));

/** Escala el lado mayor a `ladoMax` conservando proporción (nunca agranda). */
export function ladoEscalado(ancho: number, alto: number, ladoMax = LADO_MAXIMO_PX): { ancho: number; alto: number } {
  const mayor = Math.max(ancho, alto);
  if (!mayor || mayor <= ladoMax) return { ancho: Math.round(ancho), alto: Math.round(alto) };
  const factor = ladoMax / mayor;
  return { ancho: Math.max(1, Math.round(ancho * factor)), alto: Math.max(1, Math.round(alto * factor)) };
}

const MB = (bytes: number) => `${Math.max(0.1, Math.round((bytes / (1024 * 1024)) * 10) / 10).toString().replace(".", ",")} MB`;

const nombreJpeg = (nombre: string) => `${nombre.replace(/\.[^.]+$/, "") || "foto"}.jpg`;

/** Decodifica con `createImageBitmap` y, si el navegador no lo soporta para ese formato, con un `<img>`. */
async function decodificar(file: File): Promise<{ ancho: number; alto: number; dibujar: (ctx: CanvasRenderingContext2D) => void; liberar: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const mapa = await createImageBitmap(file);
      return {
        ancho: mapa.width,
        alto: mapa.height,
        dibujar: (ctx) => ctx.drawImage(mapa, 0, 0, mapa.width, mapa.height),
        liberar: () => mapa.close?.(),
      };
    } catch {
      /* sigue con <img>: Safari decodifica HEIC por acá */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return {
      ancho: img.naturalWidth,
      alto: img.naturalHeight,
      dibujar: (ctx) => ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight),
      liberar: () => URL.revokeObjectURL(url),
    };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error(
      esHeic(file.type, file.name)
        ? "Tu iPhone sacó la foto en HEIC y este navegador no la puede convertir. Probá «Captura o PDF» o, en Ajustes → Cámara → Formatos, elegí «Más compatible»."
        : "No pudimos leer esa foto. Probá con otra o sacala de nuevo.",
    );
  }
}

const aBlob = (canvas: HTMLCanvasElement, calidad: number) =>
  new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", calidad));

/**
 * Devuelve un archivo listo para mandar: el mismo si ya es chico y no es HEIC, y si no un JPEG
 * achicado que entre en `MAX_SUBIDA_BYTES`. Tira un error con qué hacer si no se puede.
 */
export async function prepararParaSubir(file: File): Promise<File> {
  if (!necesitaAchicar(file.size, file.type, file.name)) return file;

  const origen = await decodificar(file);
  let { ancho, alto } = ladoEscalado(origen.ancho, origen.alto);

  try {
    for (let intento = 0; intento < 2; intento++) {
      const canvas = document.createElement("canvas");
      canvas.width = ancho;
      canvas.height = alto;
      const ctx = canvas.getContext("2d");
      if (!ctx) break;
      // Fondo blanco: un PNG con transparencia queda con fondo negro si se guarda directo en JPEG.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, ancho, alto);
      origen.dibujar(ctx);

      for (const calidad of CALIDADES) {
        const blob = await aBlob(canvas, calidad);
        if (blob && blob.size <= MAX_SUBIDA_BYTES) return new File([blob], nombreJpeg(file.name), { type: "image/jpeg" });
      }
      // Todavía no entra: se achica un 25% más y se vuelve a probar con las mismas calidades.
      const siguiente = ladoEscalado(ancho, alto, Math.round(Math.max(ancho, alto) * 0.75));
      ancho = siguiente.ancho;
      alto = siguiente.alto;
    }
  } finally {
    origen.liberar();
  }

  throw new Error(`No pudimos achicar esa foto (pesa ${MB(file.size)}). Probá con otra o sacala de nuevo.`);
}
