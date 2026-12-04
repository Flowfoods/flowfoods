BEGIN;
ALTER TABLE "ConsultaPeriodoReviewTest" ADD COLUMN "httpMerchant" integer CHECK ("httpMerchant" BETWEEN 100 AND 599),
  ADD COLUMN "retomarEm" timestamptz(3);
DO $$ BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"ConsultaPeriodoReviewTest"'::regclass) THEN
    GRANT UPDATE ("retomarEm","httpMerchant") ON "ConsultaPeriodoReviewTest" TO erp_tenant;
  END IF;
END $$;
COMMIT;
