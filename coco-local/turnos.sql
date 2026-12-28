-- Después de consultas.sql. El rol de la Mac solo puede solicitar pases
-- de un uso. La escritura del turno la valida la misma agenda del portal.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';

CREATE TABLE coco_rele.pase_turno (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  socio text NOT NULL, usuario text NOT NULL, version integer NOT NULL,
  operacion text NOT NULL CHECK (operacion IN ('agenda','reservar')),
  identidad bytea NOT NULL, vence timestamptz NOT NULL DEFAULT clock_timestamp()+interval '30 seconds'
);
REVOKE ALL ON coco_rele.pase_turno FROM PUBLIC;
CREATE FUNCTION coco_rele.pase_turno(canal text, emisor text, accion text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  token uuid := gen_random_uuid();
BEGIN
  DELETE FROM coco_rele.pase_turno WHERE vence<=clock_timestamp();
  IF accion IS NULL OR accion NOT IN ('agenda','reservar') OR
     coco_rele.por_numero('cuenta',canal,emisor) IS DISTINCT FROM 'propia'
     THEN RETURN NULL; END IF;
  INSERT INTO coco_rele.pase_turno(id,socio,usuario,version,operacion,identidad)
    SELECT token,h.socio,h.usuario,h.version,accion,
      sha256(convert_to(token::text||'/'||l.linea||'/'||h.tel,'UTF8'))
    FROM coco_rele.habilitados h CROSS JOIN coco_rele.linea l
    WHERE h.tel=coco_rele.celular(emisor) AND l.linea=coco_rele.celular(canal) AND l.linea<>h.tel
      AND NOT EXISTS (SELECT FROM coco_rele.exclusion e WHERE e.socio=h.socio);
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN token;
EXCEPTION WHEN unique_violation THEN RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION coco_rele.pase_turno(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION coco_rele.pase_turno(text,text,text) TO :"rol";
COMMIT;
