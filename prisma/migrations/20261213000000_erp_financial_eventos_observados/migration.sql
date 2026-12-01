BEGIN;
-- Uma linha representa somente a observação de Financial Events v3 em produção.
CREATE TABLE "IntegracaoEvidenciaEventosFinancial" (
  id text PRIMARY KEY,
  "parceiroId" text NOT NULL, "lojaId" text NOT NULL, "marcaId" text,
  "conexaoId" text NOT NULL, "moduloId" text NOT NULL, "appId" text NOT NULL,
  "revisaoApp" timestamp(3) NOT NULL, "revisaoModulo" timestamp(3) NOT NULL,
  "origemSha256" text NOT NULL, competencia text NOT NULL, "observadoEm" timestamptz(3) NOT NULL,
  paginas integer NOT NULL, eventos integer NOT NULL, "impactoCentavos" text, pendencias text[] NOT NULL,
  "reciboSha256" text NOT NULL,
  CONSTRAINT "IFE_parceiro_fk" FOREIGN KEY ("parceiroId") REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "IFE_loja_fk" FOREIGN KEY ("parceiroId","lojaId") REFERENCES "Loja"("parceiroId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "IFE_marca_fk" FOREIGN KEY ("parceiroId","marcaId") REFERENCES "Marca"("parceiroId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "IFE_conexao_fk" FOREIGN KEY ("parceiroId","lojaId","conexaoId") REFERENCES "IntegracaoConexao"("parceiroId","lojaId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "IFE_modulo_fk" FOREIGN KEY ("parceiroId","moduloId") REFERENCES "IntegracaoConexaoModulo"("parceiroId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "IFE_mes" CHECK (competencia ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND left(competencia,4)<>'0000'),
  CONSTRAINT "IFE_escopo" CHECK ("origemSha256" ~ '^[0-9a-f]{64}$' AND "reciboSha256" ~ '^[0-9a-f]{64}$' AND isfinite("observadoEm")),
  CONSTRAINT "IFE_amostra" CHECK (paginas BETWEEN 1 AND 100 AND eventos BETWEEN 1 AND 100::bigint * paginas),
  CONSTRAINT "IFE_pendencias" CHECK (cardinality(pendencias) <= 4 AND array_position(pendencias,NULL) IS NULL
    AND pendencias <@ ARRAY['MOEDA_NAO_COMPROVADA','PRODUTO_INCOMPATIVEL','IMPACTO_EVENTO_DESCONHECIDO','VALOR_EVENTO_DESCONHECIDO']),
  CONSTRAINT "IFE_impacto" CHECK (("impactoCentavos" IS NULL) = (cardinality(pendencias) > 0)
    AND ("impactoCentavos" IS NULL OR "impactoCentavos" ~ '^(0|-?[1-9][0-9]{0,99})$'))
);
CREATE UNIQUE INDEX "IFE_recibo_key" ON "IntegracaoEvidenciaEventosFinancial" ("parceiroId","conexaoId",competencia,"reciboSha256");
CREATE INDEX "IFE_loja_mes_idx" ON "IntegracaoEvidenciaEventosFinancial" ("parceiroId","lojaId",competencia,"conexaoId","marcaId","observadoEm" DESC,id DESC);

DO $$ BEGIN EXECUTE format('SET search_path = %I, pg_temp', current_schema()); END $$;

-- O papel da rede não tem acesso ao cadastro global de apps. A consulta devolve
-- somente as origens autorizadas de uma loja do parceiro da transação.
CREATE FUNCTION erp_origens_evidencia_financial(loja_alvo text) RETURNS TABLE (
  "conexaoId" text, "marcaId" text, "moduloId" text, "appId" text, "revisaoApp" timestamp, "revisaoModulo" timestamp,
  "origemSha256" text, "nomeConexao" text, "nomeMarca" text
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path FROM CURRENT AS $$
  SELECT c.id,c."marcaId",m.id,a.id,a."atualizadoEm",m."atualizadoEm",
    encode(sha256(convert_to(array_to_json(ARRAY[p.id,c.id,a.id,lower(btrim(c."idExterno"))])::text,'UTF8')),'hex'), c."nomeExterno",marca.nome
  FROM "ParceiroFlow" p
  JOIN "LiberacaoDeModulo" lib ON lib."parceiroId"=p.id AND lib.modulo='integracao' AND lib.liberado
  JOIN "Loja" l ON l."parceiroId"=p.id AND l.id=loja_alvo AND l.ativa
  JOIN "IntegracaoConexao" c ON c."parceiroId"=p.id AND c."lojaId"=l.id
  JOIN "IntegracaoConexaoModulo" m ON m."parceiroId"=p.id AND m."conexaoId"=c.id AND m.modulo='FINANCIAL'
  JOIN "IntegracaoApp" a ON a.id=m."appId"
  LEFT JOIN "Marca" marca ON marca."parceiroId"=p.id AND marca.id=c."marcaId"
  WHERE p.id=NULLIF(current_setting('app.parceiro_id',true),'') AND p.status='ATIVO' AND NOT p."homologacaoDeIntegracao"
    AND c.provedor='IFOOD' AND c.ambiente='PRODUCAO' AND c.estado='ATIVA' AND (c."marcaId" IS NULL OR marca.ativa)
    AND m.estado IN ('AUTORIZADO','ATIVO') AND a.provedor='IFOOD' AND a.ambiente='PRODUCAO' AND a.categoria='FINANCAS'
    AND a."estadoHomologacao"='HOMOLOGADO' AND a."nomeDoSegredo"='IFOOD_FIN_CLIENT_SECRET'
    AND cardinality(a.modulos)=2 AND 'FINANCIAL'=ANY(a.modulos) AND 'MERCHANT'=ANY(a.modulos)
    AND NOT EXISTS (SELECT 1 FROM "IntegracaoConexaoModulo" pre WHERE pre."parceiroId"=p.id AND pre."conexaoId"=c.id
      AND pre."appId"=a.id AND pre.modulo='MERCHANT' AND pre.estado IN ('PAUSADO','ERRO_PERMISSAO'))
$$;

CREATE FUNCTION erp_financial_validar_evidencia_eventos() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW."parceiroId" IS DISTINCT FROM NULLIF(current_setting('app.parceiro_id',true),'') THEN
    RAISE EXCEPTION 'erp_financial_origem_alterada' USING ERRCODE='check_violation';
  END IF;
  -- Somente regravações de evidência desta conexão aguardam umas às outras.
  -- Nas linhas da operação do gerente, NOWAIT cede a vez a uma mudança em curso.
  PERFORM pg_advisory_xact_lock(hashtextextended('financial-evidencia:' || NEW."conexaoId", 0));
  -- FOR UPDATE impede a criação de um vínculo MERCHANT enquanto conferimos a origem.
  PERFORM 1 FROM "IntegracaoConexao" c WHERE c."parceiroId"=NEW."parceiroId" AND c.id=NEW."conexaoId" FOR UPDATE NOWAIT;
  PERFORM 1 FROM "IntegracaoConexaoModulo" m WHERE m."parceiroId"=NEW."parceiroId" AND m."conexaoId"=NEW."conexaoId"
    AND m."appId"=NEW."appId" AND m.modulo IN ('MERCHANT','FINANCIAL') ORDER BY m.id FOR SHARE NOWAIT;
  PERFORM 1 FROM "ParceiroFlow" p
    JOIN "Loja" l ON l."parceiroId"=p.id AND l.id=NEW."lojaId"
    JOIN "LiberacaoDeModulo" lib ON lib."parceiroId"=p.id AND lib.modulo='integracao'
    JOIN "IntegracaoApp" a ON a.id=NEW."appId"
    WHERE p.id=NEW."parceiroId" FOR SHARE OF p,l,lib,a NOWAIT;
  IF NEW."marcaId" IS NOT NULL THEN
    PERFORM 1 FROM "Marca" WHERE "parceiroId"=NEW."parceiroId" AND id=NEW."marcaId" FOR SHARE NOWAIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM erp_origens_evidencia_financial(NEW."lojaId") o
    WHERE o."conexaoId"=NEW."conexaoId" AND o."moduloId"=NEW."moduloId" AND o."appId"=NEW."appId"
      AND o."marcaId" IS NOT DISTINCT FROM NEW."marcaId" AND o."origemSha256"=NEW."origemSha256"
      AND o."revisaoApp"=NEW."revisaoApp" AND o."revisaoModulo"=NEW."revisaoModulo") THEN
    RAISE EXCEPTION 'erp_financial_origem_alterada' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
EXCEPTION WHEN lock_not_available THEN
  RAISE EXCEPTION 'erp_financial_origem_ocupada' USING ERRCODE='lock_not_available';
END $$;
CREATE TRIGGER "IFE_origem" BEFORE INSERT ON "IntegracaoEvidenciaEventosFinancial" FOR EACH ROW EXECUTE FUNCTION erp_financial_validar_evidencia_eventos();
CREATE TRIGGER "IFE_imutavel" BEFORE UPDATE OR DELETE ON "IntegracaoEvidenciaEventosFinancial" FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "IFE_sem_truncate" BEFORE TRUNCATE ON "IntegracaoEvidenciaEventosFinancial" FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();
REVOKE ALL ON FUNCTION erp_origens_evidencia_financial(text), erp_financial_validar_evidencia_eventos() FROM PUBLIC;
REVOKE ALL ON "IntegracaoEvidenciaEventosFinancial" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='erp_tenant') THEN
    REVOKE ALL ON "IntegracaoEvidenciaEventosFinancial" FROM erp_tenant;
  END IF;
  IF (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('"Loja"')) THEN
    ALTER TABLE "IntegracaoEvidenciaEventosFinancial" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "IntegracaoEvidenciaEventosFinancial" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "IFE_parceiro" ON "IntegracaoEvidenciaEventosFinancial" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT SELECT,INSERT ON "IntegracaoEvidenciaEventosFinancial" TO erp_tenant;
    GRANT EXECUTE ON FUNCTION erp_origens_evidencia_financial(text) TO erp_tenant;
  END IF;
END $$;
RESET search_path;
COMMIT;
