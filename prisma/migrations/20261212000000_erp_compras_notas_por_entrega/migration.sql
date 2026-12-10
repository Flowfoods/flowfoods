BEGIN;

-- Cada entrega pode escolher uma das notas fiscais do pedido. Recebimentos antigos
-- conservam o cabeçalho sem nota e a base de custo original em cada item.
ALTER TABLE "RecebimentoCompra"
  ADD COLUMN "notaEntradaId" TEXT,
  ADD CONSTRAINT "RecebimentoCompra_nota_entrada_fkey"
    FOREIGN KEY ("parceiroId", "lojaId", "pedidoId", "notaEntradaId")
    REFERENCES "NotaEntrada" ("parceiroId", "lojaId", "pedidoCompraId", "id")
    ON DELETE RESTRICT ON UPDATE RESTRICT;

-- RecebimentoCompra_preservar já torna imutáveis todas as colunas fora do estorno.
-- A unicidade da chave e da numeração fiscal permanece nos índices de NotaEntrada.
DROP INDEX "NotaEntrada_pedido_compra_lancada_key";

-- O item do recebimento não tem campos editáveis, inclusive para o dono sem RLS.
-- Estornar uma entrega grava no cabeçalho e no livro, preservando estas linhas.
DROP TRIGGER "RecebimentoCompraItem_preservar" ON "RecebimentoCompraItem";
CREATE TRIGGER "RecebimentoCompraItem_preservar" BEFORE UPDATE OR DELETE ON "RecebimentoCompraItem"
  FOR EACH ROW EXECUTE FUNCTION erp_bloquear_update();

-- Na C4 a origem fiscal existe só no item. Na C5, a escolha feita na entrega
-- determina a nota usada no custo de cada linha. Ambos são imutáveis após a inclusão.
CREATE FUNCTION erp_recebimento_conferir_nota_do_custo()
RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "RecebimentoCompra" r
    WHERE r."parceiroId" = NEW."parceiroId" AND r."lojaId" = NEW."lojaId"
      AND r."pedidoId" = NEW."pedidoId" AND r.id = NEW."recebimentoId"
      AND r."notaEntradaId" IS NOT NULL AND r."notaEntradaId" IS DISTINCT FROM NEW."custoNotaId"
  ) THEN
    RAISE EXCEPTION 'recebimento_custo_deve_usar_nota_da_entrega'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'RecebimentoCompraItem_nota_da_entrega';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "RecebimentoCompraItem_nota_da_entrega" BEFORE INSERT ON "RecebimentoCompraItem"
  FOR EACH ROW EXECUTE FUNCTION erp_recebimento_conferir_nota_do_custo();
REVOKE ALL ON FUNCTION erp_recebimento_conferir_nota_do_custo() FROM PUBLIC;

COMMIT;
