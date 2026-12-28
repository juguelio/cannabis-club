-- Después de consultas.sql, con el rol del puente de este entorno.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';

CREATE FUNCTION coco_rele.disponibilidad(canal text, emisor text)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  permiso jsonb;
BEGIN
  -- Reutiliza el control de línea, remitente único, cuenta, verificación y exclusiones.
  -- El estado del permiso se comprueba acá y nunca sale junto con el catálogo.
  permiso := coco_rele.consulta_socio('reprocann', canal, emisor);
  IF permiso IS NULL OR NOT EXISTS (
    SELECT FROM public."Club" c WHERE c.id='singleton' AND (
      NOT c."requiereReprocann" OR (permiso->>'estado'='VIGENTE' AND
        (permiso->>'vence' IS NULL OR (permiso->>'vence')::date >= (now() AT TIME ZONE 'UTC')::date))
    )
  ) THEN RETURN NULL; END IF;

  -- Saldo libre de stockPorVariedad (src/lib/stock.ts). Los pedidos sin detalle
  -- también reservan saldo global. El puente no modifica pedidos ni recibe cantidades.
  RETURN ARRAY(
    WITH fisico AS (
      SELECT b."strainId", sum(CASE WHEN m.type IN ('INGRESO','AJUSTE_POSITIVO','DISPENSACION_REVERSA')
        THEN m.grams ELSE -m.grams END) AS gramos
      FROM public."StockMovement" m JOIN public."Batch" b ON b.id=m."batchId"
      WHERE b.stage='DISPONIBLE'
      GROUP BY b."strainId"
    ), abiertos AS (
      SELECT id, grams FROM public."PickupRequest" WHERE status IN ('SOLICITADA','CONFIRMADA')
    ), reservado AS (
      SELECT i."strainId", sum(i.grams) AS gramos FROM public."PickupItem" i
      JOIN abiertos a ON a.id=i."pickupId" WHERE i."dispensationId" IS NULL
      GROUP BY i."strainId"
    )
    SELECT s.name FROM public."Strain" s JOIN fisico f ON f."strainId"=s.id
    LEFT JOIN reservado r ON r."strainId"=s.id
    WHERE s.active AND f.gramos > coalesce(r.gramos,0)
      AND (SELECT sum(gramos) FROM fisico) > coalesce((SELECT sum(grams) FROM abiertos),0)
    ORDER BY s.name
  );
END $$;

REVOKE EXECUTE ON FUNCTION coco_rele.disponibilidad(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION coco_rele.disponibilidad(text,text) TO :"rol";
COMMIT;
