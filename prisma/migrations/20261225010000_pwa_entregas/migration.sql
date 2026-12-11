BEGIN;

CREATE TABLE "PwaEntrega" (
  id text PRIMARY KEY,
  "assinaturaId" text NOT NULL REFERENCES "PwaAssinatura"(id) ON DELETE CASCADE,
  evento text NOT NULL,
  tipo text NOT NULL,
  "parceiroId" text,
  "lojaId" text,
  tentativas integer NOT NULL DEFAULT 0,
  "proximaEm" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "criadoEm" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PwaEntrega_contexto" CHECK (
    (tipo IN ('FORMULARIO','ACESSO','INBOX') AND "parceiroId" IS NULL AND "lojaId" IS NULL) OR
    (tipo IN ('VENDA','PEDIDO_COMPRA','COMPRAS','ESTOQUE') AND "parceiroId" IS NOT NULL AND "lojaId" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "PwaEntrega_assinaturaId_evento_key" ON "PwaEntrega"("assinaturaId",evento);
CREATE INDEX "PwaEntrega_proximaEm_id_idx" ON "PwaEntrega"("proximaEm",id);

-- A fila é do serviço. A operação da loja só pode produzir eventos pelos gatilhos abaixo.
-- O envio externo acontece no worker, depois do commit e de uma nova conferência de acesso.
REVOKE ALL ON "PwaEntrega" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'erp_tenant') THEN
    REVOKE ALL ON "PwaEntrega" FROM erp_tenant;
  END IF;
END $$;

CREATE FUNCTION pwa_entregar_evento(categoria text, origem text, parceiro text, loja text)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
  -- Se a pessoa desativar os avisos ao mesmo tempo, a exclusão e a FK se resolvem na ordem dos locks.
  WITH destinatarios AS MATERIALIZED (
    SELECT a.id FROM public."PwaAssinatura" a
    WHERE a."expiraEm" > CURRENT_TIMESTAMP
      AND (a.area = 'BARNEY' OR (a.area = 'ERP' AND a."parceiroId" = parceiro))
    ORDER BY a.id FOR KEY SHARE
  )
  INSERT INTO public."PwaEntrega"(id, "assinaturaId", evento, tipo, "parceiroId", "lojaId")
  SELECT gen_random_uuid()::text, d.id, categoria || ':' || origem, categoria, parceiro, loja
  FROM destinatarios d
  ON CONFLICT ("assinaturaId",evento) DO NOTHING;
$$;
REVOKE ALL ON FUNCTION pwa_entregar_evento(text,text,text,text) FROM PUBLIC;

CREATE FUNCTION pwa_evento_do_registro() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  categoria text := TG_ARGV[0];
BEGIN
  IF categoria IN ('VENDA','PEDIDO_COMPRA','COMPRAS') THEN
    -- Uma operação de compras pode gravar pedido, recebimento e nota no mesmo commit.
    PERFORM public.pwa_entregar_evento(categoria,
      CASE WHEN categoria = 'COMPRAS' THEN NEW."lojaId" ELSE NEW.id END || ':' || txid_current()::text,
      NEW."parceiroId", NEW."lojaId");
  ELSE
    PERFORM public.pwa_entregar_evento(categoria, NEW.id || ':' || txid_current()::text, NULL, NULL);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION pwa_evento_do_registro() FROM PUBLIC;

CREATE TRIGGER pwa_formulario AFTER UPDATE OF "finalizadoEm" ON "PortalCliente"
  FOR EACH ROW WHEN (NEW."finalizadoEm" IS NOT NULL AND (OLD."finalizadoEm" IS NULL
    OR OLD."ultimaAtividadeEm" > OLD."finalizadoEm" OR NEW."finalizadoEm" > OLD."finalizadoEm" + INTERVAL '5 minutes'))
  EXECUTE FUNCTION pwa_evento_do_registro('FORMULARIO');
CREATE TRIGGER pwa_acesso AFTER INSERT ON "PedidoParceiro"
  FOR EACH ROW WHEN (NEW.status = 'NOVO') EXECUTE FUNCTION pwa_evento_do_registro('ACESSO');
CREATE TRIGGER pwa_inbox AFTER INSERT ON "Message"
  FOR EACH ROW WHEN (NEW.direction = 'IN') EXECUTE FUNCTION pwa_evento_do_registro('INBOX');
CREATE TRIGGER pwa_venda AFTER INSERT ON "PedidoVenda"
  FOR EACH ROW WHEN (NEW.ambiente = 'PRODUCAO') EXECUTE FUNCTION pwa_evento_do_registro('VENDA');
CREATE TRIGGER pwa_venda_estado AFTER UPDATE OF estado ON "PedidoVenda"
  FOR EACH ROW WHEN (NEW.ambiente = 'PRODUCAO' AND OLD.estado IS DISTINCT FROM NEW.estado)
  EXECUTE FUNCTION pwa_evento_do_registro('VENDA');
CREATE TRIGGER pwa_pedido_compra AFTER INSERT ON "PedidoCompra"
  FOR EACH ROW EXECUTE FUNCTION pwa_evento_do_registro('PEDIDO_COMPRA');
CREATE TRIGGER pwa_recebimento AFTER INSERT ON "RecebimentoCompra"
  FOR EACH ROW EXECUTE FUNCTION pwa_evento_do_registro('COMPRAS');
CREATE TRIGGER pwa_recebimento_estornado AFTER UPDATE OF "estornadoEm" ON "RecebimentoCompra"
  FOR EACH ROW WHEN (OLD."estornadoEm" IS NULL AND NEW."estornadoEm" IS NOT NULL)
  EXECUTE FUNCTION pwa_evento_do_registro('COMPRAS');
CREATE TRIGGER pwa_nota AFTER INSERT ON "NotaEntrada"
  FOR EACH ROW WHEN (NEW.status = 'LANCADA') EXECUTE FUNCTION pwa_evento_do_registro('COMPRAS');
CREATE TRIGGER pwa_nota_estado AFTER UPDATE OF status ON "NotaEntrada"
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('LANCADA','CANCELADA'))
  EXECUTE FUNCTION pwa_evento_do_registro('COMPRAS');

-- Uma contagem pode gerar dezenas de linhas. Cada loja recebe um aviso de estoque por transação.
CREATE FUNCTION pwa_evento_do_estoque() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  local record;
BEGIN
  FOR local IN SELECT DISTINCT "parceiroId","lojaId" FROM movimentos_novos LOOP
    PERFORM public.pwa_entregar_evento('ESTOQUE', local."lojaId" || ':' || txid_current()::text,
                                      local."parceiroId", local."lojaId");
  END LOOP;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION pwa_evento_do_estoque() FROM PUBLIC;
CREATE TRIGGER pwa_estoque AFTER INSERT ON "MovimentoEstoque"
  REFERENCING NEW TABLE AS movimentos_novos FOR EACH STATEMENT EXECUTE FUNCTION pwa_evento_do_estoque();

COMMIT;
