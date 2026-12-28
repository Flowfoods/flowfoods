BEGIN;

-- As flags técnicas são internas ao banco. DEFAULT constante evita reescrever as tabelas.
-- A combinação (id, vigente) permite ao próprio PostgreSQL conferir os vínculos sob FORCE RLS.
-- A aplicação só informa encerradoEm. O gatilho registra o instante efetivo do encerramento.
ALTER TABLE "IntegracaoApp"
  ADD COLUMN "encerradoEm" timestamptz(3),
  ADD COLUMN "catalogVigente" boolean NOT NULL DEFAULT true,
  ADD CONSTRAINT "IA_vigencia" CHECK (
    "catalogVigente" = ("encerradoEm" IS NULL)
    AND ("encerradoEm" IS NULL OR (categoria = 'CATALOG' AND ambiente = 'PRODUCAO'))
  ),
  ADD CONSTRAINT "IA_vigencia_key" UNIQUE (id, "catalogVigente");

ALTER TABLE "IntegracaoConexaoModulo"
  ADD COLUMN "encerradoEm" timestamptz(3),
  ADD COLUMN "catalogVigente" boolean NOT NULL DEFAULT true,
  ADD CONSTRAINT "ICM_vigencia" CHECK (
    "catalogVigente" = ("encerradoEm" IS NULL)
    AND ("encerradoEm" IS NULL OR modulo = 'CATALOG')
  ),
  ADD CONSTRAINT "ICM_vigencia_key" UNIQUE ("parceiroId", id, "catalogVigente"),
  -- Primeiro encerra o app global, depois o módulo no contexto do parceiro.
  -- Um vínculo esquecido, mesmo invisível ao parceiro, impede o commit.
  ADD CONSTRAINT "ICM_app_vigente_fk" FOREIGN KEY ("appId", "catalogVigente")
    REFERENCES "IntegracaoApp" (id, "catalogVigente") ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

-- A chave estrangeira imediata protege também contra uma autorização ou token
-- concorrente. Nenhuma autorização anterior, mesmo revogada, admite sucessão.
ALTER TABLE "AutorizacaoLeituraCatalog"
  ADD COLUMN "moduloVigente" boolean NOT NULL DEFAULT true CHECK ("moduloVigente"),
  ADD CONSTRAINT "ALC_vigente_fk" FOREIGN KEY ("parceiroId", "moduloId", "moduloVigente")
    REFERENCES "IntegracaoConexaoModulo" ("parceiroId", id, "catalogVigente") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "IntegracaoToken"
  ADD COLUMN "appVigente" boolean NOT NULL DEFAULT true CHECK ("appVigente"),
  ADD CONSTRAINT "IT_vigente_fk" FOREIGN KEY ("appId", "appVigente")
    REFERENCES "IntegracaoApp" (id, "catalogVigente") ON DELETE CASCADE ON UPDATE RESTRICT;

DROP INDEX "IntegracaoApp_catalog_referencia_unica";
CREATE UNIQUE INDEX "IntegracaoApp_catalog_referencia_unica" ON "IntegracaoApp" ("nomeDoSegredo")
  WHERE "nomeDoSegredo" = 'IFOOD_CATALOG_CLIENT_SECRET' AND "encerradoEm" IS NULL;
DROP INDEX "IntegracaoConexaoModulo_parceiroId_conexaoId_modulo_key";
CREATE UNIQUE INDEX "IntegracaoConexaoModulo_parceiroId_conexaoId_modulo_key"
  ON "IntegracaoConexaoModulo" ("parceiroId", "conexaoId", modulo) WHERE "encerradoEm" IS NULL;

DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;

CREATE FUNCTION erp_catalog_vigencia() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
  fim timestamptz(3);
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.modulo = 'CATALOG' THEN
      RAISE EXCEPTION '[erp] vínculo de Catálogo é histórico.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."encerradoEm" IS NOT NULL THEN
      RAISE EXCEPTION '[erp] o cadastro deve nascer vigente.' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD."encerradoEm" IS NOT NULL THEN
    RAISE EXCEPTION '[erp] cadastro encerrado é imutável.' USING ERRCODE = 'check_violation';
  ELSIF NEW."encerradoEm" IS NOT NULL AND
      (to_jsonb(OLD) - 'encerradoEm' - 'atualizadoEm') IS DISTINCT FROM
      (to_jsonb(NEW) - 'encerradoEm' - 'atualizadoEm') THEN
    RAISE EXCEPTION '[erp] encerre sem alterar o cadastro.' USING ERRCODE = 'check_violation';
  END IF;

  IF TG_TABLE_NAME = 'IntegracaoApp' THEN
    IF TG_OP = 'UPDATE' AND NEW.categoria = 'CATALOG' AND NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION '[erp] preserve a identidade do app Catálogo.' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."encerradoEm" IS NULL THEN RETURN NEW; END IF;
    IF NEW.categoria <> 'CATALOG' OR NEW.ambiente <> 'PRODUCAO'
      OR EXISTS (SELECT 1 FROM "IntegracaoToken" WHERE "appId" = NEW.id) THEN
      RAISE EXCEPTION '[erp] apenas Catálogo de produção sem token admite encerramento.' USING ERRCODE = 'check_violation';
    END IF;
    fim := clock_timestamp();
  ELSE
    IF NEW.modulo <> 'CATALOG' THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION '[erp] preserve a identidade do vínculo Catálogo.' USING ERRCODE = 'check_violation';
    END IF;
    SELECT a."encerradoEm" INTO fim FROM "IntegracaoApp" a
      WHERE a.id = NEW."appId" AND a.categoria = 'CATALOG' AND a.ambiente = 'PRODUCAO' FOR SHARE;
    IF NOT FOUND OR (fim IS NULL) <> (NEW."encerradoEm" IS NULL) THEN
      RAISE EXCEPTION '[erp] confira a vigência do app Catálogo.' USING ERRCODE = 'check_violation';
    END IF;
    IF fim IS NULL THEN RETURN NEW; END IF;
    IF NEW."parceiroId" IS DISTINCT FROM NULLIF(current_setting('app.parceiro_id', true), '')
      OR EXISTS (SELECT 1 FROM "AutorizacaoLeituraCatalog"
        WHERE "parceiroId" = NEW."parceiroId" AND "moduloId" = NEW.id) THEN
      RAISE EXCEPTION '[erp] o vínculo exige parceiro válido e nenhuma autorização de leitura.' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  NEW."encerradoEm" := fim;
  NEW."catalogVigente" := false;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_catalog_vigencia() FROM PUBLIC;

CREATE TRIGGER "IntegracaoApp_catalog_vigencia" BEFORE INSERT OR UPDATE ON "IntegracaoApp"
  FOR EACH ROW EXECUTE FUNCTION erp_catalog_vigencia();
CREATE TRIGGER "IntegracaoConexaoModulo_catalog_vigencia" BEFORE INSERT OR UPDATE OR DELETE ON "IntegracaoConexaoModulo"
  FOR EACH ROW EXECUTE FUNCTION erp_catalog_vigencia();

-- O emissor via SQL cru deve respeitar a mesma vigência, inclusive no intervalo
-- entre o encerramento do app e o do módulo dentro da transação administrativa.
CREATE FUNCTION erp_catalog_autorizacao_vigente() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW."parceiroId" IS DISTINCT FROM NULLIF(current_setting('app.parceiro_id', true), '')
    OR NOT EXISTS (
      SELECT 1 FROM "IntegracaoConexaoModulo" m JOIN "IntegracaoApp" a ON a.id = m."appId"
      WHERE m.id = NEW."moduloId" AND m."parceiroId" = NEW."parceiroId" AND m.modulo = 'CATALOG'
        AND a.categoria = 'CATALOG' AND m."encerradoEm" IS NULL AND a."encerradoEm" IS NULL
      FOR SHARE OF a, m
    ) THEN
    RAISE EXCEPTION '[erp] a autorização de leitura exige vínculo vigente.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION erp_catalog_autorizacao_vigente() FROM PUBLIC;
CREATE TRIGGER "ALC_vigencia" BEFORE INSERT OR UPDATE ON "AutorizacaoLeituraCatalog"
  FOR EACH ROW EXECUTE FUNCTION erp_catalog_autorizacao_vigente();

CREATE OR REPLACE FUNCTION erp_catalog_confere_emissao(
  p_parceiro text, p_modulo text, p_rev_app bigint, p_rev_modulo bigint, p_rev_conexao bigint
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
  marca text;
BEGIN
  IF p_parceiro IS NULL OR p_parceiro IS DISTINCT FROM NULLIF(current_setting('app.parceiro_id', true), '') THEN
    RETURN false;
  END IF;
  SELECT c."marcaId" INTO marca
    FROM "IntegracaoConexaoModulo" m
    JOIN "IntegracaoConexao" c ON c.id = m."conexaoId" AND c."parceiroId" = m."parceiroId"
    JOIN "ParceiroFlow" p ON p.id = m."parceiroId"
    JOIN "LiberacaoDeModulo" lib ON lib."parceiroId" = p.id AND lib.modulo = 'integracao'
    JOIN "Loja" l ON l.id = c."lojaId" AND l."parceiroId" = p.id
    JOIN "IntegracaoApp" a ON a.id = m."appId"
   WHERE m.id = p_modulo AND m."parceiroId" = p_parceiro AND m.modulo = 'CATALOG' AND m.estado = 'AUTORIZADO'
     AND a."encerradoEm" IS NULL AND m."encerradoEm" IS NULL
     AND m."solicitadoEm" <= m."autorizadoEm"
     AND p.status = 'ATIVO' AND NOT p."homologacaoDeIntegracao" AND lib.liberado AND l.ativa
     AND c.estado = 'ATIVA' AND c.provedor = 'IFOOD' AND c.ambiente = 'PRODUCAO'
     AND a.categoria = 'CATALOG' AND a."estadoHomologacao" = 'HOMOLOGADO'
     AND extract(epoch FROM a."atualizadoEm") * 1000 = p_rev_app
     AND extract(epoch FROM m."atualizadoEm") * 1000 = p_rev_modulo
     AND extract(epoch FROM c."atualizadoEm") * 1000 = p_rev_conexao
   FOR SHARE OF p, c, m, lib, l, a;
  IF NOT FOUND THEN RETURN false; END IF;
  IF marca IS NOT NULL THEN
    PERFORM 1 FROM "Marca" b WHERE b.id = marca AND b."parceiroId" = p_parceiro AND b.ativa FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION erp_catalog_confere_emissao(text,text,bigint,bigint,bigint) FROM PUBLIC;

COMMIT;
