BEGIN;
DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;

-- A segunda linha do item é somente uma consulta. O PUT continua limitado à primeira.
ALTER TABLE "GestaoCatalogTest"
  DROP CONSTRAINT "GestaoCatalogTest_operacao",
  DROP CONSTRAINT "GestaoCatalogTest_tentativa",
  ADD CONSTRAINT "GestaoCatalogTest_operacao" CHECK ((etapa,operacao) IN (
    (1,'CRIAR_CATEGORIA'), (1,'CONFERIR_CATEGORIA'), (2,'CRIAR_SIMPLES'), (2,'CONFERIR_SIMPLES'),
    (3,'CRIAR_COMPOSTO'), (4,'PRECO_ITEM'), (5,'PRECO_OPCAO'), (6,'PAUSAR_OPCAO'),
    (7,'PAUSAR_SIMPLES'), (8,'PAUSAR_COMPOSTO')
  )),
  ADD CONSTRAINT "GestaoCatalogTest_tentativa" CHECK (
    (tentativa=1 AND operacao NOT IN ('CONFERIR_CATEGORIA','CONFERIR_SIMPLES'))
    OR (tentativa=2 AND operacao IN ('CRIAR_CATEGORIA','CONFERIR_SIMPLES'))
    OR (tentativa=3 AND operacao='CONFERIR_CATEGORIA')
  );

-- O gatilho de retomada da categoria verifica o lote da etapa 1, não os dados da etapa 2.
DROP TRIGGER "GestaoCatalogTest_confere_retomada" ON "GestaoCatalogTest";
CREATE TRIGGER "GestaoCatalogTest_confere_retomada" BEFORE INSERT ON "GestaoCatalogTest"
  FOR EACH ROW WHEN (NEW.etapa=1 AND NEW.tentativa=2) EXECUTE FUNCTION erp_conferir_retomada_catalog_test();

CREATE FUNCTION erp_conferir_consulta_simples_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  r jsonb;
  loja text;
  chamada jsonb;
  passos text[];
  uuid4 CONSTANT text := '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
BEGIN
  -- A categoria confirmada por leitura já exige as duas tentativas anteriores do mesmo lote.
  -- A origem precisa continuar válida também ao fechar a consulta do item.
  SELECT g.recibo, f."merchantId" INTO r, loja
  FROM "GestaoCatalogTest" g
  JOIN "GestaoCatalogTest" c ON
    (c."parceiroId",c."ofertaId",c."conexaoId",c."consultaSha256",c."usuarioId")=
    (g."parceiroId",g."ofertaId",g."conexaoId",g."consultaSha256",g."usuarioId")
  JOIN "OfertaCatalogFicha" f ON (f."parceiroId",f.id,f."conexaoId",f."consultaSha256")=
    (g."parceiroId",g."ofertaId",g."conexaoId",g."consultaSha256")
  JOIN erp_catalog_origens_test() o ON
    (o."lojaId",o."conexaoId",o."appId",o."merchantId")=(f."lojaId",f."conexaoId",f."appId",f."merchantId")
    AND o."marcaId" IS NOT DISTINCT FROM f."marcaId"
  WHERE f.atual AND f.ambiente='TEST'
    AND c.etapa=1 AND c.tentativa=3 AND c.operacao='CONFERIR_CATEGORIA' AND c.estado='CONFIRMADO'
    AND g."parceiroId"=NEW."parceiroId" AND g."ofertaId"=NEW."ofertaId"
    AND g."conexaoId"=NEW."conexaoId" AND g."consultaSha256"=NEW."consultaSha256"
    AND g."usuarioId"=NEW."usuarioId" AND g.dados=NEW.dados
    AND g.etapa=2 AND g.tentativa=1 AND g.operacao='CRIAR_SIMPLES' AND g.estado='INCERTO'
    AND NOT EXISTS (SELECT 1 FROM "GestaoCatalogTest" p
      WHERE p."parceiroId"=g."parceiroId" AND p."ofertaId"=g."ofertaId" AND p.etapa>2)
  FOR SHARE OF f;
  IF NOT FOUND OR jsonb_typeof(r->'imagem') IS DISTINCT FROM 'string'
    OR length(r->>'imagem')>120 OR lower(split_part(r->>'imagem','/',1))<>lower(loja)
    OR (r->>'imagem') !~* '^[^/]+/[a-z0-9][a-z0-9_-]*\.(jpe?g|png)$'
    OR NEW.dados-ARRAY['nome','descricao','centavos','ids','foto']<>'{}'::jsonb
    OR jsonb_typeof(NEW.dados->'foto') IS DISTINCT FROM 'string'
    OR length(NEW.dados->>'foto')>350000 OR (NEW.dados->>'foto') !~ '^data:image/(jpeg|png);base64,[a-zA-Z0-9+/]+={0,2}$'
    OR jsonb_typeof(NEW.dados->'nome') IS DISTINCT FROM 'string' OR length(trim(NEW.dados->>'nome')) NOT BETWEEN 1 AND 100
    OR jsonb_typeof(NEW.dados->'descricao') IS DISTINCT FROM 'string' OR length(trim(NEW.dados->>'descricao')) NOT BETWEEN 1 AND 500
    OR jsonb_typeof(NEW.dados->'centavos') IS DISTINCT FROM 'number' OR (NEW.dados->>'centavos') !~ '^[1-9][0-9]{0,4}$'
    OR jsonb_typeof(NEW.dados->'ids') IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.dados->'ids')<>2
    OR (NEW.dados->'ids'->>0) IS NULL OR (NEW.dados->'ids'->>1) IS NULL
    OR (NEW.dados->'ids'->>0) !~ uuid4 OR (NEW.dados->'ids'->>1) !~ uuid4
    OR NEW.dados->'ids'->>0=NEW.dados->'ids'->>1 THEN
    RAISE EXCEPTION 'gestao_catalog_simples_indisponivel' USING ERRCODE='check_violation';
  END IF;

  IF TG_OP='INSERT' THEN
    IF r-ARRAY['imagem','chamadas'] IS DISTINCT FROM jsonb_build_object('mensagem',
        'Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.') THEN
      RAISE EXCEPTION 'gestao_catalog_simples_sem_envio_comprovado' USING ERRCODE='check_violation';
    END IF;
    passos := ARRAY['lojas','catálogos','categorias','itens da categoria','enviar foto','criar item','conferir item'];
  ELSE
    IF NEW.recibo-'chamadas' IS DISTINCT FROM jsonb_build_object('mensagem',
        'Item simples confirmado por leitura, sem novo envio.','imagem',r->'imagem') THEN
      RAISE EXCEPTION 'gestao_catalog_simples_nao_confirmado' USING ERRCODE='check_violation';
    END IF;
    r := NEW.recibo;
    passos := ARRAY['lojas','catálogos','categorias','itens da categoria','conferir item',
      'itens da categoria','conferir item','revalidar catálogo'];
  END IF;

  IF jsonb_typeof(r->'chamadas') IS DISTINCT FROM 'array'
    OR jsonb_array_length(r->'chamadas') IS DISTINCT FROM cardinality(passos) THEN
    RAISE EXCEPTION 'gestao_catalog_simples_incompleto' USING ERRCODE='check_violation';
  END IF;
  FOR i IN 1..cardinality(passos) LOOP
    chamada := (r->'chamadas')->(i-1);
    IF chamada-ARRAY['inicio','ms','requestId'] IS DISTINCT FROM jsonb_build_object(
        'metodo',CASE passos[i] WHEN 'enviar foto' THEN 'POST' WHEN 'criar item' THEN 'PUT' ELSE 'GET' END,
        'http',CASE WHEN passos[i]='enviar foto' THEN 201 ELSE 200 END, 'etapa',passos[i], 'tentativa',1)
      OR jsonb_typeof(chamada->'ms') IS DISTINCT FROM 'number' OR (chamada->>'ms') !~ '^[0-9]+$'
      OR jsonb_typeof(chamada->'inicio') IS DISTINCT FROM 'string'
      OR (chamada->>'inicio') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      OR NOT (chamada ? 'requestId')
      OR (chamada->>'requestId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'gestao_catalog_simples_sem_prova' USING ERRCODE='check_violation';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_conferir_consulta_simples_test() FROM PUBLIC;
CREATE TRIGGER "GestaoCatalogTest_consulta_simples" BEFORE INSERT ON "GestaoCatalogTest"
  FOR EACH ROW WHEN (NEW.operacao='CONFERIR_SIMPLES') EXECUTE FUNCTION erp_conferir_consulta_simples_test();
CREATE TRIGGER "GestaoCatalogTest_confirma_simples" BEFORE UPDATE ON "GestaoCatalogTest"
  FOR EACH ROW WHEN (NEW.operacao='CONFERIR_SIMPLES' AND NEW.estado='CONFIRMADO')
  EXECUTE FUNCTION erp_conferir_consulta_simples_test();

COMMIT;
