BEGIN;
ALTER TABLE "PedidoVenda" ADD COLUMN "orderTiming" text, ADD COLUMN "deliveredBy" text;
ALTER TABLE "JanelaEventsTest" ADD COLUMN "acompanhamentoPedidoId" text,
  ADD CONSTRAINT "JanelaEventsTest_acompanhamento_fk" FOREIGN KEY ("parceiroId","acompanhamentoPedidoId")
    REFERENCES "PedidoVenda"("parceiroId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT "JanelaEventsTest_acompanhamento_sem_importacao" CHECK ("acompanhamentoPedidoId" IS NULL OR NOT "importarPedidos");
CREATE INDEX "JanelaEventsTest_acompanhamento_idx" ON "JanelaEventsTest"("parceiroId","acompanhamentoPedidoId");
CREATE TRIGGER "JanelaEventsTest_acompanhamento_fixo" BEFORE UPDATE OF "acompanhamentoPedidoId" ON "JanelaEventsTest"
  FOR EACH ROW WHEN (OLD."acompanhamentoPedidoId" IS DISTINCT FROM NEW."acompanhamentoPedidoId")
  EXECUTE FUNCTION erp_integracao_so_inclusao();

CREATE TABLE "ComandoCozinhaTest" (
  id text PRIMARY KEY,
  "parceiroId" text NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "lojaId" text NOT NULL, "conexaoId" text NOT NULL, "appId" text NOT NULL, "merchantId" text NOT NULL,
  "pedidoId" text NOT NULL, "usuarioId" text NOT NULL, acao text NOT NULL, "estadoObservado" text NOT NULL,
  "detalheSha256" text NOT NULL, revisao integer NOT NULL CHECK (revisao>0), situacao text NOT NULL DEFAULT 'PENDENTE',
  "solicitadoEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "limiteEm" timestamptz(3) NOT NULL,
  "enviadoEm" timestamptz(3), posse uuid, "concluidoEm" timestamptz(3), http integer, motivo text,
  CONSTRAINT "ComandoCozinhaTest_pedido_fk" FOREIGN KEY ("parceiroId","pedidoId") REFERENCES "PedidoVenda"("parceiroId",id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "ComandoCozinhaTest_estado" CHECK (
    (acao='CONFIRMAR' AND "estadoObservado"='PLACED') OR (acao='PREPARAR' AND "estadoObservado"='CONFIRMED') OR
    (acao='PRONTO' AND "estadoObservado" IN ('CONFIRMED','PREPARATION_STARTED')) OR
    (acao='DESPACHAR' AND "estadoObservado"='READY_TO_PICKUP')),
  CHECK ("limiteEm">"solicitadoEm" AND "limiteEm"<="solicitadoEm"+interval '90 seconds'),
  CHECK ("enviadoEm" IS NULL OR ("enviadoEm">="solicitadoEm" AND "enviadoEm"<"limiteEm")),
  CHECK (motivo IS NULL OR motivo ~ '^[a-z0-9-]{1,64}$'),
  CHECK (situacao<>'ACEITO' OR http IS NOT DISTINCT FROM 202),
  CHECK ((situacao IN ('PENDENTE','ENVIANDO') AND "concluidoEm" IS NULL AND http IS NULL AND motivo IS NULL)
    OR (situacao IN ('BLOQUEADO','RECUSADO','INCERTO','ACEITO') AND "concluidoEm" IS NOT NULL AND posse IS NULL)),
  CHECK ((situacao IN ('PENDENTE','BLOQUEADO')) = ("enviadoEm" IS NULL)),
  CHECK (situacao<>'ENVIANDO' OR posse IS NOT NULL)
);
CREATE INDEX "ComandoCozinhaTest_fila_idx" ON "ComandoCozinhaTest"("parceiroId",situacao,"solicitadoEm");
CREATE INDEX "ComandoCozinhaTest_pedido_idx" ON "ComandoCozinhaTest"("parceiroId","pedidoId","solicitadoEm");
CREATE UNIQUE INDEX "ComandoCozinhaTest_sem_repetir" ON "ComandoCozinhaTest"("parceiroId","pedidoId",acao)
  WHERE situacao NOT IN ('BLOQUEADO','RECUSADO');
CREATE UNIQUE INDEX "ComandoCozinhaTest_um_por_vez" ON "ComandoCozinhaTest"("parceiroId","pedidoId")
  WHERE situacao IN ('PENDENTE','ENVIANDO');

CREATE FUNCTION erp_operador_cozinha_test_ativo(operador text) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path FROM CURRENT AS $$
  SELECT EXISTS (SELECT 1 FROM "User" u WHERE u.id=operador AND u.role='ADMIN'
    AND NULLIF(current_setting('app.parceiro_id',true),'') IS NOT NULL FOR SHARE OF u)
$$;

-- Vincula o pedido à importação iniciada por uma janela explícita. Os locks valem só durante a transação local.
CREATE FUNCTION erp_origem_cozinha_test_ativa(venda text, operador text) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path FROM CURRENT AS $$
  SELECT erp_operador_cozinha_test_ativo(operador) AND EXISTS (
    SELECT 1 FROM "PedidoVenda" v
    JOIN "IntegracaoEventoIfoodAck" r ON r."parceiroId"=v."parceiroId" AND r."eventoInternoId"=v."eventoInternoId"
      AND r."appId"=v."appId" AND r."ackAceitoEm" IS NOT NULL
    JOIN "ImportacaoRecebimentoJanelaTest" i ON i."parceiroId"=r."parceiroId" AND i."recebimentoId"=r.id
      AND i.estado IN ('IMPORTADO','JA_IMPORTADO')
    JOIN "JanelaEventsTest" j ON j.id=i."janelaId" AND j."parceiroId"=i."parceiroId" AND j."importarPedidos"
      AND j.estado='COM_EVENTOS' AND j."acompanhamentoPedidoId" IS NULL
      AND (j."lojaId",j."conexaoId",j."appId",j."merchantId")=(v."lojaId",v."conexaoId",v."appId",v."merchantId")
    JOIN "ParceiroFlow" p ON p.id=j."parceiroId" AND p.status='ATIVO' AND p."homologacaoDeIntegracao"
    JOIN "LiberacaoDeModulo" l ON l."parceiroId"=p.id AND l.modulo='pedidos-na-cozinha' AND l.liberado
    JOIN "Loja" loja ON loja."parceiroId"=p.id AND loja.id=j."lojaId" AND loja.ativa
    JOIN "IntegracaoConexao" c ON c."parceiroId"=p.id AND c.id=j."conexaoId" AND c."lojaId"=loja.id
      AND c.provedor='IFOOD' AND c.ambiente='TEST' AND c.estado='ATIVA' AND c."idExterno"=j."merchantId"
      AND c."marcaId" IS NOT DISTINCT FROM j."marcaId"
    JOIN "IntegracaoConexaoModulo" m ON m."parceiroId"=p.id AND m."conexaoId"=c.id AND m."appId"=j."appId"
      AND m.modulo='MERCHANT' AND m.estado IN ('AUTORIZADO','ATIVO')
    JOIN "IntegracaoApp" a ON a.id=m."appId" AND a.provedor='IFOOD' AND a.ambiente='TEST' AND a.categoria='TEST'
      AND 'MERCHANT'=ANY(a.modulos)
    WHERE v."parceiroId"=NULLIF(current_setting('app.parceiro_id',true),'') AND v.id=venda AND v.ambiente='TEST'
      AND v.modalidade='DELIVERY' AND v."orderTiming"='IMMEDIATE' AND v."deliveredBy" IN ('MERCHANT','IFOOD')
      AND (j."marcaId" IS NULL OR EXISTS (SELECT 1 FROM "Marca" b WHERE b."parceiroId"=p.id AND b.id=j."marcaId" AND b.ativa FOR SHARE OF b))
    FOR SHARE OF v,r,i,j,p,l,loja,c,m,a
  )
$$;

CREATE FUNCTION erp_conferir_comando_cozinha_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.situacao<>'PENDENTE' OR NEW.posse IS NOT NULL OR NOT erp_origem_cozinha_test_ativa(NEW."pedidoId",NEW."usuarioId")
       OR NOT EXISTS (SELECT 1 FROM "PedidoVenda" v WHERE v."parceiroId"=NEW."parceiroId" AND v.id=NEW."pedidoId"
         AND (v."lojaId",v."conexaoId",v."appId",v."merchantId",v.revisao,v."detalheSha256")=
             (NEW."lojaId",NEW."conexaoId",NEW."appId",NEW."merchantId",NEW.revisao,NEW."detalheSha256")
         AND (NEW.acao<>'DESPACHAR' OR v."deliveredBy"='MERCHANT')
         AND v."criadoNoIfoodEm"<=clock_timestamp() AND NEW."limiteEm"<=v."criadoNoIfoodEm"+
           CASE WHEN NEW.acao='CONFIRMAR' THEN interval '8 minutes' ELSE interval '60 minutes' END)
    THEN RAISE EXCEPTION 'comando_test_origem_invalida' USING ERRCODE='check_violation'; END IF;
    NEW."solicitadoEm":=clock_timestamp();
  ELSIF (to_jsonb(NEW)-ARRAY['situacao','posse','enviadoEm','concluidoEm','http','motivo'])
      IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['situacao','posse','enviadoEm','concluidoEm','http','motivo'])
    OR NOT (
      (OLD.situacao='PENDENTE' AND (NEW.situacao='BLOQUEADO'
        OR (NEW.situacao='PENDENTE' AND OLD.posse IS NULL AND NEW.posse IS NOT NULL)
        OR (NEW.situacao='ENVIANDO' AND NEW.posse=OLD.posse AND OLD.posse IS NOT NULL AND NEW."limiteEm">clock_timestamp())))
      OR (OLD.situacao='ENVIANDO' AND NEW.situacao IN ('ACEITO','RECUSADO','INCERTO') AND NEW."enviadoEm"=OLD."enviadoEm")
    ) THEN RAISE EXCEPTION 'comando_test_transicao_invalida' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "ComandoCozinhaTest_confere" BEFORE INSERT OR UPDATE ON "ComandoCozinhaTest"
  FOR EACH ROW EXECUTE FUNCTION erp_conferir_comando_cozinha_test();
CREATE TRIGGER "ComandoCozinhaTest_sem_delete" BEFORE DELETE ON "ComandoCozinhaTest"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "ComandoCozinhaTest_sem_truncate" BEFORE TRUNCATE ON "ComandoCozinhaTest"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();
REVOKE ALL ON TABLE "ComandoCozinhaTest" FROM PUBLIC;
REVOKE ALL ON FUNCTION erp_conferir_comando_cozinha_test(), erp_operador_cozinha_test_ativo(text),
  erp_origem_cozinha_test_ativa(text,text) FROM PUBLIC;
DO $$ BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"JanelaEventsTest"'::regclass) THEN
    ALTER TABLE "ComandoCozinhaTest" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "ComandoCozinhaTest" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "ComandoCozinhaTest_do_parceiro" ON "ComandoCozinhaTest" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT, INSERT, UPDATE (situacao,posse,"enviadoEm","concluidoEm",http,motivo) ON "ComandoCozinhaTest" TO erp_tenant;
    GRANT UPDATE ("orderTiming","deliveredBy") ON "PedidoVenda" TO erp_tenant;
    GRANT EXECUTE ON FUNCTION erp_operador_cozinha_test_ativo(text), erp_origem_cozinha_test_ativa(text,text) TO erp_tenant;
  END IF;
END $$;
COMMIT;
