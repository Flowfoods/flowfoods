BEGIN;
CREATE TABLE "PedidoOutsideTest" (
  id text PRIMARY KEY,
  "parceiroId" text NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "lojaId" text NOT NULL, "conexaoId" text NOT NULL, "moduloId" text NOT NULL, "marcaId" text,
  "appId" text NOT NULL, "merchantId" text NOT NULL, "usuarioId" text NOT NULL,
  ponto text NOT NULL CHECK(ponto='bujari-parque-01'), cenario text NOT NULL, referencia text NOT NULL,
  "janelaId" text, "pedidoId" uuid, "autorizaEm" timestamptz(3), "envioEm" timestamptz(3),
  situacao text NOT NULL DEFAULT 'COTANDO',
  "solicitadoEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "limiteEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, posse uuid,
  "concluidoEm" timestamptz(3), http integer CHECK (http BETWEEN 100 AND 599),
  motivo text CHECK (motivo ~ '^[a-z0-9-]{1,64}$'), "cotacaoId" uuid, "criadaEm" timestamptz(3),
  "expiraEm" timestamptz(3), "distanciaMetros" integer, "minSegundos" integer,
  "maxSegundos" integer, "liquidoCentavos" integer,
  CHECK ((cenario,referencia) IN (('A','8101'),('B','8102'),('C','8103'))),
  CHECK (situacao IN ('COTANDO','COTADO','SOLICITADO','ENVIANDO','RECEBIDO','INCERTO','BLOQUEADO')),
  CHECK (num_nonnulls("cotacaoId","criadaEm","expiraEm","distanciaMetros","minSegundos","maxSegundos","liquidoCentavos")
    = CASE WHEN situacao='COTANDO' OR (situacao='BLOQUEADO' AND "janelaId" IS NULL) THEN 0 ELSE 7 END),
  CHECK ("distanciaMetros">0 AND "minSegundos">=0 AND "maxSegundos">="minSegundos" AND "liquidoCentavos">=0),
  CHECK (("pedidoId" IS NOT NULL)=(situacao='RECEBIDO')),
  CHECK (("autorizaEm" IS NULL)=("janelaId" IS NULL)),
  CHECK (("envioEm" IS NOT NULL)=(situacao IN ('ENVIANDO','RECEBIDO','INCERTO'))),
  CHECK (("concluidoEm" IS NOT NULL)=(situacao IN ('RECEBIDO','INCERTO','BLOQUEADO'))),
  CHECK ((motivo IS NOT NULL) = (situacao IN ('INCERTO','BLOQUEADO'))),
  CHECK (situacao NOT IN ('COTANDO','SOLICITADO') OR http IS NULL),
  CHECK (situacao NOT IN ('COTADO','RECEBIDO','INCERTO','BLOQUEADO') OR posse IS NULL),
  CHECK (situacao<>'COTADO' OR http IS NOT DISTINCT FROM 200),
  CHECK (situacao<>'RECEBIDO' OR http IS NOT DISTINCT FROM 202)
);
CREATE UNIQUE INDEX "PedidoOutsideTest_unica" ON "PedidoOutsideTest"("parceiroId","appId","merchantId",cenario);
CREATE UNIQUE INDEX "PedidoOutsideTest_janela" ON "PedidoOutsideTest"("parceiroId","appId","merchantId","janelaId");
CREATE UNIQUE INDEX "PedidoOutsideTest_pedido" ON "PedidoOutsideTest"("parceiroId","appId","merchantId","pedidoId");
CREATE UNIQUE INDEX "PedidoOutsideTest_cotacao" ON "PedidoOutsideTest"("parceiroId","appId","merchantId","cotacaoId");
CREATE INDEX "PedidoOutsideTest_loja_idx" ON "PedidoOutsideTest"("parceiroId","lojaId","solicitadoEm");
CREATE INDEX "PedidoOutsideTest_fila_idx" ON "PedidoOutsideTest"("parceiroId",situacao,"solicitadoEm");

CREATE FUNCTION erp_janela_outside_disponivel(j "JanelaEventsTest")
RETURNS boolean LANGUAGE sql VOLATILE SET search_path FROM CURRENT AS $$
  SELECT j."parceiroId"=NULLIF(current_setting('app.parceiro_id',true),'')
    AND j.estado='ABERTA' AND j."acompanhamentoPedidoId" IS NULL AND j."importarPedidos"
    AND j."limiteEm">clock_timestamp()+interval '45 seconds' AND j."rodadasConfirmadas" BETWEEN 1 AND 8
    AND j."httpPolling"=204 AND j."proximaEm">clock_timestamp()-interval '15 seconds'
    AND j."disponivel" IS DISTINCT FROM false AND (j."expiraEm" IS NULL OR j."expiraEm">clock_timestamp())
    AND j.novos=0 AND j.reentregues=0
$$;

CREATE FUNCTION erp_pedido_outside_valido(r "PedidoOutsideTest", exigir_janela boolean)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path FROM CURRENT AS $$
DECLARE valida boolean;
BEGIN
  IF r."parceiroId" IS DISTINCT FROM NULLIF(current_setting('app.parceiro_id',true),'') THEN RETURN false; END IF;
  SELECT count(*)=1 AND COALESCE(bool_and(
    (o."conexaoId",o."moduloId",o."appId",o."merchantId",o."marcaId") IS NOT DISTINCT FROM
    (r."conexaoId",r."moduloId",r."appId",r."merchantId",r."marcaId")),false) INTO valida
    FROM erp_origens_cotacao_shipping_test(r."lojaId",r."usuarioId",true) o;
  IF NOT valida OR NOT EXISTS(SELECT 1 FROM "LiberacaoDeModulo" WHERE "parceiroId"=r."parceiroId"
     AND modulo='pedidos-na-cozinha' AND liberado FOR SHARE) THEN RETURN false; END IF;
  IF NOT exigir_janela THEN RETURN true; END IF;
  RETURN r."expiraEm">clock_timestamp()+interval '10 seconds' AND EXISTS (
    SELECT 1 FROM "JanelaEventsTest" j WHERE j.id=r."janelaId" AND j."parceiroId"=r."parceiroId"
      AND j."conexaoId"=r."conexaoId" AND j."appId"=r."appId" AND j."merchantId"=r."merchantId"
      AND j."lojaId"=r."lojaId" AND j."usuarioId"=r."usuarioId" AND j."marcaId" IS NOT DISTINCT FROM r."marcaId"
      AND erp_janela_outside_disponivel(j) FOR SHARE);
END $$;

CREATE FUNCTION erp_conferir_pedido_outside() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE ok boolean:=false;
BEGIN
  IF TG_OP='INSERT' THEN
    ok:=NEW.situacao='COTANDO' AND NEW.posse IS NULL AND NEW."janelaId" IS NULL
      AND erp_pedido_outside_valido(NEW,false);
    NEW."solicitadoEm":=clock_timestamp();
    NEW."limiteEm":=NEW."solicitadoEm"+interval '90 seconds';
  ELSE
    IF (to_jsonb(NEW)-ARRAY['situacao','posse','http','motivo','pedidoId','janelaId','cotacaoId','criadaEm','expiraEm',
          'distanciaMetros','minSegundos','maxSegundos','liquidoCentavos']) IS DISTINCT FROM
       (to_jsonb(OLD)-ARRAY['situacao','posse','http','motivo','pedidoId','janelaId','cotacaoId','criadaEm','expiraEm',
          'distanciaMetros','minSegundos','maxSegundos','liquidoCentavos'])
      OR (NEW.situacao<>'COTADO' AND (NEW."cotacaoId",NEW."criadaEm",NEW."expiraEm",NEW."distanciaMetros",
          NEW."minSegundos",NEW."maxSegundos",NEW."liquidoCentavos") IS DISTINCT FROM
          (OLD."cotacaoId",OLD."criadaEm",OLD."expiraEm",OLD."distanciaMetros",OLD."minSegundos",OLD."maxSegundos",OLD."liquidoCentavos"))
      OR (OLD.situacao<>'COTADO' AND OLD."janelaId" IS DISTINCT FROM NEW."janelaId")
    THEN RAISE EXCEPTION 'outside_identidade' USING ERRCODE='check_violation'; END IF;
    IF NEW.situacao=OLD.situacao AND OLD.situacao IN ('COTANDO','SOLICITADO') THEN
      ok:=OLD.posse IS NULL AND NEW.posse IS NOT NULL AND OLD."limiteEm">clock_timestamp();
    ELSIF OLD.situacao='COTANDO' AND NEW.situacao='COTADO' THEN
      ok:=OLD.posse IS NOT NULL AND OLD."limiteEm">clock_timestamp() AND NEW."criadaEm"<=clock_timestamp()
        AND NEW."expiraEm">clock_timestamp() AND erp_pedido_outside_valido(NEW,false);
    ELSIF OLD.situacao='COTADO' AND NEW.situacao='SOLICITADO' THEN
      ok:=NEW.posse IS NULL AND NEW."janelaId" IS NOT NULL AND erp_pedido_outside_valido(NEW,true);
      NEW."autorizaEm":=clock_timestamp();
      NEW."limiteEm":=LEAST(NEW."autorizaEm"+interval '90 seconds', NEW."expiraEm"-interval '10 seconds');
    ELSIF OLD.situacao='SOLICITADO' AND NEW.situacao='ENVIANDO' THEN
      ok:=OLD.posse IS NOT NULL AND NEW.posse=OLD.posse AND OLD."limiteEm">clock_timestamp()
        AND erp_pedido_outside_valido(NEW,true);
      NEW."envioEm":=clock_timestamp();
    ELSIF OLD.situacao='ENVIANDO' AND NEW.situacao IN ('RECEBIDO','INCERTO') THEN
      ok:=true;
      NEW."concluidoEm":=clock_timestamp();
    ELSIF OLD.situacao IN ('COTANDO','SOLICITADO') AND NEW.situacao='BLOQUEADO' THEN
      ok:=OLD.posse IS NOT NULL OR OLD."limiteEm"<=clock_timestamp();
      NEW."concluidoEm":=clock_timestamp();
    END IF;
  END IF;
  IF ok IS NOT TRUE THEN RAISE EXCEPTION 'outside_transicao' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "PedidoOutsideTest_confere" BEFORE INSERT OR UPDATE ON "PedidoOutsideTest"
  FOR EACH ROW EXECUTE FUNCTION erp_conferir_pedido_outside();
CREATE TRIGGER "PedidoOutsideTest_nao_apaga" BEFORE DELETE ON "PedidoOutsideTest"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "PedidoOutsideTest_sem_truncate" BEFORE TRUNCATE ON "PedidoOutsideTest"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();
REVOKE ALL ON TABLE "PedidoOutsideTest" FROM PUBLIC;
REVOKE ALL ON FUNCTION erp_conferir_pedido_outside(), erp_janela_outside_disponivel("JanelaEventsTest"),
  erp_pedido_outside_valido("PedidoOutsideTest",boolean) FROM PUBLIC;
DO $$ BEGIN
  EXECUTE format('ALTER FUNCTION erp_janela_outside_disponivel("JanelaEventsTest") SET search_path TO pg_catalog,%I,pg_temp',current_schema());
  EXECUTE format('ALTER FUNCTION erp_pedido_outside_valido("PedidoOutsideTest",boolean) SET search_path TO pg_catalog,%I,pg_temp',current_schema());
  EXECUTE format('ALTER FUNCTION erp_conferir_pedido_outside() SET search_path TO pg_catalog,%I,pg_temp',current_schema());
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"CotacaoShippingTest"'::regclass) THEN
    ALTER TABLE "PedidoOutsideTest" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "PedidoOutsideTest" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "PedidoOutsideTest_do_parceiro" ON "PedidoOutsideTest" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT,INSERT,UPDATE (situacao,posse,http,motivo,"janelaId","pedidoId","cotacaoId","criadaEm","expiraEm",
      "distanciaMetros","minSegundos","maxSegundos","liquidoCentavos") ON "PedidoOutsideTest" TO erp_tenant;
    GRANT EXECUTE ON FUNCTION erp_janela_outside_disponivel("JanelaEventsTest"),
      erp_pedido_outside_valido("PedidoOutsideTest",boolean) TO erp_tenant;
  END IF;
END $$;
COMMIT;
