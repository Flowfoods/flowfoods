BEGIN;
-- Somente listagem de catálogos. A concessão do provedor não cria esta decisão de uso único.
CREATE TABLE "AutorizacaoLeituraCatalog" (
  id text PRIMARY KEY,
  "parceiroId" text NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "moduloId" text NOT NULL,
  "origemSha256" char(64) NOT NULL CHECK ("origemSha256" ~ '^[0-9a-f]{64}$'),
  "autorId" text NOT NULL CHECK (length(btrim("autorId")) BETWEEN 1 AND 128),
  "criadaEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiraEm" timestamptz(3) NOT NULL,
  "consumidaEm" timestamptz(3),
  "revogadaEm" timestamptz(3),
  CONSTRAINT "ALC_modulo_fk" FOREIGN KEY ("parceiroId","moduloId")
    REFERENCES "IntegracaoConexaoModulo"("parceiroId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  UNIQUE ("parceiroId",id),
  CHECK (isfinite("criadaEm") AND isfinite("expiraEm") AND "expiraEm" > "criadaEm"
    AND "expiraEm" <= "criadaEm" + interval '15 minutes'),
  CHECK ("consumidaEm" IS NULL OR ("consumidaEm" >= "criadaEm" AND "consumidaEm" < "expiraEm" AND "revogadaEm" IS NULL)),
  CHECK ("revogadaEm" IS NULL OR (isfinite("revogadaEm") AND "revogadaEm" >= "criadaEm"))
);
CREATE INDEX "AutorizacaoLeituraCatalog_parceiroId_moduloId_idx" ON "AutorizacaoLeituraCatalog" ("parceiroId","moduloId");

-- O parecer é global. Só a função lê o app e mantém as travas até a decisão ser gravada.
-- O módulo já está travado pelo emissor. As revisões são instantes UTC do Prisma em milissegundos.
DO $$ BEGIN EXECUTE format('SET LOCAL search_path = %I, pg_temp', current_schema()); END $$;
CREATE FUNCTION erp_catalog_confere_emissao(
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

CREATE FUNCTION erp_travar_autorizacao_leitura_catalog() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."criadaEm" > clock_timestamp()::timestamptz(3)
      OR NEW."consumidaEm" IS NOT NULL OR NEW."revogadaEm" IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM "IntegracaoConexaoModulo" m WHERE m.id = NEW."moduloId"
        AND m."parceiroId" = NEW."parceiroId" AND m.modulo = 'CATALOG' AND m.estado = 'AUTORIZADO'
    ) THEN RAISE EXCEPTION 'Autorização de leitura de catálogo inválida.'; END IF;
  ELSIF OLD."consumidaEm" IS NOT NULL OR OLD."revogadaEm" IS NOT NULL
    OR num_nonnulls(NEW."consumidaEm", NEW."revogadaEm") <> 1
    OR (to_jsonb(NEW) - 'consumidaEm' - 'revogadaEm') IS DISTINCT FROM
       (to_jsonb(OLD) - 'consumidaEm' - 'revogadaEm') THEN
    RAISE EXCEPTION 'Uma autorização de catálogo só pode ser consumida ou revogada uma vez.';
  ELSIF NEW."consumidaEm" IS NOT NULL THEN
    NEW."consumidaEm" := clock_timestamp();
  ELSE
    NEW."revogadaEm" := clock_timestamp();
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "ALC_uso" BEFORE INSERT OR UPDATE ON "AutorizacaoLeituraCatalog"
  FOR EACH ROW EXECUTE FUNCTION erp_travar_autorizacao_leitura_catalog();
CREATE TRIGGER "ALC_preservar" BEFORE DELETE ON "AutorizacaoLeituraCatalog"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "ALC_sem_truncate" BEFORE TRUNCATE ON "AutorizacaoLeituraCatalog"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();

REVOKE ALL ON "AutorizacaoLeituraCatalog" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='erp_tenant') THEN
    REVOKE ALL ON "AutorizacaoLeituraCatalog" FROM erp_tenant;
  END IF;
  IF (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('"Loja"')) THEN
    ALTER TABLE "AutorizacaoLeituraCatalog" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "AutorizacaoLeituraCatalog" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "ALC_parceiro" ON "AutorizacaoLeituraCatalog" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT, INSERT, UPDATE ("consumidaEm","revogadaEm") ON "AutorizacaoLeituraCatalog" TO erp_tenant;
    GRANT EXECUTE ON FUNCTION erp_catalog_confere_emissao(text,text,bigint,bigint,bigint) TO erp_tenant;
  END IF;
END $$;
COMMIT;
