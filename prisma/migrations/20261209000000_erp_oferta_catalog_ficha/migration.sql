BEGIN;
DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;

CREATE UNIQUE INDEX "ProdutoVenda_tenant_id_ficha_key" ON "ProdutoVenda" ("parceiroId","id","fichaId");
CREATE TABLE "OfertaCatalogFicha" (
  "id" TEXT PRIMARY KEY, "parceiroId" TEXT NOT NULL REFERENCES "ParceiroFlow"("id") ON UPDATE RESTRICT ON DELETE RESTRICT,
  "lojaId" TEXT NOT NULL, "conexaoId" TEXT NOT NULL, "marcaId" TEXT, "appId" TEXT NOT NULL,
  "ambiente" "AmbienteDeIntegracao" NOT NULL CHECK ("ambiente" = 'TEST'), "merchantId" TEXT NOT NULL,
  "catalogoId" TEXT NOT NULL, "grupoId" TEXT NOT NULL, "contexto" TEXT NOT NULL CHECK ("contexto" = 'DEFAULT'),
  "itemId" TEXT NOT NULL, "itemContextoId" TEXT NOT NULL, "categoriaId" TEXT NOT NULL, "codigoExterno" TEXT, "nome" TEXT,
  "identidade" TEXT NOT NULL CHECK ("identidade" ~ '^[a-f0-9]{64}$'),
  "conteudoSha256" TEXT NOT NULL CHECK ("conteudoSha256" ~ '^[a-f0-9]{64}$'),
  "consultaSha256" TEXT NOT NULL CHECK ("consultaSha256" ~ '^[a-f0-9]{64}$'),
  "observadoEm" TIMESTAMPTZ(3) NOT NULL, "atual" BOOLEAN NOT NULL DEFAULT true, "vendavel" BOOLEAN NOT NULL,
  "revisaoOferta" INTEGER NOT NULL DEFAULT 1 CHECK ("revisaoOferta" > 0),
  "revisaoVinculo" INTEGER NOT NULL DEFAULT 0 CHECK ("revisaoVinculo" >= 0), "produtoId" TEXT, "fichaId" TEXT,
  CHECK (("produtoId" IS NULL) = ("fichaId" IS NULL)),
  FOREIGN KEY ("parceiroId","lojaId","conexaoId") REFERENCES "IntegracaoConexao"("parceiroId","lojaId","id") ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY ("parceiroId","produtoId","fichaId") REFERENCES "ProdutoVenda"("parceiroId","id","fichaId") ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE UNIQUE INDEX "OfertaCatalogFicha_identidade_key" ON "OfertaCatalogFicha"("parceiroId","identidade");
CREATE INDEX "OfertaCatalogFicha_loja_idx" ON "OfertaCatalogFicha"("parceiroId","lojaId","observadoEm","id");
-- Uma observação corrente por item base no contexto da origem, ainda que o provedor substitua o itemContextId.
CREATE UNIQUE INDEX "OfertaCatalogFicha_corrente_key" ON "OfertaCatalogFicha"
  ("parceiroId","lojaId","marcaId","ambiente","merchantId","catalogoId","contexto","itemId") NULLS NOT DISTINCT WHERE "atual";

-- A sessão de tenant só recebe as origens da própria rede. Não há acesso à tabela de apps globais.
CREATE FUNCTION erp_catalog_origens_test() RETURNS TABLE
  ("lojaId" TEXT, "lojaNome" TEXT, "conexaoId" TEXT, "appId" TEXT, "merchantId" TEXT, "marcaId" TEXT, origem TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path FROM CURRENT AS $$
  SELECT l.id, l.nome, c.id, a.id, c."idExterno", c."marcaId", coalesce(m.nome,c."nomeExterno")
  FROM "ParceiroFlow" p JOIN "Loja" l ON l."parceiroId"=p.id AND l.ativa
  JOIN "IntegracaoConexao" c ON c."parceiroId"=p.id AND c."lojaId"=l.id
  JOIN "IntegracaoConexaoModulo" cm ON cm."parceiroId"=p.id AND cm."conexaoId"=c.id
  JOIN "IntegracaoApp" a ON a.id=cm."appId"
  LEFT JOIN "Marca" m ON m."parceiroId"=p.id AND m.id=c."marcaId"
  WHERE p.id=NULLIF(current_setting('app.parceiro_id',true),'') AND p.status='ATIVO' AND p."homologacaoDeIntegracao"
    AND c.provedor='IFOOD' AND c.ambiente='TEST' AND c.estado='ATIVA' AND (c."marcaId" IS NULL OR m.ativa)
    AND cm.modulo='MERCHANT' AND cm.estado IN ('AUTORIZADO','ATIVO')
    AND a.provedor='IFOOD' AND a.ambiente='TEST' AND a.categoria='TEST' AND 'MERCHANT'=ANY(a.modulos)
$$;
REVOKE ALL ON FUNCTION erp_catalog_origens_test() FROM PUBLIC;

CREATE FUNCTION erp_catalog_ficha_confere() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP='UPDATE' AND OLD.atual AND NOT NEW.atual THEN
    IF NEW."parceiroId" IS DISTINCT FROM NULLIF(current_setting('app.parceiro_id',true),'')
      OR (to_jsonb(NEW)-'atual'-'revisaoOferta') IS DISTINCT FROM (to_jsonb(OLD)-'atual'-'revisaoOferta')
      OR NEW."revisaoOferta"<>OLD."revisaoOferta"+1 THEN
      RAISE EXCEPTION 'catalog_aposentadoria_alterou_origem' USING ERRCODE='check_violation';
    END IF;
    -- A origem histórica pode ter sido desligada. O sucessor de origem ativa é exigido no fim desta transação.
    RETURN NEW;
  END IF;
  IF TG_OP='UPDATE' AND (NEW.id,NEW."parceiroId",NEW."lojaId",NEW."marcaId",NEW.ambiente,NEW."merchantId",NEW."catalogoId",NEW.contexto,NEW."itemId",NEW."itemContextoId",NEW.identidade)
    IS DISTINCT FROM (OLD.id,OLD."parceiroId",OLD."lojaId",OLD."marcaId",OLD.ambiente,OLD."merchantId",OLD."catalogoId",OLD.contexto,OLD."itemId",OLD."itemContextoId",OLD.identidade) THEN
    RAISE EXCEPTION 'catalog_identidade_inalteravel' USING ERRCODE='check_violation';
  END IF;
  -- O gatilho de escopo segura parceiro, loja e conexão e confere o ambiente e o merchant. Este segura app, autorização e marca.
  PERFORM 1 FROM "IntegracaoConexao" c JOIN "IntegracaoConexaoModulo" cm ON cm."parceiroId"=c."parceiroId" AND cm."conexaoId"=c.id
    JOIN "IntegracaoApp" a ON a.id=cm."appId"
    WHERE c.id=NEW."conexaoId" AND c."parceiroId"=NEW."parceiroId" AND c."marcaId" IS NOT DISTINCT FROM NEW."marcaId"
      AND cm."appId"=NEW."appId" AND cm.modulo='MERCHANT' AND cm.estado IN ('AUTORIZADO','ATIVO')
      AND a.provedor='IFOOD' AND a.ambiente='TEST' AND a.categoria='TEST' AND 'MERCHANT'=ANY(a.modulos) FOR SHARE OF cm,a,c;
  IF NOT FOUND THEN RAISE EXCEPTION 'catalog_origem_indisponivel' USING ERRCODE='check_violation'; END IF;
  IF NEW."marcaId" IS NOT NULL THEN
    PERFORM 1 FROM "Marca" m WHERE m."parceiroId"=NEW."parceiroId" AND m.id=NEW."marcaId" AND m.ativa FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'catalog_origem_indisponivel' USING ERRCODE='check_violation'; END IF;
  END IF;
  IF NEW."produtoId" IS NOT NULL AND (TG_OP='INSERT' OR OLD."produtoId" IS DISTINCT FROM NEW."produtoId") THEN
    PERFORM 1 FROM "ProdutoVenda" v JOIN "FichaTecnica" f ON f."parceiroId"=v."parceiroId" AND f.id=v."fichaId"
      WHERE NEW.atual AND NEW.vendavel AND v.id=NEW."produtoId" AND v."parceiroId"=NEW."parceiroId" AND f.id=NEW."fichaId"
        AND v.ativo AND (v."marcaId" IS NULL OR v."marcaId"=NEW."marcaId") AND f.ativa AND f.tipo='PRATO' FOR UPDATE OF v FOR SHARE OF f;
    IF NOT FOUND THEN RAISE EXCEPTION 'catalog_produto_inelegivel' USING ERRCODE='check_violation'; END IF;
    PERFORM 1 FROM "ProdutoCanal" pc WHERE pc."parceiroId"=NEW."parceiroId" AND pc."produtoId"=NEW."produtoId" AND pc.canal='IFOOD' FOR SHARE;
    IF EXISTS (SELECT 1 FROM "ProdutoCanal" pc WHERE pc."parceiroId"=NEW."parceiroId" AND pc."produtoId"=NEW."produtoId" AND pc.canal='IFOOD' AND NOT pc.ativo) THEN
      RAISE EXCEPTION 'catalog_produto_inelegivel' USING ERRCODE='check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_catalog_ficha_confere() FROM PUBLIC;
CREATE TRIGGER "OfertaCatalogFicha_1_insert" BEFORE INSERT ON "OfertaCatalogFicha" FOR EACH ROW EXECUTE FUNCTION erp_ifood_evento_confere();
CREATE TRIGGER "OfertaCatalogFicha_1_update" BEFORE UPDATE ON "OfertaCatalogFicha" FOR EACH ROW
  WHEN (NOT (OLD.atual AND NOT NEW.atual)) EXECUTE FUNCTION erp_ifood_evento_confere();
CREATE TRIGGER "OfertaCatalogFicha_2_validar" BEFORE INSERT OR UPDATE ON "OfertaCatalogFicha" FOR EACH ROW EXECUTE FUNCTION erp_catalog_ficha_confere();

CREATE FUNCTION erp_catalog_confere_sucessor() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "OfertaCatalogFicha" s JOIN erp_catalog_origens_test() o
    ON o."lojaId"=s."lojaId" AND o."conexaoId"=s."conexaoId" AND o."appId"=s."appId"
      AND o."merchantId"=s."merchantId" AND o."marcaId" IS NOT DISTINCT FROM s."marcaId"
    WHERE s.atual AND s."parceiroId"=NEW."parceiroId" AND s."lojaId"=NEW."lojaId"
      AND s.ambiente=NEW.ambiente AND s."marcaId" IS NOT DISTINCT FROM NEW."marcaId" AND s."merchantId"=NEW."merchantId"
      AND s."catalogoId"=NEW."catalogoId" AND s.contexto=NEW.contexto AND s."itemId"=NEW."itemId"
      AND s."itemContextoId"<>NEW."itemContextoId" AND s."observadoEm">NEW."observadoEm") THEN
    RAISE EXCEPTION 'catalog_aposentadoria_sem_sucessor' USING ERRCODE='check_violation';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION erp_catalog_confere_sucessor() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER "OfertaCatalogFicha_sucessor" AFTER UPDATE ON "OfertaCatalogFicha" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (OLD.atual AND NOT NEW.atual) EXECUTE FUNCTION erp_catalog_confere_sucessor();

REVOKE ALL ON TABLE "OfertaCatalogFicha" FROM PUBLIC;
DO $$ DECLARE tem_rls boolean := (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('"Loja"')); BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='erp_tenant') THEN
    GRANT EXECUTE ON FUNCTION erp_catalog_origens_test() TO erp_tenant;
    REVOKE ALL ON TABLE "OfertaCatalogFicha" FROM erp_tenant;
  ELSIF tem_rls THEN RAISE EXCEPTION 'Catalog requer erp_tenant para RLS'; END IF;
  IF tem_rls THEN
    ALTER TABLE "OfertaCatalogFicha" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "OfertaCatalogFicha" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "OfertaCatalogFicha_do_parceiro" ON "OfertaCatalogFicha" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT,INSERT,UPDATE ("conexaoId","appId","grupoId","categoriaId","codigoExterno","nome","conteudoSha256","consultaSha256","observadoEm","atual","vendavel","revisaoOferta","revisaoVinculo","produtoId","fichaId") ON "OfertaCatalogFicha" TO erp_tenant;
  END IF;
END $$;
COMMIT;
