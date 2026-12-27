-- O app de catálogo usa uma referência exclusiva. Nenhum cadastro ou vínculo é criado aqui.
ALTER TABLE "IntegracaoApp" ADD CONSTRAINT "IntegracaoApp_catalog_exclusivo" CHECK (
  CASE WHEN "categoria" = 'CATALOG' THEN
    "provedor" = 'IFOOD' AND "ambiente" = 'PRODUCAO'
    AND "nomeDoSegredo" = 'IFOOD_CATALOG_CLIENT_SECRET'
    AND "modulos" IS NOT DISTINCT FROM ARRAY['CATALOG'::"ModuloDeIntegracao"]
  ELSE
    "nomeDoSegredo" <> 'IFOOD_CATALOG_CLIENT_SECRET'
    AND array_position("modulos", 'CATALOG'::"ModuloDeIntegracao") IS NULL
  END
);

CREATE UNIQUE INDEX "IntegracaoApp_catalog_referencia_unica" ON "IntegracaoApp" ("nomeDoSegredo")
  WHERE "nomeDoSegredo" = 'IFOOD_CATALOG_CLIENT_SECRET';

-- A aprovação da loja permite registrar a concessão, sem ativar sincronização.
ALTER TABLE "IntegracaoConexaoModulo" ADD CONSTRAINT "IntegracaoConexaoModulo_catalog_manual" CHECK (
  "modulo" <> 'CATALOG' OR (
    "estado" IN ('NAO_SOLICITADO', 'SOLICITADO', 'AUTORIZADO', 'ERRO_PERMISSAO')
    AND "ativadoEm" IS NULL AND "ativadoPorNome" IS NULL
    AND ("estado" <> 'AUTORIZADO' OR ("solicitadoEm" IS NOT NULL AND "autorizadoEm" IS NOT NULL))
  )
);

-- A regra geral só trava uma atualização ao entrar em ATIVO. Catalog para em AUTORIZADO.
-- O acesso ao app global fica restrito ao gatilho, sem conceder leitura da tabela ao tenant.
DO $$ BEGIN
  EXECUTE format('SET search_path = %I, pg_temp', current_schema());
END $$;

CREATE FUNCTION erp_catalog_confere_concessao() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
  marca text;
BEGIN
  SELECT c."marcaId" INTO marca
    FROM "IntegracaoConexao" c
    JOIN "ParceiroFlow" p ON p.id = c."parceiroId"
    JOIN "Loja" l ON l.id = c."lojaId" AND l."parceiroId" = c."parceiroId"
    JOIN "IntegracaoApp" a ON a.id = NEW."appId"
   WHERE c.id = NEW."conexaoId" AND c."parceiroId" = NEW."parceiroId"
     AND c."parceiroId" = NULLIF(current_setting('app.parceiro_id', true), '')
     AND p.status = 'ATIVO' AND NOT p."homologacaoDeIntegracao" AND l.ativa
     AND c.estado = 'ATIVA' AND c.provedor = 'IFOOD' AND c.ambiente = 'PRODUCAO'
     AND a.categoria = 'CATALOG' AND a."estadoHomologacao" = 'HOMOLOGADO'
   FOR SHARE OF c, p, l, a;
  IF NOT FOUND THEN
    RAISE EXCEPTION '[erp] confira a conexão e o parecer de produção do app Catálogo.' USING ERRCODE = 'check_violation';
  END IF;
  IF marca IS NOT NULL THEN
    PERFORM 1 FROM "Marca" m
      WHERE m.id = marca AND m."parceiroId" = NEW."parceiroId" AND m.ativa FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION '[erp] confira a marca da conexão do Catálogo.' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "IntegracaoConexaoModulo_catalog_concessao"
  BEFORE INSERT OR UPDATE OF estado ON "IntegracaoConexaoModulo"
  FOR EACH ROW WHEN (NEW.modulo = 'CATALOG' AND NEW.estado = 'AUTORIZADO')
  EXECUTE FUNCTION erp_catalog_confere_concessao();
REVOKE ALL ON FUNCTION erp_catalog_confere_concessao() FROM PUBLIC;
RESET search_path;
