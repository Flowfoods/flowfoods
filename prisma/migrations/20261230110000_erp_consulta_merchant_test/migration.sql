BEGIN;
-- Somente leitura Merchant TEST. Nunca reatribuir a posse de uma consulta interrompida.
CREATE TABLE "ConsultaMerchantTest" (
  id text PRIMARY KEY,
  "parceiroId" text NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "lojaId" text NOT NULL, "conexaoId" text NOT NULL, "moduloId" text NOT NULL, "marcaId" text,
  "appId" text NOT NULL, "merchantId" text NOT NULL, "usuarioId" text NOT NULL,
  situacao text NOT NULL DEFAULT 'PENDENTE',
  "solicitadoEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "limiteEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  posse uuid, "concluidoEm" timestamptz(3),
  motivo text CHECK (motivo ~ '^[a-z0-9-]{1,64}$'),
  resultado jsonb CHECK (jsonb_typeof(resultado) = 'object'),
  CHECK (
    (situacao='PENDENTE' AND "concluidoEm" IS NULL AND motivo IS NULL AND resultado IS NULL)
    OR (situacao='BLOQUEADA' AND "concluidoEm" IS NOT NULL AND posse IS NULL AND motivo IS NOT NULL AND resultado IS NULL)
    OR (situacao IN ('CONFERIDA','INCONCLUSIVA') AND "concluidoEm" IS NOT NULL AND "concluidoEm"<"limiteEm"
      AND posse IS NULL AND resultado IS NOT NULL AND (motivo IS NULL) = (situacao='CONFERIDA'))
  )
);
CREATE UNIQUE INDEX "ConsultaMerchantTest_pendente" ON "ConsultaMerchantTest"("parceiroId","appId","merchantId")
  WHERE situacao='PENDENTE';
CREATE INDEX "ConsultaMerchantTest_loja_idx" ON "ConsultaMerchantTest"("parceiroId","lojaId","solicitadoEm");
CREATE INDEX "ConsultaMerchantTest_fila_idx" ON "ConsultaMerchantTest"("parceiroId",situacao,"solicitadoEm");

-- A cotação já identifica a origem pelo módulo MERCHANT, incluindo administrador,
-- parceiro de homologação, loja e aplicativo TEST. Reutilizar a verificação com trava.
CREATE FUNCTION erp_consulta_merchant_test_valida(r "ConsultaMerchantTest")
RETURNS boolean LANGUAGE sql VOLATILE SET search_path FROM CURRENT AS $$
  SELECT r."parceiroId" IS NOT DISTINCT FROM NULLIF(current_setting('app.parceiro_id',true),'')
    AND count(*)=1 AND COALESCE(bool_and(
      (o."conexaoId",o."moduloId",o."appId",o."merchantId",o."marcaId") IS NOT DISTINCT FROM
      (r."conexaoId",r."moduloId",r."appId",r."merchantId",r."marcaId")),false)
  FROM erp_origens_cotacao_shipping_test(r."lojaId",r."usuarioId",true) o
$$;

CREATE FUNCTION erp_conferir_consulta_merchant_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.situacao<>'PENDENTE' OR NEW.posse IS NOT NULL OR NOT erp_consulta_merchant_test_valida(NEW) THEN
      RAISE EXCEPTION 'consulta_merchant_origem_invalida' USING ERRCODE='check_violation';
    END IF;
    NEW."solicitadoEm":=clock_timestamp();
    NEW."limiteEm":=NEW."solicitadoEm"+interval '180 seconds';
  ELSE
    IF OLD.situacao<>'PENDENTE' OR
       (to_jsonb(NEW)-ARRAY['situacao','posse','concluidoEm','motivo','resultado']) IS DISTINCT FROM
       (to_jsonb(OLD)-ARRAY['situacao','posse','concluidoEm','motivo','resultado'])
       OR NOT (CASE
         WHEN NEW.situacao='PENDENTE' THEN OLD.posse IS NULL AND NEW.posse IS NOT NULL AND OLD."limiteEm">clock_timestamp()
         WHEN NEW.situacao IN ('CONFERIDA','INCONCLUSIVA') THEN OLD.posse IS NOT NULL
           AND OLD."limiteEm">clock_timestamp() AND erp_consulta_merchant_test_valida(NEW)
         WHEN NEW.situacao='BLOQUEADA' THEN OLD.posse IS NOT NULL OR OLD."limiteEm"<=clock_timestamp()
         ELSE false END) THEN
      RAISE EXCEPTION 'consulta_merchant_transicao_invalida' USING ERRCODE='check_violation';
    END IF;
    IF NEW.situacao<>'PENDENTE' THEN NEW."concluidoEm":=clock_timestamp(); END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "ConsultaMerchantTest_confere" BEFORE INSERT OR UPDATE ON "ConsultaMerchantTest"
  FOR EACH ROW EXECUTE FUNCTION erp_conferir_consulta_merchant_test();
CREATE TRIGGER "ConsultaMerchantTest_nao_apaga" BEFORE DELETE ON "ConsultaMerchantTest"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "ConsultaMerchantTest_sem_truncate" BEFORE TRUNCATE ON "ConsultaMerchantTest"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();

REVOKE ALL ON TABLE "ConsultaMerchantTest" FROM PUBLIC;
REVOKE ALL ON FUNCTION erp_conferir_consulta_merchant_test(), erp_consulta_merchant_test_valida("ConsultaMerchantTest") FROM PUBLIC;
DO $$ BEGIN
  EXECUTE format('ALTER FUNCTION erp_consulta_merchant_test_valida("ConsultaMerchantTest") SET search_path TO pg_catalog,%I,pg_temp',current_schema());
  EXECUTE format('ALTER FUNCTION erp_conferir_consulta_merchant_test() SET search_path TO pg_catalog,%I,pg_temp',current_schema());
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"CotacaoShippingTest"'::regclass) THEN
    ALTER TABLE "ConsultaMerchantTest" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "ConsultaMerchantTest" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "ConsultaMerchantTest_do_parceiro" ON "ConsultaMerchantTest" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT,INSERT,UPDATE (situacao,posse,"concluidoEm",motivo,resultado) ON "ConsultaMerchantTest" TO erp_tenant;
    GRANT EXECUTE ON FUNCTION erp_consulta_merchant_test_valida("ConsultaMerchantTest") TO erp_tenant;
  END IF;
END $$;
COMMIT;
