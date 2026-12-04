BEGIN;
-- A pausa explícita vale somente para a mesma origem. Na gravação, a conexão protege a criação concorrente do vínculo opcional.
CREATE OR REPLACE FUNCTION erp_origens_review_test(loja text, bloquear boolean)
RETURNS TABLE ("lojaId" text,"conexaoId" text,"appId" text,"moduloId" text,"merchantId" text,"marcaId" text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE trava text := CASE WHEN bloquear THEN ' FOR SHARE OF p,l,m,a,h FOR UPDATE OF c' ELSE '' END;
DECLARE trava_marca text := CASE WHEN bloquear THEN ' FOR SHARE OF b' ELSE '' END;
DECLARE trava_merchant text := CASE WHEN bloquear THEN ' FOR SHARE OF g' ELSE '' END;
BEGIN
  RETURN QUERY EXECUTE '
    SELECT l.id,c.id,a.id,m.id,c."idExterno",c."marcaId"
      FROM "ParceiroFlow" p
      JOIN "Loja" l ON l."parceiroId"=p.id AND l.id=$1 AND l.ativa
      JOIN "LiberacaoDeModulo" h ON h."parceiroId"=p.id AND h.modulo=''integracao'' AND h.liberado
      JOIN "IntegracaoConexao" c ON c."parceiroId"=p.id AND c."lojaId"=l.id AND c.provedor=''IFOOD'' AND c.ambiente=''TEST'' AND c.estado=''ATIVA''
      JOIN "IntegracaoConexaoModulo" m ON m."parceiroId"=p.id AND m."conexaoId"=c.id AND m.modulo=''REVIEW'' AND m.estado IN (''AUTORIZADO'',''ATIVO'')
      JOIN "IntegracaoApp" a ON a.id=m."appId" AND a.provedor=''IFOOD'' AND a.ambiente=''TEST'' AND a.categoria=''TEST''
        AND ''REVIEW''=ANY(a.modulos) AND ''MERCHANT''=ANY(a.modulos)
      LEFT JOIN LATERAL (
        SELECT g.estado FROM "IntegracaoConexaoModulo" g WHERE g."parceiroId"=p.id AND g."conexaoId"=c.id
          AND g."appId"=a.id AND g.modulo=''MERCHANT'' ' || trava_merchant || '
      ) merchant ON true
     WHERE (merchant.estado IS NULL OR merchant.estado NOT IN (''PAUSADO'',''ERRO_PERMISSAO''))
       AND p.id=NULLIF(current_setting(''app.parceiro_id'',true),'''') AND p.status=''ATIVO'' AND p."homologacaoDeIntegracao"
       AND (c."marcaId" IS NULL OR EXISTS (SELECT 1 FROM "Marca" b WHERE b."parceiroId"=p.id AND b.id=c."marcaId" AND b.ativa' || trava_marca || '))
     LIMIT 2' || trava USING loja;
END $$;
-- Fixa o esquema efetivo da instalação antes de tabelas temporárias na função com privilégios do dono.
DO $$ BEGIN
  EXECUTE format('ALTER FUNCTION erp_origens_review_test(text,boolean) SET search_path TO pg_catalog,%I,pg_temp', current_schema());
END $$;
COMMIT;
