BEGIN;

-- Uma marca adicional pode ser de outra loja do parceiro. O recorte continua apontado pela principal; as linhas existentes
-- são todas da loja principal e mantêm exatamente o mesmo vínculo. Tabela já existente com RLS e grants: nada muda neles.
-- Roda igual com o superusuário (produção hoje) ou com o dono não-superusuário (com ou sem a RLS instalada).
ALTER TABLE "ConsultoriaFonteAdicional" ADD COLUMN "principalLojaId" TEXT;

-- A RLS FORÇADA (dono não-superusuário) esconderia as linhas do dono: só nesta transação, e só se estiver forçada,
-- o FORCE sai e volta (quem roda a migration é o dono).
DO $$
DECLARE
  forcada boolean;
BEGIN
  SELECT c.relforcerowsecurity INTO forcada FROM pg_class c WHERE c.oid = '"ConsultoriaFonteAdicional"'::regclass;
  IF forcada THEN
    EXECUTE 'ALTER TABLE "ConsultoriaFonteAdicional" NO FORCE ROW LEVEL SECURITY';
  END IF;
  UPDATE "ConsultoriaFonteAdicional" SET "principalLojaId" = "lojaId" WHERE "principalLojaId" IS NULL;
  IF forcada THEN
    EXECUTE 'ALTER TABLE "ConsultoriaFonteAdicional" FORCE ROW LEVEL SECURITY';
  END IF;
END
$$;

ALTER TABLE "ConsultoriaFonteAdicional" ALTER COLUMN "principalLojaId" SET NOT NULL;

ALTER TABLE "ConsultoriaFonteAdicional" DROP CONSTRAINT "ConsultoriaFonteAdicional_recorte_fkey";
ALTER TABLE "ConsultoriaFonteAdicional" ADD CONSTRAINT "ConsultoriaFonteAdicional_recorte_fkey"
  FOREIGN KEY ("parceiroId","principalLojaId","principalId")
  REFERENCES "LiberacaoDeModulo" ("parceiroId","consultoriaLojaId","consultoriaConexaoId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Reversão (manual, só se o código anterior voltar): antes de restaurar a FK antiga por ("parceiroId","lojaId","principalId")
-- e remover "principalLojaId", é preciso apagar as marcas adicionais de outra loja ("lojaId" <> "principalLojaId"), que a
-- FK antiga não aceita. O nível 1 decide se libera de novo essas marcas depois.

COMMIT;
