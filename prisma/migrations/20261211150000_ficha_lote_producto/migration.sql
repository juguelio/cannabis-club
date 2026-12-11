-- Ficha del lote de «Pens y extracciones»: el club carga el código y los gramos, pero no tenía dónde
-- escribir qué es el producto ni subirle una foto. Todo aditivo y con valores por defecto: no toca filas.
ALTER TABLE "LoteProducto" ADD COLUMN IF NOT EXISTS "descripcion" TEXT;
ALTER TABLE "LoteProducto" ADD COLUMN IF NOT EXISTS "fotoData" BYTEA;
ALTER TABLE "LoteProducto" ADD COLUMN IF NOT EXISTS "fotoMime" TEXT;
ALTER TABLE "LoteProducto" ADD COLUMN IF NOT EXISTS "fotoVersion" INTEGER NOT NULL DEFAULT 0;
