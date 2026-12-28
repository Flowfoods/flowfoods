BEGIN;

-- O módulo faz parte da FK. Uma autorização de outra vitrine não identifica a captura.
CREATE UNIQUE INDEX "ICP_modulo_autorizacao_key"
  ON "InventarioCatalogProducao" ("parceiroId", "moduloId", "autorizacaoId");

CREATE TABLE "VinculoInventarioCatalog" (
  "parceiroId" text NOT NULL,
  "moduloId" text NOT NULL,
  "autorizacaoId" text NOT NULL,
  "itemId" text NOT NULL,
  versao integer NOT NULL,
  assinatura text NOT NULL,
  "produtoId" text,
  "fichaId" text,
  "produtoNome" text,
  "fichaNome" text,
  "autorId" text NOT NULL,
  "autorNome" text NOT NULL,
  "criadoEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("parceiroId", "moduloId", "itemId", versao),
  CONSTRAINT "VIC_formato" CHECK (
    versao >= 1 AND assinatura ~ '^[0-9a-f]{64}$'
    AND "itemId" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND "autorId" ~ '[^[:space:]]' AND "autorNome" ~ '[^[:space:]]'
    AND num_nonnulls("produtoId", "fichaId", "produtoNome", "fichaNome") IN (0, 4)
  ),
  CONSTRAINT "VIC_parceiro_fk" FOREIGN KEY ("parceiroId")
    REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "VIC_inventario_fk" FOREIGN KEY ("parceiroId", "moduloId", "autorizacaoId")
    REFERENCES "InventarioCatalogProducao"("parceiroId", "moduloId", "autorizacaoId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  -- O par é conferido no ato da escolha. Uma troca posterior de ficha no ERP preserva o histórico.
  CONSTRAINT "VIC_produto_fk" FOREIGN KEY ("parceiroId", "produtoId")
    REFERENCES "ProdutoVenda"("parceiroId", id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "VIC_ficha_fk" FOREIGN KEY ("parceiroId", "fichaId")
    REFERENCES "FichaTecnica"("parceiroId", id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "VIC_produto_idx" ON "VinculoInventarioCatalog" ("parceiroId", "produtoId");
CREATE INDEX "VIC_ficha_idx" ON "VinculoInventarioCatalog" ("parceiroId", "fichaId");

DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;

-- A consulta ao app global fica restrita ao gatilho. O serviço também confere a
-- assinatura da oferta e o hash da origem vigente dentro da mesma transação.
CREATE FUNCTION erp_validar_vinculo_inventario_catalog()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
  marca text;
  revisao_app bigint;
  revisao_modulo bigint;
  revisao_conexao bigint;
  captura text;
  inventario jsonb;
  ultima_versao integer;
  anterior text;
  canal_ativo boolean;
BEGIN
  IF NEW."parceiroId" IS NULL OR NEW."parceiroId" IS DISTINCT FROM NULLIF(current_setting('app.parceiro_id', true), '') THEN
    RAISE check_violation USING MESSAGE = 'Parceiro do vínculo inválido.';
  END IF;

  -- A importação e as decisões travam a mesma linha antes de escolher a captura.
  SELECT c."marcaId", (extract(epoch FROM a."atualizadoEm") * 1000)::bigint,
         (extract(epoch FROM m."atualizadoEm") * 1000)::bigint,
         (extract(epoch FROM c."atualizadoEm") * 1000)::bigint
    INTO marca, revisao_app, revisao_modulo, revisao_conexao
    FROM "IntegracaoConexaoModulo" m
    JOIN "IntegracaoConexao" c ON c."parceiroId" = m."parceiroId" AND c.id = m."conexaoId"
    JOIN "IntegracaoApp" a ON a.id = m."appId"
   WHERE m."parceiroId" = NEW."parceiroId" AND m.id = NEW."moduloId"
     AND m.modulo = 'CATALOG' AND m.estado = 'AUTORIZADO' AND m."encerradoEm" IS NULL
     AND c.provedor = 'IFOOD' AND c.ambiente = 'PRODUCAO' AND c.estado = 'ATIVA'
     AND a.provedor = 'IFOOD' AND a.ambiente = 'PRODUCAO' AND a."encerradoEm" IS NULL
     AND a."nomeDoSegredo" = 'IFOOD_CATALOG_CLIENT_SECRET'
     AND a.modulos = ARRAY['CATALOG']::"ModuloDeIntegracao"[]
   FOR UPDATE OF m;
  IF NOT FOUND OR NOT erp_catalog_confere_emissao(NEW."parceiroId", NEW."moduloId",
      revisao_app, revisao_modulo, revisao_conexao) THEN
    RAISE check_violation USING MESSAGE = 'Origem do catálogo indisponível.';
  END IF;

  -- A validade da autorização se aplica à coleta. A revisão humana pode vir depois.
  -- Usar a ordem de consumo, inclusive se uma coleta anterior terminou mais tarde.
  SELECT i."autorizacaoId", i.dados INTO captura, inventario
    FROM "InventarioCatalogProducao" i
    JOIN "AutorizacaoLeituraCatalog" d ON d."parceiroId" = i."parceiroId"
      AND d."moduloId" = i."moduloId" AND d.id = i."autorizacaoId"
    JOIN "AutorizacaoLeituraCatalog" solicitada ON solicitada."parceiroId" = i."parceiroId"
      AND solicitada."moduloId" = i."moduloId" AND solicitada.id = NEW."autorizacaoId"
      AND solicitada."origemSha256" = d."origemSha256"
   WHERE i."parceiroId" = NEW."parceiroId" AND i."moduloId" = NEW."moduloId"
     AND d."consumidaEm" IS NOT NULL AND d."revogadaEm" IS NULL
     AND extract(epoch FROM i."observadoEm") * 1000 >= greatest(revisao_app, revisao_modulo, revisao_conexao)
   ORDER BY d."consumidaEm" DESC, i."observadoEm" DESC, i."autorizacaoId" DESC LIMIT 1;
  IF NOT FOUND OR captura IS DISTINCT FROM NEW."autorizacaoId" THEN
    RAISE check_violation USING MESSAGE = 'Captura de catálogo indisponível ou substituída.';
  END IF;

  SELECT v.versao, v."produtoId" INTO ultima_versao, anterior
    FROM "VinculoInventarioCatalog" v
   WHERE v."parceiroId" = NEW."parceiroId" AND v."moduloId" = NEW."moduloId" AND v."itemId" = NEW."itemId"
   ORDER BY v.versao DESC LIMIT 1;
  IF NEW.versao IS DISTINCT FROM coalesce(ultima_versao, 0) + 1 THEN
    RAISE check_violation USING MESSAGE = 'Versão de vínculo desatualizada.';
  END IF;
  NEW."criadoEm" := clock_timestamp();
  -- A oferta precisa existir uma única vez. Uma pendência só permite remover.
  IF NOT (
    SELECT count(*) = 1 AND (NEW."produtoId" IS NULL OR coalesce(bool_and(NOT (i.dado ? 'pendencia')
      AND jsonb_typeof(i.dado->'produtoId') = 'string'
      AND i.dado->>'produtoId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'), false))
    FROM jsonb_array_elements(inventario->'categorias') c(dado)
    CROSS JOIN LATERAL jsonb_array_elements(c.dado->'itens') i(dado)
    WHERE i.dado->>'id' = NEW."itemId"
  ) THEN
    RAISE check_violation USING MESSAGE = 'Item do catálogo não confirmado para vínculo.';
  END IF;
  IF NEW."produtoId" IS NULL THEN
    IF anterior IS NULL THEN RAISE check_violation USING MESSAGE = 'Não há vínculo para remover.'; END IF;
    RETURN NEW;
  END IF;

  -- Mesmas condições de criterioProdutoFichaIfood. Trave o produto contra a
  -- criação de um canal concorrente e o canal existente contra desativação.
  PERFORM 1 FROM "ProdutoVenda" v
    JOIN "FichaTecnica" f ON f."parceiroId" = v."parceiroId" AND f.id = v."fichaId"
   WHERE v."parceiroId" = NEW."parceiroId" AND v.id = NEW."produtoId" AND v.ativo
     AND (v."marcaId" IS NULL OR v."marcaId" = marca)
     AND f.id = NEW."fichaId" AND f.ativa AND f.tipo = 'PRATO'
     AND v.nome = NEW."produtoNome" AND f.nome = NEW."fichaNome"
   FOR UPDATE OF v FOR SHARE OF f;
  IF NOT FOUND THEN RAISE check_violation USING MESSAGE = 'Produto ou ficha indisponível.'; END IF;
  SELECT pc.ativo INTO canal_ativo FROM "ProdutoCanal" pc
   WHERE pc."parceiroId" = NEW."parceiroId" AND pc."produtoId" = NEW."produtoId" AND pc.canal = 'IFOOD'
   FOR SHARE;
  IF canal_ativo IS FALSE THEN RAISE check_violation USING MESSAGE = 'Produto inativo no iFood.'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_validar_vinculo_inventario_catalog() FROM PUBLIC;
CREATE TRIGGER "VIC_validar" BEFORE INSERT ON "VinculoInventarioCatalog"
  FOR EACH ROW EXECUTE FUNCTION erp_validar_vinculo_inventario_catalog();
CREATE TRIGGER "VIC_preservar" BEFORE UPDATE OR DELETE ON "VinculoInventarioCatalog"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "VIC_sem_truncate" BEFORE TRUNCATE ON "VinculoInventarioCatalog"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();

REVOKE ALL ON "VinculoInventarioCatalog" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_tenant') THEN
    REVOKE ALL ON "VinculoInventarioCatalog" FROM erp_tenant;
    REVOKE ALL ON FUNCTION erp_validar_vinculo_inventario_catalog() FROM erp_tenant;
  END IF;
  IF (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('"Loja"')) THEN
    ALTER TABLE "VinculoInventarioCatalog" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "VinculoInventarioCatalog" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "VIC_parceiro" ON "VinculoInventarioCatalog" FOR ALL TO erp_tenant
      USING ("parceiroId" = NULLIF(current_setting('app.parceiro_id', true), ''))
      WITH CHECK ("parceiroId" = NULLIF(current_setting('app.parceiro_id', true), ''));
    GRANT SELECT, INSERT ON "VinculoInventarioCatalog" TO erp_tenant;
  END IF;
END $$;
COMMIT;
