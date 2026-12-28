-- Después de rele.sql, con la variable de psql rol del servicio de este entorno.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';

-- Para celulares argentinos. No se adivina el área ni se comparan sufijos.
CREATE FUNCTION coco_rele.celular(valor text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
DECLARE n text;
BEGIN
  IF btrim(valor) !~ '^\+?[0-9 ().-]+$' THEN RETURN NULL; END IF;
  n := regexp_replace(valor,'[^0-9]','','g');
  IF btrim(valor) LIKE '+%' AND n !~ '^54' THEN RETURN NULL; END IF;
  IF n ~ '^0054' THEN n := substr(n,3); END IF;
  IF n ~ '^549[123][0-9]{9}$' THEN RETURN n; END IF;
  IF n ~ '^54[123][0-9]{9}$' THEN n := substr(n,3); END IF;
  IF left(n,1)='0' THEN n:=substr(n,2); END IF;
  IF n ~ '^(11|[23][0-9]{2,3})15[0-9]+$' AND length(n)=12 THEN
    IF n ~ '^[23][0-9]{2}1515' THEN RETURN NULL; END IF;
    n := regexp_replace(n, '^(11|[23][0-9]{2,3})15', '\1');
  END IF;
  IF n ~ '^(11|[23][0-9])[0-9]{8}$' THEN RETURN '549'||n; END IF;
  RETURN NULL;
END $$;

CREATE TABLE coco_rele.presencia (
  id int PRIMARY KEY CHECK(id=1), linea text, visto timestamptz NOT NULL DEFAULT now()
);
INSERT INTO coco_rele.presencia(id) VALUES(1);
CREATE TABLE coco_rele.vinculo (
  socio text PRIMARY KEY REFERENCES public."Member"(id) ON DELETE CASCADE,
  usuario text NOT NULL UNIQUE REFERENCES public."User"(id) ON DELETE CASCADE,
  version integer NOT NULL, linea text NOT NULL,
  prueba text UNIQUE, sesion bytea UNIQUE,
  creado timestamptz NOT NULL DEFAULT now(), confirmado timestamptz, vence timestamptz NOT NULL,
  CHECK ((prueba IS NULL) = (confirmado IS NOT NULL) AND (sesion IS NULL) = (confirmado IS NULL))
);
REVOKE ALL ON coco_rele.vinculo, coco_rele.presencia FROM PUBLIC;

-- La web toma el usuario de la sesión. La Mac nunca recibe esta vista ni los identificadores.
CREATE VIEW coco_rele.habilitados AS
  SELECT u.id usuario, u."memberId" socio, u."tokenVersion" version, coco_rele.celular(m.phone) tel
  FROM public."User" u JOIN public."Member" m ON m.id=u."memberId"
  WHERE u.role='SOCIO' AND u.active AND NOT u."mustChangePassword"
    AND m.status='ACTIVO' AND m."verificationStatus"='VERIFICADO'
    AND coco_rele.celular(m.phone) IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public."Member" otro WHERE otro.id<>m.id AND otro.status<>'BAJA'
      AND coco_rele.celular(otro.phone)=coco_rele.celular(m.phone));
CREATE VIEW coco_rele.linea AS
  SELECT p.linea FROM coco_rele.presencia p JOIN public."Club" c ON c.id='singleton'
  WHERE p.linea=coco_rele.celular(c.marca#>>'{contacto,whatsapp}')
    AND p.visto>now()-interval '90 seconds';
REVOKE ALL ON coco_rele.habilitados, coco_rele.linea FROM PUBLIC;

-- Una edición del teléfono o la pérdida de permisos invalida también los intentos pendientes.
CREATE FUNCTION coco_rele.invalidar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF TG_TABLE_NAME='Member' THEN
    DELETE FROM coco_rele.vinculo WHERE socio=OLD.id;
  ELSE
    DELETE FROM coco_rele.vinculo WHERE usuario=OLD.id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER coco_cambio_telefono AFTER UPDATE OF phone,status,"verificationStatus" ON public."Member"
  FOR EACH ROW WHEN (OLD.phone IS DISTINCT FROM NEW.phone OR OLD.status<>NEW.status OR OLD."verificationStatus"<>NEW."verificationStatus")
  EXECUTE FUNCTION coco_rele.invalidar();
CREATE TRIGGER coco_cambio_acceso AFTER UPDATE OF active,role,"memberId","tokenVersion","mustChangePassword" ON public."User"
  FOR EACH ROW WHEN (OLD.active<>NEW.active OR OLD.role<>NEW.role OR OLD."memberId" IS DISTINCT FROM NEW."memberId"
    OR OLD."tokenVersion"<>NEW."tokenVersion" OR OLD."mustChangePassword"<>NEW."mustChangePassword")
  EXECUTE FUNCTION coco_rele.invalidar();

CREATE FUNCTION coco_rele.latido(canal text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE coco_rele.presencia SET linea=coco_rele.celular(canal),visto=now() WHERE id=1;
  DELETE FROM coco_rele.vinculo WHERE vence<=now();
END $$;

-- Solo campos cerrados de la cuenta vinculada al par línea/remitente. Sin búsqueda por socio.
CREATE FUNCTION coco_rele.cuenta(accion text, canal text, emisor text, llave text, prueba_recibida text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  huella bytea := sha256(convert_to(llave,'UTF8'));
  destino text;
  origen text := coco_rele.celular(canal);
  telefono text := coco_rele.celular(emisor);
BEGIN
  IF llave IS NULL OR llave !~ '^[a-f0-9]{64}$' OR origen IS NULL OR telefono IS NULL
    OR origen=telefono THEN RETURN 'publico'; END IF;
  IF accion='desvincular' THEN
    DELETE FROM coco_rele.vinculo WHERE sesion=huella AND linea=origen;
    RETURN 'baja';
  END IF;
  IF NOT EXISTS (SELECT FROM coco_rele.linea WHERE linea=origen) THEN RETURN 'publico'; END IF;
  IF accion='vincular' THEN
    IF prueba_recibida IS NULL OR prueba_recibida !~ '^[a-f0-9]{64}$' THEN RETURN 'publico'; END IF;
    UPDATE coco_rele.vinculo v SET prueba=NULL,sesion=huella,confirmado=now(),vence=now()+interval '30 days'
      FROM coco_rele.habilitados h
      WHERE v.usuario=h.usuario AND v.socio=h.socio AND v.version=h.version AND h.tel=telefono
        AND v.linea=origen AND v.prueba=prueba_recibida AND v.vence>now() AND v.confirmado IS NULL
      RETURNING v.socio INTO destino;
    IF destino IS NOT NULL THEN RETURN 'alta'; END IF;
    RETURN 'publico';
  END IF;
  IF accion NOT IN ('cuenta','avisos') THEN RETURN 'publico'; END IF;
  SELECT v.socio INTO destino FROM coco_rele.vinculo v JOIN coco_rele.habilitados h
    USING (usuario,socio,version)
    WHERE v.sesion=huella AND v.linea=origen AND h.tel=telefono AND v.vence>now() AND v.confirmado IS NOT NULL;
  IF destino IS NULL THEN RETURN 'publico'; END IF;
  IF accion='avisos' THEN
    IF EXISTS(SELECT FROM public."Consent" WHERE "memberId"=destino AND purpose='COMUNICACIONES' AND "revokedAt" IS NULL)
      THEN RETURN 'avisos_si'; END IF;
    RETURN 'avisos_no';
  END IF;
  RETURN 'propia';
EXCEPTION WHEN unique_violation THEN RETURN 'publico';
END $$;
REVOKE EXECUTE ON FUNCTION coco_rele.celular(text), coco_rele.invalidar(), coco_rele.latido(text),
  coco_rele.cuenta(text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION coco_rele.latido(text), coco_rele.cuenta(text,text,text,text,text) TO :"rol";
COMMIT;
