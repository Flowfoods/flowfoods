BEGIN;
-- Uma única loja pode estar ligada a mais de um aplicativo. A chave de exclusão é
-- o merchant, inclusive enquanto a recuperação depender de nova ação do operador.
CREATE TABLE "CicloMerchantTest" (
  id text PRIMARY KEY,
  "parceiroId" text NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "lojaId" text NOT NULL, "conexaoId" text NOT NULL, "moduloId" text NOT NULL, "marcaId" text,
  "appId" text NOT NULL, "merchantId" text NOT NULL, "usuarioId" text NOT NULL,
  acao text NOT NULL, dia text, conflito boolean NOT NULL, situacao text NOT NULL DEFAULT 'PENDENTE',
  "solicitadoEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "limiteEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  posse uuid, "concluidoEm" timestamptz(3), motivo text CHECK (motivo ~ '^[a-z0-9-]{1,64}$'),
  passos jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(passos)='array' AND jsonb_array_length(passos)<=40),
  backup jsonb, revisao integer NOT NULL DEFAULT 0,
  historico jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(historico)='array'),
  CHECK ((acao='PAUSA' AND dia IS NULL) OR (acao='GRADE' AND dia IS NOT NULL
    AND dia IN ('MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'))),
  CHECK (backup IS NULL OR (jsonb_typeof(backup)='object' AND backup->>'tipo' IS NOT DISTINCT FROM acao AND
    CASE WHEN acao='PAUSA' THEN jsonb_typeof(backup->'proposta') IS NOT DISTINCT FROM 'object'
      ELSE backup->>'dia' IS NOT DISTINCT FROM dia AND backup->'original'->>'storeId' IS NOT DISTINCT FROM "merchantId"
        AND jsonb_typeof(backup->'original'->'shifts') IS NOT DISTINCT FROM 'array' END)),
  CHECK ((situacao='PENDENTE' AND "concluidoEm" IS NULL AND motivo IS NULL AND passos='[]')
    OR (situacao IN ('CONFERIDO','FALHOU','RECUPERAR') AND "concluidoEm" IS NOT NULL AND posse IS NULL
      AND (motivo IS NULL)=(situacao='CONFERIDO') AND (backup IS NOT NULL)=(situacao='RECUPERAR')))
);
CREATE UNIQUE INDEX "CicloMerchantTest_exclusivo" ON "CicloMerchantTest"(lower("merchantId"))
  WHERE situacao IN ('PENDENTE','RECUPERAR');
CREATE INDEX "CicloMerchantTest_loja_idx" ON "CicloMerchantTest"("parceiroId","lojaId","solicitadoEm");
CREATE INDEX "CicloMerchantTest_fila_idx" ON "CicloMerchantTest"("parceiroId",situacao,"solicitadoEm");

CREATE FUNCTION erp_ciclo_merchant_test_valido(r "CicloMerchantTest")
RETURNS boolean LANGUAGE sql VOLATILE SET search_path FROM CURRENT AS $$
  SELECT r."parceiroId" IS NOT DISTINCT FROM NULLIF(current_setting('app.parceiro_id',true),'')
    AND count(*)=1 AND COALESCE(bool_and(
      (o."conexaoId",o."moduloId",o."appId",o."merchantId",o."marcaId") IS NOT DISTINCT FROM
      (r."conexaoId",r."moduloId",r."appId",r."merchantId",r."marcaId")),false)
  FROM erp_origens_cotacao_shipping_test(r."lojaId",r."usuarioId",true) o
$$;

CREATE FUNCTION erp_conferir_ciclo_merchant_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  ok boolean := false;
  ultimo jsonb;
  mutaveis text[] := ARRAY['situacao','posse','concluidoEm','motivo','passos','backup'];
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.situacao<>'PENDENTE' OR NEW.posse IS NOT NULL OR NEW.backup IS NOT NULL OR NEW.revisao<>0
       OR NEW.historico<>'[]' OR NOT erp_ciclo_merchant_test_valido(NEW) THEN
      RAISE EXCEPTION 'ciclo_merchant_origem_invalida' USING ERRCODE='check_violation';
    END IF;
    NEW."solicitadoEm":=clock_timestamp();
    NEW."limiteEm":=NEW."solicitadoEm"+interval '180 seconds';
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW)-mutaveis) IS DISTINCT FROM (to_jsonb(OLD)-mutaveis) THEN
    RAISE EXCEPTION 'ciclo_merchant_imutavel' USING ERRCODE='check_violation';
  END IF;
  IF OLD.situacao='RECUPERAR' AND NEW.situacao='PENDENTE' THEN
    -- A recuperação não ganha outro alvo nem outro plano. Somente a nova
    -- solicitação manual pode abrir prazo, com histórico da tentativa anterior.
    ok:=NEW.posse IS NULL AND NEW.backup=OLD.backup AND erp_ciclo_merchant_test_valido(NEW);
    NEW.historico:=OLD.historico || jsonb_build_array(jsonb_build_object(
      'solicitadoEm',OLD."solicitadoEm",'concluidoEm',OLD."concluidoEm",'motivo',OLD.motivo,'passos',OLD.passos));
    NEW."solicitadoEm":=clock_timestamp();
    NEW."limiteEm":=NEW."solicitadoEm"+interval '180 seconds';
  ELSIF OLD.situacao='PENDENTE' THEN
    IF NEW.situacao='PENDENTE' THEN
      IF OLD.posse IS NULL THEN
        ok:=NEW.posse IS NOT NULL AND OLD."limiteEm">clock_timestamp() AND NEW.backup IS NOT DISTINCT FROM OLD.backup;
      ELSIF OLD.backup IS NULL THEN
        ok:=NEW.posse=OLD.posse AND NEW.backup IS NOT NULL AND NOT (NEW.backup ? 'idPausa')
          AND erp_ciclo_merchant_test_valido(NEW) AND OLD."limiteEm">clock_timestamp();
      ELSE
        -- Preservar o identificador de uma pausa recém-criada, mesmo que o
        -- vínculo tenha sido revogado após o POST. Nunca reescrever o backup.
        ok:=NEW.posse=OLD.posse AND OLD.acao='PAUSA' AND NOT (OLD.backup ? 'idPausa')
          AND NEW.backup-'idPausa'=OLD.backup AND jsonb_typeof(NEW.backup->'idPausa')='string'
          AND NEW.backup->>'idPausa' ~ '^[a-zA-Z0-9_-]{1,128}$';
      END IF;
    ELSIF NEW.situacao='RECUPERAR' THEN
      ok:=OLD.backup IS NOT NULL AND NEW.backup=OLD.backup AND
        (OLD.posse IS NOT NULL OR OLD."limiteEm"<=clock_timestamp());
    ELSIF NEW.situacao='FALHOU' AND OLD.backup IS NULL THEN
      ok:=OLD.posse IS NOT NULL OR OLD."limiteEm"<=clock_timestamp();
    ELSIF NEW.situacao IN ('CONFERIDO','FALHOU') AND OLD.backup IS NOT NULL THEN
      -- Nem o aceite da escrita nem um status posterior substituem a releitura.
      SELECT passo INTO ultimo FROM jsonb_array_elements(NEW.passos) WITH ORDINALITY AS p(passo,n)
        WHERE passo->>'rota'=CASE WHEN OLD.acao='PAUSA' THEN 'PAUSAS' ELSE 'HORARIOS' END
        ORDER BY n DESC LIMIT 1;
      ok:=OLD.posse IS NOT NULL AND ultimo->>'metodo'='GET' AND ultimo->>'http'='200'
        AND erp_ciclo_merchant_test_valido(NEW) AND OLD."limiteEm">clock_timestamp();
    END IF;
    IF NEW.situacao<>'PENDENTE' THEN NEW."concluidoEm":=clock_timestamp(); END IF;
  END IF;
  IF ok IS NOT TRUE THEN RAISE EXCEPTION 'ciclo_merchant_transicao_invalida' USING ERRCODE='check_violation'; END IF;
  NEW.revisao:=OLD.revisao+1;
  RETURN NEW;
END $$;
CREATE TRIGGER "CicloMerchantTest_confere" BEFORE INSERT OR UPDATE ON "CicloMerchantTest"
  FOR EACH ROW EXECUTE FUNCTION erp_conferir_ciclo_merchant_test();
CREATE TRIGGER "CicloMerchantTest_nao_apaga" BEFORE DELETE ON "CicloMerchantTest"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "CicloMerchantTest_sem_truncate" BEFORE TRUNCATE ON "CicloMerchantTest"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();

REVOKE ALL ON TABLE "CicloMerchantTest" FROM PUBLIC;
REVOKE ALL ON FUNCTION erp_conferir_ciclo_merchant_test(), erp_ciclo_merchant_test_valido("CicloMerchantTest") FROM PUBLIC;
DO $$ BEGIN
  EXECUTE format('ALTER FUNCTION erp_ciclo_merchant_test_valido("CicloMerchantTest") SET search_path TO pg_catalog,%I,pg_temp',current_schema());
  EXECUTE format('ALTER FUNCTION erp_conferir_ciclo_merchant_test() SET search_path TO pg_catalog,%I,pg_temp',current_schema());
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"ConsultaMerchantTest"'::regclass) THEN
    ALTER TABLE "CicloMerchantTest" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "CicloMerchantTest" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "CicloMerchantTest_do_parceiro" ON "CicloMerchantTest" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT,INSERT,UPDATE (situacao,posse,"concluidoEm",motivo,passos,backup) ON "CicloMerchantTest" TO erp_tenant;
    GRANT EXECUTE ON FUNCTION erp_ciclo_merchant_test_valido("CicloMerchantTest") TO erp_tenant;
  END IF;
END $$;
COMMIT;
