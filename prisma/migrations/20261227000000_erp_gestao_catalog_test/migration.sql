BEGIN;

CREATE TABLE "GestaoCatalogTest" (
  id text PRIMARY KEY,
  "parceiroId" text NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "ofertaId" text NOT NULL, "conexaoId" text NOT NULL,
  "consultaSha256" text NOT NULL CHECK ("consultaSha256" ~ '^[a-f0-9]{64}$'),
  "usuarioId" text NOT NULL CHECK (length(trim("usuarioId")) BETWEEN 1 AND 128),
  etapa integer NOT NULL, operacao text NOT NULL, estado text NOT NULL DEFAULT 'PENDENTE',
  "solicitadoEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "iniciadoEm" timestamptz(3), "concluidoEm" timestamptz(3),
  dados jsonb NOT NULL CHECK (jsonb_typeof(dados)='object'),
  recibo jsonb CHECK (jsonb_typeof(recibo)='object'),
  FOREIGN KEY ("parceiroId","ofertaId") REFERENCES "OfertaCatalogFicha"("parceiroId",id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "GestaoCatalogTest_operacao" CHECK ((etapa,operacao) IN (
    (1,'CRIAR_CATEGORIA'), (2,'CRIAR_SIMPLES'), (3,'CRIAR_COMPOSTO'), (4,'PRECO_ITEM'),
    (5,'PRECO_OPCAO'), (6,'PAUSAR_OPCAO'), (7,'PAUSAR_SIMPLES'), (8,'PAUSAR_COMPOSTO')
  )),
  CONSTRAINT "GestaoCatalogTest_estado" CHECK (
    (estado='PENDENTE' AND "iniciadoEm" IS NULL AND "concluidoEm" IS NULL AND recibo IS NULL)
    OR (estado='EM_EXECUCAO' AND "iniciadoEm" IS NOT NULL AND "concluidoEm" IS NULL AND recibo IS NULL)
    OR (estado IN ('CONFIRMADO','FALHA','INCERTO') AND ("iniciadoEm" IS NOT NULL OR estado='FALHA')
        AND "concluidoEm" IS NOT NULL AND recibo IS NOT NULL)
  )
);

-- Uma interrupção após o envio não libera a etapa para uma segunda tentativa.
CREATE UNIQUE INDEX "GestaoCatalogTest_etapa_key" ON "GestaoCatalogTest"("parceiroId","ofertaId",etapa);
CREATE UNIQUE INDEX "GestaoCatalogTest_ativa_key" ON "GestaoCatalogTest"("parceiroId","conexaoId")
  WHERE estado IN ('PENDENTE','EM_EXECUCAO');
CREATE INDEX "GestaoCatalogTest_fila_idx" ON "GestaoCatalogTest"("parceiroId",estado,"solicitadoEm");

CREATE FUNCTION erp_conferir_gestao_catalog_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW."parceiroId" IS DISTINCT FROM NULLIF(current_setting('app.parceiro_id',true),'') THEN
    RAISE EXCEPTION 'gestao_catalog_parceiro_invalido' USING ERRCODE='check_violation';
  END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.estado<>'PENDENTE' OR NOT EXISTS (
      SELECT 1 FROM "OfertaCatalogFicha" f JOIN erp_catalog_origens_test() o ON
        (o."lojaId",o."conexaoId",o."appId",o."merchantId")=(f."lojaId",f."conexaoId",f."appId",f."merchantId")
        AND o."marcaId" IS NOT DISTINCT FROM f."marcaId"
      WHERE f."parceiroId"=NEW."parceiroId" AND f.id=NEW."ofertaId" AND f.atual AND f.ambiente='TEST'
        AND f."conexaoId"=NEW."conexaoId" AND f."consultaSha256"=NEW."consultaSha256"
      FOR SHARE OF f
    ) THEN
      RAISE EXCEPTION 'gestao_catalog_origem_indisponivel' USING ERRCODE='check_violation';
    END IF;
    IF NEW.etapa>1 AND NOT EXISTS (
      SELECT 1 FROM "GestaoCatalogTest" anterior
      WHERE anterior."parceiroId"=NEW."parceiroId" AND anterior."ofertaId"=NEW."ofertaId"
        AND anterior."conexaoId"=NEW."conexaoId" AND anterior."consultaSha256"=NEW."consultaSha256"
        AND anterior.etapa=NEW.etapa-1 AND anterior.estado='CONFIRMADO'
    ) THEN
      RAISE EXCEPTION 'gestao_catalog_etapa_anterior_pendente' USING ERRCODE='check_violation';
    END IF;
  ELSIF (to_jsonb(NEW)-ARRAY['estado','iniciadoEm','concluidoEm','recibo'])
      IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['estado','iniciadoEm','concluidoEm','recibo'])
    OR NOT (
      (OLD.estado='PENDENTE' AND (NEW.estado='EM_EXECUCAO' OR (NEW.estado='FALHA' AND NEW."iniciadoEm" IS NULL)))
      OR (OLD.estado='EM_EXECUCAO' AND NEW.estado IN ('CONFIRMADO','FALHA','INCERTO')
          AND NEW."iniciadoEm" IS NOT DISTINCT FROM OLD."iniciadoEm")
    ) THEN
    RAISE EXCEPTION 'gestao_catalog_transicao_invalida' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_conferir_gestao_catalog_test() FROM PUBLIC;
CREATE TRIGGER "GestaoCatalogTest_confere" BEFORE INSERT OR UPDATE ON "GestaoCatalogTest"
  FOR EACH ROW EXECUTE FUNCTION erp_conferir_gestao_catalog_test();
CREATE TRIGGER "GestaoCatalogTest_sem_delete" BEFORE DELETE ON "GestaoCatalogTest"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "GestaoCatalogTest_sem_truncate" BEFORE TRUNCATE ON "GestaoCatalogTest"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();
REVOKE ALL ON TABLE "GestaoCatalogTest" FROM PUBLIC;
DO $$ BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"OfertaCatalogFicha"'::regclass) THEN
    ALTER TABLE "GestaoCatalogTest" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "GestaoCatalogTest" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "GestaoCatalogTest_do_parceiro" ON "GestaoCatalogTest" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT, INSERT, UPDATE (estado,"iniciadoEm","concluidoEm",recibo) ON "GestaoCatalogTest" TO erp_tenant;
  END IF;
END $$;
COMMIT;
