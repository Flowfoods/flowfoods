BEGIN;
DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;

CREATE INDEX "IfoodEvento_pedido_idx" ON "IntegracaoEventoIfood"("parceiroId","lojaId","ambiente","merchantId","pedidoId");

CREATE TABLE "PedidoVenda" (
  "id" TEXT PRIMARY KEY, "parceiroId" TEXT NOT NULL, "lojaId" TEXT NOT NULL, "conexaoId" TEXT NOT NULL,
  "ambiente" "AmbienteDeIntegracao" NOT NULL, "merchantId" TEXT NOT NULL, "pedidoExternoId" TEXT NOT NULL,
  "eventoInternoId" TEXT NOT NULL, "appId" TEXT NOT NULL, "numeroExibicao" TEXT, "canal" TEXT, "modalidade" TEXT NOT NULL,
  "estado" TEXT NOT NULL, "estadoEm" TIMESTAMPTZ(3) NOT NULL, "criadoNoIfoodEm" TIMESTAMPTZ(3) NOT NULL,
  "revisao" INTEGER NOT NULL CHECK ("revisao" > 0), "detalheSha256" TEXT NOT NULL CHECK ("detalheSha256" ~ '^[a-f0-9]{64}$'),
  FOREIGN KEY ("parceiroId") REFERENCES "ParceiroFlow"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "PedidoVenda_conexao_fkey" FOREIGN KEY ("parceiroId","lojaId","conexaoId") REFERENCES "IntegracaoConexao"("parceiroId","lojaId","id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "PedidoVenda_recebimento_fkey" FOREIGN KEY ("parceiroId","eventoInternoId","appId") REFERENCES "IntegracaoEventoIfoodAck"("parceiroId","eventoInternoId","appId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "PedidoVenda_parceiroId_id_key" ON "PedidoVenda"("parceiroId","id");
CREATE UNIQUE INDEX "PedidoVenda_origem_key" ON "PedidoVenda"("parceiroId","ambiente","merchantId","pedidoExternoId");
CREATE INDEX "PedidoVenda_fila_idx" ON "PedidoVenda"("parceiroId","lojaId","ambiente","estadoEm","id");

CREATE TABLE "PedidoVendaItem" (
  "parceiroId" TEXT NOT NULL, "pedidoId" TEXT NOT NULL, "uniqueId" TEXT NOT NULL,
  "produtoExternoId" TEXT NOT NULL, "indice" INTEGER NOT NULL CHECK ("indice" >= 0),
  "nome" TEXT NOT NULL, "quantidade" DECIMAL(65,30) NOT NULL CHECK ("quantidade" > 0),
  "unidade" TEXT, "complementos" JSONB NOT NULL CHECK (jsonb_typeof("complementos") = 'array'),
  PRIMARY KEY ("parceiroId","pedidoId","uniqueId"),
  FOREIGN KEY ("parceiroId") REFERENCES "ParceiroFlow"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("parceiroId","pedidoId") REFERENCES "PedidoVenda"("parceiroId","id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- A mesma âncora pode ser recebida novamente por uma nova conexão da mesma loja.
CREATE FUNCTION erp_conferir_pedido_venda() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW."id", NEW."parceiroId", NEW."lojaId", NEW."ambiente", NEW."merchantId", NEW."pedidoExternoId", NEW."criadoNoIfoodEm")
    IS DISTINCT FROM (OLD."id", OLD."parceiroId", OLD."lojaId", OLD."ambiente", OLD."merchantId", OLD."pedidoExternoId", OLD."criadoNoIfoodEm") THEN
    RAISE EXCEPTION 'pedido_venda_identidade_imutavel' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "IntegracaoEventoIfood" e
    WHERE e."parceiroId" = NEW."parceiroId" AND e."id" = NEW."eventoInternoId" AND e."lojaId" = NEW."lojaId"
      AND e."ambiente" = NEW."ambiente" AND e."merchantId" = NEW."merchantId" AND e."pedidoId" = NEW."pedidoExternoId"
      AND e."codigoCompleto" = NEW."estado") THEN
    RAISE EXCEPTION 'pedido_venda_evento_incompativel' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
-- A validação do inbox já confere e trava parceiro ativo, ambiente, loja e conexão correspondentes.
CREATE TRIGGER "PedidoVenda_escopo" BEFORE INSERT OR UPDATE ON "PedidoVenda" FOR EACH ROW EXECUTE FUNCTION erp_ifood_evento_confere();
CREATE TRIGGER "PedidoVenda_origem" BEFORE INSERT OR UPDATE ON "PedidoVenda" FOR EACH ROW EXECUTE FUNCTION erp_conferir_pedido_venda();
CREATE TRIGGER "PedidoVendaItem_parceiro_imutavel" BEFORE UPDATE ON "PedidoVendaItem" FOR EACH ROW EXECUTE FUNCTION erp_parceiro_imutavel();
REVOKE ALL ON FUNCTION erp_conferir_pedido_venda() FROM PUBLIC;

DO $$
DECLARE t text;
  tem_rls boolean := (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('"Loja"'));
  tem_papel boolean := EXISTS (SELECT 1 FROM pg_roles WHERE rolname='erp_tenant');
BEGIN
  IF tem_rls AND NOT tem_papel THEN RAISE EXCEPTION 'Pedidos: RLS exige erp_tenant'; END IF;
  FOREACH t IN ARRAY ARRAY['PedidoVenda','PedidoVendaItem'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC', t);
    IF tem_papel THEN EXECUTE format('REVOKE ALL ON TABLE %I FROM erp_tenant', t); END IF;
    IF tem_rls THEN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
      EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO erp_tenant USING ("parceiroId" = NULLIF(current_setting(''app.parceiro_id'', true), '''')) WITH CHECK ("parceiroId" = NULLIF(current_setting(''app.parceiro_id'', true), ''''))', t || '_do_parceiro', t);
      EXECUTE format('GRANT SELECT, INSERT ON TABLE %I TO erp_tenant', t);
    END IF;
  END LOOP;
  IF tem_rls THEN
    GRANT UPDATE ("conexaoId","eventoInternoId","appId","numeroExibicao","canal","modalidade","estado","estadoEm","revisao","detalheSha256") ON "PedidoVenda" TO erp_tenant;
    GRANT DELETE, UPDATE ("produtoExternoId","indice","nome","quantidade","unidade","complementos") ON "PedidoVendaItem" TO erp_tenant;
  END IF;
END $$;

-- Somente perfis completos da versão anterior recebem a leitura do KDS.
UPDATE "PerfilAcesso"
SET "permissoes" = array_append("permissoes", 'kds.ver'),
    "catalogoVersao" = 6
WHERE "catalogoVersao" = 5
  AND NOT ('kds.ver' = ANY ("permissoes"))
  AND "permissoes" @> ARRAY[
    'insumos.ver', 'insumos.editar', 'insumos.categorias', 'lojas.ver', 'lojas.gerir', 'acessos.gerir', 'historico.ver',
    'fichas.ver', 'fichas.editar', 'compras.ver', 'compras.lancar', 'fornecedores.editar', 'estoque.ver', 'estoque.contar',
    'estoque.ajustar', 'requisicao.pedir', 'requisicao.atender', 'producao.ver', 'producao.registrar', 'producao.planejar',
    'etiquetas.imprimir', 'faturamento.ver', 'faturamento.lancar', 'dre.ver', 'despesas.lancar', 'metas.editar', 'precos.ver',
    'precos.editar', 'integracao.ver', 'consultoria.ver'
  ]::text[];
COMMIT;
