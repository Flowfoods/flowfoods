BEGIN;
DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;

-- Uma consulta por oferta, sem reabrir o PATCH. Permanecem a RLS, a chave de
-- tentativa e os gatilhos de origem, sequência, transição e imutabilidade.
ALTER TABLE "GestaoCatalogTest"
  DROP CONSTRAINT "GestaoCatalogTest_operacao",
  DROP CONSTRAINT "GestaoCatalogTest_tentativa",
  ADD CONSTRAINT "GestaoCatalogTest_operacao" CHECK ((etapa,operacao) IN (
    (1,'CRIAR_CATEGORIA'), (1,'CONFERIR_CATEGORIA'), (2,'CRIAR_SIMPLES'), (2,'CONFERIR_SIMPLES'),
    (3,'CRIAR_COMPOSTO'), (4,'PRECO_ITEM'), (4,'CONFERIR_PRECO_ITEM'), (5,'PRECO_OPCAO'),
    (6,'PAUSAR_OPCAO'), (7,'PAUSAR_SIMPLES'), (8,'PAUSAR_COMPOSTO')
  )),
  ADD CONSTRAINT "GestaoCatalogTest_tentativa" CHECK (
    (tentativa=1 AND operacao NOT IN ('CONFERIR_CATEGORIA','CONFERIR_SIMPLES','CONFERIR_PRECO_ITEM'))
    OR (tentativa=2 AND operacao IN ('CRIAR_CATEGORIA','CONFERIR_SIMPLES','CONFERIR_PRECO_ITEM'))
    OR (tentativa=3 AND operacao IN ('CONFERIR_CATEGORIA','CONFERIR_SIMPLES'))
  );

CREATE FUNCTION erp_conferir_preco_item_catalog_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  loja text;
  categoria text;
  ids_simples jsonb;
  composto jsonb;
  criacao jsonb;
  alteracao jsonb;
  chamadas jsonb;
  chamada jsonb;
  passos text[];
  uuid4 CONSTANT text := '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
BEGIN
  -- As duas terceiras tentativas só se confirmam com as provas dos respectivos
  -- históricos. Exigir o mesmo autor, consulta e origem também ao concluir.
  SELECT lower(f."merchantId"), lower(c.recibo->>'categoriaId'), s.dados->'ids', i.dados, i.recibo, p.recibo
    INTO loja, categoria, ids_simples, composto, criacao, alteracao
  FROM "GestaoCatalogTest" p
  JOIN "GestaoCatalogTest" c ON
    (c."parceiroId",c."ofertaId",c."conexaoId",c."consultaSha256",c."usuarioId")=
    (p."parceiroId",p."ofertaId",p."conexaoId",p."consultaSha256",p."usuarioId")
  JOIN "GestaoCatalogTest" s ON
    (s."parceiroId",s."ofertaId",s."conexaoId",s."consultaSha256",s."usuarioId")=
    (p."parceiroId",p."ofertaId",p."conexaoId",p."consultaSha256",p."usuarioId")
  JOIN "GestaoCatalogTest" i ON
    (i."parceiroId",i."ofertaId",i."conexaoId",i."consultaSha256",i."usuarioId")=
    (p."parceiroId",p."ofertaId",p."conexaoId",p."consultaSha256",p."usuarioId")
  JOIN "OfertaCatalogFicha" f ON (f."parceiroId",f.id,f."conexaoId",f."consultaSha256")=
    (p."parceiroId",p."ofertaId",p."conexaoId",p."consultaSha256")
  JOIN erp_catalog_origens_test() o ON
    (o."lojaId",o."conexaoId",o."appId",o."merchantId")=(f."lojaId",f."conexaoId",f."appId",f."merchantId")
    AND o."marcaId" IS NOT DISTINCT FROM f."marcaId"
  WHERE f.atual AND f.ambiente='TEST'
    AND c.etapa=1 AND c.tentativa=3 AND c.operacao='CONFERIR_CATEGORIA' AND c.estado='CONFIRMADO'
    AND s.etapa=2 AND s.tentativa=3 AND s.operacao='CONFERIR_SIMPLES' AND s.estado='CONFIRMADO'
    AND i.etapa=3 AND i.tentativa=1 AND i.operacao='CRIAR_COMPOSTO' AND i.estado='CONFIRMADO'
    AND p."parceiroId"=NEW."parceiroId" AND p."ofertaId"=NEW."ofertaId"
    AND p."conexaoId"=NEW."conexaoId" AND p."consultaSha256"=NEW."consultaSha256"
    AND p."usuarioId"=NEW."usuarioId" AND p.dados=NEW.dados
    AND p.etapa=4 AND p.tentativa=1 AND p.operacao='PRECO_ITEM' AND p.estado='INCERTO'
    AND NOT EXISTS (SELECT 1 FROM "GestaoCatalogTest" posterior
      WHERE posterior."parceiroId"=p."parceiroId" AND posterior."ofertaId"=p."ofertaId" AND posterior.etapa>4)
  FOR SHARE OF f;
  IF NOT FOUND OR NEW.dados-'centavos'<>'{}'::jsonb
    OR jsonb_typeof(NEW.dados->'centavos') IS DISTINCT FROM 'number' OR (NEW.dados->>'centavos') !~ '^[1-9][0-9]{0,4}$'
    OR NEW.dados->'centavos'=composto->'centavos'
    OR composto-ARRAY['nome','descricao','centavos','ids','foto']<>'{}'::jsonb
    OR jsonb_typeof(composto->'centavos') IS DISTINCT FROM 'number' OR (composto->>'centavos') !~ '^[1-9][0-9]{0,4}$'
    OR jsonb_typeof(composto->'nome') IS DISTINCT FROM 'string' OR length(trim(composto->>'nome')) NOT BETWEEN 1 AND 100
    OR jsonb_typeof(composto->'descricao') IS DISTINCT FROM 'string' OR length(trim(composto->>'descricao')) NOT BETWEEN 1 AND 500
    OR trim(composto->>'nome')<>composto->>'nome' OR trim(composto->>'descricao')<>composto->>'descricao'
    OR (composto->>'nome') ~ '[[:cntrl:]<>]' OR (composto->>'descricao') ~ '[[:cntrl:]<>]'
    OR jsonb_typeof(composto->'foto') IS DISTINCT FROM 'string'
    OR length(composto->>'foto')>350000 OR (composto->>'foto') !~ '^data:image/(jpeg|png);base64,[a-zA-Z0-9+/]+={0,2}$'
    OR categoria=loja OR ids_simples ?| ARRAY[categoria,loja]
    OR jsonb_typeof(composto->'ids') IS DISTINCT FROM 'array' OR jsonb_array_length(composto->'ids')<>10
    OR (SELECT count(DISTINCT id) FROM jsonb_array_elements_text(composto->'ids') AS produto(id)
        WHERE id ~ uuid4 AND id NOT IN (categoria,loja) AND NOT (ids_simples ? id))<>10 THEN
    RAISE EXCEPTION 'gestao_catalog_preco_indisponivel' USING ERRCODE='check_violation';
  END IF;

  IF criacao-ARRAY['imagem','chamadas','duracaoMs'] IS DISTINCT FROM jsonb_build_object('mensagem',
        'Etapa confirmada por nova consulta ao catálogo TEST.')
    OR jsonb_typeof(criacao->'imagem') IS DISTINCT FROM 'string'
    OR length(criacao->>'imagem')>120 OR lower(split_part(criacao->>'imagem','/',1))<>loja
    OR (criacao->>'imagem') !~* '^[^/]+/[a-z0-9][a-z0-9_-]*\.(jpe?g|png)$'
    OR jsonb_typeof(criacao->'duracaoMs') IS DISTINCT FROM 'number' OR (criacao->>'duracaoMs') !~ '^[0-9]+$'
    OR alteracao-'chamadas' IS DISTINCT FROM jsonb_build_object('mensagem',
        'Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.')
    OR (TG_OP='UPDATE' AND NEW.recibo-'chamadas' IS DISTINCT FROM jsonb_build_object('mensagem',
        'Preço do item confirmado por leitura, sem novo envio.')) THEN
    RAISE EXCEPTION 'gestao_catalog_preco_sem_recibo' USING ERRCODE='check_violation';
  END IF;

  -- A duração pertence à criação do composto. A conferência posterior não
  -- completa nem estima o tempo do PATCH original.
  FOR chamadas, passos IN
    SELECT lista, ordem FROM (VALUES
      (criacao->'chamadas', ARRAY['lojas','catálogos','categorias','itens da categoria','conferir item',
        'enviar foto','criar item','conferir item'], true),
      (alteracao->'chamadas', ARRAY['lojas','catálogos','categorias','itens da categoria','conferir item',
        'conferir item','alterar item','conferir item'], true),
      (NEW.recibo->'chamadas', ARRAY['lojas','catálogos','categorias','itens da categoria','conferir item',
        'conferir item','itens da categoria','conferir item','conferir item','revalidar catálogo'], TG_OP='UPDATE')
    ) AS provas(lista,ordem,exigir) WHERE exigir
  LOOP
    IF jsonb_typeof(chamadas) IS DISTINCT FROM 'array'
      OR jsonb_array_length(chamadas) IS DISTINCT FROM cardinality(passos) THEN
      RAISE EXCEPTION 'gestao_catalog_preco_incompleto' USING ERRCODE='check_violation';
    END IF;
    FOR i IN 1..cardinality(passos) LOOP
      chamada := chamadas->(i-1);
      IF chamada-ARRAY['inicio','ms','requestId'] IS DISTINCT FROM jsonb_build_object(
          'metodo',CASE passos[i] WHEN 'enviar foto' THEN 'POST' WHEN 'criar item' THEN 'PUT'
            WHEN 'alterar item' THEN 'PATCH' ELSE 'GET' END,
          'http',CASE WHEN passos[i]='enviar foto' THEN 201 ELSE 200 END, 'etapa',passos[i], 'tentativa',1)
        OR jsonb_typeof(chamada->'ms') IS DISTINCT FROM 'number' OR (chamada->>'ms') !~ '^[0-9]+$'
        OR jsonb_typeof(chamada->'inicio') IS DISTINCT FROM 'string'
        OR (chamada->>'inicio') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
        OR NOT (chamada ? 'requestId')
        OR (chamada->>'requestId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'gestao_catalog_preco_sem_prova' USING ERRCODE='check_violation';
      END IF;
    END LOOP;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_conferir_preco_item_catalog_test() FROM PUBLIC;
CREATE TRIGGER "GestaoCatalogTest_consulta_preco" BEFORE INSERT ON "GestaoCatalogTest"
  FOR EACH ROW WHEN (NEW.operacao='CONFERIR_PRECO_ITEM') EXECUTE FUNCTION erp_conferir_preco_item_catalog_test();
CREATE TRIGGER "GestaoCatalogTest_confirma_preco" BEFORE UPDATE ON "GestaoCatalogTest"
  FOR EACH ROW WHEN (NEW.operacao='CONFERIR_PRECO_ITEM' AND NEW.estado='CONFIRMADO')
  EXECUTE FUNCTION erp_conferir_preco_item_catalog_test();

COMMIT;
