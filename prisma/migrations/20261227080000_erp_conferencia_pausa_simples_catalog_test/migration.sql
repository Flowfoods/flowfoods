BEGIN;
DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;

-- O PATCH continua limitado à tentativa 1. A tentativa 2 tem chave própria e
-- mantém os gatilhos de origem, ordem e imutabilidade e as políticas de acesso.
ALTER TABLE "GestaoCatalogTest"
  DROP CONSTRAINT "GestaoCatalogTest_operacao",
  DROP CONSTRAINT "GestaoCatalogTest_tentativa",
  ADD CONSTRAINT "GestaoCatalogTest_operacao" CHECK ((etapa,operacao) IN (
    (1,'CRIAR_CATEGORIA'), (1,'CONFERIR_CATEGORIA'), (2,'CRIAR_SIMPLES'), (2,'CONFERIR_SIMPLES'),
    (3,'CRIAR_COMPOSTO'), (4,'PRECO_ITEM'), (4,'CONFERIR_PRECO_ITEM'), (5,'PRECO_OPCAO'),
    (6,'PAUSAR_OPCAO'), (6,'CONFERIR_PAUSA_OPCAO'), (7,'PAUSAR_SIMPLES'),
    (7,'CONFERIR_PAUSA_SIMPLES'), (8,'PAUSAR_COMPOSTO')
  )),
  ADD CONSTRAINT "GestaoCatalogTest_tentativa" CHECK (
    (tentativa=1 AND operacao NOT IN ('CONFERIR_CATEGORIA','CONFERIR_SIMPLES','CONFERIR_PRECO_ITEM',
                                     'CONFERIR_PAUSA_OPCAO','CONFERIR_PAUSA_SIMPLES'))
    OR (tentativa=2 AND operacao IN ('CRIAR_CATEGORIA','CONFERIR_SIMPLES','CONFERIR_PRECO_ITEM',
                                     'CONFERIR_PAUSA_OPCAO','CONFERIR_PAUSA_SIMPLES'))
    OR (tentativa=3 AND operacao IN ('CONFERIR_CATEGORIA','CONFERIR_SIMPLES','CONFERIR_PRECO_ITEM'))
  );

CREATE FUNCTION erp_conferir_pausa_simples_catalog_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  pausa jsonb;
  inicio_pausa timestamptz;
  fim_pausa timestamptz;
  prova record;
  chamada jsonb;
  instante timestamptz;
  anterior timestamptz;
  inicio CONSTANT text[] := ARRAY['lojas','catálogos','categorias'];
  itens CONSTANT text[] := ARRAY['itens da categoria','conferir item','conferir item'];
  passagem CONSTANT text[] := itens || ARRAY['itens da categoria','conferir exclusividade'];
  envio CONSTANT text[] := inicio || itens || ARRAY['alterar item','conferir item'];
  leitura CONSTANT text[] := inicio || passagem || passagem || ARRAY['categorias','revalidar catálogo'];
BEGIN
  -- Mesmo se a origem for revogada, o worker deve poder encerrar uma leitura
  -- interrompida. Esse desfecho não libera a etapa 8 nem uma nova tentativa.
  IF NEW.estado IN ('FALHA','INCERTO') THEN
    IF jsonb_typeof(NEW.recibo->'chamadas') IS DISTINCT FROM 'array'
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.recibo->'chamadas') AS c(valor)
                 WHERE c.valor->>'metodo' IS DISTINCT FROM 'GET') THEN
      RAISE EXCEPTION 'gestao_catalog_pausa_simples_nao_e_leitura' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- A conferência da etapa 6 só pôde ser confirmada com os quinze GETs,
  -- a pausa incerta da opção e a comprovação dos preços na mesma origem.
  SELECT s.recibo, s."iniciadoEm", s."concluidoEm"
    INTO pausa, inicio_pausa, fim_pausa
  FROM "OfertaCatalogFicha" f
  JOIN erp_catalog_origens_test() o ON
    (o."lojaId",o."conexaoId",o."appId",o."merchantId")=(f."lojaId",f."conexaoId",f."appId",f."merchantId")
    AND o."marcaId" IS NOT DISTINCT FROM f."marcaId"
  JOIN "GestaoCatalogTest" q ON q."parceiroId"=f."parceiroId" AND q."ofertaId"=f.id
    AND q."conexaoId"=f."conexaoId" AND q."consultaSha256"=f."consultaSha256" AND q."usuarioId"=NEW."usuarioId"
    AND q.etapa=6 AND q.tentativa=2 AND q.operacao='CONFERIR_PAUSA_OPCAO' AND q.estado='CONFIRMADO'
  JOIN "GestaoCatalogTest" s ON s."parceiroId"=f."parceiroId" AND s."ofertaId"=f.id
    AND s."conexaoId"=f."conexaoId" AND s."consultaSha256"=f."consultaSha256" AND s."usuarioId"=NEW."usuarioId"
    AND s.etapa=7 AND s.tentativa=1 AND s.operacao='PAUSAR_SIMPLES' AND s.estado='INCERTO'
  WHERE f."parceiroId"=NEW."parceiroId" AND f.id=NEW."ofertaId" AND f."conexaoId"=NEW."conexaoId"
    AND f."consultaSha256"=NEW."consultaSha256" AND f.atual AND f.ambiente='TEST'
    AND f.vendavel AND f.contexto='DEFAULT' AND f."produtoPrincipalIfoodId" IS NOT NULL
    AND s.dados='{}'::jsonb AND NEW.dados=s.dados
    AND q."concluidoEm" <= s."solicitadoEm" AND s."solicitadoEm" <= s."iniciadoEm"
    AND s."concluidoEm" <= NEW."solicitadoEm"
    AND NOT EXISTS (SELECT 1 FROM "GestaoCatalogTest" posterior
      WHERE posterior."parceiroId"=NEW."parceiroId" AND posterior."ofertaId"=NEW."ofertaId" AND posterior.etapa>7)
  FOR SHARE OF f;
  IF NOT FOUND OR pausa-'chamadas' IS DISTINCT FROM jsonb_build_object(
        'mensagem','Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.')
    OR (TG_OP='UPDATE' AND (NEW."iniciadoEm" < NEW."solicitadoEm" OR NEW.recibo-'chamadas' IS DISTINCT FROM
        jsonb_build_object('mensagem','Pausa do item simples confirmada por leitura, sem novo envio.'))) THEN
    RAISE EXCEPTION 'gestao_catalog_pausa_simples_indisponivel' USING ERRCODE='check_violation';
  END IF;

  FOR prova IN SELECT * FROM (VALUES
    (pausa->'chamadas', envio, inicio_pausa, fim_pausa, true),
    (NEW.recibo->'chamadas', leitura, NEW."iniciadoEm", NEW."concluidoEm", TG_OP='UPDATE')
  ) AS provas(chamadas, passos, de, ate, exigir) WHERE exigir
  LOOP
    IF prova.de IS NULL OR prova.ate IS NULL OR prova.de>prova.ate
      OR jsonb_typeof(prova.chamadas) IS DISTINCT FROM 'array'
      OR jsonb_array_length(prova.chamadas) IS DISTINCT FROM cardinality(prova.passos) THEN
      RAISE EXCEPTION 'gestao_catalog_pausa_simples_incompleta' USING ERRCODE='check_violation';
    END IF;
    anterior := prova.de - interval '1 millisecond';
    FOR i IN 1..cardinality(prova.passos) LOOP
      chamada := prova.chamadas->(i-1);
      IF chamada-ARRAY['inicio','ms','requestId'] IS DISTINCT FROM jsonb_build_object(
          'metodo',CASE WHEN prova.passos[i]='alterar item' THEN 'PATCH' ELSE 'GET' END,
          'http',200,'etapa',prova.passos[i],'tentativa',1)
        OR jsonb_typeof(chamada->'ms') IS DISTINCT FROM 'number' OR (chamada->>'ms') !~ '^[0-9]+$'
        OR chamada->'ms'>'9007199254740991'::jsonb
        OR jsonb_typeof(chamada->'inicio') IS DISTINCT FROM 'string'
        OR (chamada->>'inicio') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
        OR NOT (chamada ? 'requestId')
        OR (chamada->>'requestId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'gestao_catalog_pausa_simples_sem_prova' USING ERRCODE='check_violation';
      END IF;
      instante := (chamada->>'inicio')::timestamptz;
      IF instante<anterior OR instante>prova.ate
        OR to_char(instante AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')<>chamada->>'inicio' THEN
        RAISE EXCEPTION 'gestao_catalog_pausa_simples_tempo_invalido' USING ERRCODE='check_violation';
      END IF;
      anterior := instante;
    END LOOP;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_conferir_pausa_simples_catalog_test() FROM PUBLIC;
CREATE TRIGGER "GestaoCatalogTest_consulta_pausa_simples" BEFORE INSERT OR UPDATE ON "GestaoCatalogTest"
  FOR EACH ROW WHEN (NEW.operacao='CONFERIR_PAUSA_SIMPLES' AND NEW.estado<>'EM_EXECUCAO')
  EXECUTE FUNCTION erp_conferir_pausa_simples_catalog_test();

COMMIT;
