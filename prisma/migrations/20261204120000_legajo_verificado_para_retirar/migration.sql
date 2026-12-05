-- El invariante del socio dice «sólo VERIFICADO habilita reservar y retirar»: reservar lo exige
-- desde siempre, retirar no. Se agrega la decisión al club y arranca apagada, porque hay legajos
-- importados en papel que operan sin re-validar y encenderla sin aviso los dejaría sin poder retirar.
ALTER TABLE "Club" ADD COLUMN IF NOT EXISTS "requiereLegajoVerificado" BOOLEAN NOT NULL DEFAULT false;
