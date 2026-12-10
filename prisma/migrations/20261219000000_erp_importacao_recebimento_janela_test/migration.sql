BEGIN;
ALTER TABLE "JanelaEventsTest" ADD COLUMN "importarPedidos" boolean NOT NULL DEFAULT false;
CREATE TRIGGER "JanelaEventsTest_importacao_imutavel" BEFORE UPDATE OF "importarPedidos" ON "JanelaEventsTest"
  FOR EACH ROW WHEN (OLD."importarPedidos" IS DISTINCT FROM NEW."importarPedidos") EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE UNIQUE INDEX "JanelaEventsTest_parceiro_id_key" ON "JanelaEventsTest" ("parceiroId", id);
CREATE UNIQUE INDEX "IfoodEventoAck_parceiro_id_key" ON "IntegracaoEventoIfoodAck" ("parceiroId", id);
CREATE TYPE "EstadoImportacaoRecebimentoTest" AS ENUM ('PENDENTE','EM_EXECUCAO','IMPORTADO','JA_IMPORTADO','INDISPONIVEL','FORA_DA_JANELA','FALHA');
CREATE TABLE "ImportacaoRecebimentoJanelaTest" (
  id text PRIMARY KEY, "parceiroId" text NOT NULL REFERENCES "ParceiroFlow"(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  "janelaId" text NOT NULL, "recebimentoId" text NOT NULL, "posseDaRodada" uuid NOT NULL,
  estado "EstadoImportacaoRecebimentoTest" NOT NULL DEFAULT 'PENDENTE', tentativas integer NOT NULL DEFAULT 0 CHECK (tentativas BETWEEN 0 AND 3),
  "criadoEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "proximaEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "concluidoEm" timestamptz(3), posse uuid, "expiraEm" timestamptz(3), "httpOrders" integer CHECK ("httpOrders" BETWEEN 100 AND 599),
  revisao integer CHECK (revisao>0),
  FOREIGN KEY ("parceiroId","janelaId") REFERENCES "JanelaEventsTest"("parceiroId",id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY ("parceiroId","recebimentoId") REFERENCES "IntegracaoEventoIfoodAck"("parceiroId",id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CHECK ((estado='EM_EXECUCAO')=(posse IS NOT NULL) AND (posse IS NULL)=("expiraEm" IS NULL)),
  CHECK ((estado IN ('IMPORTADO','JA_IMPORTADO'))=(revisao IS NOT NULL)),
  CHECK ((estado IN ('PENDENTE','EM_EXECUCAO'))=("concluidoEm" IS NULL))
);
CREATE UNIQUE INDEX "ImportacaoRecebimentoTest_janela_key" ON "ImportacaoRecebimentoJanelaTest" ("parceiroId","janelaId","recebimentoId");
CREATE INDEX "ImportacaoRecebimentoTest_fila_idx" ON "ImportacaoRecebimentoJanelaTest" ("parceiroId","proximaEm")
  WHERE estado IN ('PENDENTE','EM_EXECUCAO');

CREATE FUNCTION erp_conferir_importacao_recebimento_test() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.estado<>'PENDENTE' OR NEW.tentativas<>0 OR NEW."httpOrders" IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM "JanelaEventsTest" j JOIN "IntegracaoEventoIfoodAck" a ON a.id=NEW."recebimentoId"
        AND a."parceiroId"=j."parceiroId" AND a."appId"=j."appId"
        -- A intenção de ACK desta entrega já foi escrita pela mesma transação do lote.
        AND a.xmin=pg_current_xact_id()::xid
      JOIN "IntegracaoEventoIfood" e ON e.id=a."eventoInternoId" AND e."parceiroId"=a."parceiroId"
      WHERE j.id=NEW."janelaId" AND j."parceiroId"=NEW."parceiroId" AND j."importarPedidos"
        AND j.estado='ABERTA' AND j.posse=NEW."posseDaRodada" AND j."expiraEm">clock_timestamp()
        AND e.ambiente='TEST' AND e."lojaId"=j."lojaId" AND e."merchantId"=j."merchantId"
        AND (e.categoria='FOOD' OR e.categoria IS NULL)
        AND e."codigoCompleto" IN ('PLACED','CONFIRMED','PREPARATION_STARTED','READY_TO_PICKUP','DISPATCHED','CONCLUDED','CANCELLED')
    ) THEN RAISE EXCEPTION 'importacao_test_recebimento_invalido' USING ERRCODE='check_violation'; END IF;
  ELSE
    IF (NEW.id,NEW."parceiroId",NEW."janelaId",NEW."recebimentoId",NEW."posseDaRodada",NEW."criadoEm") IS DISTINCT FROM
       (OLD.id,OLD."parceiroId",OLD."janelaId",OLD."recebimentoId",OLD."posseDaRodada",OLD."criadoEm")
       OR OLD.estado NOT IN ('PENDENTE','EM_EXECUCAO')
       OR NEW.tentativas<>OLD.tentativas+(CASE WHEN NEW.estado='EM_EXECUCAO' THEN 1 ELSE 0 END) THEN
      RAISE EXCEPTION 'importacao_test_transicao_invalida' USING ERRCODE='check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_conferir_importacao_recebimento_test() FROM PUBLIC;
CREATE TRIGGER "ImportacaoRecebimentoTest_confere" BEFORE INSERT OR UPDATE ON "ImportacaoRecebimentoJanelaTest"
  FOR EACH ROW EXECUTE FUNCTION erp_conferir_importacao_recebimento_test();
CREATE TRIGGER "ImportacaoRecebimentoTest_sem_delete" BEFORE DELETE ON "ImportacaoRecebimentoJanelaTest"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "ImportacaoRecebimentoTest_sem_truncate" BEFORE TRUNCATE ON "ImportacaoRecebimentoJanelaTest"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();
REVOKE ALL ON TABLE "ImportacaoRecebimentoJanelaTest" FROM PUBLIC;
-- O tenant pode comprovar somente sua própria reserva, sem acesso direto a apps nem parceiros globais.
-- Os locks duram até o commit, inclusive quando a checagem acompanha a gravação de PedidoVenda.
CREATE FUNCTION erp_importacao_janela_test_autorizada(tarefa text, titular uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path FROM CURRENT AS $$
  SELECT EXISTS (
    SELECT 1 FROM "ImportacaoRecebimentoJanelaTest" i
    JOIN "JanelaEventsTest" j ON j.id=i."janelaId" AND j."parceiroId"=i."parceiroId" AND j."importarPedidos"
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
    WHERE i."parceiroId"=NULLIF(current_setting('app.parceiro_id',true),'') AND i.id=tarefa AND i.posse=titular
      AND i.estado='EM_EXECUCAO' AND i."expiraEm">clock_timestamp()
      AND (j."marcaId" IS NULL OR EXISTS (SELECT 1 FROM "Marca" b WHERE b."parceiroId"=p.id AND b.id=j."marcaId" AND b.ativa FOR SHARE OF b))
    FOR SHARE OF i,p,l,loja,c,m,a
  )
$$;
REVOKE ALL ON FUNCTION erp_importacao_janela_test_autorizada(text,uuid) FROM PUBLIC;
DO $$ BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"JanelaEventsTest"'::regclass) THEN
    ALTER TABLE "ImportacaoRecebimentoJanelaTest" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "ImportacaoRecebimentoJanelaTest" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "ImportacaoRecebimentoTest_do_parceiro" ON "ImportacaoRecebimentoJanelaTest" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT, INSERT, UPDATE (estado,tentativas,"proximaEm","concluidoEm",posse,"expiraEm","httpOrders",revisao)
      ON "ImportacaoRecebimentoJanelaTest" TO erp_tenant;
    GRANT EXECUTE ON FUNCTION erp_importacao_janela_test_autorizada(text,uuid) TO erp_tenant;
  END IF;
END $$;
COMMIT;
