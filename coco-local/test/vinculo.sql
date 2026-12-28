-- Solo contra la base efímera local de pruebas con el esquema de Prisma y socios.sql.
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
SELECT coco_rele.latido('5491199999999');
INSERT INTO coco_rele.vinculo (socio,usuario,version,linea,prueba,vence)
  SELECT socio,usuario,version,linea,repeat(socio,64),now()+interval '10 minutes'
  FROM coco_rele.habilitados CROSS JOIN coco_rele.linea;
SET LOCAL ROLE prueba_coco;
DO $checks$
DECLARE
  canal text := '5491199999999'; a text := '5491100000000'; b text := '5491100000001';
  ka text := repeat('1',64); kb text := repeat('2',64);
BEGIN
  ASSERT NOT has_table_privilege(current_user,'public."Member"','SELECT');
  ASSERT NOT has_table_privilege(current_user,'coco_rele.vinculo','SELECT');
  ASSERT NOT has_table_privilege(current_user,'coco_rele.habilitados','SELECT');
  ASSERT coco_rele.cuenta('cuenta',canal,a,ka,NULL)='publico';
  ASSERT coco_rele.cuenta('vincular',canal,b,kb,repeat('a',64))='publico';
  ASSERT coco_rele.cuenta('vincular','5491188888888',a,ka,repeat('a',64))='publico';
  ASSERT coco_rele.cuenta('vincular',canal,a,ka,repeat('a',64))='alta';
  ASSERT coco_rele.cuenta('vincular',canal,a,ka,repeat('a',64))='publico';
  ASSERT coco_rele.cuenta('vincular',canal,b,kb,repeat('b',64))='alta';
  ASSERT coco_rele.cuenta('cuenta',canal,a,kb,NULL)='publico';
  ASSERT coco_rele.cuenta('avisos',canal,b,ka,NULL)='publico';
  ASSERT coco_rele.cuenta('avisos',canal,a,ka,NULL)='avisos_no';
  ASSERT coco_rele.cuenta('avisos',canal,b,kb,NULL)='avisos_si';
  ASSERT coco_rele.cuenta('admin',canal,a,ka,NULL)='publico';
END $checks$;
RESET ROLE;
DO $checks$
DECLARE
  canal text := '5491199999999'; a text := '5491100000000'; b text := '5491100000001';
  ka text := repeat('1',64); kb text := repeat('2',64);
BEGIN
  ASSERT coco_rele.celular('11 0000-0000')=a;
  ASSERT coco_rele.celular('+54 9 11 0000 0000')=a;
  ASSERT coco_rele.celular('0294 15 4443322')='5492944443322';
  ASSERT coco_rele.celular('00000000') IS NULL;
  ASSERT coco_rele.celular('+598 99 123456') IS NULL;
  UPDATE coco_rele.vinculo SET vence=now()-interval '1 minute' WHERE socio='a';
  ASSERT coco_rele.cuenta('cuenta',canal,a,ka,NULL)='publico';
  UPDATE coco_rele.vinculo SET vence=now()+interval '1 day' WHERE socio='a';
  UPDATE public."Member" SET phone=a WHERE id='b';
  ASSERT (SELECT count(*) FROM coco_rele.habilitados)=0;
  ASSERT coco_rele.cuenta('cuenta',canal,a,ka,NULL)='publico';
  UPDATE public."Member" SET phone=b WHERE id='b';
  ASSERT coco_rele.cuenta('cuenta',canal,b,kb,NULL)='publico';
  ASSERT coco_rele.cuenta('cuenta',canal,a,ka,NULL)='propia';
  UPDATE public."User" SET "tokenVersion"=1 WHERE id='x';
  ASSERT NOT EXISTS(SELECT FROM coco_rele.vinculo);
  INSERT INTO coco_rele.vinculo(socio,usuario,version,linea,prueba,vence) VALUES ('b','y',0,canal,repeat('f',64),now()-interval '1 minute');
  ASSERT coco_rele.cuenta('vincular',canal,b,kb,repeat('f',64))='publico';
  UPDATE coco_rele.vinculo SET vence=now()+interval '1 minute' WHERE socio='b';
  ASSERT coco_rele.cuenta('vincular',canal,b,kb,repeat('f',64))='alta';
  ASSERT coco_rele.cuenta('desvincular',canal,b,kb,NULL)='baja';
  ASSERT coco_rele.cuenta('cuenta',canal,b,kb,NULL)='publico';
END $checks$;
ROLLBACK;
