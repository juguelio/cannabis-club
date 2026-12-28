-- Ejecutar solo en la base indicada, con psql, una vez por entorno.
-- El aprovisionador suministra las variables rol, password, publica y base.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
CREATE SCHEMA coco_rele;
REVOKE ALL ON SCHEMA coco_rele FROM PUBLIC;
CREATE TABLE coco_rele.nodo (id int PRIMARY KEY CHECK (id = 1), clave text NOT NULL);
INSERT INTO coco_rele.nodo VALUES (1, convert_from(decode(:'publica','base64'),'UTF8'));
CREATE TABLE coco_rele.buzon (
  id uuid PRIMARY KEY, actor text NOT NULL, nombre text NOT NULL, rol text NOT NULL CHECK (rol in ('ADMIN','OPERADOR')),
  accion text NOT NULL, sobre text NOT NULL CHECK (octet_length(sobre) <= 180000),
  vence timestamptz NOT NULL DEFAULT (clock_timestamp() + interval '12 seconds'),
  respuesta text
);
CREATE FUNCTION coco_rele.avisar() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  DELETE FROM coco_rele.buzon WHERE vence < clock_timestamp();
  PERFORM pg_notify('coco_club_v1', NEW.id::text);
  RETURN NEW;
END $$;
CREATE TRIGGER aviso AFTER INSERT ON coco_rele.buzon FOR EACH ROW EXECUTE FUNCTION coco_rele.avisar();
REVOKE ALL ON ALL TABLES IN SCHEMA coco_rele FROM PUBLIC;
CREATE ROLE :"rol" NOINHERIT LOGIN NOCREATEDB NOCREATEROLE CONNECTION LIMIT 2 PASSWORD :'password';
ALTER ROLE :"rol" SET search_path TO pg_catalog;
ALTER ROLE :"rol" SET statement_timeout TO '8s';
ALTER ROLE :"rol" SET idle_in_transaction_session_timeout TO '10s';
GRANT CONNECT ON DATABASE :"base" TO :"rol";
GRANT USAGE ON SCHEMA coco_rele TO :"rol";
GRANT SELECT, UPDATE (respuesta) ON coco_rele.buzon TO :"rol";
COMMIT;
