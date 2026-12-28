-- Después de padron.sql. La web y la Mac siguen usando por_numero para
-- reconocimiento, avisos y exclusiones. Esta función no modifica registros.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';

CREATE FUNCTION coco_rele.consulta_socio(accion text, canal text, emisor text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  destino text;
  origen text;
  telefono text;
  resultado jsonb;
BEGIN
  IF accion IS NULL OR accion NOT IN ('saludo','pedidos','reprocann')
    OR canal IS NULL OR emisor IS NULL
    OR canal !~ '^549?(11|[23][0-9])[0-9]{8}$'
    OR emisor !~ '^549?(11|[23][0-9])[0-9]{8}$' THEN RETURN NULL; END IF;
  origen := coco_rele.celular(canal);
  telefono := coco_rele.celular(emisor);
  IF origen=telefono OR NOT EXISTS (SELECT FROM coco_rele.linea WHERE linea=origen) THEN RETURN NULL; END IF;

  -- Misma comprobación que para los avisos, en una sola instantánea de lectura.
  SELECT h.socio INTO STRICT destino FROM coco_rele.habilitados h
    WHERE h.tel=telefono AND NOT EXISTS (SELECT FROM coco_rele.exclusion e WHERE e.socio=h.socio);

  IF accion='saludo' THEN
    SELECT jsonb_build_object('nombre', left(split_part(btrim(m."firstName"), ' ', 1), 40))
      INTO resultado FROM public."Member" m WHERE m.id=destino;
  ELSIF accion='pedidos' THEN
    SELECT jsonb_build_object(
      'pendientes', count(*) FILTER (WHERE p.status='SOLICITADA'),
      'confirmados', count(*) FILTER (WHERE p.status='CONFIRMADA'))
      INTO resultado FROM public."PickupRequest" p
      WHERE p."memberId"=destino AND p.status IN ('SOLICITADA','CONFIRMADA');
  ELSE
    SELECT jsonb_build_object(
      'estado', m."reprocannStatus",
      'vence', to_char(m."reprocannExpiresAt",'YYYY-MM-DD'),
      'dias', m."reprocannExpiresAt" - (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date)
      INTO resultado FROM public."Member" m WHERE m.id=destino;
  END IF;
  RETURN resultado;
EXCEPTION WHEN no_data_found OR too_many_rows THEN RETURN NULL;
END $$;

REVOKE EXECUTE ON FUNCTION coco_rele.consulta_socio(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION coco_rele.consulta_socio(text,text,text) TO :"rol";
COMMIT;
