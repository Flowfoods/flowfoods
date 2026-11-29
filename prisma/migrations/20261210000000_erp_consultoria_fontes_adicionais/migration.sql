BEGIN;

-- Todos os recortes já liberados continuam somente com a sua principal.
ALTER TABLE "LiberacaoDeModulo" ADD COLUMN "consultoriaRevisao" INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX "LiberacaoDeModulo_recorte_key"
  ON "LiberacaoDeModulo" ("parceiroId", "consultoriaLojaId", "consultoriaConexaoId");

CREATE TABLE "ConsultoriaFonteAdicional" (
  "parceiroId" TEXT NOT NULL,
  "lojaId" TEXT NOT NULL,
  "principalId" TEXT NOT NULL,
  "conexaoId" TEXT NOT NULL,
  PRIMARY KEY ("parceiroId", "conexaoId"),
  CHECK ("conexaoId" <> "principalId"),
  CONSTRAINT "ConsultoriaFonteAdicional_recorte_fkey" FOREIGN KEY ("parceiroId","lojaId","principalId")
    REFERENCES "LiberacaoDeModulo" ("parceiroId","consultoriaLojaId","consultoriaConexaoId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "ConsultoriaFonteAdicional_conexao_fkey" FOREIGN KEY ("parceiroId","lojaId","conexaoId")
    REFERENCES "IntegracaoConexao" ("parceiroId","lojaId","id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TRIGGER "ConsultoriaFonteAdicional_parceiro_imutavel" BEFORE UPDATE ON "ConsultoriaFonteAdicional"
  FOR EACH ROW EXECUTE FUNCTION erp_parceiro_imutavel();
REVOKE ALL ON TABLE "ConsultoriaFonteAdicional" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='erp_tenant') THEN
    REVOKE ALL ON TABLE "ConsultoriaFonteAdicional" FROM erp_tenant;
  END IF;
  IF (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('"LiberacaoDeModulo"')) THEN
    ALTER TABLE "ConsultoriaFonteAdicional" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "ConsultoriaFonteAdicional" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "ConsultoriaFonteAdicional_do_parceiro" ON "ConsultoriaFonteAdicional" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT, INSERT, DELETE ON TABLE "ConsultoriaFonteAdicional" TO erp_tenant;
  END IF;
END $$;
COMMIT;
