BEGIN;

CREATE TABLE "PwaSessaoEncerrada" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "expiraEm" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "PwaSessaoEncerrada_expiraEm_idx" ON "PwaSessaoEncerrada"("expiraEm");

CREATE TABLE "PwaAssinatura" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "area" TEXT NOT NULL,
  "usuarioId" TEXT NOT NULL,
  "parceiroId" TEXT,
  "sessaoId" TEXT NOT NULL,
  "provaAdmin" TEXT,
  "aparelhoHash" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "expiraEm" TIMESTAMP(3) NOT NULL,
  "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PwaAssinatura_area_check" CHECK (("area" = 'BARNEY' AND "parceiroId" IS NULL) OR ("area" = 'ERP' AND "parceiroId" IS NOT NULL))
);
CREATE UNIQUE INDEX "PwaAssinatura_endpoint_key" ON "PwaAssinatura"("endpoint");
CREATE UNIQUE INDEX "PwaAssinatura_aparelhoHash_key" ON "PwaAssinatura"("aparelhoHash");
CREATE INDEX "PwaAssinatura_area_parceiroId_expiraEm_idx" ON "PwaAssinatura"("area", "parceiroId", "expiraEm");

REVOKE ALL ON TABLE "PwaAssinatura", "PwaSessaoEncerrada" FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_tenant') THEN
    REVOKE ALL ON TABLE "PwaAssinatura", "PwaSessaoEncerrada" FROM erp_tenant;
  END IF;
END $$;

COMMIT;
