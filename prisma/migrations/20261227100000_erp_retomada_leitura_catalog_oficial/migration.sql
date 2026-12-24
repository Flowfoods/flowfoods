BEGIN;
DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;

-- Uma retomada de preço ou pausa é distinta de uma reconferência. A chave
-- única por parceiro/oferta/etapa/tentativa impede dois envios concorrentes.
ALTER TABLE "GestaoCatalogTest"
  DROP CONSTRAINT "GestaoCatalogTest_tentativa",
  ADD CONSTRAINT "GestaoCatalogTest_tentativa" CHECK (
    (tentativa=1 AND operacao NOT IN ('CONFERIR_CATEGORIA','CONFERIR_SIMPLES','CONFERIR_PRECO_ITEM',
                                     'CONFERIR_PAUSA_OPCAO','CONFERIR_PAUSA_SIMPLES','OFICIAL_CONFERIR'))
    OR (tentativa=2 AND operacao IN ('CRIAR_CATEGORIA','CONFERIR_SIMPLES','CONFERIR_PRECO_ITEM',
                                     'CONFERIR_PAUSA_OPCAO','CONFERIR_PAUSA_SIMPLES','OFICIAL_CONFERIR'))
    OR (tentativa=2 AND operacao IN ('OFICIAL_PRECO_ITEM','OFICIAL_PRECO_OPCAO',
                                     'OFICIAL_PAUSAR_OPCAO','OFICIAL_PAUSAR_ITEM'))
    OR (tentativa=3 AND etapa BETWEEN 14 AND 17 AND operacao='OFICIAL_CONFERIR')
    OR (tentativa=3 AND operacao IN ('CONFERIR_CATEGORIA','CONFERIR_SIMPLES','CONFERIR_PRECO_ITEM'))
  );

-- Mantém o gatilho e as validações da migração anterior. A reconferência
-- usa o recibo da escrita imediatamente anterior, inclusive após retomada.
CREATE OR REPLACE FUNCTION erp_conferir_catalog_oficial_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  categoria_anterior text;
  categoria_oficial text;
  ids_venda jsonb;
  categoria_origem text;
  loja text;
  original jsonb;
  falha jsonb;
  inicio_falha timestamptz;
  fim_falha timestamptz;
  total integer;
  arquivo jsonb;
  chamada jsonb;
  chamadas jsonb := NEW.recibo->'chamadas';
  escritas text[] := ARRAY[]::text[];
  previstas text[];
  instante timestamptz;
  anterior timestamptz;
  formato_uuid CONSTANT text := '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
  uuid CONSTANT text := '^'||formato_uuid||'$';
  vinculo CONSTANT text := '^'||formato_uuid||':(DEFAULT|status|preco|(item|opcao):'||formato_uuid||')$';
BEGIN
  -- Uma origem revogada durante a execução não impede o encerramento do
  -- trabalho. O encerramento não exige uma nova consulta à origem.
  IF NEW.estado IN ('FALHA','INCERTO') THEN
    IF NEW.operacao='OFICIAL_CONFERIR' AND (
      jsonb_typeof(chamadas) IS DISTINCT FROM 'array' OR
      EXISTS (SELECT 1 FROM jsonb_array_elements(chamadas) c WHERE c->>'metodo' IS DISTINCT FROM 'GET')
    ) THEN
      RAISE EXCEPTION 'catalog_oficial_conferencia_nao_e_leitura' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;

  SELECT f."categoriaId", f."merchantId" INTO categoria_origem, loja
  FROM "OfertaCatalogFicha" f JOIN erp_catalog_origens_test() o ON
    (o."lojaId",o."conexaoId",o."appId",o."merchantId")=(f."lojaId",f."conexaoId",f."appId",f."merchantId")
    AND o."marcaId" IS NOT DISTINCT FROM f."marcaId"
  WHERE f."parceiroId"=NEW."parceiroId" AND f.id=NEW."ofertaId" AND f.atual AND f.ambiente='TEST'
    AND f."conexaoId"=NEW."conexaoId" AND f."consultaSha256"=NEW."consultaSha256"
    AND f.vendavel AND f.contexto='DEFAULT' AND f."produtoPrincipalIfoodId" IS NOT NULL
  FOR SHARE OF f;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'catalog_oficial_origem_invalida' USING ERRCODE='check_violation';
  END IF;

  -- Uma única confirmação por etapa, inclusive nas que exigiram releitura.
  -- As tentativas anteriores também precisam pertencer à mesma origem e autor.
  SELECT max(g.recibo->>'categoriaId') FILTER (WHERE g.etapa=1 AND g.estado='CONFIRMADO'),
         max(g.recibo->>'categoriaId') FILTER (WHERE g.etapa=9 AND g.estado='CONFIRMADO')
    INTO categoria_anterior, categoria_oficial
  FROM "GestaoCatalogTest" g
  WHERE g."parceiroId"=NEW."parceiroId" AND g."ofertaId"=NEW."ofertaId"
  HAVING bool_and(g."usuarioId"=NEW."usuarioId" AND g."conexaoId"=NEW."conexaoId"
    AND g."consultaSha256"=NEW."consultaSha256" AND g.etapa<=NEW.etapa)
    AND count(DISTINCT g.etapa) FILTER (WHERE g.etapa<NEW.etapa AND g.estado='CONFIRMADO')=NEW.etapa-1
    AND count(*) FILTER (WHERE g.etapa<NEW.etapa AND g.estado='CONFIRMADO')=NEW.etapa-1
    AND max(g."concluidoEm") FILTER (WHERE g.etapa<NEW.etapa)<=NEW."solicitadoEm";
  IF NOT FOUND OR categoria_anterior IS NULL THEN
    RAISE EXCEPTION 'catalog_oficial_historico_invalido' USING ERRCODE='check_violation';
  END IF;

  -- Na tentativa 2 de escrita, ou na 3 de leitura, a primeira tentativa
  -- precisa ser uma falha transitória em GET antes de qualquer envio.
  -- Revalidar a prova tanto ao enfileirar quanto ao confirmar o resultado.
  IF NEW.etapa BETWEEN 14 AND 17 AND
     ((NEW.tentativa=2 AND NEW.operacao<>'OFICIAL_CONFERIR') OR NEW.tentativa=3) THEN
    SELECT g.recibo, g."iniciadoEm", g."concluidoEm" INTO falha, inicio_falha, fim_falha
    FROM "GestaoCatalogTest" g
    WHERE g."parceiroId"=NEW."parceiroId" AND g."ofertaId"=NEW."ofertaId"
      AND g.etapa=NEW.etapa AND g.tentativa=1 AND g.estado='FALHA'
      AND (NEW.tentativa=3 OR g.operacao=NEW.operacao) AND g.dados=NEW.dados
      AND g."solicitadoEm"<=g."iniciadoEm" AND g."iniciadoEm"<=g."concluidoEm"
      AND g."concluidoEm"<=NEW."solicitadoEm";
    IF NOT FOUND OR falha-ARRAY['chamadas','vinculos','raizes'] IS DISTINCT FROM jsonb_build_object(
        'mensagem','Nenhuma alteração enviada. Confira a autorização, o catálogo e os dados da etapa.')
      OR jsonb_typeof(falha->'chamadas') IS DISTINCT FROM 'array'
      OR jsonb_array_length(falha->'chamadas') NOT BETWEEN 3 AND 35
      OR (falha ? 'vinculos' AND (jsonb_typeof(falha->'vinculos')<>'array' OR jsonb_array_length(falha->'vinculos')>15))
      OR (falha ? 'raizes' AND (NEW.etapa<15 OR NOT (falha ? 'vinculos') OR jsonb_typeof(falha->'raizes')<>'object')) THEN
      RAISE EXCEPTION 'catalog_oficial_retomada_indisponivel' USING ERRCODE='check_violation';
    END IF;

    anterior := inicio_falha - interval '1 millisecond';
    total := jsonb_array_length(falha->'chamadas');
    FOR i IN 1..total LOOP
      chamada := falha->'chamadas'->(i-1);
      IF chamada-ARRAY['inicio','ms','requestId','etapa','http'] IS DISTINCT FROM
          jsonb_build_object('metodo','GET','tentativa',1)
        OR jsonb_typeof(chamada->'etapa') IS DISTINCT FROM 'string'
        OR (i=1 AND chamada->>'etapa'<>'lojas')
        OR (i=2 AND chamada->>'etapa'<>'catálogos')
        OR (i=3 AND chamada->>'etapa'<>'categorias')
        OR (i>3 AND chamada->>'etapa' NOT IN ('categorias','itens da categoria','conferir item','revalidar catálogo'))
        OR jsonb_typeof(chamada->'http') IS DISTINCT FROM 'number'
        OR (i<total AND chamada->>'http'<>'200')
        OR (i=total AND chamada->>'http' NOT IN ('502','503','504'))
        OR jsonb_typeof(chamada->'ms') IS DISTINCT FROM 'number' OR chamada->>'ms' !~ '^[0-9]+$'
        OR chamada->'ms'>'9007199254740991'::jsonb
        OR jsonb_typeof(chamada->'inicio') IS DISTINCT FROM 'string'
        OR chamada->>'inicio' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
        OR NOT (chamada ? 'requestId') OR chamada->>'requestId' !~ uuid THEN
        RAISE EXCEPTION 'catalog_oficial_retomada_sem_prova' USING ERRCODE='check_violation';
      END IF;
      instante := (chamada->>'inicio')::timestamptz;
      IF instante<anterior OR instante>fim_falha
        OR to_char(instante AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')<>chamada->>'inicio' THEN
        RAISE EXCEPTION 'catalog_oficial_retomada_tempo_invalido' USING ERRCODE='check_violation';
      END IF;
      anterior := instante;
    END LOOP;
  END IF;

  IF NEW.operacao='OFICIAL_CONFERIR' THEN
    SELECT g.recibo INTO original FROM "GestaoCatalogTest" g
    WHERE g."parceiroId"=NEW."parceiroId" AND g."ofertaId"=NEW."ofertaId"
      AND g.etapa=NEW.etapa AND g.tentativa=NEW.tentativa-1 AND g.estado='INCERTO'
      AND g.operacao<>'OFICIAL_CONFERIR'
      AND g.dados=NEW.dados AND g."concluidoEm"<=NEW."solicitadoEm";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'catalog_oficial_conferencia_invalida' USING ERRCODE='check_violation';
    END IF;
  END IF;

  IF TG_OP='INSERT' THEN
    -- O gatilho original já torna os dados imutáveis. A aplicação decodifica
    -- e reprocessa as imagens antes de inserir a intenção de escrita.
    IF NEW.etapa=9 THEN
      IF NEW.dados-'ids'<>'{}'::jsonb OR jsonb_typeof(NEW.dados->'ids') IS DISTINCT FROM 'array'
        OR jsonb_array_length(NEW.dados->'ids')<>7 OR NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements_text(NEW.dados->'ids') AS t(id)
          HAVING count(DISTINCT lower(id))=7 AND bool_and(
            id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
            AND lower(id)<>lower(loja))
        ) THEN
        RAISE EXCEPTION 'catalog_oficial_ids_invalidos' USING ERRCODE='check_violation';
      END IF;
    ELSIF NEW.etapa BETWEEN 10 AND 13 THEN
      IF NEW.dados-ARRAY['foto','segundaFoto']<>'{}'::jsonb
        OR (NEW.dados ? 'segundaFoto')<>(NEW.etapa=11)
        OR NOT (NEW.dados ? 'foto') OR EXISTS (
          SELECT 1 FROM jsonb_each(NEW.dados) t
          WHERE jsonb_typeof(t.value)<>'string' OR length(t.value#>>'{}')>350000
            OR t.value#>>'{}' NOT LIKE 'data:image/jpeg;base64,_%'
        ) THEN
        RAISE EXCEPTION 'catalog_oficial_foto_invalida' USING ERRCODE='check_violation';
      END IF;
    ELSIF NEW.etapa IN (14,15) THEN
      IF NEW.dados-'centavos'<>'{}'::jsonb OR jsonb_typeof(NEW.dados->'centavos') IS DISTINCT FROM 'number'
        OR NEW.dados->>'centavos' !~ '^[1-9][0-9]*$' THEN
        RAISE EXCEPTION 'catalog_oficial_preco_invalido' USING ERRCODE='check_violation';
      END IF;
    ELSIF NEW.dados<>'{}'::jsonb THEN
      RAISE EXCEPTION 'catalog_oficial_pausa_invalida' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- A categoria nova deve ter identidade própria. Quem envia a criação
  -- guarda o identificador lido de volta, inclusive após uma incerteza.
  IF NEW.etapa=9 AND (
      jsonb_typeof(NEW.recibo->'categoriaId') IS DISTINCT FROM 'string'
      OR NEW.recibo->>'categoriaId' !~* uuid
      OR lower(NEW.recibo->>'categoriaId') IN (lower(categoria_origem),lower(categoria_anterior),lower(loja))
      OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(NEW.dados->'ids') t(id)
        WHERE lower(id)=lower(NEW.recibo->>'categoriaId'))
      OR (original IS NOT NULL AND original->'categoriaId' IS DISTINCT FROM NEW.recibo->'categoriaId')
  ) THEN
    RAISE EXCEPTION 'catalog_oficial_categoria_invalida' USING ERRCODE='check_violation';
  END IF;
  IF NEW.etapa>9 AND NEW.recibo ? 'categoriaId' AND
      lower(NEW.recibo->>'categoriaId') IS DISTINCT FROM lower(categoria_oficial) THEN
    RAISE EXCEPTION 'catalog_oficial_categoria_divergente' USING ERRCODE='check_violation';
  END IF;
  IF NEW.etapa BETWEEN 10 AND 13 THEN
    IF jsonb_typeof(NEW.recibo->'imagens') IS DISTINCT FROM 'array'
      OR jsonb_array_length(NEW.recibo->'imagens')<>(CASE WHEN NEW.etapa=11 THEN 2 ELSE 1 END)
      OR (NEW.etapa=11 AND NEW.recibo->'imagens'->0=NEW.recibo->'imagens'->1)
      OR (original IS NOT NULL AND original->'imagens' IS DISTINCT FROM NEW.recibo->'imagens') THEN
      RAISE EXCEPTION 'catalog_oficial_imagens_divergentes' USING ERRCODE='check_violation';
    END IF;
    FOR arquivo IN SELECT jsonb_array_elements(NEW.recibo->'imagens') LOOP
      IF jsonb_typeof(arquivo)<>'string' OR length(arquivo#>>'{}')>120
        OR lower(split_part(arquivo#>>'{}','/',1))<>lower(loja)
        OR arquivo#>>'{}' !~* '^[^/]+/[a-z0-9][a-z0-9_-]*[.](jpe?g|png)$' THEN
        RAISE EXCEPTION 'catalog_oficial_imagem_invalida' USING ERRCODE='check_violation';
      END IF;
    END LOOP;
  END IF;
  -- Antes de cada PATCH o executor fotografa os vínculos de venda das
  -- três entidades do lote. A leitura não pode perder ou trocar essa prova.
  IF NEW.etapa>=12 THEN
    SELECT g.dados->'ids' INTO ids_venda FROM "GestaoCatalogTest" g
    WHERE g."parceiroId"=NEW."parceiroId" AND g."ofertaId"=NEW."ofertaId"
      AND g.etapa=9 AND g.estado='CONFIRMADO';
    IF jsonb_typeof(NEW.recibo->'vinculos') IS DISTINCT FROM 'array'
      OR jsonb_array_length(NEW.recibo->'vinculos')>15
      OR (original IS NOT NULL AND original->'vinculos' IS DISTINCT FROM NEW.recibo->'vinculos')
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(NEW.recibo->'vinculos') t(chave)
        WHERE chave IS NULL OR chave !~ vinculo OR lower(split_part(chave,':',1)) NOT IN
          (lower(ids_venda->>0),lower(ids_venda->>3),lower(ids_venda->>5))
      ) THEN
      RAISE EXCEPTION 'catalog_oficial_vinculos_invalidos' USING ERRCODE='check_violation';
    END IF;
  ELSIF NEW.recibo ? 'vinculos' THEN
    RAISE EXCEPTION 'catalog_oficial_vinculos_inesperados' USING ERRCODE='check_violation';
  END IF;
  IF NEW."iniciadoEm"<NEW."solicitadoEm" OR NEW."concluidoEm"<NEW."iniciadoEm"
      OR NEW.recibo-ARRAY['mensagem','chamadas','categoriaId','imagens','duracaoMs','vinculos']<>'{}'::jsonb
      OR jsonb_typeof(NEW.recibo->'mensagem') IS DISTINCT FROM 'string'
      OR jsonb_typeof(chamadas) IS DISTINCT FROM 'array'
      OR jsonb_array_length(chamadas)<2
      OR chamadas->0->>'metodo' IS DISTINCT FROM 'GET'
      OR chamadas->(-1)->>'metodo' IS DISTINCT FROM 'GET' THEN
    RAISE EXCEPTION 'catalog_oficial_recibo_invalido' USING ERRCODE='check_violation';
  END IF;

  anterior := NEW."iniciadoEm" - interval '1 millisecond';
  FOR chamada IN SELECT jsonb_array_elements(chamadas) LOOP
    IF chamada-ARRAY['etapa','metodo','tentativa','http','ms','inicio','requestId']<>'{}'::jsonb
      OR jsonb_typeof(chamada->'etapa') IS DISTINCT FROM 'string'
      OR jsonb_typeof(chamada->'metodo') IS DISTINCT FROM 'string'
      OR chamada->'tentativa' IS DISTINCT FROM '1'::jsonb
      OR jsonb_typeof(chamada->'http') IS DISTINCT FROM 'number'
      OR jsonb_typeof(chamada->'ms') IS DISTINCT FROM 'number' OR chamada->>'ms' !~ '^[0-9]+$'
      OR jsonb_typeof(chamada->'inicio') IS DISTINCT FROM 'string'
      OR chamada->>'inicio' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
      OR NOT (chamada ? 'requestId') OR chamada->>'requestId' !~* uuid THEN
      RAISE EXCEPTION 'catalog_oficial_chamada_invalida' USING ERRCODE='check_violation';
    END IF;
    instante := (chamada->>'inicio')::timestamptz;
    IF instante<anterior OR instante>NEW."concluidoEm"
        OR to_char(instante AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')<>chamada->>'inicio' THEN
      RAISE EXCEPTION 'catalog_oficial_tempo_invalido' USING ERRCODE='check_violation';
    END IF;
    anterior := instante;
    IF chamada->>'metodo'='GET' THEN
      IF chamada->>'http'<>'200' THEN
        RAISE EXCEPTION 'catalog_oficial_leitura_invalida' USING ERRCODE='check_violation';
      END IF;
    ELSE
      IF chamada->>'http' NOT IN ('200','201','202','204') THEN
        RAISE EXCEPTION 'catalog_oficial_escrita_invalida' USING ERRCODE='check_violation';
      END IF;
      escritas := array_append(escritas, chamada->>'metodo');
    END IF;
  END LOOP;
  previstas := CASE
    WHEN NEW.operacao='OFICIAL_CONFERIR' THEN ARRAY[]::text[]
    WHEN NEW.etapa=9 THEN ARRAY['POST']
    WHEN NEW.etapa=10 THEN ARRAY['POST','PUT']
    WHEN NEW.etapa=11 THEN ARRAY['POST','POST','PUT']
    WHEN NEW.etapa IN (12,13) THEN ARRAY['POST','PATCH']
    ELSE ARRAY['PATCH']
  END;
  IF escritas<>previstas THEN
    RAISE EXCEPTION 'catalog_oficial_efeitos_invalidos' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_conferir_catalog_oficial_test() FROM PUBLIC;

COMMIT;
