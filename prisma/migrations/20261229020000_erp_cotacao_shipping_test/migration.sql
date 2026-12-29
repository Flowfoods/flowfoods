BEGIN;
-- A solicitação autoriza apenas a sondagem do GET de Shipping com o ponto de teste fixo.
-- O vínculo Merchant identifica a loja. O acesso a Shipping só é comprovado pela própria consulta.
CREATE TABLE "CotacaoShippingTest" (
  id text PRIMARY KEY,
  "parceiroId" text NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "lojaId" text NOT NULL, "conexaoId" text NOT NULL, "moduloId" text NOT NULL, "marcaId" text,
  "appId" text NOT NULL, "merchantId" text NOT NULL, "usuarioId" text NOT NULL,
  ponto text NOT NULL CHECK (ponto='bujari-v1'), situacao text NOT NULL DEFAULT 'PENDENTE',
  "solicitadoEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "limiteEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, posse uuid,
  "concluidoEm" timestamptz(3), http integer CHECK (http BETWEEN 100 AND 599),
  motivo text CHECK (motivo ~ '^[a-z0-9-]{1,64}$'), "cotacaoId" uuid, "criadaEm" timestamptz(3),
  "expiraEm" timestamptz(3), "distanciaMetros" integer, "minSegundos" integer,
  "maxSegundos" integer, "liquidoCentavos" integer,
  CHECK ((situacao='PENDENTE' AND "concluidoEm" IS NULL AND http IS NULL AND motivo IS NULL)
    OR (situacao='COTADA' AND "concluidoEm" IS NOT NULL AND posse IS NULL AND http IS NOT DISTINCT FROM 200 AND motivo IS NULL)
    OR (situacao='BLOQUEADA' AND "concluidoEm" IS NOT NULL AND posse IS NULL AND motivo IS NOT NULL)),
  CHECK (num_nonnulls("cotacaoId","criadaEm","expiraEm","distanciaMetros","minSegundos","maxSegundos","liquidoCentavos")
    = CASE WHEN situacao='COTADA' THEN 7 ELSE 0 END),
  CHECK ("distanciaMetros">=0 AND "minSegundos">=0 AND "maxSegundos">="minSegundos" AND "liquidoCentavos">=0),
  CHECK ("criadaEm"<="concluidoEm" AND "expiraEm">"concluidoEm" AND "concluidoEm"<"limiteEm" OR situacao<>'COTADA')
);
CREATE UNIQUE INDEX "CotacaoShippingTest_unica" ON "CotacaoShippingTest"("parceiroId","appId","merchantId",ponto);
CREATE INDEX "CotacaoShippingTest_loja_idx" ON "CotacaoShippingTest"("parceiroId","lojaId","solicitadoEm");
CREATE INDEX "CotacaoShippingTest_fila_idx" ON "CotacaoShippingTest"("parceiroId",situacao,"solicitadoEm");

CREATE FUNCTION erp_origens_cotacao_shipping_test(loja text, operador text, bloquear boolean)
RETURNS TABLE ("lojaId" text,"conexaoId" text,"appId" text,"moduloId" text,"merchantId" text,"marcaId" text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
  RETURN QUERY EXECUTE $sql$
    SELECT l.id,c.id,a.id,m.id,c."idExterno",c."marcaId"
      FROM "ParceiroFlow" p
      JOIN "User" u ON u.id=$2 AND u.role='ADMIN'
      JOIN "LiberacaoDeModulo" h ON h."parceiroId"=p.id AND h.modulo='integracao' AND h.liberado
      JOIN "Loja" l ON l."parceiroId"=p.id AND l.id=$1 AND l.ativa
      JOIN "IntegracaoConexao" c ON c."parceiroId"=p.id AND c."lojaId"=l.id AND c.provedor='IFOOD'
        AND c.ambiente='TEST' AND c.estado='ATIVA'
      JOIN "IntegracaoConexaoModulo" m ON m."parceiroId"=p.id AND m."conexaoId"=c.id
        AND m.modulo='MERCHANT' AND m.estado IN ('AUTORIZADO','ATIVO')
      JOIN "IntegracaoApp" a ON a.id=m."appId" AND a.provedor='IFOOD' AND a.ambiente='TEST'
        AND a.categoria='TEST' AND a."encerradoEm" IS NULL AND 'MERCHANT'=ANY(a.modulos)
      WHERE p.id=NULLIF(current_setting('app.parceiro_id',true),'') AND p.status='ATIVO' AND p."homologacaoDeIntegracao"
        AND (c."marcaId" IS NULL OR EXISTS (SELECT 1 FROM "Marca" b
          WHERE b."parceiroId"=p.id AND b.id=c."marcaId" AND b.ativa$sql$
        || CASE WHEN bloquear THEN ' FOR SHARE OF b' ELSE '' END || ')) LIMIT 2'
        || CASE WHEN bloquear THEN ' FOR SHARE OF p,u,h,l,m,a FOR UPDATE OF c' ELSE '' END USING loja,operador;
END $$;

CREATE FUNCTION erp_cotacao_shipping_test_valida(r "CotacaoShippingTest")
RETURNS boolean LANGUAGE sql VOLATILE SET search_path FROM CURRENT AS $$
  SELECT r."parceiroId" IS NOT DISTINCT FROM NULLIF(current_setting('app.parceiro_id',true),'')
    AND count(*)=1 AND COALESCE(bool_and(
      (o."conexaoId",o."moduloId",o."appId",o."merchantId",o."marcaId") IS NOT DISTINCT FROM
      (r."conexaoId",r."moduloId",r."appId",r."merchantId",r."marcaId")),false)
  FROM erp_origens_cotacao_shipping_test(r."lojaId",r."usuarioId",true) o
$$;

CREATE FUNCTION erp_conferir_cotacao_shipping_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.situacao<>'PENDENTE' OR NEW.posse IS NOT NULL OR NOT erp_cotacao_shipping_test_valida(NEW) THEN
      RAISE EXCEPTION 'cotacao_shipping_origem_invalida' USING ERRCODE='check_violation';
    END IF;
    NEW."solicitadoEm":=clock_timestamp();
    NEW."limiteEm":=NEW."solicitadoEm"+interval '90 seconds';
  ELSE
    IF OLD.situacao<>'PENDENTE' OR
       (to_jsonb(NEW)-ARRAY['situacao','posse','concluidoEm','http','motivo','cotacaoId','criadaEm','expiraEm',
        'distanciaMetros','minSegundos','maxSegundos','liquidoCentavos']) IS DISTINCT FROM
       (to_jsonb(OLD)-ARRAY['situacao','posse','concluidoEm','http','motivo','cotacaoId','criadaEm','expiraEm',
        'distanciaMetros','minSegundos','maxSegundos','liquidoCentavos'])
       OR NOT (CASE NEW.situacao
         WHEN 'PENDENTE' THEN OLD.posse IS NULL AND NEW.posse IS NOT NULL AND OLD."limiteEm">clock_timestamp()
         WHEN 'COTADA' THEN OLD.posse IS NOT NULL AND OLD."limiteEm">clock_timestamp() AND erp_cotacao_shipping_test_valida(NEW)
         WHEN 'BLOQUEADA' THEN OLD.posse IS NOT NULL OR OLD."limiteEm"<=clock_timestamp()
         ELSE false END) THEN
      RAISE EXCEPTION 'cotacao_shipping_transicao_invalida' USING ERRCODE='check_violation';
    END IF;
    IF NEW.situacao<>'PENDENTE' THEN NEW."concluidoEm":=clock_timestamp(); END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "CotacaoShippingTest_confere" BEFORE INSERT OR UPDATE ON "CotacaoShippingTest"
  FOR EACH ROW EXECUTE FUNCTION erp_conferir_cotacao_shipping_test();
CREATE TRIGGER "CotacaoShippingTest_nao_apaga" BEFORE DELETE ON "CotacaoShippingTest"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "CotacaoShippingTest_sem_truncate" BEFORE TRUNCATE ON "CotacaoShippingTest"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();
REVOKE ALL ON TABLE "CotacaoShippingTest" FROM PUBLIC;
REVOKE ALL ON FUNCTION erp_conferir_cotacao_shipping_test(), erp_origens_cotacao_shipping_test(text,text,boolean),
  erp_cotacao_shipping_test_valida("CotacaoShippingTest") FROM PUBLIC;
DO $$ BEGIN
  EXECUTE format('ALTER FUNCTION erp_origens_cotacao_shipping_test(text,text,boolean) SET search_path TO pg_catalog,%I,pg_temp',current_schema());
  EXECUTE format('ALTER FUNCTION erp_cotacao_shipping_test_valida("CotacaoShippingTest") SET search_path TO pg_catalog,%I,pg_temp',current_schema());
  EXECUTE format('ALTER FUNCTION erp_conferir_cotacao_shipping_test() SET search_path TO pg_catalog,%I,pg_temp',current_schema());
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"OperacaoReviewTest"'::regclass) THEN
    ALTER TABLE "CotacaoShippingTest" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "CotacaoShippingTest" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "CotacaoShippingTest_do_parceiro" ON "CotacaoShippingTest" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT,INSERT,UPDATE (situacao,posse,"concluidoEm",http,motivo,"cotacaoId","criadaEm","expiraEm",
      "distanciaMetros","minSegundos","maxSegundos","liquidoCentavos") ON "CotacaoShippingTest" TO erp_tenant;
    GRANT EXECUTE ON FUNCTION erp_origens_cotacao_shipping_test(text,text,boolean),
      erp_cotacao_shipping_test_valida("CotacaoShippingTest") TO erp_tenant;
  END IF;
END $$;
COMMIT;
