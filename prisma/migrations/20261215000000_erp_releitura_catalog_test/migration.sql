BEGIN;
CREATE UNIQUE INDEX "OfertaCatalogFicha_parceiro_id_key" ON "OfertaCatalogFicha" ("parceiroId", id);
CREATE TYPE "EstadoReleituraCatalogTest" AS ENUM ('PENDENTE','EM_EXECUCAO','VENDAVEL','INDISPONIVEL','INCONCLUSIVA','FALHA');
CREATE TABLE "ReleituraCatalogTest" (
  id TEXT PRIMARY KEY, "parceiroId" TEXT NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "ofertaId" TEXT NOT NULL, "conexaoId" TEXT NOT NULL, "consultaSha256" TEXT NOT NULL CHECK ("consultaSha256" ~ '^[a-f0-9]{64}$'),
  "usuarioId" TEXT NOT NULL CHECK (length(trim("usuarioId")) BETWEEN 1 AND 128),
  "solicitadoEm" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, estado "EstadoReleituraCatalogTest" NOT NULL DEFAULT 'PENDENTE',
  tentativas INTEGER NOT NULL DEFAULT 0 CHECK (tentativas BETWEEN 0 AND 3), motivo TEXT, posse UUID, "expiraEm" TIMESTAMPTZ(3), "concluidoEm" TIMESTAMPTZ(3),
  FOREIGN KEY ("parceiroId","ofertaId") REFERENCES "OfertaCatalogFicha"("parceiroId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (CASE WHEN estado='PENDENTE' THEN tentativas=0 AND posse IS NULL AND "expiraEm" IS NULL AND "concluidoEm" IS NULL
         WHEN estado='EM_EXECUCAO' THEN tentativas>0 AND posse IS NOT NULL AND "expiraEm" IS NOT NULL AND "concluidoEm" IS NULL
         ELSE tentativas>0 AND posse IS NULL AND "expiraEm" IS NULL AND "concluidoEm" IS NOT NULL END)
);
CREATE UNIQUE INDEX "ReleituraCatalogTest_ativa_key" ON "ReleituraCatalogTest" ("parceiroId","ofertaId") WHERE estado IN ('PENDENTE','EM_EXECUCAO');
CREATE INDEX "ReleituraCatalogTest_historico_idx" ON "ReleituraCatalogTest" ("parceiroId","ofertaId","solicitadoEm");
CREATE INDEX "ReleituraCatalogTest_fila_idx" ON "ReleituraCatalogTest" ("parceiroId","solicitadoEm") WHERE estado IN ('PENDENTE','EM_EXECUCAO');

CREATE FUNCTION erp_conferir_releitura_catalog_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF (NEW.id,NEW."parceiroId",NEW."ofertaId",NEW."conexaoId",NEW."consultaSha256",NEW."usuarioId",NEW."solicitadoEm")
      IS DISTINCT FROM (OLD.id,OLD."parceiroId",OLD."ofertaId",OLD."conexaoId",OLD."consultaSha256",OLD."usuarioId",OLD."solicitadoEm")
      OR OLD.estado NOT IN ('PENDENTE','EM_EXECUCAO') THEN
      RAISE EXCEPTION 'releitura_catalog_imutavel' USING ERRCODE='check_violation';
    END IF;
  ELSIF NEW.estado<>'PENDENTE' OR NOT EXISTS (
    SELECT 1 FROM "OfertaCatalogFicha" f JOIN erp_catalog_origens_test() o ON
      (o."lojaId",o."conexaoId",o."appId",o."merchantId")=(f."lojaId",f."conexaoId",f."appId",f."merchantId")
      AND o."marcaId" IS NOT DISTINCT FROM f."marcaId"
    WHERE f."parceiroId"=NEW."parceiroId" AND f.id=NEW."ofertaId" AND f.atual AND f.ambiente='TEST'
      AND f."conexaoId"=NEW."conexaoId" AND f."consultaSha256"=NEW."consultaSha256"
  ) THEN
    RAISE EXCEPTION 'releitura_catalog_origem_indisponivel' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_conferir_releitura_catalog_test() FROM PUBLIC;
CREATE TRIGGER "ReleituraCatalogTest_confere" BEFORE INSERT OR UPDATE ON "ReleituraCatalogTest" FOR EACH ROW EXECUTE FUNCTION erp_conferir_releitura_catalog_test();
CREATE TRIGGER "ReleituraCatalogTest_sem_delete" BEFORE DELETE ON "ReleituraCatalogTest" FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "ReleituraCatalogTest_sem_truncate" BEFORE TRUNCATE ON "ReleituraCatalogTest" FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();
REVOKE ALL ON TABLE "ReleituraCatalogTest" FROM PUBLIC;
DO $$ BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"OfertaCatalogFicha"'::regclass) THEN
    ALTER TABLE "ReleituraCatalogTest" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "ReleituraCatalogTest" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "ReleituraCatalogTest_do_parceiro" ON "ReleituraCatalogTest" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT, INSERT, UPDATE (estado,tentativas,motivo,posse,"expiraEm","concluidoEm") ON "ReleituraCatalogTest" TO erp_tenant;
  END IF;
END $$;
COMMIT;
