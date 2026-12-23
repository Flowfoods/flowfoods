BEGIN;
DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;

-- Uma única consulta da pausa, sem substituir a alteração incerta. Permanecem
-- a RLS, os índices únicos e os gatilhos de origem, ordem e imutabilidade.
ALTER TABLE "GestaoCatalogTest"
  DROP CONSTRAINT "GestaoCatalogTest_operacao",
  DROP CONSTRAINT "GestaoCatalogTest_tentativa",
  ADD CONSTRAINT "GestaoCatalogTest_operacao" CHECK ((etapa,operacao) IN (
    (1,'CRIAR_CATEGORIA'), (1,'CONFERIR_CATEGORIA'), (2,'CRIAR_SIMPLES'), (2,'CONFERIR_SIMPLES'),
    (3,'CRIAR_COMPOSTO'), (4,'PRECO_ITEM'), (4,'CONFERIR_PRECO_ITEM'), (5,'PRECO_OPCAO'),
    (6,'PAUSAR_OPCAO'), (6,'CONFERIR_PAUSA_OPCAO'), (7,'PAUSAR_SIMPLES'), (8,'PAUSAR_COMPOSTO')
  )),
  ADD CONSTRAINT "GestaoCatalogTest_tentativa" CHECK (
    (tentativa=1 AND operacao NOT IN ('CONFERIR_CATEGORIA','CONFERIR_SIMPLES','CONFERIR_PRECO_ITEM','CONFERIR_PAUSA_OPCAO'))
    OR (tentativa=2 AND operacao IN ('CRIAR_CATEGORIA','CONFERIR_SIMPLES','CONFERIR_PRECO_ITEM','CONFERIR_PAUSA_OPCAO'))
    OR (tentativa=3 AND operacao IN ('CONFERIR_CATEGORIA','CONFERIR_SIMPLES','CONFERIR_PRECO_ITEM'))
  );

CREATE FUNCTION erp_conferir_pausa_opcao_catalog_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  preco jsonb;
  pausa jsonb;
  inicio_preco timestamptz;
  fim_preco timestamptz;
  inicio_pausa timestamptz;
  fim_pausa timestamptz;
  prova record;
  chamada jsonb;
  instante timestamptz;
  anterior timestamptz;
  inicio CONSTANT text[] := ARRAY['lojas','catálogos','categorias'];
  passagem CONSTANT text[] := ARRAY['itens da categoria','conferir item','conferir item',
                                    'itens da categoria','conferir exclusividade'];
  envio CONSTANT text[] := inicio || passagem || ARRAY['categorias','revalidar catálogo','alterar opcao','conferir item'];
  leitura CONSTANT text[] := inicio || passagem || passagem || ARRAY['categorias','revalidar catálogo'];
BEGIN
  -- Uma leitura interrompida pode encerrar a reserva mesmo se a origem tiver
  -- sido revogada. Não autoriza outra tentativa nem admite escrita no recibo.
  IF NEW.estado IN ('FALHA','INCERTO') THEN
    IF jsonb_typeof(NEW.recibo->'chamadas') IS DISTINCT FROM 'array'
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.recibo->'chamadas') AS c(valor)
                 WHERE c.valor->>'metodo' IS DISTINCT FROM 'GET') THEN
      RAISE EXCEPTION 'gestao_catalog_pausa_nao_e_leitura' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- A confirmação da terceira tentativa de preço já exige as provas da
  -- categoria, do simples, do composto e dos dois recibos anteriores de preço.
  WITH mesma_origem AS (
    SELECT etapa, tentativa, operacao, estado, dados, recibo, "solicitadoEm", "iniciadoEm", "concluidoEm"
    FROM "GestaoCatalogTest"
    WHERE "parceiroId"=NEW."parceiroId" AND "ofertaId"=NEW."ofertaId"
      AND "conexaoId"=NEW."conexaoId" AND "consultaSha256"=NEW."consultaSha256"
      AND "usuarioId"=NEW."usuarioId" AND etapa BETWEEN 3 AND 6
  )
  SELECT p.recibo, s.recibo, p."iniciadoEm", p."concluidoEm", s."iniciadoEm", s."concluidoEm"
    INTO preco, pausa, inicio_preco, fim_preco, inicio_pausa, fim_pausa
  FROM "OfertaCatalogFicha" f
  JOIN erp_catalog_origens_test() o ON
    (o."lojaId",o."conexaoId",o."appId",o."merchantId")=(f."lojaId",f."conexaoId",f."appId",f."merchantId")
    AND o."marcaId" IS NOT DISTINCT FROM f."marcaId"
  JOIN mesma_origem i ON i.etapa=3 AND i.tentativa=1 AND i.operacao='CRIAR_COMPOSTO' AND i.estado='CONFIRMADO'
  JOIN mesma_origem d ON d.etapa=4 AND d.tentativa=3 AND d.operacao='CONFERIR_PRECO_ITEM' AND d.estado='CONFIRMADO'
  JOIN mesma_origem p ON p.etapa=5 AND p.tentativa=1 AND p.operacao='PRECO_OPCAO' AND p.estado='CONFIRMADO'
  JOIN mesma_origem s ON s.etapa=6 AND s.tentativa=1 AND s.operacao='PAUSAR_OPCAO' AND s.estado='INCERTO'
  WHERE f."parceiroId"=NEW."parceiroId" AND f.id=NEW."ofertaId" AND f."conexaoId"=NEW."conexaoId"
    AND f."consultaSha256"=NEW."consultaSha256" AND f.atual AND f.ambiente='TEST'
    AND f.vendavel AND f.contexto='DEFAULT' AND f."produtoPrincipalIfoodId" IS NOT NULL
    AND i.dados->'centavos'='2390'::jsonb AND d.dados='{"centavos":2490}'::jsonb
    AND p.dados='{"centavos":400}'::jsonb AND s.dados='{}'::jsonb AND NEW.dados=s.dados
    AND p."solicitadoEm" <= p."iniciadoEm" AND p."concluidoEm" <= s."solicitadoEm"
    AND s."solicitadoEm" <= s."iniciadoEm" AND s."concluidoEm" <= NEW."solicitadoEm"
    AND NOT EXISTS (SELECT 1 FROM "GestaoCatalogTest" posterior
      WHERE posterior."parceiroId"=NEW."parceiroId" AND posterior."ofertaId"=NEW."ofertaId" AND posterior.etapa>6)
  FOR SHARE OF f;
  IF NOT FOUND OR preco-ARRAY['duracaoMs','chamadas'] IS DISTINCT FROM jsonb_build_object(
        'mensagem','Etapa confirmada por nova consulta ao catálogo TEST.')
    OR jsonb_typeof(preco->'duracaoMs') IS DISTINCT FROM 'number'
    OR (preco->>'duracaoMs') !~ '^[0-9]+$' OR preco->'duracaoMs'>'2000'::jsonb
    OR pausa-'chamadas' IS DISTINCT FROM jsonb_build_object(
        'mensagem','Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.')
    OR (TG_OP='UPDATE' AND (NEW."iniciadoEm" < NEW."solicitadoEm" OR NEW.recibo-'chamadas' IS DISTINCT FROM
        jsonb_build_object('mensagem','Pausa do complemento Queijo confirmada por leitura, sem novo envio.'))) THEN
    RAISE EXCEPTION 'gestao_catalog_pausa_indisponivel' USING ERRCODE='check_violation';
  END IF;

  FOR prova IN SELECT * FROM (VALUES
    (preco->'chamadas', envio, inicio_preco, fim_preco, true),
    (pausa->'chamadas', envio, inicio_pausa, fim_pausa, true),
    (NEW.recibo->'chamadas', leitura, NEW."iniciadoEm", NEW."concluidoEm", TG_OP='UPDATE')
  ) AS provas(chamadas, passos, de, ate, exigir) WHERE exigir
  LOOP
    IF prova.de IS NULL OR prova.ate IS NULL OR prova.de>prova.ate
      OR jsonb_typeof(prova.chamadas) IS DISTINCT FROM 'array'
      OR jsonb_array_length(prova.chamadas) IS DISTINCT FROM cardinality(prova.passos) THEN
      RAISE EXCEPTION 'gestao_catalog_pausa_incompleta' USING ERRCODE='check_violation';
    END IF;
    anterior := prova.de - interval '1 millisecond';
    FOR i IN 1..cardinality(prova.passos) LOOP
      chamada := prova.chamadas->(i-1);
      IF chamada-ARRAY['inicio','ms','requestId'] IS DISTINCT FROM jsonb_build_object(
          'metodo',CASE WHEN prova.passos[i]='alterar opcao' THEN 'PATCH' ELSE 'GET' END,
          'http',200,'etapa',prova.passos[i],'tentativa',1)
        OR jsonb_typeof(chamada->'ms') IS DISTINCT FROM 'number' OR (chamada->>'ms') !~ '^[0-9]+$'
        OR chamada->'ms'>'9007199254740991'::jsonb
        OR jsonb_typeof(chamada->'inicio') IS DISTINCT FROM 'string'
        OR (chamada->>'inicio') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
        OR NOT (chamada ? 'requestId')
        OR (chamada->>'requestId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'gestao_catalog_pausa_sem_prova' USING ERRCODE='check_violation';
      END IF;
      instante := (chamada->>'inicio')::timestamptz;
      IF instante<anterior OR instante>prova.ate
        OR to_char(instante AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')<>chamada->>'inicio' THEN
        RAISE EXCEPTION 'gestao_catalog_pausa_tempo_invalido' USING ERRCODE='check_violation';
      END IF;
      anterior := instante;
    END LOOP;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_conferir_pausa_opcao_catalog_test() FROM PUBLIC;
CREATE TRIGGER "GestaoCatalogTest_consulta_pausa" BEFORE INSERT OR UPDATE ON "GestaoCatalogTest"
  FOR EACH ROW WHEN (NEW.operacao='CONFERIR_PAUSA_OPCAO' AND NEW.estado<>'EM_EXECUCAO')
  EXECUTE FUNCTION erp_conferir_pausa_opcao_catalog_test();

COMMIT;
