BEGIN;
-- O gatilho OperacaoReviewTest_confere já fixa os 90 segundos, a origem TEST, o operador
-- ativo e a avaliação. Ele compara todas as colunas fora da lista de mutáveis, inclusive
-- leituraAvulsa. Os recibos anteriores continuam exigindo o alvo configurado.
ALTER TABLE "OperacaoReviewTest" ADD COLUMN "leituraAvulsa" boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT "OperacaoReviewTest_avulsa_sem_envio" CHECK (NOT "leituraAvulsa" OR (
    operacao IN ('AUSENTE','LIMITE') AND revisao IS NULL AND "enviadoEm" IS NULL
    AND situacao NOT IN ('ENVIANDO','RECUSADA')
    AND NOT jsonb_path_exists(chamadas,'$[*] ? (@.etapa == "RESPOSTA" || (@.metodo != "GET" && @.etapa != "ACESSO"))')
  ));

-- A tela consulta sem locks. O INSERT e o worker também executam erp_operacao_review_test_valida,
-- que tranca o administrador e a origem, confere o último recibo completo e a avaliação.
CREATE FUNCTION erp_autor_leitura_avulsa_review_test(loja text, recibo text, sugestao text, operador text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path FROM CURRENT AS $$
  SELECT EXISTS (
    SELECT 1 FROM "CasoReview" c
    JOIN "User" u ON u.id=c."responsavelId" AND u.role='ADMIN'
    JOIN "ConsultaPeriodoReviewTest" inicial ON inicial."parceiroId"=c."parceiroId" AND inicial.id=c."reciboId"
    JOIN "ConsultaPeriodoReviewTest" r ON r."parceiroId"=c."parceiroId" AND r.id=recibo
      AND r."lojaId"=c."lojaId" AND r."merchantId"=c."merchantId"
    WHERE c."parceiroId"=NULLIF(current_setting('app.parceiro_id',true),'')
      AND c.origem='IFOOD_TEST' AND c."lojaId"=loja AND c."sugestaoId"=sugestao AND c."responsavelId"=operador
      AND r."usuarioId"=operador AND r.cobertura='COMPLETA' AND r."concluidoEm" IS NOT NULL
      AND (r."lojaId",r."moduloId",r."appId",r."conexaoId",r."merchantId",r."marcaId") IS NOT DISTINCT FROM
          (inicial."lojaId",inicial."moduloId",inicial."appId",inicial."conexaoId",inicial."merchantId",inicial."marcaId")
  )
$$;

CREATE FUNCTION erp_conferir_leitura_avulsa_review_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW."parceiroId" IS DISTINCT FROM NULLIF(current_setting('app.parceiro_id',true),'')
    OR NOT erp_autor_leitura_avulsa_review_test(NEW."lojaId",NEW."reciboId",NEW."sugestaoId",NEW."usuarioId")
  THEN RAISE EXCEPTION 'leitura_avulsa_review_origem_invalida' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "OperacaoReviewTest_avulsa" BEFORE INSERT ON "OperacaoReviewTest"
  FOR EACH ROW WHEN (NEW."leituraAvulsa") EXECUTE FUNCTION erp_conferir_leitura_avulsa_review_test();
REVOKE ALL ON FUNCTION erp_autor_leitura_avulsa_review_test(text,text,text,text),
  erp_conferir_leitura_avulsa_review_test() FROM PUBLIC;
DO $$ BEGIN
  EXECUTE format('ALTER FUNCTION erp_autor_leitura_avulsa_review_test(text,text,text,text) SET search_path TO pg_catalog,%I,pg_temp', current_schema());
  EXECUTE format('ALTER FUNCTION erp_conferir_leitura_avulsa_review_test() SET search_path TO pg_catalog,%I,pg_temp', current_schema());
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"OperacaoReviewTest"'::regclass) THEN
    GRANT EXECUTE ON FUNCTION erp_autor_leitura_avulsa_review_test(text,text,text,text) TO erp_tenant;
  END IF;
END $$;
COMMIT;
