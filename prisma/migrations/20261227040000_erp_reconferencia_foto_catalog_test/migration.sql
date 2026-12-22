BEGIN;
DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;

-- A tentativa 3 do item só pode consultar a mesma foto e o mesmo cadastro.
-- O índice único da fila conserva uma linha por oferta, etapa e tentativa.
ALTER TABLE "GestaoCatalogTest"
  DROP CONSTRAINT "GestaoCatalogTest_tentativa",
  ADD CONSTRAINT "GestaoCatalogTest_tentativa" CHECK (
    (tentativa=1 AND operacao NOT IN ('CONFERIR_CATEGORIA','CONFERIR_SIMPLES'))
    OR (tentativa=2 AND operacao IN ('CRIAR_CATEGORIA','CONFERIR_SIMPLES'))
    OR (tentativa=3 AND operacao IN ('CONFERIR_CATEGORIA','CONFERIR_SIMPLES'))
  );

-- O lote da primeira falha de categoria só se aplica à etapa 1.
DROP TRIGGER "GestaoCatalogTest_confere_primeira" ON "GestaoCatalogTest";
CREATE TRIGGER "GestaoCatalogTest_confere_primeira" BEFORE INSERT ON "GestaoCatalogTest"
  FOR EACH ROW WHEN (NEW.etapa=1 AND NEW.tentativa=3) EXECUTE FUNCTION erp_conferir_retomada_catalog_test();

-- Os gatilhos da operação CONFERIR_SIMPLES continuam a exigir a origem TEST,
-- a criação incerta com imagem e oito GETs para confirmar a consulta. A primeira
-- conferência é imutável e precisa ter parado exatamente no GET do item.
CREATE FUNCTION erp_reconferir_foto_catalog_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  r jsonb;
  chamada jsonb;
  passos CONSTANT text[] := ARRAY['lojas','catálogos','categorias','itens da categoria','conferir item'];
BEGIN
  SELECT g.recibo INTO r FROM "GestaoCatalogTest" g
  WHERE g."parceiroId"=NEW."parceiroId" AND g."ofertaId"=NEW."ofertaId"
    AND g."conexaoId"=NEW."conexaoId" AND g."consultaSha256"=NEW."consultaSha256"
    AND g."usuarioId"=NEW."usuarioId" AND g.dados=NEW.dados
    AND g.etapa=2 AND g.tentativa=2 AND g.operacao='CONFERIR_SIMPLES' AND g.estado='FALHA'
    AND g."iniciadoEm" IS NOT NULL AND g."concluidoEm" IS NOT NULL;
  IF NOT FOUND OR r-'chamadas' IS DISTINCT FROM jsonb_build_object('mensagem',
      'O item não foi confirmado por leitura. Confira o histórico e a oferta no Portal. Nenhum produto foi reenviado.')
    OR jsonb_typeof(r->'chamadas') IS DISTINCT FROM 'array'
    OR jsonb_array_length(r->'chamadas') IS DISTINCT FROM cardinality(passos) THEN
    RAISE EXCEPTION 'gestao_catalog_reconferencia_indisponivel' USING ERRCODE='check_violation';
  END IF;
  FOR i IN 1..cardinality(passos) LOOP
    chamada := (r->'chamadas')->(i-1);
    IF chamada-ARRAY['inicio','ms','requestId'] IS DISTINCT FROM
        jsonb_build_object('metodo','GET','http',200,'etapa',passos[i],'tentativa',1)
      OR jsonb_typeof(chamada->'ms') IS DISTINCT FROM 'number' OR (chamada->>'ms') !~ '^[0-9]+$'
      OR jsonb_typeof(chamada->'inicio') IS DISTINCT FROM 'string'
      OR (chamada->>'inicio') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      OR NOT (chamada ? 'requestId')
      OR (chamada->>'requestId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'gestao_catalog_reconferencia_sem_prova' USING ERRCODE='check_violation';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_reconferir_foto_catalog_test() FROM PUBLIC;
CREATE TRIGGER "GestaoCatalogTest_reconfere_foto" BEFORE INSERT ON "GestaoCatalogTest"
  FOR EACH ROW WHEN (NEW.operacao='CONFERIR_SIMPLES' AND NEW.tentativa=3)
  EXECUTE FUNCTION erp_reconferir_foto_catalog_test();

COMMIT;
