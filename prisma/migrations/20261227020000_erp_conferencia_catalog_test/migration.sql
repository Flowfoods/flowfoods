BEGIN;
DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;

-- A terceira linha é uma consulta independente. Não reabre nenhuma das duas criações.
-- Permanecem os gatilhos de origem, transição e imutabilidade, a RLS e os índices da fila.
ALTER TABLE "GestaoCatalogTest"
  DROP CONSTRAINT "GestaoCatalogTest_operacao",
  DROP CONSTRAINT "GestaoCatalogTest_tentativa",
  ADD CONSTRAINT "GestaoCatalogTest_operacao" CHECK ((etapa,operacao) IN (
    (1,'CRIAR_CATEGORIA'), (1,'CONFERIR_CATEGORIA'), (2,'CRIAR_SIMPLES'), (3,'CRIAR_COMPOSTO'), (4,'PRECO_ITEM'),
    (5,'PRECO_OPCAO'), (6,'PAUSAR_OPCAO'), (7,'PAUSAR_SIMPLES'), (8,'PAUSAR_COMPOSTO')
  )),
  ADD CONSTRAINT "GestaoCatalogTest_tentativa" CHECK (
    (tentativa=1 AND operacao<>'CONFERIR_CATEGORIA') OR (tentativa=2 AND operacao='CRIAR_CATEGORIA')
    OR (tentativa=3 AND operacao='CONFERIR_CATEGORIA')
  );

-- A mesma prova da primeira falha sem envio é obrigatória para a conferência.
CREATE TRIGGER "GestaoCatalogTest_confere_primeira" BEFORE INSERT ON "GestaoCatalogTest"
  FOR EACH ROW WHEN (NEW.tentativa=3) EXECUTE FUNCTION erp_conferir_retomada_catalog_test();

CREATE FUNCTION erp_conferir_consulta_categoria_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  r jsonb;
  chamada jsonb;
  passos text[];
  escrita boolean;
  uuid CONSTANT text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
BEGIN
  IF NEW.etapa>1 THEN
    IF EXISTS (
      SELECT 1 FROM "GestaoCatalogTest" g
      WHERE g."parceiroId"=NEW."parceiroId" AND g."ofertaId"=NEW."ofertaId" AND g.etapa=1 AND g.tentativa=3
        AND (g.estado<>'CONFIRMADO' OR g."usuarioId"<>NEW."usuarioId")
    ) THEN
      RAISE EXCEPTION 'gestao_catalog_conferencia_pendente' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP='INSERT' THEN
    SELECT g.recibo INTO r FROM "GestaoCatalogTest" g
    WHERE g."parceiroId"=NEW."parceiroId" AND g."ofertaId"=NEW."ofertaId"
      AND g."conexaoId"=NEW."conexaoId" AND g."consultaSha256"=NEW."consultaSha256"
      AND g."usuarioId"=NEW."usuarioId" AND g.dados=NEW.dados
      AND g.etapa=1 AND g.tentativa=2 AND g.operacao='CRIAR_CATEGORIA' AND g.estado='INCERTO';
    IF r-'chamadas' IS DISTINCT FROM jsonb_build_object('mensagem',
      'Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.') THEN
      RAISE EXCEPTION 'gestao_catalog_conferencia_indisponivel' USING ERRCODE='check_violation';
    END IF;
    passos := ARRAY['lojas','catálogos','categorias','itens da categoria','conferir inventário',
      'revalidar catálogo','criar categoria'];
  ELSE
    r := NEW.recibo;
    IF r-ARRAY['chamadas','categoriaId'] IS DISTINCT FROM jsonb_build_object('mensagem',
         'Categoria de teste confirmada por leitura, sem novo envio.')
       OR jsonb_typeof(r->'categoriaId') IS DISTINCT FROM 'string' OR (r->>'categoriaId') !~ uuid
       OR NOT EXISTS (
         SELECT 1 FROM "OfertaCatalogFicha" f JOIN erp_catalog_origens_test() o ON
           (o."lojaId",o."conexaoId",o."appId",o."merchantId")=(f."lojaId",f."conexaoId",f."appId",f."merchantId")
           AND o."marcaId" IS NOT DISTINCT FROM f."marcaId"
         WHERE f."parceiroId"=NEW."parceiroId" AND f.id=NEW."ofertaId" AND f.atual AND f.ambiente='TEST'
           AND f."conexaoId"=NEW."conexaoId" AND f."consultaSha256"=NEW."consultaSha256"
           AND lower(f."categoriaId")<>r->>'categoriaId'
         FOR SHARE OF f
       ) THEN
      RAISE EXCEPTION 'gestao_catalog_categoria_invalida' USING ERRCODE='check_violation';
    END IF;
    passos := ARRAY['lojas','catálogos','categorias','itens da categoria','conferir inventário','vendáveis',
      'itens da categoria','categorias','itens da categoria','conferir inventário','vendáveis',
      'itens da categoria','revalidar catálogo'];
  END IF;

  IF jsonb_typeof(r->'chamadas') IS DISTINCT FROM 'array'
    OR jsonb_array_length(r->'chamadas') IS DISTINCT FROM cardinality(passos) THEN
    RAISE EXCEPTION 'gestao_catalog_conferencia_incompleta' USING ERRCODE='check_violation';
  END IF;
  FOR i IN 1..cardinality(passos) LOOP
    chamada := (r->'chamadas')->(i-1);
    escrita := passos[i]='criar categoria';
    IF chamada-ARRAY['inicio','ms','requestId'] IS DISTINCT FROM jsonb_build_object(
         'metodo',CASE WHEN escrita THEN 'POST' ELSE 'GET' END, 'http',CASE WHEN escrita THEN 201 ELSE 200 END,
         'etapa',passos[i], 'tentativa',1)
      OR jsonb_typeof(chamada->'ms') IS DISTINCT FROM 'number' OR (chamada->>'ms') !~ '^[0-9]+$'
      OR jsonb_typeof(chamada->'inicio') IS DISTINCT FROM 'string'
      OR (chamada->>'inicio') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      OR NOT (chamada ? 'requestId') OR (chamada->>'requestId') !~ uuid THEN
      RAISE EXCEPTION 'gestao_catalog_conferencia_sem_prova' USING ERRCODE='check_violation';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_conferir_consulta_categoria_test() FROM PUBLIC;
CREATE TRIGGER "GestaoCatalogTest_consulta_categoria" BEFORE INSERT ON "GestaoCatalogTest"
  FOR EACH ROW WHEN (NEW.tentativa=3 OR NEW.etapa>1) EXECUTE FUNCTION erp_conferir_consulta_categoria_test();
CREATE TRIGGER "GestaoCatalogTest_confirma_consulta" BEFORE UPDATE ON "GestaoCatalogTest"
  FOR EACH ROW WHEN (NEW.tentativa=3 AND NEW.estado='CONFIRMADO') EXECUTE FUNCTION erp_conferir_consulta_categoria_test();

COMMIT;
