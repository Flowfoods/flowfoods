BEGIN;
DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;

-- A terceira tentativa do preço só admite leitura. A chave única e os gatilhos
-- de CONFERIR_PRECO_ITEM continuam a exigir a mesma alteração incerta, origem
-- TEST, histórico das etapas 1 a 3 e dez GETs para confirmar.
ALTER TABLE "GestaoCatalogTest"
  DROP CONSTRAINT "GestaoCatalogTest_tentativa",
  ADD CONSTRAINT "GestaoCatalogTest_tentativa" CHECK (
    (tentativa=1 AND operacao NOT IN ('CONFERIR_CATEGORIA','CONFERIR_SIMPLES','CONFERIR_PRECO_ITEM'))
    OR (tentativa=2 AND operacao IN ('CRIAR_CATEGORIA','CONFERIR_SIMPLES','CONFERIR_PRECO_ITEM'))
    OR (tentativa=3 AND operacao IN ('CONFERIR_CATEGORIA','CONFERIR_SIMPLES','CONFERIR_PRECO_ITEM'))
  );

CREATE FUNCTION erp_reconferir_preco_item_catalog_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  r jsonb;
  chamada jsonb;
  passos CONSTANT text[] := ARRAY['lojas','catálogos','categorias','itens da categoria','conferir item','conferir item'];
BEGIN
  -- A primeira consulta é imutável. Só a divergência de contexto autoriza
  -- uma nova leitura da mesma oferta com o mesmo preço.
  SELECT g.recibo INTO r FROM "GestaoCatalogTest" g
  WHERE g."parceiroId"=NEW."parceiroId" AND g."ofertaId"=NEW."ofertaId"
    AND g."conexaoId"=NEW."conexaoId" AND g."consultaSha256"=NEW."consultaSha256"
    AND g."usuarioId"=NEW."usuarioId" AND g.dados=NEW.dados
    AND g.etapa=4 AND g.tentativa=2 AND g.operacao='CONFERIR_PRECO_ITEM' AND g.estado='FALHA'
    AND g."iniciadoEm" <= g."concluidoEm";
  IF NOT FOUND OR r-'chamadas' IS DISTINCT FROM jsonb_build_object('mensagem',
      'O preço do contexto DEFAULT diverge do preço do item. Nenhuma alteração foi reenviada.')
    OR jsonb_typeof(r->'chamadas') IS DISTINCT FROM 'array'
    OR jsonb_array_length(r->'chamadas') IS DISTINCT FROM cardinality(passos) THEN
    RAISE EXCEPTION 'gestao_catalog_reconferencia_preco_indisponivel' USING ERRCODE='check_violation';
  END IF;
  FOR i IN 1..cardinality(passos) LOOP
    chamada := (r->'chamadas')->(i-1);
    IF chamada-ARRAY['inicio','ms','requestId'] IS DISTINCT FROM
        jsonb_build_object('metodo','GET','http',200,'etapa',passos[i],'tentativa',1)
      OR jsonb_typeof(chamada->'ms') IS DISTINCT FROM 'number' OR (chamada->>'ms') !~ '^[0-9]+$'
      OR (chamada->'ms')>'9007199254740991'::jsonb
      OR jsonb_typeof(chamada->'inicio') IS DISTINCT FROM 'string'
      OR (chamada->>'inicio') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      OR NOT (chamada ? 'requestId')
      OR (chamada->>'requestId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'gestao_catalog_reconferencia_preco_sem_prova' USING ERRCODE='check_violation';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_reconferir_preco_item_catalog_test() FROM PUBLIC;
CREATE TRIGGER "GestaoCatalogTest_reconfere_preco" BEFORE INSERT ON "GestaoCatalogTest"
  FOR EACH ROW WHEN (NEW.operacao='CONFERIR_PRECO_ITEM' AND NEW.tentativa=3)
  EXECUTE FUNCTION erp_reconferir_preco_item_catalog_test();

COMMIT;
