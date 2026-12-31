BEGIN;
CREATE TABLE "DetalheCatalogProducao" (
  "parceiroId" text NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "moduloId" text NOT NULL,
  "autorizacaoId" text NOT NULL,
  envelope jsonb NOT NULL CHECK (jsonb_typeof(envelope) = 'object'
    AND envelope ?& ARRAY['versao','origem','categorias']
    AND envelope->'versao' = '2'::jsonb AND jsonb_typeof(envelope->'categorias') = 'array'
    AND jsonb_array_length(envelope->'categorias') BETWEEN 1 AND 398
    AND (envelope->'origem'->>'parceiroId') IS NOT DISTINCT FROM "parceiroId"
    AND (envelope->'origem'->>'moduloId') IS NOT DISTINCT FROM "moduloId"),
  recibos jsonb NOT NULL CHECK (jsonb_typeof(recibos)='array' AND jsonb_array_length(recibos) BETWEEN 4 AND 400),
  PRIMARY KEY ("parceiroId","moduloId","autorizacaoId"),
  CONSTRAINT "DCP_inventario_fk" FOREIGN KEY ("parceiroId","moduloId","autorizacaoId")
    REFERENCES "InventarioCatalogProducao"("parceiroId","moduloId","autorizacaoId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE TRIGGER "DCP_preservar" BEFORE UPDATE OR DELETE ON "DetalheCatalogProducao"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "DCP_sem_truncate" BEFORE TRUNCATE ON "DetalheCatalogProducao"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();

-- A função original verifica autorização consumida, expiração, hash, app e vínculo
-- sob trava. Só a inclusão nova admite o complemento, na mesma transação.
DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;
CREATE FUNCTION erp_gravar_detalhe_catalog(
  p_parceiro text, p_autorizacao text, p_pedido text, p_dados jsonb, p_envelope jsonb, p_recibos jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
  origem jsonb := p_pedido::jsonb->1;
  alvo jsonb := origem->'alvo';
BEGIN
  IF p_envelope->'origem' IS DISTINCT FROM jsonb_build_object(
    'parceiroId', p_parceiro, 'moduloId', origem->'moduloId', 'merchantId', alvo->'merchantId',
    'lojaId', alvo->'lojaId', 'marcaId', alvo->'marcaId', 'catalogId', p_dados->'catalogoId', 'groupId', p_dados->'grupoId')
    THEN RETURN false; END IF;
  IF NOT erp_gravar_inventario_catalog(p_parceiro, p_autorizacao, p_pedido, p_dados) THEN RETURN false; END IF;
  INSERT INTO "DetalheCatalogProducao" ("parceiroId","moduloId","autorizacaoId",envelope,recibos)
  VALUES (p_parceiro, origem->>'moduloId', p_autorizacao, p_envelope, p_recibos);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION erp_gravar_detalhe_catalog(text,text,text,jsonb,jsonb,jsonb) FROM PUBLIC;
REVOKE ALL ON "DetalheCatalogProducao" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='erp_tenant') THEN
    REVOKE ALL ON "DetalheCatalogProducao" FROM erp_tenant;
  END IF;
  IF (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('"Loja"')) THEN
    ALTER TABLE "DetalheCatalogProducao" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "DetalheCatalogProducao" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "DCP_parceiro" ON "DetalheCatalogProducao" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT ON "DetalheCatalogProducao" TO erp_tenant;
    GRANT EXECUTE ON FUNCTION erp_gravar_detalhe_catalog(text,text,text,jsonb,jsonb,jsonb) TO erp_tenant;
  END IF;
END $$;
COMMIT;
