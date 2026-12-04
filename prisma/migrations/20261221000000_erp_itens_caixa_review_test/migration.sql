BEGIN;
-- SQL NULL mantém os recibos legados e as leituras sem cobertura integral identificáveis.
ALTER TABLE "ConsultaPeriodoReviewTest" ADD COLUMN "itensCaixa" jsonb;

CREATE FUNCTION erp_itens_caixa_review_validos(itens jsonb, total integer, distribuicao integer[], sem_nota integer)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE SET search_path=pg_catalog AS $$
DECLARE
  item jsonb;
  nota integer;
  sem integer := 0;
  estrelas integer[] := ARRAY[0,0,0,0,0];
  chaves text[] := ARRAY['avaliacaoId','criadaEm','nota','status','visibilidade','versao','temRespostaDaLoja'];
BEGIN
  IF jsonb_typeof(itens) <> 'array' THEN RETURN false; END IF;
  IF total NOT BETWEEN 0 AND 1000 OR jsonb_array_length(itens) <> total THEN RETURN false; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(itens) LOOP
    IF jsonb_typeof(item) <> 'object' THEN RETURN false; END IF;
    IF NOT item ?& chaves OR item - chaves <> '{}'::jsonb
      OR jsonb_typeof(item->'avaliacaoId') <> 'string' OR item->>'avaliacaoId' !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      OR jsonb_typeof(item->'criadaEm') <> 'string' OR item->>'criadaEm' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{9}Z$'
      OR (item->'status' <> 'null'::jsonb AND item->>'status' NOT IN ('CREATED','NOT_REPLIED','REPLIED','PUBLISHED'))
      OR (item->'visibilidade' <> 'null'::jsonb AND item->>'visibilidade' NOT IN ('PUBLIC','PRIVATE'))
      OR (item->'versao' <> 'null'::jsonb AND (jsonb_typeof(item->'versao') <> 'string' OR item->>'versao' !~ '^[vV]?[0-9]{1,2}(\.[0-9]{1,2}){0,2}$'))
      OR jsonb_typeof(item->'temRespostaDaLoja') NOT IN ('null','boolean') THEN RETURN false; END IF;
    IF item->'nota' = 'null'::jsonb THEN sem := sem + 1;
    ELSIF item->'nota' IN ('1'::jsonb,'2'::jsonb,'3'::jsonb,'4'::jsonb,'5'::jsonb) THEN
      nota := (item->>'nota')::numeric::integer;
      estrelas[nota] := estrelas[nota] + 1;
    ELSE RETURN false;
    END IF;
  END LOOP;
  RETURN sem=sem_nota AND estrelas=distribuicao AND
    (SELECT count(DISTINCT registro->>'avaliacaoId') FROM jsonb_array_elements(itens) registro)=total;
END $$;

ALTER TABLE "ConsultaPeriodoReviewTest" ADD CONSTRAINT "ConsultaReview_itens_da_cobertura" CHECK (
  "itensCaixa" IS NULL OR (estado IN ('CONCLUIDA','INCONCLUSIVA') AND cobertura IS NOT DISTINCT FROM 'COMPLETA'
    AND total IS NOT NULL AND "semNota" IS NOT NULL AND erp_itens_caixa_review_validos("itensCaixa",total,distribuicao,"semNota"))
);
DO $$ BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"ConsultaPeriodoReviewTest"'::regclass) THEN
    GRANT UPDATE ("itensCaixa") ON "ConsultaPeriodoReviewTest" TO erp_tenant;
  END IF;
END $$;
COMMIT;
