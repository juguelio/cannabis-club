-- Solo contra la base efímera local de pruebas con el esquema de Prisma y socios.sql, padron.sql y consultas.sql.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  IF current_database()<>'coco_sandbox' THEN RAISE EXCEPTION 'Se requiere la base de pruebas'; END IF;
END $$;
INSERT INTO public."Club" (id,nombre,"updatedAt",marca) VALUES
  ('singleton','Asociación de prueba', now(), '{"contacto":{"whatsapp":"541199999999"}}');
INSERT INTO public."Member" (id,legajo,"firstName","lastName",status,"verificationStatus",phone,"updatedAt") VALUES
  ('a',1,'A','Prueba','ACTIVO','VERIFICADO','011 15 0000 0000',now()),
  ('b',2,'B','Prueba','ACTIVO','VERIFICADO','+54 9 11 0000-0001',now());
INSERT INTO public."User" (id,role,email,name,"memberId") VALUES
  ('x','SOCIO','a@example.invalid','A','a'),('y','SOCIO','b@example.invalid','B','b');
INSERT INTO public."Consent" (id,"memberId",purpose,version) VALUES ('avisos-b','b','COMUNICACIONES','1');
UPDATE public."Member" SET "firstName"='Ana María', "reprocannStatus"='VIGENTE',
  "reprocannExpiresAt"=(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date+10 WHERE id='a';
INSERT INTO public."PickupRequest" (id,"memberId",status,grams,"updatedAt") VALUES
  ('p1','a','CONFIRMADA',1,now()), ('p2','a','SOLICITADA',1,now()), ('p3','a','CANCELADA',1,now()),
  ('p4','a','VENCIDA',1,now()), ('p5','a','RETIRADA',1,now()), ('p6','b','SOLICITADA',1,now());
SELECT coco_rele.latido('5491199999999');
SET LOCAL ROLE prueba_coco;
DO $checks$
DECLARE
  canal text := '5491199999999'; a text := '5491100000000'; b text := '5491100000001';
BEGIN
  ASSERT NOT has_table_privilege(current_user,'public."Member"','SELECT');
  ASSERT NOT has_table_privilege(current_user,'coco_rele.vinculo','SELECT');
  ASSERT NOT has_table_privilege(current_user,'coco_rele.habilitados','SELECT');
  ASSERT NOT has_table_privilege(current_user,'coco_rele.exclusion','SELECT');
  ASSERT NOT has_function_privilege(current_user,'coco_rele.cuenta(text,text,text,text,text)','EXECUTE');
  ASSERT NOT has_table_privilege(current_user,'public."PickupRequest"','SELECT');
  ASSERT NOT has_table_privilege(current_user,'public."Member"','UPDATE');
  ASSERT coco_rele.consulta_socio('saludo',canal,a)='{"nombre":"Ana"}'::jsonb;
  ASSERT coco_rele.consulta_socio('pedidos',canal,a)='{"confirmados":1,"pendientes":1}'::jsonb;
  ASSERT coco_rele.consulta_socio('pedidos',canal,b)='{"confirmados":0,"pendientes":1}'::jsonb;
  ASSERT coco_rele.consulta_socio('reprocann',canal,b)='{"estado":"NO_APORTA","vence":null,"dias":null}'::jsonb;
  ASSERT coco_rele.consulta_socio('reprocann',canal,a)=jsonb_build_object('estado','VIGENTE','dias',10,
    'vence',to_char((now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date+10,'YYYY-MM-DD'));
  ASSERT coco_rele.consulta_socio('domicilio',canal,a) IS NULL;
  ASSERT coco_rele.consulta_socio('actualizar',canal,a) IS NULL;
  ASSERT coco_rele.consulta_socio('saludo',a,a) IS NULL;
  ASSERT coco_rele.consulta_socio('pedidos',canal,'1100000000') IS NULL;
  ASSERT coco_rele.consulta_socio('saludo',canal,'5491100000002') IS NULL;
  ASSERT coco_rele.consulta_socio('reprocann',canal,'5491100000000@lid') IS NULL;
  ASSERT coco_rele.consulta_socio('reprocann','5491188888888',a) IS NULL;
  ASSERT coco_rele.por_numero('cuenta',canal,a)='propia';
  ASSERT coco_rele.por_numero('cuenta',canal,'541100000000')='propia';
  ASSERT coco_rele.por_numero('cuenta',canal,'1100000000')='publico';
  ASSERT coco_rele.por_numero('cuenta',canal,'5491100000002')='publico';
  ASSERT coco_rele.por_numero('cuenta',canal,'5491100000000@lid')='publico';
  ASSERT coco_rele.por_numero('cuenta','5491188888888',a)='publico';
  ASSERT coco_rele.por_numero('avisos',canal,a)='avisos_no';
  ASSERT coco_rele.por_numero('avisos',canal,b)='avisos_si';
  ASSERT coco_rele.por_numero('admin',canal,a)='publico';
  ASSERT coco_rele.por_numero('desvincular',canal,a)='baja';
  ASSERT coco_rele.por_numero('cuenta',canal,a)='publico';
  ASSERT coco_rele.consulta_socio('saludo',canal,a) IS NULL;
  ASSERT coco_rele.consulta_socio('reprocann',canal,a) IS NULL;
  ASSERT coco_rele.por_numero('avisos',canal,b)='avisos_si';
  ASSERT coco_rele.por_numero('vincular',canal,a)='publico';
END $checks$;
RESET ROLE;
DO $checks$
DECLARE
  canal text := '5491199999999'; a text := '5491100000000'; b text := '5491100000001';
BEGIN
  ASSERT coco_rele.celular('11 0000-0000')=a;
  ASSERT coco_rele.celular('+54 9 11 0000 0000')=a;
  ASSERT coco_rele.celular('0294 15 4443322')='5492944443322';
  ASSERT coco_rele.celular('00000000') IS NULL;
  ASSERT coco_rele.celular('+598 99 123456') IS NULL;
  DELETE FROM coco_rele.exclusion WHERE socio='a';
  ASSERT coco_rele.por_numero('cuenta',canal,a)='propia';
  UPDATE public."Member" SET phone=a WHERE id='b';
  ASSERT coco_rele.por_numero('cuenta',canal,a)='publico';
  ASSERT coco_rele.consulta_socio('saludo',canal,a) IS NULL;
  ASSERT coco_rele.consulta_socio('reprocann',canal,a) IS NULL;
  ASSERT coco_rele.por_numero('cuenta',canal,b)='publico';
  ASSERT coco_rele.consulta_socio('pedidos',canal,b) IS NULL;
  UPDATE public."Member" SET phone=b WHERE id='b';
  ASSERT coco_rele.por_numero('cuenta',canal,b)='propia';
  UPDATE public."Member" SET status='SUSPENDIDO' WHERE id='b';
  ASSERT coco_rele.por_numero('avisos',canal,b)='publico';
  UPDATE public."Member" SET "verificationStatus"='PENDIENTE' WHERE id='a';
  ASSERT coco_rele.por_numero('cuenta',canal,a)='publico';
  ASSERT coco_rele.consulta_socio('saludo',canal,a) IS NULL;
  ASSERT coco_rele.consulta_socio('reprocann',canal,a) IS NULL;
  UPDATE public."Member" SET "verificationStatus"='VERIFICADO' WHERE id='a';
  UPDATE public."User" SET role='ADMIN' WHERE id='x';
  ASSERT coco_rele.por_numero('cuenta',canal,a)='publico';
  ASSERT coco_rele.consulta_socio('saludo',canal,a) IS NULL;
  ASSERT coco_rele.consulta_socio('reprocann',canal,a) IS NULL;
  UPDATE public."User" SET role='SOCIO', active=false WHERE id='x';
  ASSERT coco_rele.por_numero('cuenta',canal,a)='publico';
  ASSERT coco_rele.consulta_socio('saludo',canal,a) IS NULL;
  ASSERT coco_rele.consulta_socio('reprocann',canal,a) IS NULL;
  UPDATE public."User" SET active=true,"mustChangePassword"=true WHERE id='x';
  ASSERT coco_rele.por_numero('cuenta',canal,a)='publico';
  ASSERT coco_rele.consulta_socio('saludo',canal,a) IS NULL;
  ASSERT coco_rele.consulta_socio('reprocann',canal,a) IS NULL;
  UPDATE public."User" SET "mustChangePassword"=false WHERE id='x';
  UPDATE coco_rele.presencia SET visto=now()-interval '2 minutes';
  ASSERT coco_rele.por_numero('cuenta',canal,a)='publico';
  ASSERT coco_rele.consulta_socio('saludo',canal,a) IS NULL;
  ASSERT coco_rele.consulta_socio('reprocann',canal,a) IS NULL;
END $checks$;
ROLLBACK;
