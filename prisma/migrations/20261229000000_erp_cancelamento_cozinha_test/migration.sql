BEGIN;

-- Preserva os comandos já registrados. Um GET de motivos tem seu próprio recibo.
-- O motivo técnico da execução permanece separado da escolha do operador.
ALTER TABLE "ComandoCozinhaTest"
  ADD COLUMN "motivosCancelamento" jsonb,
  ADD COLUMN "consultaMotivosId" text,
  ADD COLUMN "codigoCancelamento" text;

-- O CHECK original da máquina de estados foi criado sem nome explícito.
DO $$
DECLARE nome text;
BEGIN
  SELECT conname INTO STRICT nome FROM pg_constraint
  WHERE conrelid='"ComandoCozinhaTest"'::regclass AND contype='c'
    AND pg_get_constraintdef(oid) LIKE '%"concluidoEm"%'
    AND pg_get_constraintdef(oid) LIKE '%PENDENTE%';
  EXECUTE format('ALTER TABLE "ComandoCozinhaTest" DROP CONSTRAINT %I', nome);
END $$;

ALTER TABLE "ComandoCozinhaTest" DROP CONSTRAINT "ComandoCozinhaTest_estado",
  ADD CONSTRAINT "ComandoCozinhaTest_estado" CHECK (
    (acao='CONFIRMAR' AND "estadoObservado"='PLACED') OR (acao='PREPARAR' AND "estadoObservado"='CONFIRMED') OR
    (acao='PRONTO' AND "estadoObservado" IN ('CONFIRMED','PREPARATION_STARTED')) OR
    (acao='DESPACHAR' AND "estadoObservado"='READY_TO_PICKUP') OR
    (acao IN ('MOTIVOS','CANCELAR') AND "estadoObservado" IN ('PLACED','CONFIRMED'))),
  ADD CONSTRAINT "CCT_situacao" CHECK (
    (situacao IN ('PENDENTE','ENVIANDO') AND "concluidoEm" IS NULL AND http IS NULL AND motivo IS NULL)
    OR (situacao IN ('BLOQUEADO','RECUSADO','INCERTO','ACEITO','CONSULTADO') AND "concluidoEm" IS NOT NULL AND posse IS NULL)),
  ADD CONSTRAINT "CCT_consulta" CHECK (
    (situacao='CONSULTADO') = ("motivosCancelamento" IS NOT NULL) AND
    (situacao<>'CONSULTADO' OR (acao='MOTIVOS' AND http IS NOT DISTINCT FROM 200 AND "concluidoEm">="enviadoEm")) AND
    (acao<>'MOTIVOS' OR situacao<>'ACEITO')),
  ADD CONSTRAINT "CCT_escolha" CHECK (
    (acao='CANCELAR') = ("consultaMotivosId" IS NOT NULL) AND
    (acao='CANCELAR') = ("codigoCancelamento" IS NOT NULL) AND
    ("codigoCancelamento" IS NULL OR "codigoCancelamento" ~ '^[0-9]{1,12}$'));

-- Uma consulta pode ser renovada. Cada consulta só autoriza uma tentativa.
CREATE UNIQUE INDEX "CCT_consulta_usada_key" ON "ComandoCozinhaTest"("parceiroId","consultaMotivosId");
DROP INDEX "ComandoCozinhaTest_sem_repetir";
CREATE UNIQUE INDEX "ComandoCozinhaTest_sem_repetir" ON "ComandoCozinhaTest"("parceiroId","pedidoId",acao)
  WHERE acao<>'MOTIVOS' AND situacao NOT IN ('BLOQUEADO','RECUSADO');

DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;
CREATE OR REPLACE FUNCTION erp_conferir_comando_cozinha_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.situacao<>'PENDENTE' OR NEW.posse IS NOT NULL OR NOT erp_origem_cozinha_test_ativa(NEW."pedidoId",NEW."usuarioId")
       OR NOT EXISTS (SELECT 1 FROM "PedidoVenda" v WHERE v."parceiroId"=NEW."parceiroId" AND v.id=NEW."pedidoId"
         AND (v."lojaId",v."conexaoId",v."appId",v."merchantId",v.revisao,v."detalheSha256")=
             (NEW."lojaId",NEW."conexaoId",NEW."appId",NEW."merchantId",NEW.revisao,NEW."detalheSha256")
         AND (NEW.acao<>'DESPACHAR' OR v."deliveredBy"='MERCHANT')
         AND v."criadoNoIfoodEm"<=clock_timestamp() AND NEW."limiteEm"<=v."criadoNoIfoodEm"+
           CASE WHEN NEW."estadoObservado"='PLACED' THEN interval '8 minutes' ELSE interval '60 minutes' END)
    THEN RAISE EXCEPTION 'comando_test_origem_invalida' USING ERRCODE='check_violation'; END IF;
    NEW."solicitadoEm":=clock_timestamp();
    IF EXISTS (SELECT 1 FROM "ComandoCozinhaTest" c WHERE c."parceiroId"=NEW."parceiroId"
      AND c."pedidoId"=NEW."pedidoId" AND c.acao='CANCELAR' AND c.situacao IN ('ACEITO','INCERTO'))
    THEN RAISE EXCEPTION 'cancelamento_test_aguarda_evento' USING ERRCODE='check_violation'; END IF;
    IF NEW.acao='CANCELAR' AND NOT EXISTS (
      SELECT 1 FROM (
        SELECT * FROM "ComandoCozinhaTest" c WHERE c."parceiroId"=NEW."parceiroId" AND c."pedidoId"=NEW."pedidoId"
        ORDER BY c."solicitadoEm" DESC,c.id DESC LIMIT 1
      ) q
      WHERE q.id=NEW."consultaMotivosId" AND q.acao='MOTIVOS' AND q.situacao='CONSULTADO'
        AND (q."lojaId",q."conexaoId",q."appId",q."merchantId",q."usuarioId",q.revisao,q."estadoObservado",q."detalheSha256")=
            (NEW."lojaId",NEW."conexaoId",NEW."appId",NEW."merchantId",NEW."usuarioId",NEW.revisao,NEW."estadoObservado",NEW."detalheSha256")
        AND q."concluidoEm"<=NEW."solicitadoEm" AND NEW."limiteEm"<=q."concluidoEm"+interval '120 seconds'
        AND q."motivosCancelamento" @> jsonb_build_array(jsonb_build_object('codigo',NEW."codigoCancelamento"))
    ) THEN RAISE EXCEPTION 'cancelamento_test_escolha_invalida' USING ERRCODE='check_violation'; END IF;
  ELSIF (to_jsonb(NEW)-ARRAY['situacao','posse','enviadoEm','concluidoEm','http','motivo','motivosCancelamento'])
      IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['situacao','posse','enviadoEm','concluidoEm','http','motivo','motivosCancelamento'])
    OR NOT (
      (OLD.situacao='PENDENTE' AND (NEW.situacao='BLOQUEADO'
        OR (NEW.situacao='PENDENTE' AND OLD.posse IS NULL AND NEW.posse IS NOT NULL)
        OR (NEW.situacao='ENVIANDO' AND NEW.posse=OLD.posse AND OLD.posse IS NOT NULL AND NEW."limiteEm">clock_timestamp())))
      OR (OLD.situacao='ENVIANDO' AND NEW.situacao IN ('ACEITO','RECUSADO','INCERTO','CONSULTADO') AND NEW."enviadoEm"=OLD."enviadoEm")
    ) THEN RAISE EXCEPTION 'comando_test_transicao_invalida' USING ERRCODE='check_violation';
  END IF;
  IF NEW.situacao='CONSULTADO' THEN
    NEW."concluidoEm":=clock_timestamp();
    IF jsonb_typeof(NEW."motivosCancelamento") IS DISTINCT FROM 'array'
      OR jsonb_array_length(NEW."motivosCancelamento")>100 OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(NEW."motivosCancelamento") t(dado)
       WHERE jsonb_typeof(dado->'codigo') IS DISTINCT FROM 'string' OR dado->>'codigo' !~ '^[0-9]{1,12}$'
          OR jsonb_typeof(dado->'descricao') IS DISTINCT FROM 'string'
          OR char_length(dado->>'descricao') NOT BETWEEN 1 AND 240
          OR dado->>'descricao' ~ '[[:cntrl:]]|^[[:space:]]|[[:space:]]$'
          OR dado - ARRAY['codigo','descricao'] <> '{}'::jsonb
    ) OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(NEW."motivosCancelamento") t(dado) GROUP BY dado->>'codigo' HAVING count(*)>1
    ) THEN RAISE EXCEPTION 'cancelamento_test_lista_invalida' USING ERRCODE='check_violation'; END IF;
  END IF;
  RETURN NEW;
END $$;

DO $$ BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"ComandoCozinhaTest"'::regclass) THEN
    GRANT UPDATE ("motivosCancelamento") ON "ComandoCozinhaTest" TO erp_tenant;
  END IF;
END $$;
COMMIT;
