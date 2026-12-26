BEGIN;
-- Operações manuais de Avaliações na loja TEST. O recibo fixa a origem e o período; o caso fixa a avaliação.
CREATE TABLE "OperacaoReviewTest" (
  id text PRIMARY KEY,
  "parceiroId" text NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "lojaId" text NOT NULL, "reciboId" text NOT NULL, "sugestaoId" text NOT NULL, revisao integer,
  operacao text NOT NULL CHECK (operacao IN ('RESPONDER','CONFLITO','CONFERIR','AUSENTE','LIMITE')),
  "usuarioId" text NOT NULL, situacao text NOT NULL DEFAULT 'PENDENTE',
  "solicitadoEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "limiteEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "enviadoEm" timestamptz(3), posse uuid, "concluidoEm" timestamptz(3), http integer, motivo text,
  chamadas jsonb NOT NULL DEFAULT '[]', "retomarEm" timestamptz(3),
  CONSTRAINT "OperacaoReviewTest_recibo_fk" FOREIGN KEY ("parceiroId","reciboId")
    REFERENCES "ConsultaPeriodoReviewTest"("parceiroId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "OperacaoReviewTest_caso_fk" FOREIGN KEY ("parceiroId","sugestaoId")
    REFERENCES "CasoReview"("parceiroId","sugestaoId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "OperacaoReviewTest_aprovacao_fk" FOREIGN KEY ("parceiroId","sugestaoId",revisao)
    REFERENCES "ReviewSugestaoAprovacao"("parceiroId","sugestaoId",revisao) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((operacao IN ('RESPONDER','CONFLITO','CONFERIR')) = (revisao IS NOT NULL)),
  CHECK (motivo ~ '^[a-z0-9-]{1,64}$'),
  CHECK (http BETWEEN 100 AND 599),
  CHECK (jsonb_typeof(chamadas)='array' AND jsonb_array_length(chamadas)<=40),
  CHECK ((situacao IN ('PENDENTE','ENVIANDO') AND "concluidoEm" IS NULL AND http IS NULL AND motivo IS NULL AND "retomarEm" IS NULL)
    OR (situacao IN ('BLOQUEADA','RECUSADA','INCERTA','CONFIRMADA') AND "concluidoEm" IS NOT NULL AND motivo IS NOT NULL AND posse IS NULL)),
  -- Só as duas operações que escrevem no iFood têm instante de envio e podem ser recusadas.
  CHECK (CASE WHEN operacao IN ('RESPONDER','CONFLITO') THEN (situacao IN ('PENDENTE','BLOQUEADA')) = ("enviadoEm" IS NULL)
    ELSE "enviadoEm" IS NULL AND situacao NOT IN ('ENVIANDO','RECUSADA') END),
  -- Só uma recusa oficial libera outro envio. Sem HTTP de recusa, o resultado é incerto.
  CHECK (situacao<>'RECUSADA' OR (http IS NOT NULL AND http IN (400,401,403,404,409,422,429))),
  CHECK ("enviadoEm">="solicitadoEm" AND "enviadoEm"<"limiteEm"),
  CHECK (situacao<>'ENVIANDO' OR posse IS NOT NULL)
);
CREATE INDEX "OperacaoReviewTest_fila_idx" ON "OperacaoReviewTest"("parceiroId",situacao,"solicitadoEm");
CREATE INDEX "OperacaoReviewTest_caso_idx" ON "OperacaoReviewTest"("parceiroId","sugestaoId","solicitadoEm");
CREATE UNIQUE INDEX "OperacaoReviewTest_um_por_vez" ON "OperacaoReviewTest"("parceiroId","lojaId")
  WHERE situacao IN ('PENDENTE','ENVIANDO');
-- Resultado incerto continua ocupando a avaliação: um segundo POST em dez minutos editaria a resposta.
CREATE UNIQUE INDEX "OperacaoReviewTest_sem_repetir" ON "OperacaoReviewTest"("parceiroId","sugestaoId")
  WHERE operacao IN ('RESPONDER','CONFLITO') AND situacao NOT IN ('BLOQUEADA','RECUSADA');

CREATE FUNCTION erp_operacao_review_test_valida(tipo text, loja text, recibo text, sugestao text, versao integer, operador text)
RETURNS boolean LANGUAGE sql VOLATILE SET search_path FROM CURRENT AS $$
  SELECT erp_operador_cozinha_test_ativo(operador) AND COALESCE((
    SELECT count(*)=1 AND bool_and(EXISTS (
      SELECT 1 FROM "ConsultaPeriodoReviewTest" r
      JOIN "CasoReview" c ON c."parceiroId"=r."parceiroId" AND c."sugestaoId"=sugestao AND c.origem='IFOOD_TEST'
        AND c."lojaId"=r."lojaId" AND c."merchantId"=r."merchantId"
      WHERE r."parceiroId"=NULLIF(current_setting('app.parceiro_id',true),'') AND r.cobertura='COMPLETA' AND r."concluidoEm" IS NOT NULL
        -- O recibo precisa ser o último da mesma origem e conter a avaliação do caso.
        AND r.id=recibo AND r.id=(SELECT u.id FROM "ConsultaPeriodoReviewTest" u WHERE u."parceiroId"=r."parceiroId"
          AND (u."lojaId",u."moduloId",u."appId",u."conexaoId",u."merchantId",u."marcaId") IS NOT DISTINCT FROM
              (o."lojaId",o."moduloId",o."appId",o."conexaoId",o."merchantId",o."marcaId")
          ORDER BY u."solicitadoEm" DESC,u.id DESC LIMIT 1)
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(r."itensCaixa") i WHERE i->>'avaliacaoId'=c."avaliacaoRef")
        AND (tipo NOT IN ('RESPONDER','CONFLITO') OR EXISTS (SELECT 1 FROM "ReviewSugestao" s
          WHERE s."parceiroId"=c."parceiroId" AND s.id=c."sugestaoId" AND s.estado='APROVADA' AND s."revisaoAtual"=versao))
    )) FROM erp_origens_review_test(loja,true) o),false)
$$;

CREATE FUNCTION erp_conferir_operacao_review_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE mutaveis text[] := ARRAY['situacao','posse','enviadoEm','concluidoEm','http','motivo','chamadas','retomarEm'];
DECLARE envia boolean := NEW.operacao IN ('RESPONDER','CONFLITO');
BEGIN
  IF (TG_OP='INSERT' OR (NEW.situacao='ENVIANDO' AND OLD.situacao='PENDENTE')) AND NOT erp_operacao_review_test_valida(
      NEW.operacao,NEW."lojaId",NEW."reciboId",NEW."sugestaoId",NEW.revisao,NEW."usuarioId")
  THEN RAISE EXCEPTION 'operacao_review_origem_invalida' USING ERRCODE='check_violation'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.situacao<>'PENDENTE' OR NEW.posse IS NOT NULL OR NEW.chamadas<>'[]' THEN
      RAISE EXCEPTION 'operacao_review_transicao_invalida' USING ERRCODE='check_violation'; END IF;
    NEW."solicitadoEm":=clock_timestamp();
    NEW."limiteEm":=NEW."solicitadoEm"+interval '90 seconds';
  ELSIF (to_jsonb(NEW)-mutaveis) IS DISTINCT FROM (to_jsonb(OLD)-mutaveis) OR (CASE OLD.situacao
      WHEN 'PENDENTE' THEN NEW.situacao='BLOQUEADA'
        OR (NEW.situacao='PENDENTE' AND OLD.posse IS NULL AND NEW.posse IS NOT NULL)
        OR (envia AND NEW.situacao='ENVIANDO' AND NEW.posse=OLD.posse AND NEW."limiteEm">clock_timestamp())
        OR (NOT envia AND NEW.situacao IN ('CONFIRMADA','INCERTA') AND OLD.posse IS NOT NULL)
      WHEN 'ENVIANDO' THEN NEW.situacao IN ('CONFIRMADA','RECUSADA','INCERTA') AND NEW."enviadoEm"=OLD."enviadoEm"
      ELSE false END) IS NOT TRUE
  THEN RAISE EXCEPTION 'operacao_review_transicao_invalida' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "OperacaoReviewTest_confere" BEFORE INSERT OR UPDATE ON "OperacaoReviewTest"
  FOR EACH ROW EXECUTE FUNCTION erp_conferir_operacao_review_test();
CREATE TRIGGER "OperacaoReviewTest_sem_delete" BEFORE DELETE ON "OperacaoReviewTest"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "OperacaoReviewTest_sem_truncate" BEFORE TRUNCATE ON "OperacaoReviewTest"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();
REVOKE ALL ON TABLE "OperacaoReviewTest" FROM PUBLIC;
REVOKE ALL ON FUNCTION erp_conferir_operacao_review_test(),
  erp_operacao_review_test_valida(text,text,text,text,integer,text) FROM PUBLIC;
DO $$ BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"ConsultaPeriodoReviewTest"'::regclass) THEN
    ALTER TABLE "OperacaoReviewTest" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "OperacaoReviewTest" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "OperacaoReviewTest_do_parceiro" ON "OperacaoReviewTest" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT, INSERT, UPDATE (situacao,posse,"enviadoEm","concluidoEm",http,motivo,chamadas,"retomarEm")
      ON "OperacaoReviewTest" TO erp_tenant;
    GRANT EXECUTE ON FUNCTION erp_operacao_review_test_valida(text,text,text,text,integer,text) TO erp_tenant;
  END IF;
END $$;
COMMIT;
