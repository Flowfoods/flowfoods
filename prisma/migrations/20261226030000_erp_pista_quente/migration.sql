-- ERP · "Pista quente" na validade por conservação — parte 2 de 2: a coluna da validade e as regras que já valiam para as
-- outras quatro conservações.
--
-- ADITIVA: uma coluna anulável em "Insumo" e em "FichaTecnica" ("validadePistaQuenteMin", em MINUTOS, como as outras). Toda
-- linha existente nasce com ela nula: nenhuma ficha, insumo, lote, abertura ou etiqueta muda de conservação, prazo ou custo.
--   - Faixa: 1 minuto a 730 dias (1.051.200 minutos), como as outras.
--   - "Insumo_validade_principal", "FichaTecnica_validade_principal" e "FichaTecnica_consumo_imediato_sem_validade" são
--     refeitos com a coluna nova (mesmo nome, mesma regra): havendo validade, a principal tem a sua; sem principal (ficha),
--     nenhuma; consumo imediato não convive com validade.
--   - O gatilho da abertura de lote passa a ler o prazo da pista quente do insumo.
--
-- Segura para superusuário e para dono NÃO-superusuário, com ou sem FORCE RLS: nenhum passo depende de SELECT sob RLS. Os
-- CHECKs refeitos entram NOT VALID e logo se tenta o VALIDATE (a coluna nova nasce nula e nenhuma linha usa PISTA_QUENTE,
-- então a regra nova aceita tudo o que a antiga aceitava); se reprovar, a migration avisa (WARNING) e o CHECK continua
-- valendo para toda escrita nova.

ALTER TABLE "Insumo" ADD COLUMN "validadePistaQuenteMin" INTEGER;
ALTER TABLE "FichaTecnica" ADD COLUMN "validadePistaQuenteMin" INTEGER;

ALTER TABLE "Insumo" ADD CONSTRAINT "Insumo_validadePistaQuente_faixa"
  CHECK ("validadePistaQuenteMin" IS NULL OR "validadePistaQuenteMin" BETWEEN 1 AND 1051200);
ALTER TABLE "FichaTecnica" ADD CONSTRAINT "FichaTecnica_validadePistaQuente_faixa"
  CHECK ("validadePistaQuenteMin" IS NULL OR "validadePistaQuenteMin" BETWEEN 1 AND 1051200);

-- Ficha: sem principal, nenhuma validade; com principal, ela tem validade. O COALESCE importa (CHECK que dá NULL passa).
ALTER TABLE "FichaTecnica" DROP CONSTRAINT IF EXISTS "FichaTecnica_validade_principal";
ALTER TABLE "FichaTecnica" ADD CONSTRAINT "FichaTecnica_validade_principal" CHECK (COALESCE(
  ("conservacao" IS NULL AND num_nonnulls("validadeSecoMin", "validadePistaFriaMin", "validadePistaQuenteMin", "validadeRefrigeradoMin", "validadeCongeladoMin") = 0)
  OR ("conservacao" = 'SECO' AND "validadeSecoMin" IS NOT NULL)
  OR ("conservacao" = 'PISTA_FRIA' AND "validadePistaFriaMin" IS NOT NULL)
  OR ("conservacao" = 'PISTA_QUENTE' AND "validadePistaQuenteMin" IS NOT NULL)
  OR ("conservacao" = 'REFRIGERADO' AND "validadeRefrigeradoMin" IS NOT NULL)
  OR ("conservacao" = 'CONGELADO' AND "validadeCongeladoMin" IS NOT NULL),
  false
)) NOT VALID;

-- Insumo: havendo alguma validade, a principal tem a sua.
ALTER TABLE "Insumo" DROP CONSTRAINT IF EXISTS "Insumo_validade_principal";
ALTER TABLE "Insumo" ADD CONSTRAINT "Insumo_validade_principal" CHECK (COALESCE(
  num_nonnulls("validadeSecoMin", "validadePistaFriaMin", "validadePistaQuenteMin", "validadeRefrigeradoMin", "validadeCongeladoMin") = 0
  OR ("conservacao" = 'SECO' AND "validadeSecoMin" IS NOT NULL)
  OR ("conservacao" = 'PISTA_FRIA' AND "validadePistaFriaMin" IS NOT NULL)
  OR ("conservacao" = 'PISTA_QUENTE' AND "validadePistaQuenteMin" IS NOT NULL)
  OR ("conservacao" = 'REFRIGERADO' AND "validadeRefrigeradoMin" IS NOT NULL)
  OR ("conservacao" = 'CONGELADO' AND "validadeCongeladoMin" IS NOT NULL),
  false
)) NOT VALID;

-- Consumo imediato (F4): só com a validade NÃO informada.
ALTER TABLE "FichaTecnica" DROP CONSTRAINT IF EXISTS "FichaTecnica_consumo_imediato_sem_validade";
ALTER TABLE "FichaTecnica" ADD CONSTRAINT "FichaTecnica_consumo_imediato_sem_validade" CHECK (
  NOT "consumoImediato"
  OR ("conservacao" IS NULL AND num_nonnulls("validadeSecoMin", "validadePistaFriaMin", "validadePistaQuenteMin", "validadeRefrigeradoMin", "validadeCongeladoMin") = 0)
) NOT VALID;

DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('FichaTecnica', 'FichaTecnica_validade_principal'),
    ('Insumo', 'Insumo_validade_principal'),
    ('FichaTecnica', 'FichaTecnica_consumo_imediato_sem_validade')
  ) AS x(tabela, nome) LOOP
    BEGIN
      EXECUTE format('ALTER TABLE %I VALIDATE CONSTRAINT %I', c.tabela, c.nome);
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'ERP pista quente: o CHECK % ficou NOT VALID (linha antiga em %, corrija e rode VALIDATE CONSTRAINT); vale para toda escrita nova.', c.nome, c.tabela;
    END;
  END LOOP;
END $$;

-- A abertura: o prazo é o do insumo na conservação escolhida, NAQUELA hora (nada inventado). Igual ao da 3.4, com a pista quente.
CREATE OR REPLACE FUNCTION "erp_abertura_de_lote_confere"() RETURNS trigger AS $$
DECLARE
  l RECORD;
  i RECORD;
  prazo integer;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION '[erp] a abertura registrada não muda nem some (AberturaDeLote_imutavel).' USING ERRCODE = 'check_violation';
  END IF;
  SELECT x."tipo"::text AS "tipo", x."validadeSecoMin", x."validadePistaFriaMin", x."validadePistaQuenteMin", x."validadeRefrigeradoMin", x."validadeCongeladoMin"
    INTO i FROM "Insumo" x WHERE x."parceiroId" = NEW."parceiroId" AND x."id" = NEW."insumoId";
  IF NOT FOUND OR i."tipo" = 'PRE_PREPARO' THEN
    RAISE EXCEPTION '[erp] só se abre embalagem de insumo comprado: o pré-preparo segue o lote produzido (AberturaDeLote_confere).' USING ERRCODE = 'check_violation';
  END IF;
  prazo := CASE NEW."conservacao"::text
    WHEN 'SECO' THEN i."validadeSecoMin"
    WHEN 'PISTA_FRIA' THEN i."validadePistaFriaMin"
    WHEN 'PISTA_QUENTE' THEN i."validadePistaQuenteMin"
    WHEN 'REFRIGERADO' THEN i."validadeRefrigeradoMin"
    WHEN 'CONGELADO' THEN i."validadeCongeladoMin"
  END;
  IF NEW."prazoAposAberturaMin" IS DISTINCT FROM prazo THEN
    RAISE EXCEPTION '[erp] o prazo da abertura é o prazo após abertura do insumo naquela conservação (AberturaDeLote_confere).' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."loteId" IS NOT NULL THEN
    SELECT x."lojaId", x."insumoId", x."vencimentoEm", x."codigo", x."marca" INTO l FROM "LoteDeInsumo" x WHERE x."parceiroId" = NEW."parceiroId" AND x."id" = NEW."loteId";
    IF NOT FOUND OR l."lojaId" <> NEW."lojaId" OR l."insumoId" <> NEW."insumoId"
       OR l."vencimentoEm" IS DISTINCT FROM NEW."vencimentoLoteEm" OR l."codigo" IS DISTINCT FROM NEW."codigoLoteSnapshot" OR l."marca" IS DISTINCT FROM NEW."marcaSnapshot" THEN
      RAISE EXCEPTION '[erp] a abertura é do lote da mesma loja e do mesmo insumo, com o vencimento dele (AberturaDeLote_confere).' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW."vencimentoLoteEm" IS NOT NULL OR NEW."codigoLoteSnapshot" IS NOT NULL OR NEW."marcaSnapshot" IS NOT NULL THEN
    RAISE EXCEPTION '[erp] sem lote, a abertura não tem vencimento, código nem marca (AberturaDeLote_confere).' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
