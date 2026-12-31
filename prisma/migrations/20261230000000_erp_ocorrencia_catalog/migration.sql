BEGIN;

CREATE TABLE "OcorrenciaCatalogFicha" (
  "parceiroId" text NOT NULL,
  "moduloId" text NOT NULL,
  "autorizacaoId" text NOT NULL,
  "lojaId" text NOT NULL,
  "marcaId" text,
  "merchantId" text NOT NULL,
  "catalogoId" text NOT NULL,
  "grupoCatalogoId" text,
  "categoriaId" text NOT NULL,
  "itemId" text NOT NULL,
  "produtoItemId" text NOT NULL,
  "itemContextoId" text NOT NULL,
  "contexto" text NOT NULL,
  "grupoId" text,
  "opcaoId" text,
  "opcaoContextoId" text,
  "produtoId" text NOT NULL,
  "chave" text NOT NULL,
  "versao" integer NOT NULL,
  "revisao" text NOT NULL,
  "envio" text NOT NULL,
  "acao" text NOT NULL,
  "nome" text NOT NULL,
  "descricao" text,
  "codigoExterno" text,
  "preco" decimal(16,2),
  "precoOriginal" decimal(16,2),
  "estado" text NOT NULL,
  "fichaId" text,
  "fichaNome" text,
  "fichaRevisao" text,
  "composicao" text,
  "porcaoMg" integer,
  "motivo" text,
  "fotoHash" text,
  "fotoMime" text,
  "foto" bytea,
  "miniatura" bytea,
  "autorId" text NOT NULL,
  "autorNome" text NOT NULL,
  "criadoEm" timestamptz(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
  PRIMARY KEY ("parceiroId", "moduloId", chave, versao),
  CONSTRAINT "OCF_parceiro_fk" FOREIGN KEY ("parceiroId") REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "OCF_loja_fk" FOREIGN KEY ("parceiroId", "lojaId") REFERENCES "Loja"("parceiroId", id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "OCF_ficha_fk" FOREIGN KEY ("parceiroId", "fichaId") REFERENCES "FichaTecnica"("parceiroId", id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "OCF_inventario_fk" FOREIGN KEY ("parceiroId", "moduloId", "autorizacaoId")
    REFERENCES "InventarioCatalogProducao"("parceiroId", "moduloId", "autorizacaoId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "OCF_formato" CHECK (
    versao > 0 AND chave ~ '^[0-9a-f]{64}$' AND revisao ~ '^[0-9a-f]{64}$' AND envio ~ '^[0-9a-f]{64}$'
    AND "autorId" ~ '[^[:space:]]' AND "autorNome" ~ '[^[:space:]]' AND nome ~ '[^[:space:]]'
    AND contexto = 'DEFAULT'
    AND (("opcaoId" IS NULL AND "grupoId" IS NULL AND "opcaoContextoId" IS NULL AND "produtoId" = "produtoItemId")
      OR ("opcaoId" IS NOT NULL AND "grupoId" IS NOT NULL))
    AND (preco IS NULL OR preco >= 0) AND ("precoOriginal" IS NULL OR "precoOriginal" >= 0)
    AND ((acao IN ('CRIAR','VINCULAR') AND num_nonnulls("fichaId","fichaNome","fichaRevisao",composicao,"porcaoMg") = 5
      AND "porcaoMg" > 0 AND "fichaRevisao" ~ '^[0-9a-f]{64}$' AND composicao ~ '[^[:space:]]'
      AND ("fichaNome" = nome OR coalesce(motivo,'') ~ '[^[:space:]]'))
      OR ((acao = 'REMOVER' OR (acao = 'MONTAGEM' AND "opcaoId" IS NOT NULL))
      AND num_nonnulls("fichaId","fichaNome","fichaRevisao",composicao,"porcaoMg") = 0 AND coalesce(motivo,'') ~ '[^[:space:]]'))
    AND num_nonnulls("fotoHash","fotoMime",foto,miniatura) IN (0,4)
    AND ("fotoHash" IS NULL OR ("fotoHash" ~ '^[0-9a-f]{64}$' AND "fotoMime" IN ('image/jpeg','image/png','image/webp')
      AND octet_length(foto) BETWEEN 1 AND 8388608 AND octet_length(miniatura) BETWEEN 1 AND 262144))
  )
);
-- O ID de opção pode se repetir em grupos diferentes. Null indica que o
-- modificador não existe, sem criar uma segunda identidade para o mesmo alvo.
CREATE UNIQUE INDEX "OCF_identidade" ON "OcorrenciaCatalogFicha" (
  "parceiroId", "moduloId", "merchantId", "catalogoId", "grupoCatalogoId", "categoriaId", "itemId",
  "itemContextoId", contexto, "grupoId", "opcaoId", "opcaoContextoId", versao
) NULLS NOT DISTINCT;
CREATE INDEX "OCF_ficha_idx" ON "OcorrenciaCatalogFicha" ("parceiroId", "fichaId");

DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;
CREATE FUNCTION erp_validar_ocorrencia_catalog()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
  anterior "OcorrenciaCatalogFicha"%ROWTYPE;
  marca text;
  revisao_app bigint;
  revisao_modulo bigint;
  revisao_conexao bigint;
  captura text;
  inventario jsonb;
BEGIN
  IF NEW."parceiroId" IS DISTINCT FROM NULLIF(current_setting('app.parceiro_id', true),'') THEN
    RAISE check_violation USING MESSAGE = 'Parceiro inválido.';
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
  PERFORM 1 FROM "InventarioCatalogProducao" i
    JOIN "IntegracaoConexaoModulo" m ON m."parceiroId" = i."parceiroId" AND m.id = i."moduloId"
    JOIN "IntegracaoConexao" c ON c."parceiroId" = m."parceiroId" AND c.id = m."conexaoId"
    JOIN "AutorizacaoLeituraCatalog" a ON a."parceiroId" = i."parceiroId" AND a.id = i."autorizacaoId"
    CROSS JOIN LATERAL jsonb_array_elements(i.dados->'categorias') cat
    CROSS JOIN LATERAL jsonb_array_elements(cat->'itens') item
   WHERE i."parceiroId" = NEW."parceiroId" AND i."moduloId" = NEW."moduloId" AND i."autorizacaoId" = NEW."autorizacaoId"
     AND c."lojaId" = NEW."lojaId" AND c."marcaId" IS NOT DISTINCT FROM NEW."marcaId" AND c."idExterno" = NEW."merchantId"
     AND m.modulo = 'CATALOG' AND m.estado = 'AUTORIZADO' AND c.estado = 'ATIVA'
     AND a."consumidaEm" IS NOT NULL AND a."revogadaEm" IS NULL AND a."moduloId" = m.id
     AND i.dados->>'catalogoId' = NEW."catalogoId" AND i.dados->>'grupoId' IS NOT DISTINCT FROM NEW."grupoCatalogoId"
     AND cat->>'id' = NEW."categoriaId" AND item->>'id' = NEW."itemId" AND NOT (item ? 'pendencia')
     AND item->>'produtoId' = NEW."produtoItemId" AND item->>'itemContextoId' = NEW."itemContextoId";
  IF NOT FOUND THEN RAISE check_violation USING MESSAGE = 'Origem da ocorrência inválida.'; END IF;
  SELECT * INTO anterior FROM "OcorrenciaCatalogFicha"
   WHERE "parceiroId" = NEW."parceiroId" AND "moduloId" = NEW."moduloId" AND chave = NEW.chave
   ORDER BY versao DESC LIMIT 1;
  IF anterior.versao IS NOT NULL AND
     ROW(anterior."lojaId", anterior."marcaId", anterior."merchantId", anterior."catalogoId", anterior."grupoCatalogoId", anterior."categoriaId", anterior."itemId", anterior."itemContextoId", anterior."contexto", anterior."grupoId", anterior."opcaoId", anterior."opcaoContextoId")
       IS DISTINCT FROM ROW(NEW."lojaId", NEW."marcaId", NEW."merchantId", NEW."catalogoId", NEW."grupoCatalogoId", NEW."categoriaId", NEW."itemId", NEW."itemContextoId", NEW."contexto", NEW."grupoId", NEW."opcaoId", NEW."opcaoContextoId") THEN
    RAISE check_violation USING MESSAGE = 'A identidade da ocorrência mudou.';
  END IF;
  IF NEW.versao <> coalesce(anterior.versao,0)+1 OR
    (NEW.acao = 'REMOVER' AND (anterior.versao IS NULL OR anterior.acao = 'REMOVER')) THEN
    RAISE check_violation USING MESSAGE = 'Revisão inválida.';
  END IF;
  IF NEW."fichaId" IS NOT NULL THEN
    PERFORM 1 FROM "FichaTecnica" WHERE "parceiroId" = NEW."parceiroId" AND id = NEW."fichaId"
      AND tipo = 'PRATO' AND ativa AND nome = NEW."fichaNome" FOR UPDATE;
    IF NOT FOUND OR EXISTS (SELECT FROM "OcorrenciaCatalogFicha" WHERE "parceiroId" = NEW."parceiroId"
      AND "fichaId" = NEW."fichaId" AND ("porcaoMg" <> NEW."porcaoMg" OR composicao <> NEW.composicao)) THEN
      RAISE check_violation USING MESSAGE = 'A composição ou porção exige outra ficha.';
    END IF;
  END IF;
  NEW."criadoEm" := clock_timestamp();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_validar_ocorrencia_catalog() FROM PUBLIC;
CREATE TRIGGER "OCF_validar" BEFORE INSERT ON "OcorrenciaCatalogFicha"
  FOR EACH ROW EXECUTE FUNCTION erp_validar_ocorrencia_catalog();
CREATE TRIGGER "OCF_preservar" BEFORE UPDATE OR DELETE ON "OcorrenciaCatalogFicha"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "OCF_sem_truncate" BEFORE TRUNCATE ON "OcorrenciaCatalogFicha"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();
REVOKE ALL ON "OcorrenciaCatalogFicha" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_tenant') THEN
    REVOKE ALL ON "OcorrenciaCatalogFicha" FROM erp_tenant;
    REVOKE ALL ON FUNCTION erp_validar_ocorrencia_catalog() FROM erp_tenant;
  END IF;
  IF (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('"Loja"')) THEN
    ALTER TABLE "OcorrenciaCatalogFicha" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "OcorrenciaCatalogFicha" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "OCF_parceiro" ON "OcorrenciaCatalogFicha" FOR ALL TO erp_tenant
      USING ("parceiroId" = NULLIF(current_setting('app.parceiro_id', true), ''))
      WITH CHECK ("parceiroId" = NULLIF(current_setting('app.parceiro_id', true), ''));
    GRANT SELECT, INSERT ON "OcorrenciaCatalogFicha" TO erp_tenant;
  END IF;
END $$;
COMMIT;
