/**
 * Lo que se puede validar de un comprobante **antes** de mandarlo.
 *
 * El servidor vuelve a validar (tipo y 4 MB) y esa es la regla que manda; esto evita que el socio
 * espere la subida de un archivo de 30 MB para enterarse de que no entra. Vive aparte del componente
 * para poder probarlo sin navegador.
 *
 * Una foto de celular se achica en el navegador hasta entrar (`prepararParaSubir`), así que el tope de
 * tamaño sólo frena a los PDF. Los iPhone sacan fotos en HEIC, que el servidor no acepta: también se
 * convierten a JPEG en el navegador.
 */
import { MAX_SUBIDA_BYTES, MAX_SUBIDA_TEXTO } from "./limites-subida";
import { esHeic, esImagen, prepararParaSubir } from "./imagen-subida";

export { esHeic };

export const MAX_BYTES = MAX_SUBIDA_BYTES;
export const TIPOS_ACEPTADOS = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;

export type ArchivoElegido = {
  file: File;
  tipo: string;
  nombre: string;
  /** «1,2 MB», para que el socio vea que eligió el archivo correcto. */
  peso: string;
  /** Data URL para la miniatura; `null` en un PDF. */
  preview: string | null;
};

export type Resultado = { ok: true; archivo: ArchivoElegido } | { ok: false; motivo: string };

const MB = (bytes: number) => `${Math.max(0.1, Math.round((bytes / (1024 * 1024)) * 10) / 10).toString().replace(".", ",")} MB`;

/** Regla pura: qué se rechaza y con qué frase. Una imagen grande no se rechaza: se achica al subir. */
export function validarArchivo(nombre: string, tipo: string, bytes: number): { ok: true } | { ok: false; motivo: string } {
  if (bytes === 0) return { ok: false, motivo: "Ese archivo está vacío. Elegí la foto o el PDF del comprobante." };
  if (bytes > MAX_BYTES && !esImagen(tipo, nombre))
    return {
      ok: false,
      motivo: `El archivo pesa ${MB(bytes)} y el límite es ${MAX_SUBIDA_TEXTO}. Compartilo más chico (una foto en vez del PDF escaneado) y volvé a intentar.`,
    };
  if (esHeic(tipo, nombre)) return { ok: true };
  const limpio = (tipo || "").toLowerCase().split(";")[0];
  if (!(TIPOS_ACEPTADOS as readonly string[]).includes(limpio) && !esImagen(tipo, nombre))
    return {
      ok: false,
      motivo: "Ese formato no sirve: se aceptan fotos (JPG, PNG, WEBP) o PDF.",
    };
  return { ok: true };
}

export async function validarComprobante(file: File): Promise<Resultado> {
  const previo = validarArchivo(file.name, file.type, file.size);
  if (!previo.ok) return previo;

  // Convierte HEIC y achica la foto: lo que sale de acá es lo que viaja.
  let final: File;
  try {
    final = await prepararParaSubir(file);
  } catch (err) {
    return { ok: false, motivo: err instanceof Error ? err.message : "No pudimos preparar esa foto." };
  }
  if (final.size > MAX_BYTES) return { ok: false, motivo: `El archivo supera los ${MAX_SUBIDA_TEXTO}.` };

  const tipo = final.type || "application/octet-stream";
  if (tipo.startsWith("image/")) {
    const preview = await new Promise<string | null>((res) => {
      const lector = new FileReader();
      lector.onload = () => res(typeof lector.result === "string" ? lector.result : null);
      lector.onerror = () => res(null);
      lector.readAsDataURL(final);
    });
    return { ok: true, archivo: { file: final, tipo, nombre: final.name, peso: MB(final.size), preview } };
  }

  return { ok: true, archivo: { file: final, tipo, nombre: final.name, peso: MB(final.size), preview: null } };
}
