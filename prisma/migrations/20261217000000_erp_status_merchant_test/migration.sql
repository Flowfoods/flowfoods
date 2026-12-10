BEGIN;
CREATE TYPE "EstadoReleituraStatusMerchantTest" AS ENUM ('PENDENTE','EM_EXECUCAO','OBSERVADA','INCONCLUSIVA','FALHA');
CREATE TABLE "ReleituraStatusMerchantTest" (
  id TEXT PRIMARY KEY,
  "parceiroId" TEXT NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "ofertaId" TEXT NOT NULL, "conexaoId" TEXT NOT NULL, "appId" TEXT NOT NULL, "lojaId" TEXT NOT NULL,
  "merchantId" TEXT NOT NULL, "marcaId" TEXT,
  "usuarioId" TEXT NOT NULL CHECK (length(trim("usuarioId")) BETWEEN 1 AND 128),
  "solicitadoEm" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  estado "EstadoReleituraStatusMerchantTest" NOT NULL DEFAULT 'PENDENTE',
  tentativas INTEGER NOT NULL DEFAULT 0 CHECK (tentativas BETWEEN 0 AND 3),
  posse UUID, "expiraEm" TIMESTAMPTZ(3), "concluidoEm" TIMESTAMPTZ(3), motivo TEXT,
  "httpStatus" INTEGER CHECK ("httpStatus" BETWEEN 100 AND 599),
  "canalRecebido" TEXT CHECK ("canalRecebido" IN ('ifood-app','MARKETPLACE')),
  disponivel BOOLEAN, "estadoCanal" TEXT CHECK ("estadoCanal" IN ('OK','WARNING','CLOSED','ERROR','UNAVAILABLE')),
  "quantidadeValidacoes" INTEGER CHECK ("quantidadeValidacoes">=0),
  validacoes JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(validacoes)='array'),
  FOREIGN KEY ("parceiroId","ofertaId") REFERENCES "OfertaCatalogFicha"("parceiroId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (CASE WHEN estado='PENDENTE' THEN tentativas=0 AND posse IS NULL AND "expiraEm" IS NULL AND "concluidoEm" IS NULL
    WHEN estado='EM_EXECUCAO' THEN tentativas>0 AND posse IS NOT NULL AND "expiraEm" IS NOT NULL AND "concluidoEm" IS NULL
    ELSE tentativas>0 AND posse IS NULL AND "expiraEm" IS NULL AND "concluidoEm" IS NOT NULL END),
  CHECK (CASE WHEN estado='OBSERVADA' THEN "httpStatus" IS NOT DISTINCT FROM 200 AND "canalRecebido" IS NOT NULL
      AND disponivel IS NOT NULL AND "estadoCanal" IS NOT NULL AND "quantidadeValidacoes" IS NOT NULL
      AND jsonb_array_length(validacoes)<="quantidadeValidacoes" AND motivo IS NULL
    ELSE "canalRecebido" IS NULL AND disponivel IS NULL AND "estadoCanal" IS NULL
      AND "quantidadeValidacoes" IS NULL AND validacoes='[]' AND
      (estado IN ('INCONCLUSIVA','FALHA') OR ("httpStatus" IS NULL AND motivo IS NULL)) END)
);
CREATE UNIQUE INDEX "ReleituraStatusMerchantTest_ativa_key" ON "ReleituraStatusMerchantTest"
  ("parceiroId","conexaoId","appId") WHERE estado IN ('PENDENTE','EM_EXECUCAO');
CREATE INDEX "ReleituraStatusMerchantTest_historico_idx" ON "ReleituraStatusMerchantTest"
  ("parceiroId","conexaoId","appId","solicitadoEm");
CREATE INDEX "ReleituraStatusMerchantTest_fila_idx" ON "ReleituraStatusMerchantTest" ("parceiroId","solicitadoEm")
  WHERE estado IN ('PENDENTE','EM_EXECUCAO');

CREATE FUNCTION erp_conferir_status_merchant_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF (NEW.id,NEW."parceiroId",NEW."ofertaId",NEW."conexaoId",NEW."appId",NEW."lojaId",NEW."merchantId",NEW."marcaId",NEW."usuarioId",NEW."solicitadoEm")
      IS DISTINCT FROM (OLD.id,OLD."parceiroId",OLD."ofertaId",OLD."conexaoId",OLD."appId",OLD."lojaId",OLD."merchantId",OLD."marcaId",OLD."usuarioId",OLD."solicitadoEm")
      OR OLD.estado NOT IN ('PENDENTE','EM_EXECUCAO') OR NEW.estado='PENDENTE' THEN
      RAISE EXCEPTION 'status_merchant_test_imutavel' USING ERRCODE='check_violation';
    END IF;
  ELSIF NEW.estado<>'PENDENTE' THEN
    RAISE EXCEPTION 'status_merchant_test_estado_inicial' USING ERRCODE='check_violation';
  END IF;

  IF (TG_OP='INSERT' OR NEW.estado='OBSERVADA') AND NOT EXISTS (
    SELECT 1 FROM "OfertaCatalogFicha" f JOIN erp_catalog_origens_test() o ON
      (o."lojaId",o."conexaoId",o."appId",o."merchantId")=(f."lojaId",f."conexaoId",f."appId",f."merchantId")
      AND o."marcaId" IS NOT DISTINCT FROM f."marcaId"
    WHERE f."parceiroId"=NEW."parceiroId" AND f.id=NEW."ofertaId" AND f.atual AND f.ambiente='TEST'
      AND (f."lojaId",f."conexaoId",f."appId",f."merchantId")=(NEW."lojaId",NEW."conexaoId",NEW."appId",NEW."merchantId")
      AND f."marcaId" IS NOT DISTINCT FROM NEW."marcaId"
  ) THEN
    RAISE EXCEPTION 'status_merchant_test_origem_indisponivel' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_conferir_status_merchant_test() FROM PUBLIC;
CREATE TRIGGER "ReleituraStatusMerchantTest_confere" BEFORE INSERT OR UPDATE ON "ReleituraStatusMerchantTest"
  FOR EACH ROW EXECUTE FUNCTION erp_conferir_status_merchant_test();
CREATE TRIGGER "ReleituraStatusMerchantTest_sem_delete" BEFORE DELETE ON "ReleituraStatusMerchantTest"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "ReleituraStatusMerchantTest_sem_truncate" BEFORE TRUNCATE ON "ReleituraStatusMerchantTest"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();
REVOKE ALL ON TABLE "ReleituraStatusMerchantTest" FROM PUBLIC;
DO $$ BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"OfertaCatalogFicha"'::regclass) THEN
    ALTER TABLE "ReleituraStatusMerchantTest" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "ReleituraStatusMerchantTest" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "ReleituraStatusMerchantTest_do_parceiro" ON "ReleituraStatusMerchantTest" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT, INSERT, UPDATE (estado,tentativas,posse,"expiraEm","concluidoEm",motivo,"httpStatus","canalRecebido",disponivel,"estadoCanal","quantidadeValidacoes",validacoes)
      ON "ReleituraStatusMerchantTest" TO erp_tenant;
  END IF;
END $$;
COMMIT;
