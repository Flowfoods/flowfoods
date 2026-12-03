BEGIN;

ALTER TABLE "OfertaCatalogFicha" ADD COLUMN "nomeProdutoPrincipalIfood" VARCHAR(200);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_tenant') THEN
    IF has_column_privilege('erp_tenant', '"OfertaCatalogFicha"', 'conteudoSha256', 'UPDATE') THEN
      GRANT UPDATE ("nomeProdutoPrincipalIfood") ON "OfertaCatalogFicha" TO erp_tenant;
    END IF;
  END IF;
END $$;

COMMIT;
