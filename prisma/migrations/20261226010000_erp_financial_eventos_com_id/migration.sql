-- NULL preserva leituras feitas antes da medição. Zero indica uma leitura sem UUID de lançamento.
ALTER TABLE "IntegracaoEvidenciaEventosFinancial"
  ADD COLUMN "eventosComId" INTEGER,
  ADD CONSTRAINT "IFE_eventos_com_id" CHECK ("eventosComId" BETWEEN 0 AND eventos);
