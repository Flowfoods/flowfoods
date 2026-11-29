BEGIN;

ALTER TABLE "NotaEntrada" ADD COLUMN     "pedidoCompraId" TEXT;

ALTER TABLE "MovimentoEstoque" ADD COLUMN     "recebimentoCompraItemId" TEXT;

CREATE TABLE "PedidoCompra" (
    "id" TEXT NOT NULL,
    "parceiroId" TEXT NOT NULL,
    "lojaId" TEXT NOT NULL,
    "fornecedorId" TEXT NOT NULL,
    "fornecedorNomeSnapshot" TEXT NOT NULL,
    "chaveEnvio" TEXT NOT NULL,
    "versao" INTEGER NOT NULL DEFAULT 0,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "autorNome" TEXT NOT NULL,

    CONSTRAINT "PedidoCompra_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PedidoCompraItem" (
    "id" TEXT NOT NULL,
    "parceiroId" TEXT NOT NULL,
    "lojaId" TEXT NOT NULL,
    "pedidoId" TEXT NOT NULL,
    "insumoId" TEXT NOT NULL,
    "insumoNomeSnapshot" TEXT NOT NULL,
    "unidadeSnapshot" TEXT NOT NULL,
    "quantidadePedidaMilesimos" INTEGER NOT NULL,
    "quantidadeConfirmadaMilesimos" INTEGER,

    CONSTRAINT "PedidoCompraItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RecebimentoCompra" (
    "id" TEXT NOT NULL,
    "parceiroId" TEXT NOT NULL,
    "lojaId" TEXT NOT NULL,
    "pedidoId" TEXT NOT NULL,
    "referencia" TEXT NOT NULL,
    "recebidoEm" TIMESTAMP(3) NOT NULL,
    "autorNome" TEXT NOT NULL,
    "estornadoEm" TIMESTAMP(3),
    "estornadoPorNome" TEXT,
    "motivoEstorno" TEXT,

    CONSTRAINT "RecebimentoCompra_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RecebimentoCompraItem" (
    "id" TEXT NOT NULL,
    "parceiroId" TEXT NOT NULL,
    "lojaId" TEXT NOT NULL,
    "pedidoId" TEXT NOT NULL,
    "recebimentoId" TEXT NOT NULL,
    "pedidoItemId" TEXT NOT NULL,
    "insumoId" TEXT NOT NULL,
    "quantidadeMilesimos" INTEGER NOT NULL,

    CONSTRAINT "RecebimentoCompraItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PedidoCompra_parceiroId_lojaId_criadoEm_idx" ON "PedidoCompra"("parceiroId", "lojaId", "criadoEm");

CREATE UNIQUE INDEX "PedidoCompra_parceiroId_chaveEnvio_key" ON "PedidoCompra"("parceiroId", "chaveEnvio");

CREATE UNIQUE INDEX "PedidoCompra_parceiroId_lojaId_id_key" ON "PedidoCompra"("parceiroId", "lojaId", "id");

CREATE UNIQUE INDEX "PedidoCompra_origem_fiscal_key" ON "PedidoCompra"("parceiroId", "lojaId", "fornecedorId", "id");

CREATE UNIQUE INDEX "PedidoCompraItem_parceiroId_pedidoId_insumoId_key" ON "PedidoCompraItem"("parceiroId", "pedidoId", "insumoId");

CREATE UNIQUE INDEX "PedidoCompraItem_origem_key" ON "PedidoCompraItem"("parceiroId", "lojaId", "pedidoId", "insumoId", "id");

CREATE UNIQUE INDEX "RecebimentoCompra_parceiroId_pedidoId_referencia_key" ON "RecebimentoCompra"("parceiroId", "pedidoId", "referencia");

CREATE UNIQUE INDEX "RecebimentoCompra_origem_key" ON "RecebimentoCompra"("parceiroId", "lojaId", "pedidoId", "id");

CREATE UNIQUE INDEX "RecebimentoCompraItem_parceiroId_recebimentoId_pedidoItemId_key" ON "RecebimentoCompraItem"("parceiroId", "recebimentoId", "pedidoItemId");

CREATE UNIQUE INDEX "RecebimentoCompraItem_estoque_key" ON "RecebimentoCompraItem"("parceiroId", "lojaId", "insumoId", "id");

CREATE INDEX "NotaEntrada_parceiroId_pedidoCompraId_idx" ON "NotaEntrada"("parceiroId", "pedidoCompraId");

ALTER TABLE "PedidoCompra" ADD CONSTRAINT "PedidoCompra_parceiroId_fkey" FOREIGN KEY ("parceiroId") REFERENCES "ParceiroFlow"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "PedidoCompra" ADD CONSTRAINT "PedidoCompra_parceiroId_lojaId_fkey" FOREIGN KEY ("parceiroId", "lojaId") REFERENCES "Loja"("parceiroId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "PedidoCompra" ADD CONSTRAINT "PedidoCompra_parceiroId_fornecedorId_fkey" FOREIGN KEY ("parceiroId", "fornecedorId") REFERENCES "Fornecedor"("parceiroId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "PedidoCompraItem" ADD CONSTRAINT "PedidoCompraItem_parceiroId_lojaId_pedidoId_fkey" FOREIGN KEY ("parceiroId", "lojaId", "pedidoId") REFERENCES "PedidoCompra"("parceiroId", "lojaId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "PedidoCompraItem" ADD CONSTRAINT "PedidoCompraItem_parceiroId_insumoId_fkey" FOREIGN KEY ("parceiroId", "insumoId") REFERENCES "Insumo"("parceiroId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "RecebimentoCompra" ADD CONSTRAINT "RecebimentoCompra_parceiroId_lojaId_pedidoId_fkey" FOREIGN KEY ("parceiroId", "lojaId", "pedidoId") REFERENCES "PedidoCompra"("parceiroId", "lojaId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "RecebimentoCompraItem" ADD CONSTRAINT "RecebimentoCompraItem_recebimento_fkey" FOREIGN KEY ("parceiroId", "lojaId", "pedidoId", "recebimentoId") REFERENCES "RecebimentoCompra"("parceiroId", "lojaId", "pedidoId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "RecebimentoCompraItem" ADD CONSTRAINT "RecebimentoCompraItem_pedido_item_fkey" FOREIGN KEY ("parceiroId", "lojaId", "pedidoId", "insumoId", "pedidoItemId") REFERENCES "PedidoCompraItem"("parceiroId", "lojaId", "pedidoId", "insumoId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "NotaEntrada" ADD CONSTRAINT "NotaEntrada_pedido_compra_fkey" FOREIGN KEY ("parceiroId", "lojaId", "fornecedorId", "pedidoCompraId") REFERENCES "PedidoCompra"("parceiroId", "lojaId", "fornecedorId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "MovimentoEstoque" ADD CONSTRAINT "MovimentoEstoque_recebimento_compra_fkey" FOREIGN KEY ("parceiroId", "lojaId", "insumoId", "recebimentoCompraItemId") REFERENCES "RecebimentoCompraItem"("parceiroId", "lojaId", "insumoId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "PedidoCompra"
  ADD CONSTRAINT "PedidoCompra_versao_valida" CHECK (versao >= 0),
  ADD CONSTRAINT "PedidoCompra_dados_obrigatorios" CHECK (
    btrim("chaveEnvio") <> '' AND btrim("autorNome") <> '' AND btrim("fornecedorNomeSnapshot") <> ''
  );
ALTER TABLE "PedidoCompraItem"
  ADD CONSTRAINT "PedidoCompraItem_quantidades_validas" CHECK (
    "quantidadePedidaMilesimos" > 0 AND ("quantidadeConfirmadaMilesimos" IS NULL
      OR "quantidadeConfirmadaMilesimos" BETWEEN 0 AND "quantidadePedidaMilesimos")
  ),
  ADD CONSTRAINT "PedidoCompraItem_snapshot_obrigatorio" CHECK (
    btrim("insumoNomeSnapshot") <> '' AND btrim("unidadeSnapshot") <> ''
  );
ALTER TABLE "RecebimentoCompra"
  ADD CONSTRAINT "RecebimentoCompra_dados_obrigatorios" CHECK (btrim(referencia) <> '' AND btrim("autorNome") <> ''),
  ADD CONSTRAINT "RecebimentoCompra_estorno_completo" CHECK (
    ("estornadoEm" IS NULL AND "estornadoPorNome" IS NULL AND "motivoEstorno" IS NULL)
    OR ("estornadoEm" IS NOT NULL AND nullif(btrim("estornadoPorNome"), '') IS NOT NULL
      AND nullif(btrim("motivoEstorno"), '') IS NOT NULL)
  );
ALTER TABLE "RecebimentoCompraItem"
  ADD COLUMN "custoNotaId" TEXT,
  ADD COLUMN "custoBaseQuantidadeMilesimos" INTEGER,
  ADD COLUMN "custoBaseCentavos" INTEGER,
  ADD CONSTRAINT "RecebimentoCompraItem_quantidade_positiva" CHECK ("quantidadeMilesimos" > 0),
  ADD CONSTRAINT "RecebimentoCompraItem_base_fiscal" CHECK (
    num_nonnulls("custoNotaId","custoBaseQuantidadeMilesimos","custoBaseCentavos")=0 OR
    (num_nonnulls("custoNotaId","custoBaseQuantidadeMilesimos","custoBaseCentavos")=3
      AND "custoBaseQuantidadeMilesimos">0 AND "custoBaseCentavos">=0)
  );

CREATE UNIQUE INDEX "NotaEntrada_pedido_base_custo_key" ON "NotaEntrada" ("parceiroId","lojaId","pedidoCompraId","id");
ALTER TABLE "RecebimentoCompraItem" ADD CONSTRAINT "RecebimentoCompraItem_nota_custo_fkey"
  FOREIGN KEY ("parceiroId","lojaId","pedidoId","custoNotaId") REFERENCES "NotaEntrada" ("parceiroId","lojaId","pedidoCompraId","id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "NotaEntrada" ADD CONSTRAINT "NotaEntrada_pedido_exige_fornecedor"
  CHECK ("pedidoCompraId" IS NULL OR "fornecedorId" IS NOT NULL);
CREATE UNIQUE INDEX "NotaEntrada_pedido_compra_lancada_key" ON "NotaEntrada" ("parceiroId","pedidoCompraId")
  WHERE "pedidoCompraId" IS NOT NULL AND status='LANCADA';
-- A escolha do pedido é feita ao criar a nota. Mesmo uma nota antiga sem movimento próprio já pode ter
-- participado da abertura do estoque. Mantemos sua origem e a do documento cancelado.
CREATE TRIGGER "NotaEntrada_pedido_compra_imutavel" BEFORE UPDATE OF "pedidoCompraId" ON "NotaEntrada"
  FOR EACH ROW WHEN (NEW."pedidoCompraId" IS DISTINCT FROM OLD."pedidoCompraId")
  EXECUTE FUNCTION erp_bloquear_update();

CREATE FUNCTION erp_nota_compra_movimento_fisico() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "NotaEntrada" n WHERE n."parceiroId"=NEW."parceiroId" AND n."pedidoCompraId" IS NOT NULL
    AND n.id=COALESCE(NEW."notaId", (SELECT i."notaId" FROM "NotaEntradaItem" i
      WHERE i."parceiroId"=NEW."parceiroId" AND i.id=NEW."notaItemId"))) THEN
    RAISE EXCEPTION 'nota_compra_estoque_pelo_recebimento' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_nota_compra_movimento_fisico() FROM PUBLIC;
CREATE TRIGGER "MovimentoEstoque_nota_compra_fiscal" BEFORE INSERT ON "MovimentoEstoque"
  FOR EACH ROW WHEN (NEW."notaId" IS NOT NULL OR NEW."notaItemId" IS NOT NULL)
  EXECUTE FUNCTION erp_nota_compra_movimento_fisico();

ALTER TABLE "MovimentoEstoque" DROP CONSTRAINT "MovimentoEstoque_um_documento",
  DROP CONSTRAINT "MovimentoEstoque_documento_do_tipo";
ALTER TABLE "MovimentoEstoque" ADD CONSTRAINT "MovimentoEstoque_um_documento" CHECK (
  num_nonnulls("notaId", "notaItemId", "requisicaoItemId", "contagemItemId", "ordemProducaoId", "recebimentoCompraItemId") <= 1
), ADD CONSTRAINT "MovimentoEstoque_documento_do_tipo" CHECK (
  ("tipo" <> 'ENTRADA_COMPRA' OR num_nonnulls("notaId", "notaItemId", "recebimentoCompraItemId") = 1)
  AND ("recebimentoCompraItemId" IS NULL OR "tipo"='ENTRADA_COMPRA')
  AND ("tipo" <> 'ABERTURA' OR "contagemItemId" IS NOT NULL)
);
CREATE UNIQUE INDEX "MovimentoEstoque_recebimento_unico_key" ON "MovimentoEstoque" ("parceiroId","recebimentoCompraItemId")
  WHERE "recebimentoCompraItemId" IS NOT NULL AND "estornoDeId" IS NULL;

CREATE OR REPLACE FUNCTION "erp_conferir_estorno"() RETURNS trigger AS $$
DECLARE
  o RECORD;
BEGIN
  IF NEW."estornoDeId" IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT * INTO o FROM "MovimentoEstoque"
    WHERE "parceiroId" = NEW."parceiroId" AND "id" = NEW."estornoDeId";
  IF NOT FOUND THEN
    RAISE EXCEPTION '[erp] estorno de um movimento que não existe.' USING ERRCODE = 'check_violation';
  END IF;
  IF o."estornoDeId" IS NOT NULL
     OR o."lojaId" <> NEW."lojaId" OR o."insumoId" <> NEW."insumoId" OR o."tipo" <> NEW."tipo"
     OR NEW."quantidadeMilesimos" <> -o."quantidadeMilesimos" OR NEW."valorCentavos" <> -o."valorCentavos"
     OR o."notaId" IS DISTINCT FROM NEW."notaId"
     OR o."notaItemId" IS DISTINCT FROM NEW."notaItemId"
     OR o."recebimentoCompraItemId" IS DISTINCT FROM NEW."recebimentoCompraItemId"
     OR o."requisicaoItemId" IS DISTINCT FROM NEW."requisicaoItemId"
     OR o."contagemItemId" IS DISTINCT FROM NEW."contagemItemId"
     OR o."ordemProducaoId" IS DISTINCT FROM NEW."ordemProducaoId" THEN
    RAISE EXCEPTION '[erp] estorno precisa ser o espelho exato do movimento (MovimentoEstoque_estorno_espelho).' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- O lançamento físico da linha leva exatamente a quantidade recebida. O estorno usa a conferência de espelho acima.
CREATE FUNCTION erp_movimento_recebimento_confere() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "RecebimentoCompraItem" i WHERE i."parceiroId"=NEW."parceiroId" AND i.id=NEW."recebimentoCompraItemId"
    AND i."lojaId"=NEW."lojaId" AND i."insumoId"=NEW."insumoId" AND i."quantidadeMilesimos"=NEW."quantidadeMilesimos") THEN
    RAISE EXCEPTION 'MovimentoEstoque_recebimento_quantidade' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "MovimentoEstoque_recebimento_confere" BEFORE INSERT ON "MovimentoEstoque"
  FOR EACH ROW WHEN (NEW."recebimentoCompraItemId" IS NOT NULL AND NEW."estornoDeId" IS NULL)
  EXECUTE FUNCTION erp_movimento_recebimento_confere();

-- Uma correção do recebimento preserva o documento físico. As únicas colunas editáveis são as da decisão posterior.
CREATE FUNCTION erp_compra_preservar_registro() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'compra_registro_nao_se_apaga' USING ERRCODE='check_violation';
  END IF;
  IF (to_jsonb(NEW) - TG_ARGV) IS DISTINCT FROM (to_jsonb(OLD) - TG_ARGV) THEN
    RAISE EXCEPTION 'compra_origem_imutavel' USING ERRCODE='check_violation';
  END IF;
  IF TG_TABLE_NAME='RecebimentoCompra' AND (to_jsonb(OLD)->>'estornadoEm') IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'recebimento_ja_estornado' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "PedidoCompra_preservar" BEFORE UPDATE OR DELETE ON "PedidoCompra"
  FOR EACH ROW EXECUTE FUNCTION erp_compra_preservar_registro('versao');
CREATE TRIGGER "PedidoCompraItem_preservar" BEFORE UPDATE OR DELETE ON "PedidoCompraItem"
  FOR EACH ROW EXECUTE FUNCTION erp_compra_preservar_registro('quantidadeConfirmadaMilesimos');
CREATE TRIGGER "RecebimentoCompra_preservar" BEFORE UPDATE OR DELETE ON "RecebimentoCompra"
  FOR EACH ROW EXECUTE FUNCTION erp_compra_preservar_registro('estornadoEm','estornadoPorNome','motivoEstorno');
CREATE TRIGGER "RecebimentoCompraItem_preservar" BEFORE UPDATE OR DELETE ON "RecebimentoCompraItem"
  FOR EACH ROW EXECUTE FUNCTION erp_compra_preservar_registro();
REVOKE ALL ON FUNCTION erp_compra_preservar_registro(), erp_movimento_recebimento_confere() FROM PUBLIC;

DO $$
DECLARE
  tabela text;
  possui_rls boolean := (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('"NotaEntrada"'));
BEGIN
  FOREACH tabela IN ARRAY ARRAY['PedidoCompra','PedidoCompraItem','RecebimentoCompra','RecebimentoCompraItem'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION erp_parceiro_imutavel()', tabela||'_parceiro_imutavel', tabela);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC', tabela);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='erp_tenant') THEN
      EXECUTE format('REVOKE ALL ON %I FROM erp_tenant', tabela);
    END IF;
    IF possui_rls THEN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tabela);
      EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tabela);
      EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO erp_tenant USING ("parceiroId"=NULLIF(current_setting(''app.parceiro_id'',true),'''')) WITH CHECK ("parceiroId"=NULLIF(current_setting(''app.parceiro_id'',true),''''))', tabela||'_do_parceiro', tabela);
      EXECUTE format('GRANT SELECT, INSERT ON %I TO erp_tenant', tabela);
    END IF;
  END LOOP;
  IF possui_rls THEN
    GRANT UPDATE ("versao") ON "PedidoCompra" TO erp_tenant;
    GRANT UPDATE ("quantidadeConfirmadaMilesimos") ON "PedidoCompraItem" TO erp_tenant;
    GRANT UPDATE ("estornadoEm","estornadoPorNome","motivoEstorno") ON "RecebimentoCompra" TO erp_tenant;
  END IF;
END $$;
COMMIT;
