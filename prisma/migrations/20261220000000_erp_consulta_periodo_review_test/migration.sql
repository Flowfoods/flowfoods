BEGIN;
CREATE TYPE "EstadoConsultaPeriodoReviewTest" AS ENUM ('PENDENTE','EM_EXECUCAO','CONCLUIDA','INCONCLUSIVA','INDISPONIVEL','FALHA');
CREATE TABLE "ConsultaPeriodoReviewTest" (
  id text PRIMARY KEY, "parceiroId" text NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "moduloId" text NOT NULL, "lojaId" text NOT NULL, "conexaoId" text NOT NULL, "appId" text NOT NULL, "marcaId" text,
  "merchantId" text NOT NULL, de date NOT NULL, ate date NOT NULL, "inicioApi" text NOT NULL, "fimApi" text NOT NULL,
  "usuarioId" text NOT NULL, estado "EstadoConsultaPeriodoReviewTest" NOT NULL DEFAULT 'PENDENTE',
  "solicitadoEm" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "concluidoEm" timestamp(3), posse uuid, "expiraEm" timestamp(3),
  cobertura text, paginas integer NOT NULL DEFAULT 0, total integer, distribuicao integer[] NOT NULL DEFAULT '{}', "semNota" integer,
  "httpLista" integer, "httpResumo" integer, "totalResumo" integer, "validasResumo" integer, "notaResumo" double precision, motivo text,
  FOREIGN KEY ("parceiroId","moduloId") REFERENCES "IntegracaoConexaoModulo"("parceiroId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK (de<=ate AND length("usuarioId") BETWEEN 1 AND 128),
  CHECK ((estado='EM_EXECUCAO')=(posse IS NOT NULL) AND (posse IS NULL)=("expiraEm" IS NULL)
    AND (estado IN ('PENDENTE','EM_EXECUCAO'))=("concluidoEm" IS NULL)),
  CHECK (cobertura IN ('COMPLETA','PARCIAL') AND paginas BETWEEN 0 AND 20),
  CHECK ((cobertura IS NOT DISTINCT FROM 'COMPLETA')=(total IS NOT NULL) AND
    ((total IS NULL AND cardinality(distribuicao)=0 AND "semNota" IS NULL) OR
     (total>=0 AND "semNota">=0 AND "semNota" IS NOT NULL AND cardinality(distribuicao)=5 AND array_position(distribuicao,NULL) IS NULL
      AND 0<=ALL(distribuicao) AND total=distribuicao[1]+distribuicao[2]+distribuicao[3]+distribuicao[4]+distribuicao[5]+"semNota"))),
  CHECK ("httpLista" BETWEEN 100 AND 599 AND "httpResumo" BETWEEN 100 AND 599),
  CHECK ("totalResumo">=0 AND "validasResumo">=0 AND "validasResumo"<="totalResumo" AND "notaResumo" BETWEEN 1 AND 5),
  CHECK ("httpResumo" IS NOT DISTINCT FROM 200 OR ("totalResumo" IS NULL AND "validasResumo" IS NULL AND "notaResumo" IS NULL))
);
CREATE INDEX "ConsultaReview_historico_idx" ON "ConsultaPeriodoReviewTest"("parceiroId","lojaId","solicitadoEm");
CREATE UNIQUE INDEX "ConsultaReview_ativa" ON "ConsultaPeriodoReviewTest"("parceiroId","lojaId") WHERE estado IN ('PENDENTE','EM_EXECUCAO');

-- Somente cadastros da loja do tenant corrente. A gravação fixa liberação, grant, app e origem até o commit.
CREATE FUNCTION erp_origens_review_test(loja text, bloquear boolean)
RETURNS TABLE ("lojaId" text,"conexaoId" text,"appId" text,"moduloId" text,"merchantId" text,"marcaId" text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE trava text := CASE WHEN bloquear THEN ' FOR SHARE OF p,l,c,m,a,h' ELSE '' END;
DECLARE trava_marca text := CASE WHEN bloquear THEN ' FOR SHARE OF b' ELSE '' END;
BEGIN
  RETURN QUERY EXECUTE '
    SELECT l.id,c.id,a.id,m.id,c."idExterno",c."marcaId"
      FROM "ParceiroFlow" p
      JOIN "Loja" l ON l."parceiroId"=p.id AND l.id=$1 AND l.ativa
      JOIN "LiberacaoDeModulo" h ON h."parceiroId"=p.id AND h.modulo=''integracao'' AND h.liberado
      JOIN "IntegracaoConexao" c ON c."parceiroId"=p.id AND c."lojaId"=l.id AND c.provedor=''IFOOD'' AND c.ambiente=''TEST'' AND c.estado=''ATIVA''
      JOIN "IntegracaoConexaoModulo" m ON m."parceiroId"=p.id AND m."conexaoId"=c.id AND m.modulo=''REVIEW'' AND m.estado IN (''AUTORIZADO'',''ATIVO'')
      JOIN "IntegracaoApp" a ON a.id=m."appId" AND a.provedor=''IFOOD'' AND a.ambiente=''TEST'' AND a.categoria=''TEST''
        AND ''REVIEW''=ANY(a.modulos) AND ''MERCHANT''=ANY(a.modulos)
     WHERE p.id=NULLIF(current_setting(''app.parceiro_id'',true),'''') AND p.status=''ATIVO'' AND p."homologacaoDeIntegracao"
       AND (c."marcaId" IS NULL OR EXISTS (SELECT 1 FROM "Marca" b WHERE b."parceiroId"=p.id AND b.id=c."marcaId" AND b.ativa' || trava_marca || '))
     LIMIT 2' || trava USING loja;
END $$;
-- Fixa o esquema efetivo da instalação antes de tabelas temporárias na função com privilégios do dono.
DO $$ BEGIN
  EXECUTE format('ALTER FUNCTION erp_origens_review_test(text,boolean) SET search_path TO pg_catalog,%I,pg_temp', current_schema());
END $$;
REVOKE ALL ON FUNCTION erp_origens_review_test(text,boolean) FROM PUBLIC;

CREATE FUNCTION erp_confere_consulta_periodo_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.estado<>'PENDENTE' OR NOT EXISTS (
      SELECT FROM erp_origens_review_test(NEW."lojaId",true) o
       HAVING count(*)=1 AND bool_and((o."moduloId",o."appId",o."conexaoId",o."merchantId",o."marcaId") IS NOT DISTINCT FROM
        (NEW."moduloId",NEW."appId",NEW."conexaoId",NEW."merchantId",NEW."marcaId"))
    ) THEN RAISE EXCEPTION 'consulta_review_origem_invalida' USING ERRCODE='check_violation'; END IF;
  ELSIF (OLD.id,OLD."parceiroId",OLD."moduloId",OLD."lojaId",OLD."conexaoId",OLD."appId",OLD."merchantId",OLD."marcaId",OLD.de,OLD.ate,
      OLD."inicioApi",OLD."fimApi",OLD."usuarioId",OLD."solicitadoEm") IS DISTINCT FROM
     (NEW.id,NEW."parceiroId",NEW."moduloId",NEW."lojaId",NEW."conexaoId",NEW."appId",NEW."merchantId",NEW."marcaId",NEW.de,NEW.ate,
      NEW."inicioApi",NEW."fimApi",NEW."usuarioId",NEW."solicitadoEm") OR
     NOT ((OLD.estado='PENDENTE' AND NEW.estado='EM_EXECUCAO') OR (OLD.estado='EM_EXECUCAO' AND NEW.estado NOT IN ('PENDENTE','EM_EXECUCAO')))
  THEN RAISE EXCEPTION 'consulta_review_transicao_invalida' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_confere_consulta_periodo_review() FROM PUBLIC;
CREATE TRIGGER "ConsultaReview_confere" BEFORE INSERT OR UPDATE ON "ConsultaPeriodoReviewTest" FOR EACH ROW EXECUTE FUNCTION erp_confere_consulta_periodo_review();
CREATE TRIGGER "ConsultaReview_sem_delete" BEFORE DELETE ON "ConsultaPeriodoReviewTest" FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "ConsultaReview_sem_truncate" BEFORE TRUNCATE ON "ConsultaPeriodoReviewTest" FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();
REVOKE ALL ON TABLE "ConsultaPeriodoReviewTest" FROM PUBLIC;
DO $$ BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"IntegracaoConexaoModulo"'::regclass) THEN
    ALTER TABLE "ConsultaPeriodoReviewTest" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "ConsultaPeriodoReviewTest" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "ConsultaReview_do_parceiro" ON "ConsultaPeriodoReviewTest" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT, INSERT, UPDATE (estado,posse,"expiraEm","concluidoEm",cobertura,paginas,total,distribuicao,"semNota","httpLista",
      "httpResumo","totalResumo","validasResumo","notaResumo",motivo) ON "ConsultaPeriodoReviewTest" TO erp_tenant;
    GRANT EXECUTE ON FUNCTION erp_origens_review_test(text,boolean) TO erp_tenant;
  END IF;
END $$;
COMMIT;
