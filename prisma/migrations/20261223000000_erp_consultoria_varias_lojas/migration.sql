BEGIN;

-- Uma marca adicional pode ser de outra loja do parceiro. O recorte continua apontado pela principal; as linhas existentes
-- são todas da loja principal e mantêm exatamente o mesmo vínculo.
ALTER TABLE "ConsultoriaFonteAdicional" ADD COLUMN "principalLojaId" TEXT;
UPDATE "ConsultoriaFonteAdicional" SET "principalLojaId" = "lojaId";
ALTER TABLE "ConsultoriaFonteAdicional" ALTER COLUMN "principalLojaId" SET NOT NULL;

ALTER TABLE "ConsultoriaFonteAdicional" DROP CONSTRAINT "ConsultoriaFonteAdicional_recorte_fkey";
ALTER TABLE "ConsultoriaFonteAdicional" ADD CONSTRAINT "ConsultoriaFonteAdicional_recorte_fkey"
  FOREIGN KEY ("parceiroId","principalLojaId","principalId")
  REFERENCES "LiberacaoDeModulo" ("parceiroId","consultoriaLojaId","consultoriaConexaoId") ON DELETE RESTRICT ON UPDATE RESTRICT;

COMMIT;
