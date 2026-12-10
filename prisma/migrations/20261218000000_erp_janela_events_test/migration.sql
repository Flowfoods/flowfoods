BEGIN;
CREATE TYPE "EstadoJanelaEventsTest" AS ENUM ('ABERTA','COM_EVENTOS','SEM_EVENTOS','EXPIRADA','FALHA');
CREATE TABLE "JanelaEventsTest" (
  id TEXT PRIMARY KEY,
  "parceiroId" TEXT NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "ofertaId" TEXT NOT NULL, "conexaoId" TEXT NOT NULL, "appId" TEXT NOT NULL, "lojaId" TEXT NOT NULL,
  "merchantId" TEXT NOT NULL, "marcaId" TEXT, "usuarioId" TEXT NOT NULL CHECK (length(trim("usuarioId")) BETWEEN 1 AND 128),
  estado "EstadoJanelaEventsTest" NOT NULL DEFAULT 'ABERTA',
  "solicitadoEm" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "limiteEm" TIMESTAMPTZ(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP + interval '5 minutes'),
  "proximaEm" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "concluidoEm" TIMESTAMPTZ(3), posse UUID, "expiraEm" TIMESTAMPTZ(3),
  tentativas INTEGER NOT NULL DEFAULT 0 CHECK (tentativas BETWEEN 0 AND 10),
  "rodadasConfirmadas" INTEGER NOT NULL DEFAULT 0 CHECK ("rodadasConfirmadas" BETWEEN 0 AND tentativas),
  novos INTEGER NOT NULL DEFAULT 0 CHECK (novos>=0), reentregues INTEGER NOT NULL DEFAULT 0 CHECK (reentregues>=0),
  "httpPolling" INTEGER CHECK ("httpPolling" BETWEEN 100 AND 599),
  ack TEXT CHECK (ack IN ('aceito','sem-lote-disponivel','pendente','inconclusivo')),
  disponivel BOOLEAN, "estadoCanal" TEXT CHECK ("estadoCanal" IN ('OK','WARNING','CLOSED','ERROR','UNAVAILABLE')),
  "statusMerchantEm" TIMESTAMPTZ(3), "posseAmostra" UUID, "amostraAte" TIMESTAMPTZ(3),
  FOREIGN KEY ("parceiroId","ofertaId") REFERENCES "OfertaCatalogFicha"("parceiroId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ("limiteEm"="solicitadoEm"+interval '5 minutes' AND "proximaEm">="solicitadoEm"),
  CHECK ((posse IS NULL)=("expiraEm" IS NULL) AND ("expiraEm" IS NULL OR "expiraEm"<="limiteEm")),
  CHECK (("posseAmostra" IS NULL)=("amostraAte" IS NULL) AND
    ("amostraAte" IS NULL OR ("amostraAte"<="limiteEm" AND "statusMerchantEm" IS NULL AND posse IS NULL))),
  CHECK ((estado='ABERTA')=("concluidoEm" IS NULL) AND (estado='ABERTA' OR posse IS NULL)),
  CHECK (estado<>'ABERTA' OR ((tentativas<10 OR posse IS NOT NULL) AND novos=0 AND reentregues=0)),
  CHECK (estado<>'COM_EVENTOS' OR ((novos>0 OR reentregues>0) AND ack IS NOT DISTINCT FROM 'aceito' AND "rodadasConfirmadas"=tentativas)),
  CHECK (estado<>'SEM_EVENTOS' OR (novos=0 AND reentregues=0 AND "rodadasConfirmadas"=10)),
  CHECK ((disponivel IS NULL)=("estadoCanal" IS NULL) AND (disponivel IS NULL)=("statusMerchantEm" IS NULL)
     AND ("statusMerchantEm" IS NULL OR "statusMerchantEm" BETWEEN "solicitadoEm" AND "limiteEm"))
);
CREATE UNIQUE INDEX "JanelaEventsTest_aberta_key" ON "JanelaEventsTest" ("parceiroId","conexaoId","appId") WHERE estado='ABERTA';
CREATE INDEX "JanelaEventsTest_historico_idx" ON "JanelaEventsTest" ("parceiroId","conexaoId","appId","solicitadoEm");
CREATE INDEX "JanelaEventsTest_fila_idx" ON "JanelaEventsTest" ("parceiroId","proximaEm") WHERE estado='ABERTA';

CREATE FUNCTION erp_conferir_janela_events_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE registrando_amostra boolean := false;
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.estado<>'ABERTA' OR NEW.tentativas<>0 OR NEW.posse IS NOT NULL OR NEW.disponivel IS NOT NULL OR
       NEW."posseAmostra" IS NOT NULL OR NEW.ack IS NOT NULL OR NEW."httpPolling" IS NOT NULL THEN
      RAISE EXCEPTION 'janela_events_test_inicio_invalido' USING ERRCODE='check_violation';
    END IF;
    NEW."solicitadoEm" := clock_timestamp();
    NEW."limiteEm" := NEW."solicitadoEm" + interval '5 minutes';
    NEW."proximaEm" := NEW."solicitadoEm";
  ELSIF OLD."posseAmostra" IS NOT NULL AND OLD."statusMerchantEm" IS NULL AND NEW."statusMerchantEm" IS NOT NULL THEN
    -- A medição opcional só pode preencher os três campos do canal no recibo já salvo.
    registrando_amostra := true;
    IF OLD."amostraAte"<=clock_timestamp() OR NEW."posseAmostra" IS NOT NULL OR
       (to_jsonb(OLD)-ARRAY['statusMerchantEm','estadoCanal','disponivel','posseAmostra','amostraAte'])
       IS DISTINCT FROM (to_jsonb(NEW)-ARRAY['statusMerchantEm','estadoCanal','disponivel','posseAmostra','amostraAte']) THEN
      RAISE EXCEPTION 'janela_events_test_amostra_invalida' USING ERRCODE='check_violation';
    END IF;
    NEW."statusMerchantEm" := clock_timestamp();
  ELSE
    IF OLD.estado<>'ABERTA' OR
      (NEW.id,NEW."parceiroId",NEW."ofertaId",NEW."conexaoId",NEW."appId",NEW."lojaId",NEW."merchantId",NEW."marcaId",NEW."usuarioId",NEW."solicitadoEm",NEW."limiteEm")
        IS DISTINCT FROM (OLD.id,OLD."parceiroId",OLD."ofertaId",OLD."conexaoId",OLD."appId",OLD."lojaId",OLD."merchantId",OLD."marcaId",OLD."usuarioId",OLD."solicitadoEm",OLD."limiteEm")
      OR NEW.tentativas<>OLD.tentativas+(CASE WHEN NEW.posse IS NOT NULL THEN 1 ELSE 0 END)
      OR NEW."rodadasConfirmadas" NOT BETWEEN OLD."rodadasConfirmadas" AND OLD."rodadasConfirmadas"+1
      OR (NEW."statusMerchantEm",NEW.disponivel,NEW."estadoCanal")
          IS DISTINCT FROM (OLD."statusMerchantEm",OLD.disponivel,OLD."estadoCanal") THEN
      RAISE EXCEPTION 'janela_events_test_transicao_invalida' USING ERRCODE='check_violation';
    END IF;
    IF NEW.posse IS NOT NULL AND (OLD.posse IS NOT NULL OR OLD."proximaEm">clock_timestamp() OR
       OLD."limiteEm"<=clock_timestamp() OR NEW."expiraEm"<=clock_timestamp() OR
       NEW."rodadasConfirmadas"<>OLD."rodadasConfirmadas") THEN
      RAISE EXCEPTION 'janela_events_test_reserva_invalida' USING ERRCODE='check_violation';
    END IF;
    IF NEW.estado IN ('ABERTA','COM_EVENTOS','SEM_EVENTOS') AND NEW.posse IS NULL AND
       (OLD.posse IS NULL OR OLD."expiraEm"<=clock_timestamp() OR NEW."rodadasConfirmadas"<>OLD."rodadasConfirmadas"+1) THEN
      RAISE EXCEPTION 'janela_events_test_recibo_sem_posse' USING ERRCODE='check_violation';
    END IF;
    IF NEW.estado='ABERTA' AND NEW.posse IS NULL THEN
      NEW."proximaEm" := clock_timestamp()+interval '30 seconds';
    END IF;
    IF NEW."posseAmostra" IS NOT NULL AND (NEW.estado NOT IN ('ABERTA','COM_EVENTOS') OR
       NEW."posseAmostra" IS DISTINCT FROM OLD.posse OR NEW."amostraAte" IS DISTINCT FROM OLD."expiraEm" OR
       NOT (NEW.tentativas=2 OR (NEW.tentativas=1 AND NEW.estado='COM_EVENTOS'))) THEN
      RAISE EXCEPTION 'janela_events_test_oportunidade_invalida' USING ERRCODE='check_violation';
    END IF;
  END IF;
  IF (TG_OP='INSERT' OR registrando_amostra OR NEW.posse IS NOT NULL OR NEW.estado IN ('COM_EVENTOS','SEM_EVENTOS')) AND NOT EXISTS (
    SELECT 1 FROM "OfertaCatalogFicha" f JOIN erp_catalog_origens_test() o ON
      (o."lojaId",o."conexaoId",o."appId",o."merchantId")=(f."lojaId",f."conexaoId",f."appId",f."merchantId")
      AND o."marcaId" IS NOT DISTINCT FROM f."marcaId"
    WHERE f."parceiroId"=NEW."parceiroId" AND f.id=NEW."ofertaId" AND f.atual AND f.ambiente='TEST'
      AND (f."lojaId",f."conexaoId",f."appId",f."merchantId")=(NEW."lojaId",NEW."conexaoId",NEW."appId",NEW."merchantId")
      AND f."marcaId" IS NOT DISTINCT FROM NEW."marcaId"
  ) THEN
    RAISE EXCEPTION 'janela_events_test_origem_indisponivel' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_conferir_janela_events_test() FROM PUBLIC;
CREATE TRIGGER "JanelaEventsTest_confere" BEFORE INSERT OR UPDATE ON "JanelaEventsTest" FOR EACH ROW EXECUTE FUNCTION erp_conferir_janela_events_test();
CREATE TRIGGER "JanelaEventsTest_sem_delete" BEFORE DELETE ON "JanelaEventsTest" FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "JanelaEventsTest_sem_truncate" BEFORE TRUNCATE ON "JanelaEventsTest" FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();
REVOKE ALL ON TABLE "JanelaEventsTest" FROM PUBLIC;
DO $$ BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"OfertaCatalogFicha"'::regclass) THEN
    ALTER TABLE "JanelaEventsTest" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "JanelaEventsTest" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "JanelaEventsTest_do_parceiro" ON "JanelaEventsTest" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT, INSERT, UPDATE (estado,"proximaEm","concluidoEm",posse,"expiraEm",tentativas,"rodadasConfirmadas",novos,reentregues,"httpPolling",ack,disponivel,"estadoCanal","statusMerchantEm","posseAmostra","amostraAte") ON "JanelaEventsTest" TO erp_tenant;
  END IF;
END $$;
COMMIT;
