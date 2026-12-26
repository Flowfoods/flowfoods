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
  CHECK (isfinite("criadaEm") AND isfinite("expiraEm") AND "expiraEm" > "criadaEm"),
  CHECK ("consumidaEm" IS NULL OR ("consumidaEm" >= "criadaEm" AND "consumidaEm" < "expiraEm" AND "revogadaEm" IS NULL)),
  CHECK ("revogadaEm" IS NULL OR (isfinite("revogadaEm") AND "revogadaEm" >= "criadaEm"))
);
CREATE INDEX "AutorizacaoLeituraCatalog_parceiroId_moduloId_idx" ON "AutorizacaoLeituraCatalog" ("parceiroId","moduloId");

CREATE FUNCTION erp_travar_autorizacao_leitura_catalog() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."consumidaEm" IS NOT NULL OR NEW."revogadaEm" IS NOT NULL OR NOT EXISTS (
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
  END IF;
END $$;
COMMIT;
