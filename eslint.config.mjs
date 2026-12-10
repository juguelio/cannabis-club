import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Artefactos de Playwright: reporte, resultados y trazas son JS de terceros generado en cada corrida.
    // Sin esto, `npm run lint` pasa antes de un e2e y falla después con 133 errores que no son del repo.
    "e2e/.reporte/**",
    "e2e/.resultados/**",
  ]),
]);

export default eslintConfig;
