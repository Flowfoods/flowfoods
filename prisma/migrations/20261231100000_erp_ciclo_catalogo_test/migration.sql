BEGIN;
-- Uma reserva por parceiro e merchant, sem expiração do direito usado nem retomada de escrita.
CREATE TABLE "CicloCatalogoTest" (
  id text PRIMARY KEY,
  "parceiroId" text NOT NULL REFERENCES "ParceiroFlow"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "ofertaId" text NOT NULL, "usuarioId" text NOT NULL, "merchantId" text NOT NULL CHECK ("merchantId" = lower("merchantId")),
  CONSTRAINT "CicloCatalogoTest_oferta_fkey" FOREIGN KEY ("parceiroId","ofertaId")
    REFERENCES "OfertaCatalogFicha"("parceiroId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  plano text NOT NULL CHECK (plano ~ '^[0-9a-f]{64}$'),
  estado text NOT NULL DEFAULT 'PENDENTE',
  "solicitadoEm" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "iniciadoEm" timestamptz(3), "concluidoEm" timestamptz(3),
  passos jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(passos)='array' AND jsonb_array_length(passos)<=32),
  motivo text CHECK (motivo ~ '^[a-z0-9-]{1,64}$'),
  CHECK (estado IN ('PENDENTE','EXECUTANDO','BLOQUEADO','INCERTO','RESTAURADO','CONFIRMADO'))
);
CREATE UNIQUE INDEX "CicloCatalogoTest_parceiro_merchant_key" ON "CicloCatalogoTest"("parceiroId","merchantId");
CREATE INDEX "CicloCatalogoTest_fila_idx" ON "CicloCatalogoTest"("parceiroId",estado,"solicitadoEm");

-- Simetria da pilha de mudanças. Cada leitura deve seguir a intenção correspondente.
CREATE FUNCTION erp_catalogo_test_prova(p jsonb, completo boolean)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path FROM CURRENT AS $$
DECLARE n integer:=jsonb_array_length(p); i integer:=1; alvo integer; feitas integer:=0;
  voltou boolean:=false; falha boolean:=false; envio jsonb; leitura jsonb;
  inversa boolean; originais jsonb; ida text; volta text;
BEGIN
  IF n NOT BETWEEN 4 AND 18 OR mod(n,2)<>0 OR (completo AND n<>18)
    OR p->0->>'tipo' IS DISTINCT FROM 'INICIAL' OR p->-1->>'tipo' IS DISTINCT FROM 'FINAL'
    OR (p->0->>'hash' ~ '^[a-f0-9]{64}$') IS NOT TRUE OR p->0->>'hash' IS DISTINCT FROM p->-1->>'hash'
    OR jsonb_typeof(p->0->'inversa') IS DISTINCT FROM 'boolean' THEN RETURN false; END IF;
  inversa:=(p->0->>'inversa')::boolean;
  originais:=(p->0->>'estados')::jsonb;
  ida:=CASE WHEN inversa THEN 'AVAILABLE' ELSE 'UNAVAILABLE' END;
  volta:=CASE WHEN inversa THEN 'UNAVAILABLE' ELSE 'AVAILABLE' END;
  IF jsonb_array_length(originais) IS DISTINCT FROM 4 OR
     (SELECT count(DISTINCT v->>0) FROM jsonb_array_elements(originais) v)<>4 OR EXISTS (
       SELECT FROM jsonb_array_elements(originais) v WHERE
         (v->>0 ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS NOT TRUE
         OR jsonb_array_length(v->1) IS DISTINCT FROM 2
         OR (v->1->>0 IN ('AVAILABLE','UNAVAILABLE')) IS NOT TRUE
         OR COALESCE(v->1->>1,v->1->>0) IS DISTINCT FROM volta) THEN RETURN false; END IF;
  WHILE i<n-1 LOOP
    envio:=p->i; leitura:=p->(i+1); alvo:=(envio->>'indice')::integer;
    IF envio->>'tipo' IS DISTINCT FROM 'INTENCAO' OR leitura->>'tipo' IS DISTINCT FROM 'LEITURA'
      OR (alvo BETWEEN 0 AND 3) IS NOT TRUE OR envio->'indice' IS DISTINCT FROM leitura->'indice'
      OR envio->>'status' IS NULL THEN RETURN false; END IF;
    IF inversa THEN alvo:=3-alvo; END IF;
    IF envio->>'status'=ida THEN
      IF voltou OR alvo<>feitas THEN RETURN false; END IF;
      IF leitura->'mudou'='false' AND leitura->'aceito'='false' AND leitura->>'http' IN ('400','404','422') THEN
        voltou:=true; falha:=true; i:=i+2; CONTINUE;
      END IF;
      feitas:=feitas+1;
    ELSIF envio->>'status'=volta THEN
      voltou:=true; feitas:=feitas-1;
      IF alvo<>feitas THEN RETURN false; END IF;
    ELSE RETURN false;
    END IF;
    IF leitura->'mudou' IS DISTINCT FROM 'true'::jsonb OR leitura->'aceito' IS DISTINCT FROM 'true'::jsonb
      OR (leitura->>'http' IN ('200','201','202','204')) IS NOT TRUE THEN RETURN false; END IF;
    i:=i+2;
  END LOOP;
  RETURN feitas=0 AND voltou AND (NOT completo OR NOT falha);
END $$;

CREATE FUNCTION erp_ciclo_catalogo_test_guardar() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE n integer;
BEGIN
  IF NEW."parceiroId" IS DISTINCT FROM NULLIF(current_setting('app.parceiro_id',true),'') THEN
    RAISE EXCEPTION 'catalogo_test_parceiro' USING ERRCODE='check_violation';
  END IF;
  IF TG_OP='INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('c9:' || NEW."merchantId",0));
    IF NEW.estado<>'PENDENTE' OR NEW.passos<>'[]' OR NEW.motivo IS NOT NULL OR NEW."iniciadoEm" IS NOT NULL
      OR NEW."concluidoEm" IS NOT NULL OR NOT EXISTS (
        SELECT 1 FROM "OfertaCatalogFicha" f JOIN erp_catalog_origens_test() o ON
          (o."lojaId",o."conexaoId",o."appId",o."merchantId")=(f."lojaId",f."conexaoId",f."appId",f."merchantId")
          AND o."marcaId" IS NOT DISTINCT FROM f."marcaId"
        JOIN "GestaoCatalogTest" g ON g."parceiroId"=f."parceiroId" AND g."ofertaId"=f.id
          AND g."conexaoId"=f."conexaoId" AND g."consultaSha256"=f."consultaSha256"
        WHERE f."parceiroId"=NEW."parceiroId" AND f.id=NEW."ofertaId" AND f.atual AND f.ambiente='TEST'
          AND f."merchantId"=NEW."merchantId" AND g.etapa=17 AND g.estado='CONFIRMADO' AND g."usuarioId"=NEW."usuarioId"
          AND (SELECT count(*)=1 AND bool_and(m."appId"=f."appId" AND m."conexaoId"=f."conexaoId"
            AND m."merchantId"=f."merchantId" AND m."marcaId" IS NOT DISTINCT FROM f."marcaId")
            FROM erp_origens_cotacao_shipping_test(f."lojaId",NEW."usuarioId",true) m)
          AND NOT EXISTS (SELECT FROM "GestaoCatalogTest" ativo WHERE ativo."parceiroId"=NEW."parceiroId"
            AND ativo."conexaoId"=f."conexaoId" AND ativo.estado IN ('PENDENTE','EM_EXECUCAO'))
        FOR SHARE OF f
      ) OR EXISTS (SELECT FROM "CicloMerchantTest" WHERE "parceiroId"=NEW."parceiroId"
        AND lower("merchantId")=NEW."merchantId" AND situacao IN ('PENDENTE','RECUPERAR')) THEN
      RAISE EXCEPTION 'catalogo_test_indisponivel' USING ERRCODE='check_violation';
    END IF;
    NEW."solicitadoEm":=clock_timestamp();
    RETURN NEW;
  END IF;
  n:=jsonb_array_length(OLD.passos);
  IF (to_jsonb(NEW)-ARRAY['estado','passos','motivo','iniciadoEm','concluidoEm'])
    IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['estado','passos','motivo','iniciadoEm','concluidoEm']) OR
    OLD.estado NOT IN ('PENDENTE','EXECUTANDO') THEN
    RAISE EXCEPTION 'catalogo_test_imutavel' USING ERRCODE='check_violation';
  END IF;
  IF OLD.estado='PENDENTE' AND NEW.estado='EXECUTANDO' AND NEW.passos='[]' AND NEW.motivo IS NULL
    AND NEW."concluidoEm" IS NULL AND NEW."solicitadoEm">clock_timestamp()-interval '2 minutes' THEN
    NEW."iniciadoEm":=clock_timestamp();
    RETURN NEW;
  END IF;
  IF NEW."iniciadoEm" IS NOT DISTINCT FROM OLD."iniciadoEm" THEN
    IF OLD.estado='EXECUTANDO' AND NEW.estado='EXECUTANDO' AND NEW.motivo IS NULL AND NEW."concluidoEm" IS NULL
      AND jsonb_array_length(NEW.passos)=n+1 AND (NEW.passos - n)=OLD.passos AND jsonb_typeof(NEW.passos->n)='object'
      AND NEW."iniciadoEm">clock_timestamp()-interval '5 minutes' THEN
      RETURN NEW;
    END IF;
    IF NEW.passos=OLD.passos AND (
      (NEW.estado='BLOQUEADO' AND NEW.motivo IS NOT NULL AND NOT EXISTS (
        SELECT FROM jsonb_array_elements(OLD.passos) x WHERE x->>'tipo'='INTENCAO'))
      OR (OLD.estado='EXECUTANDO' AND NEW.estado='INCERTO' AND NEW.motivo IS NOT NULL)
      OR (OLD.estado='EXECUTANDO' AND NEW.estado IN ('RESTAURADO','CONFIRMADO')
        AND (NEW.estado='CONFIRMADO')=(NEW.motivo IS NULL) AND OLD.passos->-1->>'tipo'='FINAL'
        AND OLD."iniciadoEm">clock_timestamp()-interval '5 minutes'
        AND erp_catalogo_test_prova(OLD.passos,NEW.estado='CONFIRMADO'))) THEN
      NEW."concluidoEm":=clock_timestamp();
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'catalogo_test_transicao' USING ERRCODE='check_violation';
END $$;
CREATE TRIGGER "CicloCatalogoTest_valida" BEFORE INSERT OR UPDATE ON "CicloCatalogoTest"
  FOR EACH ROW EXECUTE FUNCTION erp_ciclo_catalogo_test_guardar();
CREATE TRIGGER "CicloCatalogoTest_nao_apaga" BEFORE DELETE ON "CicloCatalogoTest"
  FOR EACH ROW EXECUTE FUNCTION erp_integracao_so_inclusao();
CREATE TRIGGER "CicloCatalogoTest_sem_truncate" BEFORE TRUNCATE ON "CicloCatalogoTest"
  FOR EACH STATEMENT EXECUTE FUNCTION erp_integracao_so_inclusao();

-- Impede um novo ensaio da loja durante a reserva, sem tocar em pausas ou recuperações anteriores.
CREATE FUNCTION erp_ciclo_catalogo_test_exclusao() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE loja text;
BEGIN
  IF TG_TABLE_NAME='GestaoCatalogTest' THEN
    SELECT lower("merchantId") INTO loja FROM "OfertaCatalogFicha" WHERE id=NEW."ofertaId" AND "parceiroId"=NEW."parceiroId";
  ELSE
    loja:=lower(NEW."merchantId");
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('c9:' || loja,0));
  IF EXISTS (SELECT FROM "CicloCatalogoTest" WHERE "parceiroId"=NEW."parceiroId"
    AND "merchantId"=loja AND estado IN ('PENDENTE','EXECUTANDO','INCERTO')) THEN
    RAISE EXCEPTION 'catalogo_test_reservado' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "GestaoCatalogTest_reserva_catalogo" BEFORE INSERT ON "GestaoCatalogTest"
  FOR EACH ROW EXECUTE FUNCTION erp_ciclo_catalogo_test_exclusao();
CREATE TRIGGER "CicloMerchantTest_reserva_catalogo" BEFORE INSERT ON "CicloMerchantTest"
  FOR EACH ROW EXECUTE FUNCTION erp_ciclo_catalogo_test_exclusao();

REVOKE ALL ON FUNCTION erp_catalogo_test_prova(jsonb,boolean) FROM PUBLIC;
REVOKE ALL ON TABLE "CicloCatalogoTest" FROM PUBLIC;
REVOKE ALL ON FUNCTION erp_ciclo_catalogo_test_guardar(),erp_ciclo_catalogo_test_exclusao() FROM PUBLIC;
DO $$ BEGIN
  EXECUTE format('ALTER FUNCTION erp_ciclo_catalogo_test_guardar() SET search_path TO pg_catalog,%I,pg_temp',current_schema());
  EXECUTE format('ALTER FUNCTION erp_ciclo_catalogo_test_exclusao() SET search_path TO pg_catalog,%I,pg_temp',current_schema());
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='"CicloMerchantTest"'::regclass) THEN
    ALTER TABLE "CicloCatalogoTest" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "CicloCatalogoTest" FORCE ROW LEVEL SECURITY;
    CREATE POLICY "CicloCatalogoTest_do_parceiro" ON "CicloCatalogoTest" FOR ALL TO erp_tenant
      USING ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''))
      WITH CHECK ("parceiroId"=NULLIF(current_setting('app.parceiro_id',true),''));
    GRANT EXECUTE ON FUNCTION erp_catalogo_test_prova(jsonb,boolean) TO erp_tenant;
    GRANT SELECT,INSERT,UPDATE (estado,passos,motivo) ON "CicloCatalogoTest" TO erp_tenant;
    GRANT EXECUTE ON FUNCTION erp_ciclo_catalogo_test_guardar(),erp_ciclo_catalogo_test_exclusao() TO erp_tenant;
  END IF;
END $$;
COMMIT;
