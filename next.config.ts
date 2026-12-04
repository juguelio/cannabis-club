import type { NextConfig } from "next";

/**
 * Cabeceras de seguridad para toda la app.
 *
 * El panel del club y el portal del socio no se embeben en ningún lado, pero sí muestran datos de salud
 * (REPROCANN, DNI) y botones que escriben en el libro: sin `X-Frame-Options` un iframe ajeno puede
 * superponer un click sobre «confirmar pedido» o «registrar entrega».
 *
 * - `X-Frame-Options: SAMEORIGIN` (no `DENY`) porque la vista previa de las cartas usa un iframe con
 *   `srcDoc`, que es del mismo origen.
 * - `Referrer-Policy`: el club comparte links con token (baja, alta a la carta); que el destino no reciba
 *   la URL completa evita filtrarlos a terceros.
 * - `Permissions-Policy`: la app no usa cámara, micrófono ni geolocalización; se apagan.
 * - HSTS: Vercel sirve siempre por HTTPS; el navegador la ignora si llega por HTTP.
 *
 * La CSP de los archivos servidos (documentos cifrados, imágenes) vive en `src/lib/file-headers.ts`:
 * una CSP global necesitaría nonce para los scripts inline de Next y no aporta acá.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

// App de gestión: todo depende de la base y de la sesión, no hay páginas estáticas que cachear.
const nextConfig: NextConfig = {
  cacheComponents: false,
  // No anunciar el framework en cada respuesta (el PR #27 ya proponía esto mismo).
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;

