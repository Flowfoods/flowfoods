BEGIN;

-- A falha original continua imutável, inclusive quando o segundo worker é interrompido.
-- O gatilho original também compara tentativa nas transições e valida a origem no INSERT.
ALTER TABLE "GestaoCatalogTest" ADD COLUMN tentativa integer NOT NULL DEFAULT 1,
  ADD CONSTRAINT "GestaoCatalogTest_tentativa" CHECK (tentativa=1 OR (etapa=1 AND tentativa=2));

CREATE UNIQUE INDEX "GestaoCatalogTest_etapa_tentativa_key"
  ON "GestaoCatalogTest"("parceiroId","ofertaId",etapa,tentativa);
DROP INDEX "GestaoCatalogTest_etapa_key";

CREATE FUNCTION erp_conferir_retomada_catalog_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  r jsonb;
  chamada jsonb;
  passos text[] := ARRAY['lojas','catálogos','categorias','itens da categoria'];
BEGIN
  SELECT g.recibo INTO r FROM "GestaoCatalogTest" g
  WHERE g."parceiroId"=NEW."parceiroId" AND g."ofertaId"=NEW."ofertaId"
    AND g."conexaoId"=NEW."conexaoId" AND g."consultaSha256"=NEW."consultaSha256" AND g."usuarioId"=NEW."usuarioId"
    AND g.etapa=1 AND g.tentativa=1 AND g.operacao='CRIAR_CATEGORIA' AND g.estado='FALHA'
    AND g."iniciadoEm" IS NOT NULL AND g."concluidoEm" IS NOT NULL
    AND g.dados=NEW.dados AND g.dados-'lote'='{}'::jsonb
    AND g.dados->>'lote' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
  IF r-'chamadas' IS DISTINCT FROM jsonb_build_object('mensagem',
       'Nenhuma alteração enviada. Confira a autorização, o catálogo e os dados da etapa.')
     OR jsonb_typeof(r->'chamadas') IS DISTINCT FROM 'array'
     OR jsonb_array_length(r->'chamadas') IS DISTINCT FROM 4 THEN
    RAISE EXCEPTION 'gestao_catalog_retomada_indisponivel' USING ERRCODE='check_violation';
  END IF;

  FOR i IN 1..4 LOOP
    chamada := (r->'chamadas')->(i-1);
    IF chamada-ARRAY['inicio','ms','requestId'] IS DISTINCT FROM
        jsonb_build_object('metodo','GET','http',200,'etapa',passos[i],'tentativa',1)
      OR jsonb_typeof(chamada->'ms') IS DISTINCT FROM 'number' OR (chamada->>'ms') !~ '^[0-9]+$'
      OR jsonb_typeof(chamada->'inicio') IS DISTINCT FROM 'string'
      OR (chamada->>'inicio') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      OR NOT (chamada ? 'requestId')
      OR (chamada->>'requestId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'gestao_catalog_retomada_sem_prova' USING ERRCODE='check_violation';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_conferir_retomada_catalog_test() FROM PUBLIC;
CREATE TRIGGER "GestaoCatalogTest_confere_retomada" BEFORE INSERT ON "GestaoCatalogTest"
  FOR EACH ROW WHEN (NEW.tentativa=2) EXECUTE FUNCTION erp_conferir_retomada_catalog_test();

COMMIT;
