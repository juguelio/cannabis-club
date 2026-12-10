/**
 * Tope de subida de archivos, compartido por el navegador y el servidor.
 *
 * El límite real no lo pone la app: en Vercel, una función rechaza cualquier cuerpo de más de
 * **4,5 MB** con un `413 FUNCTION_PAYLOAD_TOO_LARGE` antes de que corra la ruta. Prometer 6 MB en la
 * pantalla era mentirle al socio: una foto de celular de 5 MB nunca llegaba al servidor y él leía
 * «no pudimos subir el archivo». 4 MB deja margen para el cifrado y los encabezados.
 *
 * Sin imports: lo usan componentes de cliente y módulos de servidor.
 */
export const MAX_SUBIDA_BYTES = 4 * 1024 * 1024;
export const MAX_SUBIDA_TEXTO = "4 MB";

/** El mismo texto lo dice el servidor y el navegador: qué pasó y qué hacer. */
export const MENSAJE_ARCHIVO_GRANDE = `El archivo supera los ${MAX_SUBIDA_TEXTO}. Las fotos se achican solas al subirlas; si es un PDF, mandá una versión más chica.`;
