BEGIN;
DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;

ALTER TABLE "ReviewPolitica" DROP CONSTRAINT "ReviewPolitica_alvo_check",
 ADD CONSTRAINT "ReviewPolitica_alvo_check" CHECK (("lojaId" IS NULL AND alvo='PARCEIRO') OR
  ("lojaId" IS NOT NULL AND alvo IN ('LOJA:'||"lojaId",'DEMONSTRACAO:'||"lojaId")));
ALTER TABLE "ReviewSugestao" DROP CONSTRAINT "ReviewSugestao_check",
 ADD CONSTRAINT "ReviewSugestao_check" CHECK (origem IN ('LOCAL_SIMULATION','IFOOD_TEST','DEMONSTRACAO') AND capacidade='INATIVA'
  AND estado IN ('RASCUNHO','APROVADA') AND "revisaoAtual">0);
CREATE UNIQUE INDEX "ConsultaPeriodoReviewTest_parceiroId_id_key" ON "ConsultaPeriodoReviewTest" ("parceiroId",id);

CREATE TABLE "CasoReview" (
 id text PRIMARY KEY, "parceiroId" text NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "lojaId" text NOT NULL, origem text NOT NULL, "merchantId" text NOT NULL, "avaliacaoRef" text NOT NULL,
 "reciboId" text, item integer NOT NULL, "sugestaoId" text NOT NULL,
 "responsavelId" text NOT NULL CHECK (erp_review_politica_tem_texto("responsavelId")),
 "responsavelNome" text NOT NULL CHECK (erp_review_politica_tem_texto("responsavelNome")), "criadoEm" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY ("parceiroId","lojaId") REFERENCES "Loja" ("parceiroId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
 FOREIGN KEY ("parceiroId","sugestaoId") REFERENCES "ReviewSugestao" ("parceiroId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
 FOREIGN KEY ("parceiroId","reciboId") REFERENCES "ConsultaPeriodoReviewTest" ("parceiroId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
 CHECK ((origem='IFOOD_TEST' AND "reciboId" IS NOT NULL AND item BETWEEN 1 AND 1000 AND "merchantId"<>'' AND "avaliacaoRef"<>'') OR
        (origem='DEMONSTRACAO' AND "reciboId" IS NULL AND "merchantId"='' AND item IN (1,2) AND "avaliacaoRef"=item::text))
);
CREATE UNIQUE INDEX "CasoReview_origem_key" ON "CasoReview" ("parceiroId","lojaId",origem,"merchantId","avaliacaoRef");
CREATE UNIQUE INDEX "CasoReview_parceiroId_sugestaoId_key" ON "CasoReview" ("parceiroId","sugestaoId");

-- Mesmo portão da Central para exemplos sem consulta ou permissão externa. Na escrita, mantém a autorização até o commit.
CREATE FUNCTION erp_loja_caso_review(loja text, bloquear boolean) RETURNS TABLE(nome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
 RETURN QUERY EXECUTE 'SELECT l.nome FROM "ParceiroFlow" p JOIN "Loja" l ON l."parceiroId"=p.id AND l.ativa AND l.id=$1
   JOIN "LiberacaoDeModulo" h ON h."parceiroId"=p.id AND h.modulo=''integracao'' AND h.liberado
   WHERE p.id=NULLIF(current_setting(''app.parceiro_id'',true),'''') AND p.status=''ATIVO'' AND p."homologacaoDeIntegracao"'
   || CASE WHEN bloquear THEN ' FOR SHARE OF p,l,h' ELSE '' END USING loja;
END $$;

CREATE FUNCTION erp_caso_review_confere() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM erp_loja_caso_review(NEW."lojaId",true)) OR NOT EXISTS
  (SELECT 1 FROM "ReviewSugestao" s WHERE s.id=NEW."sugestaoId" AND s."parceiroId"=NEW."parceiroId"
    AND s."lojaId"=NEW."lojaId" AND s.origem=NEW.origem AND s."avaliacaoLocalId"=NEW.id)
 THEN RAISE EXCEPTION 'caso_review: origem local incompatível'; END IF;
 IF NEW.origem='IFOOD_TEST' AND NOT EXISTS (
   SELECT 1 FROM "ConsultaPeriodoReviewTest" r JOIN erp_origens_review_test(NEW."lojaId",true) o
    ON (o."lojaId",o."appId",o."moduloId",o."conexaoId",o."merchantId")=
       (r."lojaId",r."appId",r."moduloId",r."conexaoId",r."merchantId") AND o."marcaId" IS NOT DISTINCT FROM r."marcaId"
   WHERE r.id=NEW."reciboId" AND r."parceiroId"=NEW."parceiroId" AND r."merchantId"=NEW."merchantId"
     AND r.cobertura='COMPLETA' AND r."concluidoEm" IS NOT NULL AND r."itensCaixa"->(NEW.item-1)->>'avaliacaoId'=NEW."avaliacaoRef"
 ) THEN RAISE EXCEPTION 'caso_review: recibo ou avaliação incompatível'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "CasoReview_confere" BEFORE INSERT ON "CasoReview" FOR EACH ROW EXECUTE FUNCTION erp_caso_review_confere();
CREATE TRIGGER "CasoReview_imutavel" BEFORE DELETE OR UPDATE ON "CasoReview" FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "CasoReview_sem_truncate" BEFORE TRUNCATE ON "CasoReview" FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE FUNCTION erp_sugestao_caso_review_completa() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM "CasoReview" WHERE "parceiroId"=NEW."parceiroId" AND "sugestaoId"=NEW.id)
 THEN RAISE EXCEPTION 'caso_review: sugestão sem caso'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER "ReviewSugestao_caso_completo" AFTER INSERT ON "ReviewSugestao" DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW WHEN (NEW.origem<>'LOCAL_SIMULATION') EXECUTE FUNCTION erp_sugestao_caso_review_completa();

-- Mantém as verificações históricas de revisão, política e auditoria, agora com a origem do próprio cabeçalho.
CREATE OR REPLACE FUNCTION erp_review_fila_revisao_confere() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE c "ReviewSugestao"%ROWTYPE; p "ReviewPolitica"%ROWTYPE; v "ReviewPoliticaVersao"%ROWTYPE; h "HistoricoAlteracao"%ROWTYPE; esperado jsonb;
BEGIN
 SELECT * INTO c FROM "ReviewSugestao" WHERE "parceiroId"=NEW."parceiroId" AND id=NEW."sugestaoId" FOR UPDATE;
 IF c.id IS NULL OR c."revisaoAtual"<>NEW.numero OR c.estado<>'RASCUNHO' THEN RAISE EXCEPTION 'review_fila: revisão fora do cabeçalho'; END IF;
 IF EXISTS (SELECT 1 FROM "ReviewSugestaoRevisao" WHERE "parceiroId"=NEW."parceiroId" AND "sugestaoId"=NEW."sugestaoId"
   AND "fatosVersao"=NEW."fatosVersao" AND "fatosComentario"<>NEW."fatosComentario")
 THEN RAISE EXCEPTION 'review_fila: versão de fatos divergente'; END IF;
 SELECT * INTO p FROM "ReviewPolitica" WHERE "parceiroId"=NEW."parceiroId" AND ((c.origem='DEMONSTRACAO' AND alvo='DEMONSTRACAO:'||c."lojaId") OR
      (c.origem<>'DEMONSTRACAO' AND alvo IN ('PARCEIRO','LOJA:'||c."lojaId")))
   ORDER BY "lojaId" NULLS LAST LIMIT 1;
 SELECT * INTO v FROM "ReviewPoliticaVersao" WHERE "parceiroId"=NEW."parceiroId" AND id=NEW."politicaVersaoId"
   AND "politicaId"=p.id AND numero=p."versaoAtual";
 IF v.id IS NULL THEN RAISE EXCEPTION 'review_fila: política não corresponde à origem vigente'; END IF;
 esperado=jsonb_build_object('capacidade','INATIVA','parceiroId',NEW."parceiroId",'lojaConsultadaId',c."lojaId",
   'origem',CASE WHEN p."lojaId" IS NULL THEN 'PARCEIRO' ELSE 'LOJA' END,'lojaDaPoliticaId',p."lojaId",
   'politicaId',p.id,'versaoId',v.id,'numero',v.numero,
   'conteudo',jsonb_build_object('tom',v.tom,'assinatura',v.assinatura,'exemplos',v.exemplos,'restricoes',v.restricoes,'limiteEditorial',v."limiteEditorial"));
 IF NEW."politicaSnapshot" IS DISTINCT FROM esperado THEN RAISE EXCEPTION 'review_fila: snapshot de política divergente'; END IF;
 SELECT * INTO h FROM "HistoricoAlteracao" WHERE "parceiroId"=NEW."parceiroId" AND id=NEW."historicoId";
 IF h.id IS NULL OR h.entidade<>'ReviewSugestao' OR h."entidadeId"<>c.id
   OR h.acao<>(CASE WHEN NEW.numero=1 THEN 'CRIOU' ELSE 'EDITOU' END)
   OR h."autorNome"<>NEW."editorNome" OR h.motivo IS DISTINCT FROM NEW.motivo
   OR h.depois IS DISTINCT FROM jsonb_build_object('revisaoId',NEW.id,'revisao',NEW.numero,'estado','RASCUNHO','origem',c.origem,'capacidade','INATIVA','autorUserId',NEW."editorUserId")
 THEN RAISE EXCEPTION 'review_fila: auditoria da revisão incompatível'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION erp_review_fila_aprovacao_confere() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE c "ReviewSugestao"%ROWTYPE; h "HistoricoAlteracao"%ROWTYPE; r "ReviewSugestaoRevisao"%ROWTYPE;
BEGIN
 SELECT * INTO c FROM "ReviewSugestao" WHERE "parceiroId"=NEW."parceiroId" AND id=NEW."sugestaoId" FOR UPDATE;
 IF c.id IS NULL OR c."revisaoAtual"<>NEW.revisao OR c.estado<>'APROVADA' THEN RAISE EXCEPTION 'review_fila: aprovação fora da revisão corrente'; END IF;
 SELECT * INTO r FROM "ReviewSugestaoRevisao" WHERE "parceiroId"=NEW."parceiroId" AND "sugestaoId"=NEW."sugestaoId" AND numero=NEW.revisao;
 IF r.id IS NULL OR char_length(r.texto)>(r."politicaSnapshot"#>>'{conteudo,limiteEditorial}')::integer
 THEN RAISE EXCEPTION 'review_fila: limite editorial da revisão excedido'; END IF;
 SELECT * INTO h FROM "HistoricoAlteracao" WHERE "parceiroId"=NEW."parceiroId" AND id=NEW."historicoId";
 IF h.id IS NULL OR h.entidade<>'ReviewSugestao' OR h."entidadeId"<>c.id OR h.acao<>'APROVOU'
   OR h."autorNome"<>NEW."aprovadorNome" OR h.motivo IS DISTINCT FROM NEW.motivo
   OR h.depois IS DISTINCT FROM jsonb_build_object('revisao',NEW.revisao,'aprovacaoId',NEW.id,'estado','APROVADA','origem',c.origem,'capacidade','INATIVA','autorUserId',NEW."aprovadorUserId")
 THEN RAISE EXCEPTION 'review_fila: auditoria da aprovação incompatível'; END IF;
 RETURN NEW;
END $$;

DO $$ BEGIN
 EXECUTE format('ALTER FUNCTION erp_loja_caso_review(text,boolean) SET search_path TO pg_catalog,%I,pg_temp',current_schema());
 REVOKE ALL ON FUNCTION erp_loja_caso_review(text,boolean) FROM PUBLIC;
 REVOKE ALL ON "CasoReview" FROM PUBLIC;
 IF (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('"Loja"')) THEN
   ALTER TABLE "CasoReview" ENABLE ROW LEVEL SECURITY;
   ALTER TABLE "CasoReview" FORCE ROW LEVEL SECURITY;
   CREATE POLICY "CasoReview_do_parceiro" ON "CasoReview" TO erp_tenant
    USING ("parceiroId"=nullif(current_setting('app.parceiro_id',true),''))
    WITH CHECK ("parceiroId"=nullif(current_setting('app.parceiro_id',true),''));
   GRANT SELECT,INSERT ON "CasoReview" TO erp_tenant;
   GRANT EXECUTE ON FUNCTION erp_loja_caso_review(text,boolean) TO erp_tenant;
 END IF;
END $$;
COMMIT;
