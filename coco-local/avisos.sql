-- Después de padron.sql, con el rol del puente de este entorno. La Mac no
-- tiene acceso a Consent. El portal verifica la propuesta antes de escribir.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';

CREATE TABLE coco_rele.pase_avisos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  socio text NOT NULL, usuario text NOT NULL, version integer NOT NULL,
  operacion text NOT NULL CHECK (operacion IN ('consultar','activar','desactivar')),
  identidad bytea NOT NULL, vence timestamptz NOT NULL DEFAULT clock_timestamp()+interval '30 seconds'
);
REVOKE ALL ON coco_rele.pase_avisos FROM PUBLIC;
CREATE FUNCTION coco_rele.pase_avisos(canal text, emisor text, accion text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  token uuid := gen_random_uuid();
BEGIN
  DELETE FROM coco_rele.pase_avisos WHERE vence<=clock_timestamp();
  IF accion IS NULL OR accion NOT IN ('consultar','activar','desactivar') OR
     coco_rele.por_numero('cuenta',canal,emisor) IS DISTINCT FROM 'propia'
     THEN RETURN NULL; END IF;
  INSERT INTO coco_rele.pase_avisos(id,socio,usuario,version,operacion,identidad)
    SELECT token,h.socio,h.usuario,h.version,accion,
      sha256(convert_to(token::text||'/'||l.linea||'/'||h.tel,'UTF8'))
    FROM coco_rele.habilitados h CROSS JOIN coco_rele.linea l
    WHERE h.tel=coco_rele.celular(emisor) AND l.linea=coco_rele.celular(canal) AND l.linea<>h.tel
      AND NOT EXISTS (SELECT FROM coco_rele.exclusion e WHERE e.socio=h.socio);
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN token;
EXCEPTION WHEN unique_violation THEN RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION coco_rele.pase_avisos(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION coco_rele.pase_avisos(text,text,text) TO :"rol";
COMMIT;
