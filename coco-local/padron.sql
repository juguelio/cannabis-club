-- Migración posterior a socios.sql. El propio socio puede desactivar el reconocimiento.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
CREATE TABLE coco_rele.exclusion (
  socio text PRIMARY KEY REFERENCES public."Member"(id) ON DELETE CASCADE,
  desde timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON coco_rele.exclusion FROM PUBLIC;

-- WhatsApp informa identificadores internacionales. Nunca interpretar un @lid,
-- un sufijo ni un número extranjero como un celular argentino sin código de país.
CREATE FUNCTION coco_rele.por_numero(accion text, canal text, emisor text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  destino text;
  origen text;
  telefono text;
BEGIN
  IF accion IS NULL OR accion NOT IN ('cuenta','avisos','desvincular')
    OR emisor IS NULL OR emisor !~ '^549?(11|[23][0-9])[0-9]{8}$'
    OR canal IS NULL OR canal !~ '^549?(11|[23][0-9])[0-9]{8}$'
    THEN RETURN 'publico'; END IF;
  origen := coco_rele.celular(canal);
  telefono := coco_rele.celular(emisor);
  IF telefono=origen OR NOT EXISTS (SELECT FROM coco_rele.linea WHERE linea=origen)
    THEN RETURN 'publico'; END IF;

  -- habilitados controla rol, estado, verificación y unicidad en el padrón en cada consulta.
  SELECT h.socio INTO destino FROM coco_rele.habilitados h WHERE h.tel=telefono
    AND NOT EXISTS (SELECT FROM coco_rele.exclusion e WHERE e.socio=h.socio);
  IF destino IS NULL THEN RETURN 'publico'; END IF;
  IF accion='desvincular' THEN
    INSERT INTO coco_rele.exclusion (socio) VALUES (destino) ON CONFLICT DO NOTHING;
    RETURN 'baja';
  END IF;
  IF accion='avisos' THEN
    IF EXISTS (SELECT FROM public."Consent" WHERE "memberId"=destino AND purpose='COMUNICACIONES' AND "revokedAt" IS NULL)
      THEN RETURN 'avisos_si'; END IF;
    RETURN 'avisos_no';
  END IF;
  RETURN 'propia';
END $$;
REVOKE EXECUTE ON FUNCTION coco_rele.por_numero(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION coco_rele.por_numero(text,text,text) TO :"rol";
REVOKE EXECUTE ON FUNCTION coco_rele.cuenta(text,text,text,text,text) FROM :"rol";
COMMIT;
