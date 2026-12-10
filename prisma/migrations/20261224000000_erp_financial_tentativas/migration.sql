BEGIN;
-- Cada tentativa da coleta Financial mensal pelo worker: o resultado (coletada, recusada ou inconclusiva), o motivo
-- em código e a contagem de eventos. Sem valores e sem resposta do iFood. Só inclusão: o histórico não se altera.
CREATE TABLE "IntegracaoTentativaFinancial" (
  id text PRIMARY KEY,
  "parceiroId" text NOT NULL, "lojaId" text NOT NULL, "conexaoId" text NOT NULL,
  competencia text NOT NULL, estado text NOT NULL, motivo text, http integer, eventos integer,
  pendencias text[] NOT NULL DEFAULT '{}',
  "tentadaEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IFT_parceiro_fk" FOREIGN KEY ("parceiroId") REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "IFT_conexao_fk" FOREIGN KEY ("parceiroId","lojaId","conexaoId") REFERENCES "IntegracaoConexao"("parceiroId","lojaId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "IFT_mes" CHECK (competencia ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND left(competencia,4)<>'0000'),
  CONSTRAINT "IFT_estado" CHECK (estado IN ('COLETADA','RECUSADA','INCONCLUSIVA')),
  CONSTRAINT "IFT_motivo" CHECK (motivo IS NULL OR motivo ~ '^[a-z][a-z0-9-]{0,59}$'),
  CONSTRAINT "IFT_http" CHECK (http IS NULL OR http BETWEEN 100 AND 599),
  CONSTRAINT "IFT_eventos" CHECK (eventos IS NULL OR eventos BETWEEN 0 AND 10000),
  -- Cada pendência é um código (`SEM_EVENTOS`): a vírgula do separador não pode estar dentro de um item.
  CONSTRAINT "IFT_pendencias" CHECK (cardinality(pendencias) <= 8 AND array_position(pendencias,NULL) IS NULL
    AND array_to_string(pendencias,',') ~ '^([A-Z][A-Z_]{0,59}(,[A-Z][A-Z_]{0,59})*)?$'
    AND cardinality(string_to_array(array_to_string(pendencias,','),',')) = cardinality(pendencias)),
  -- Comparação com NULL não recusa: cada ramo exige explicitamente o que não pode faltar.
  CONSTRAINT "IFT_resultado" CHECK (CASE estado
    WHEN 'COLETADA' THEN motivo IS NULL AND http IS NULL AND eventos IS NOT NULL AND eventos >= 1 AND cardinality(pendencias) = 0
    WHEN 'RECUSADA' THEN motivo IS NOT NULL AND eventos IS NULL AND cardinality(pendencias) = 0
    ELSE motivo IS NOT NULL OR cardinality(pendencias) > 0 END),
  CONSTRAINT "IFT_instante" CHECK (isfinite("tentadaEm"))
);
CREATE INDEX "IFT_loja_mes_idx" ON "IntegracaoTentativaFinancial" ("parceiroId","lojaId",competencia,"conexaoId","tentadaEm" DESC,id DESC);

CREATE TRIGGER "IFT_imutavel" BEFORE UPDATE OR DELETE ON "IntegracaoTentativaFinancial" FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "IFT_sem_truncate" BEFORE TRUNCATE ON "IntegracaoTentativaFinancial" FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();
REVOKE ALL ON "IntegracaoTentativaFinancial" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='erp_tenant') THEN
    REVOKE ALL ON "IntegracaoTentativaFinancial" FROM erp_tenant;
  END IF;
  IF (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('"Loja"')) THEN
    ALTER TABLE "IntegracaoTentativaFinancial" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "IntegracaoTentativaFinancial" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "IFT_parceiro" ON "IntegracaoTentativaFinancial" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT,INSERT ON "IntegracaoTentativaFinancial" TO erp_tenant;
  END IF;
END $$;
COMMIT;
