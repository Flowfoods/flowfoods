BEGIN;
-- A coleta mensal de Financial Events v3 pode percorrer até 1.000 páginas de 100 eventos.
-- A evidência e a tentativa precisam aceitar a mesma contagem na troca do coletor.
ALTER TABLE "IntegracaoEvidenciaEventosFinancial"
  DROP CONSTRAINT "IFE_amostra",
  ADD CONSTRAINT "IFE_amostra" CHECK (paginas BETWEEN 1 AND 1000 AND eventos BETWEEN 1 AND 100::bigint * paginas);

ALTER TABLE "IntegracaoTentativaFinancial"
  DROP CONSTRAINT "IFT_eventos",
  ADD CONSTRAINT "IFT_eventos" CHECK (eventos IS NULL OR eventos BETWEEN 0 AND 100000);
COMMIT;
