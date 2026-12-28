BEGIN;

CREATE TABLE "InventarioCatalogProducao" (
  "parceiroId" text NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "moduloId" text NOT NULL,
  "autorizacaoId" text NOT NULL,
  "observadoEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  dados jsonb NOT NULL CHECK (jsonb_typeof(dados) = 'object'
    AND dados ?& ARRAY['catalogoId','grupoId','categorias']
    AND dados - ARRAY['catalogoId','grupoId','categorias'] = '{}'::jsonb
    AND jsonb_array_length(dados->'categorias') BETWEEN 1 AND 398),
  PRIMARY KEY ("parceiroId","autorizacaoId"),
  CONSTRAINT "ICP_modulo_fk" FOREIGN KEY ("parceiroId","moduloId")
    REFERENCES "IntegracaoConexaoModulo"("parceiroId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "ICP_autorizacao_fk" FOREIGN KEY ("parceiroId","autorizacaoId")
    REFERENCES "AutorizacaoLeituraCatalog"("parceiroId",id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "ICP_consulta_idx" ON "InventarioCatalogProducao" ("parceiroId","moduloId","observadoEm");
CREATE TRIGGER "ICP_preservar" BEFORE UPDATE OR DELETE ON "InventarioCatalogProducao"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "ICP_sem_truncate" BEFORE TRUNCATE ON "InventarioCatalogProducao"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();

-- O papel de tenant não insere diretamente. Confira a operação assinada pela decisão
-- sem expor o app global ao tenant nem guardar a representação da origem.
DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;
CREATE FUNCTION erp_gravar_inventario_catalog(
  p_parceiro text, p_autorizacao text, p_pedido text, p_dados jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
  pedido jsonb := p_pedido::jsonb;
  origem jsonb := pedido->1;
  alvo jsonb := origem->'alvo';
  vinculo text := origem->>'moduloId';
  hash text := encode(sha256(convert_to(p_pedido, 'UTF8')), 'hex');
BEGIN
  IF p_parceiro IS NULL OR p_parceiro IS DISTINCT FROM NULLIF(current_setting('app.parceiro_id', true), '')
    OR alvo->>'parceiroId' IS DISTINCT FROM p_parceiro
    OR pedido->>0 IS DISTINCT FROM 'IMPORTAR_INVENTARIO' THEN RETURN false; END IF;

  PERFORM 1 FROM "IntegracaoConexaoModulo"
    WHERE "parceiroId" = p_parceiro AND id = vinculo FOR UPDATE;
  IF NOT FOUND OR NOT erp_catalog_confere_emissao(p_parceiro, vinculo,
    (origem->>'revisaoApp')::bigint, (origem->>'revisaoModulo')::bigint, (origem->>'revisaoConexao')::bigint)
    THEN RETURN false; END IF;

  INSERT INTO "InventarioCatalogProducao" ("parceiroId","moduloId","autorizacaoId","observadoEm",dados)
  SELECT p_parceiro, vinculo, d.id, clock_timestamp(), p_dados
  FROM "AutorizacaoLeituraCatalog" d
  JOIN "IntegracaoConexaoModulo" m ON m."parceiroId" = d."parceiroId" AND m.id = d."moduloId"
  JOIN "IntegracaoConexao" c ON c."parceiroId" = m."parceiroId" AND c.id = m."conexaoId"
  JOIN "IntegracaoApp" a ON a.id = m."appId"
  WHERE d."parceiroId" = p_parceiro AND d."moduloId" = vinculo AND d.id = p_autorizacao
    AND d."origemSha256" = hash AND d."revogadaEm" IS NULL AND d."consumidaEm" IS NOT NULL
    AND d."expiraEm" > clock_timestamp()
    AND a.id = alvo->>'appId' AND a."clientId" = alvo->>'clientId'
    AND a.ambiente = 'PRODUCAO' AND a.provedor = 'IFOOD' AND a."nomeDoSegredo" = origem->>'nomeDoSegredo'
    AND a.modulos = ARRAY['CATALOG']::"ModuloDeIntegracao"[]
    AND extract(epoch FROM m."autorizadoEm") * 1000 = (origem->>'autorizadoEm')::bigint
    AND c.id = alvo->>'conexaoId' AND c."lojaId" = alvo->>'lojaId'
    AND c."marcaId" IS NOT DISTINCT FROM (alvo->>'marcaId') AND c."idExterno" = alvo->>'merchantId'
  ON CONFLICT ("parceiroId","autorizacaoId") DO NOTHING;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION erp_gravar_inventario_catalog(text,text,text,jsonb) FROM PUBLIC;
REVOKE ALL ON "InventarioCatalogProducao" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='erp_tenant') THEN
    REVOKE ALL ON "InventarioCatalogProducao" FROM erp_tenant;
  END IF;
  IF (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('"Loja"')) THEN
    ALTER TABLE "InventarioCatalogProducao" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "InventarioCatalogProducao" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "ICP_parceiro" ON "InventarioCatalogProducao" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT ON "InventarioCatalogProducao" TO erp_tenant;
    GRANT EXECUTE ON FUNCTION erp_gravar_inventario_catalog(text,text,text,jsonb) TO erp_tenant;
  END IF;
END $$;
COMMIT;
