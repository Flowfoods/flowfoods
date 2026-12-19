/**
 * Conferência pós-deploy das migrations `20261025000000_erp_faturamento` (2.1),
 * `20261026000000_erp_dre_despesas` (2.2a), `20261027000000_erp_dre_fechamento` (2.2b), `20261028000000_erp_cmv` (2.3),
 * `20261029000000_erp_producao` (3.1), `20261030000000_erp_lista_do_dia` (3.2), `20261031000000_erp_producao_equipe` (3.3) e
 * `20261101000000_erp_insumo_categorias` (I.1a), `20261102000000_erp_insumo_clareza` + `20261102010000_erp_insumo_conservacao_confirmada` (I.1b) e
 * `20261103000000_erp_cmv_categorias` (I.2a) + `20261103010000_erp_cmv_categorias_endurecimento` e `20261104000000_erp_cmv_real_categorias` (I.2b)
 * e `20261105000000_erp_fornecedor_cadastro` (F.1a: cadastro do fornecedor e CNPJ da loja), `20261106000000_erp_documento_fiscal` (F.1b)
 * e `20261107000000_erp_relatorio_compras` (L.2: dois índices da nota de compra) e `20261110000000_erp_etiquetas` (3.4: a emissão da
 * etiqueta, os pedidos de impressão, o lote do fornecedor e a abertura da embalagem).
 *
 *   npm run erp:conferir-migracao
 *
 * As migrations são tolerantes a linha antiga: CHECK que alguma linha viola fica NOT
 * VALID e o índice único do grão humano não é criado se houver duplicidade, e
 * avisa só com WARNING no terminal de quem rodou (o log do deploy automático
 * não mostra). Este script lê o catálogo do Postgres (pg_constraint, pg_index:
 * não passam pela RLS) e lista o que ficou pendente. Sai com código 1 se houver
 * pendência, 0 se estiver tudo no lugar. Só leitura.
 *
 * Para resolver: corrija as linhas e rode `ALTER TABLE "<tabela>" VALIDATE
 * CONSTRAINT "<nome>";` (e o CREATE UNIQUE INDEX da migration, se faltar).
 */

import { PrismaClient } from '@prisma/client';
import { documentoValido, formatarDocumento } from '../src/lib/erp/compra-campos';
import { doParceiro } from '../src/lib/erp/tenant';

export const CHECKS_DA_2_1 = [
  ['FaturamentoLancamento', 'FaturamentoLancamento_valor_teto'],
  ['FaturamentoLancamento', 'FaturamentoLancamento_pedidos_teto'],
  ['FaturamentoLancamento', 'FaturamentoLancamento_clientes_teto'],
  ['FaturamentoLancamento', 'FaturamentoLancamento_valor_tem_pedido'],
  ['FaturamentoLancamento', 'FaturamentoLancamento_data_minima'],
  ['FaturamentoLancamento', 'FaturamentoLancamento_chave_do_espaco'],
  ['FaturamentoLancamento', 'FaturamentoLancamento_integracao_tem_ref'],
  ['FaturamentoLancamento', 'FaturamentoLancamento_textos_curtos'],
  ['Loja', 'Loja_canais_ao_menos_um'],
] as const;

export const INDICE_DO_GRAO = 'FaturamentoLancamento_grao_humano';
export const CHECK_DA_META_SEM_TAXA = 'CanalConfig_taxa_pendente_coerente';
export const CHECK_DAS_FAIXAS_DE_CMV = 'CanalConfig_farol_conjunto_valido';
export const CHECK_DO_ENVIO_DA_FICHA = 'FichaTecnica_envio_conjunto_valido';
export const CHECK_DOS_CLIENTES_DO_FATURAMENTO = 'FaturamentoLancamento_clientes_humanos';

/** INT-1.7A: a coluna antiga obrigatória continua válida em snapshots anteriores. */
export async function conferirClientesDoFaturamento(db: Pick<PrismaClient, '$queryRaw'>): Promise<string[]> {
  const colunas = await db.$queryRaw<{ tipo: string; nula: string; padrao: string | null }[]>`
    SELECT data_type AS tipo,is_nullable AS nula,column_default AS padrao
    FROM information_schema.columns WHERE table_schema=current_schema()
      AND table_name='FaturamentoLancamento' AND column_name='clientes'`;
  const checks = await db.$queryRaw<{ validado: boolean; tipo: string; expressao: string }[]>`
    SELECT c.convalidated AS validado,c.contype::text AS tipo,pg_get_expr(c.conbin,c.conrelid) AS expressao
    FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname=current_schema() AND t.relname='FaturamentoLancamento' AND c.conname=${CHECK_DOS_CLIENTES_DO_FATURAMENTO}`;
  let aplicada = colunas.some(c => c.nula === 'YES') || checks.length > 0;
  if (!aplicada) {
    const registro = await db.$queryRaw<{ tem: boolean }[]>`SELECT to_regclass('_prisma_migrations') IS NOT NULL AS tem`;
    if (registro[0]?.tem) {
      const linhas = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "_prisma_migrations"
        WHERE migration_name='20261124000000_erp_faturamento_clientes_ausentes' AND rolled_back_at IS NULL`;
      aplicada = (linhas[0]?.n ?? 0) > 0;
    }
  }
  if (!aplicada) return [];
  const pendencias: string[] = [];
  if (!colunas.some(c => c.tipo === 'integer' && c.nula === 'YES' && c.padrao === null)) {
    pendencias.push('INT-1.7A: coluna FaturamentoLancamento.clientes deve ser INTEGER nullable sem default.');
  }
  // Expressão de catálogo exata: um OR permissivo ou outro enum não preserva
  // a obrigação dos lançamentos humanos, mesmo que o nome do CHECK seja igual.
  const esperado = `((origem = 'INTEGRACAO'::"OrigemDado") OR (clientes IS NOT NULL))`;
  const normalizar = (s: string) => s.replace(/\s+/g, ' ').trim();
  if (!checks.some(c => c.validado && c.tipo === 'c' && normalizar(c.expressao) === esperado)) {
    pendencias.push(`INT-1.7A: CHECK ${CHECK_DOS_CLIENTES_DO_FATURAMENTO} ausente, NOT VALID ou incorreto.`);
  }
  return pendencias;
}

const CHECKS_DA_PISTA_QUENTE = [
  ['Insumo', 'Insumo_validade_principal'],
  ['FichaTecnica', 'FichaTecnica_validade_principal'],
  ['FichaTecnica', 'FichaTecnica_consumo_imediato_sem_validade'],
  ['Insumo', 'Insumo_validadePistaQuente_faixa'],
  ['FichaTecnica', 'FichaTecnica_validadePistaQuente_faixa'],
] as const;

/** Os três CHECKs refeitos mantêm os nomes antigos. Só conta a versão que inclui a nova coluna. */
async function conferirPistaQuente(db: Pick<PrismaClient, '$queryRaw'>): Promise<string[]> {
  const checks = await db.$queryRaw<{ tabela: string; nome: string | null; validado: boolean | null }[]>`
    SELECT t.relname AS tabela, c.conname AS nome, c.convalidated AS validado
    FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
    JOIN pg_attribute a ON a.attrelid=t.oid AND a.attname='validadePistaQuenteMin' AND NOT a.attisdropped
    LEFT JOIN pg_constraint c ON c.conrelid=t.oid AND c.contype='c' AND a.attnum=ANY(c.conkey)
    WHERE n.nspname=current_schema() AND t.relname IN ('Insumo','FichaTecnica')`;
  // As duas colunas ainda não existem nos bancos anteriores à segunda migration.
  if (!checks.length) {
    const [registro] = await db.$queryRaw<{ existe: boolean }[]>`SELECT to_regclass(format('%I._prisma_migrations', current_schema())) IS NOT NULL AS existe`;
    if (!registro?.existe) return [];
    const [m] = await db.$queryRaw<{ aplicada: boolean }[]>`SELECT EXISTS (SELECT 1 FROM "_prisma_migrations"
      WHERE migration_name='20261226030000_erp_pista_quente' AND rolled_back_at IS NULL) AS aplicada`;
    if (!m?.aplicada) return [];
  }
  const pendencias: string[] = [];
  for (const [tabela, nome] of CHECKS_DA_PISTA_QUENTE) {
    const check = checks.find(c => c.tabela === tabela && c.nome === nome);
    if (!check) pendencias.push(`Pista quente: CHECK ${nome} ausente ou sem a coluna ${tabela}.validadePistaQuenteMin.`);
    else if (!check.validado) pendencias.push(`CHECK ${nome} ficou NOT VALID. Corrija os dados antigos e rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
  }
  return pendencias;
}

/** 3C aditiva: não acusa ausência da fase em snapshots históricos. */
export async function conferirEnvioDaFicha(db: Pick<PrismaClient, '$queryRaw'>): Promise<string[]> {
  const pendencias: string[] = [];
  const colunas = await db.$queryRaw<{ nome: string; tipo: string; nula: string; padrao: string | null }[]>`
    SELECT column_name AS nome,data_type AS tipo,is_nullable AS nula,column_default AS padrao
    FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='FichaTecnica'
      AND column_name IN ('chaveEnvio','hashEnvio')`;
  let aplicada = colunas.length > 0;
  if (!aplicada) {
    const marca = await db.$queryRaw<{ tem: boolean }[]>`SELECT to_regclass('_prisma_migrations') IS NOT NULL AS tem`;
    if (marca[0]?.tem) {
      const rows = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE migration_name='20261122000000_erp_ficha_envio' AND rolled_back_at IS NULL`;
      aplicada = (rows[0]?.n ?? 0) > 0;
    }
  }
  if (!aplicada) return pendencias;
  for (const nome of ['chaveEnvio', 'hashEnvio']) if (!colunas.some(c => c.nome === nome && c.tipo === 'text' && c.nula === 'YES' && c.padrao === null)) pendencias.push(`3C: coluna FichaTecnica.${nome} deve ser TEXT nullable sem default.`);
  const checks = await db.$queryRaw<{ validado: boolean; tipo: string; definicao: string }[]>`
    SELECT c.convalidated AS validado,c.contype::text AS tipo,pg_get_constraintdef(c.oid) AS definicao
    FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname=current_schema() AND t.relname='FichaTecnica' AND c.conname=${CHECK_DO_ENVIO_DA_FICHA}`;
  // pg_get_constraintdef é canônico: preservar agrupamento e caixa dos literais
  // impede aceitar uma regex diferente ou um OR que permita conjunto parcial.
  const normalizar = (s: string) => s.replace(/\s+/g, ' ').trim();
  const esperado = `CHECK (((("chaveEnvio" IS NULL) AND ("hashEnvio" IS NULL)) OR (("chaveEnvio" IS NOT NULL) AND ("hashEnvio" IS NOT NULL) AND ("chaveEnvio" ~ '^[0-9a-f]{40}$'::text) AND ("hashEnvio" ~ '^[0-9a-f]{64}$'::text))))`;
  if (!checks.some(c => c.validado && c.tipo === 'c' && normalizar(c.definicao) === normalizar(esperado))) pendencias.push(`3C: CHECK ${CHECK_DO_ENVIO_DA_FICHA} ausente, NOT VALID ou incorreto.`);
  const indices = await db.$queryRaw<{ valido: boolean; pronto: boolean; unico: boolean; parcial: boolean; expressao: boolean; colunas: string[] }[]>`
    SELECT i.indisvalid AS valido,i.indisready AS pronto,i.indisunique AS unico,i.indpred IS NOT NULL AS parcial,i.indexprs IS NOT NULL AS expressao,
      ARRAY(SELECT a.attname FROM unnest(i.indkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.num ORDER BY k.ord) AS colunas
    FROM pg_index i JOIN pg_class idx ON idx.oid=i.indexrelid JOIN pg_class t ON t.oid=i.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname=current_schema() AND t.relname='FichaTecnica' AND idx.relname='FichaTecnica_parceiroId_chaveEnvio_key'`;
  if (!indices.some(i => i.valido && i.pronto && i.unico && !i.parcial && !i.expressao && JSON.stringify(i.colunas) === '["parceiroId","chaveEnvio"]')) pendencias.push('3C: índice único de FichaTecnica por parceiro/chaveEnvio ausente ou incorreto.');
  const triggers = await db.$queryRaw<{ tipo: number; habilitado: string; funcao: string; seguranca: boolean; configuracoes: string[] | null; fonte: string }[]>`
    SELECT tr.tgtype::int AS tipo,tr.tgenabled::text AS habilitado,p.proname AS funcao,p.prosecdef AS seguranca,p.proconfig AS configuracoes,p.prosrc AS fonte
    FROM pg_trigger tr JOIN pg_class t ON t.oid=tr.tgrelid JOIN pg_namespace n ON n.oid=t.relnamespace JOIN pg_proc p ON p.oid=tr.tgfoid
    WHERE n.nspname=current_schema() AND t.relname='FichaTecnica' AND tr.tgname='FichaTecnica_envio_imutavel' AND NOT tr.tgisinternal`;
  const corpo = `BEGIN IF NEW."chaveEnvio" IS DISTINCT FROM OLD."chaveEnvio" OR NEW."hashEnvio" IS DISTINCT FROM OLD."hashEnvio" THEN RAISE EXCEPTION 'A identidade do envio da ficha não muda.' USING ERRCODE = '23514'; END IF; RETURN NEW; END;`;
  const semEspacos = (s: string) => s.replace(/\s+/g, ' ').trim();
  if (!triggers.some(t => t.tipo === 19 && t.habilitado === 'O' && t.funcao === 'erp_ficha_envio_imutavel' && !t.seguranca && t.configuracoes?.includes('search_path=pg_catalog') && semEspacos(t.fonte) === semEspacos(corpo))) pendencias.push('3C: gatilho FichaTecnica_envio_imutavel ausente ou incorreto.');
  return pendencias;
}

/** Colunas aditivas; o catálogo da fase anterior continua sendo um snapshot válido. */
export async function conferirFaixasDeCmv(db: Pick<PrismaClient, '$queryRaw'>): Promise<string[]> {
  const pendencias: string[] = [];
  const colunas = await db.$queryRaw<{ nome: string; tipo: string; nula: string; padrao: string | null }[]>`
    SELECT column_name AS nome,data_type AS tipo,is_nullable AS nula,column_default AS padrao
    FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='CanalConfig'
    AND column_name IN ('farolABp','farolBBp','farolCBp','farolDBp')`;
  let aplicada = colunas.length > 0;
  if (!aplicada) {
    const marca = await db.$queryRaw<{ tem: boolean }[]>`SELECT to_regclass('_prisma_migrations') IS NOT NULL AS tem`;
    if (marca[0]?.tem) {
      const r = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE migration_name='20261121000000_erp_cmv_faixas' AND rolled_back_at IS NULL`;
      aplicada = (r[0]?.n ?? 0) > 0;
    }
  }
  if (!aplicada) return pendencias;
  for (const nome of ['farolABp','farolBBp','farolCBp','farolDBp']) {
    if (!colunas.some(c => c.nome === nome && c.tipo === 'integer' && c.nula === 'YES' && c.padrao === null)) pendencias.push(`3B: coluna CanalConfig.${nome} deve ser INTEGER nullable sem default.`);
  }
  const checks = await db.$queryRaw<{ validado: boolean; tipo: string; definicao: string }[]>`
    SELECT c.convalidated AS validado,c.contype::text AS tipo,pg_get_constraintdef(c.oid) AS definicao
    FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname=current_schema() AND t.relname='CanalConfig' AND c.conname=${CHECK_DAS_FAIXAS_DE_CMV}`;
  const check = checks[0];
  if (!check || !check.validado || check.tipo !== 'c') pendencias.push(`3B: CHECK ${CHECK_DAS_FAIXAS_DE_CMV} ausente ou NOT VALID.`);
  const normalizar = (s: string) => s.replace(/\s+|\(|\)/g, '').toLowerCase();
  const esperado = `CHECK (("farolABp" IS NULL AND "farolBBp" IS NULL AND "farolCBp" IS NULL AND "farolDBp" IS NULL)
    OR ("farolABp" IS NOT NULL AND "farolBBp" IS NOT NULL AND "farolCBp" IS NOT NULL AND "farolDBp" IS NOT NULL
      AND "farolABp" >= 0 AND "farolABp" < "farolBBp" AND "farolBBp" < "farolCBp" AND "farolCBp" < "farolDBp" AND "farolDBp" <= 2000000000))`;
  if (check && normalizar(check.definicao) !== normalizar(esperado)) pendencias.push(`3B: CHECK ${CHECK_DAS_FAIXAS_DE_CMV} tem definição incorreta.`);
  return pendencias;
}

export const CHECKS_DA_FICHA_3A = [
  ['SecaoFicha', 'SecaoFicha_nome_valido'], ['SecaoFicha', 'SecaoFicha_nomeChave_coerente'],
  ['SubsecaoFicha', 'SubsecaoFicha_nome_valido'], ['SubsecaoFicha', 'SubsecaoFicha_nomeChave_coerente'],
  ['FichaTecnica', 'FichaTecnica_classificacao_par_completo'],
] as const;
export const GATILHOS_DA_FICHA_3A = [
  ['SecaoFicha', 'SecaoFicha_nome_normalizado', 'erp_classificacao_ficha_nome'],
  ['SubsecaoFicha', 'SubsecaoFicha_nome_normalizado', 'erp_classificacao_ficha_nome'],
  ['SecaoFicha', 'SecaoFicha_parceiro_imutavel', 'erp_parceiro_imutavel'],
  ['SubsecaoFicha', 'SubsecaoFicha_parceiro_imutavel', 'erp_parceiro_imutavel'],
  ['SubsecaoFicha', 'SubsecaoFicha_secao_imutavel', 'erp_subsecao_ficha_pai_imutavel'],
] as const;

/** Catalog-only: não lê linhas tenant, inclusive nos perfis antigos com FORCE RLS. */
export async function conferirClassificacaoDeFichas(db: Pick<PrismaClient, '$queryRaw'>): Promise<string[]> {
  const pendencias: string[] = [];
  const tabelas = ['SecaoFicha', 'SubsecaoFicha'];
  const marcas = await db.$queryRaw<{ n: number; temPrisma: boolean }[]>`
    SELECT (SELECT count(*)::int FROM information_schema.columns WHERE table_schema = current_schema()
      AND ((table_name = 'FichaTecnica' AND column_name IN ('secaoId','subsecaoId')) OR table_name IN ('SecaoFicha','SubsecaoFicha'))) AS n,
      to_regclass('_prisma_migrations') IS NOT NULL AS "temPrisma"`;
  let aplicada = (marcas[0]?.n ?? 0) > 0;
  if (!aplicada && marcas[0]?.temPrisma) {
    const r = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE migration_name = '20261120000000_erp_ficha_secoes' AND rolled_back_at IS NULL`;
    aplicada = (r[0]?.n ?? 0) > 0;
  }
  if (!aplicada) return pendencias; // O conferidor também atende snapshots históricos sem 3A.
  const meta = await db.$queryRaw<{ nome: string; rls: boolean; forcada: boolean; grants: boolean }[]>`
    SELECT c.relname AS nome, c.relrowsecurity AS rls, c.relforcerowsecurity AS forcada,
      coalesce(has_table_privilege(r.oid,c.oid,'SELECT') AND has_table_privilege(r.oid,c.oid,'INSERT')
        AND has_table_privilege(r.oid,c.oid,'UPDATE') AND has_table_privilege(r.oid,c.oid,'DELETE'),false) AS grants
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_roles r ON r.rolname='erp_tenant'
    WHERE n.nspname=current_schema() AND c.relname=ANY(${[...tabelas, 'Loja']}) AND c.relkind='r'`;
  const policies = await db.$queryRaw<{ tabela: string; nome: string; comando: string; permissiva: boolean; papel: boolean; usando: string | null; gravando: string | null }[]>`
    SELECT c.relname AS tabela,p.polname AS nome,p.polcmd::text AS comando,p.polpermissive AS permissiva,
      p.polroles = ARRAY[(SELECT oid FROM pg_roles WHERE rolname='erp_tenant')] AS papel,
      pg_get_expr(p.polqual,p.polrelid) AS usando,pg_get_expr(p.polwithcheck,p.polrelid) AS gravando
    FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname=current_schema() AND c.relname=ANY(${tabelas})`;
  // pg_get_constraintdef omite aspas de identificadores minúsculos (nome), mas conserva "nomeChave".
  const normalizar = (s: string | null) => (s ?? '').replace(/"([a-z_][a-z0-9_]*)"/g, '$1').replace(/::text|\s+|\(|\)/g, '').toLowerCase();
  const regra = normalizar('"parceiroId" = NULLIF(current_setting(\'app.parceiro_id\'::text, true), \'\'::text)');
  for (const tabela of tabelas) {
    const t = meta.find(x => x.nome === tabela);
    if (!t) { pendencias.push(`3A: tabela ${tabela} NÃO existe.`); continue; }
    if (meta.find(x => x.nome === 'Loja')?.rls || t.rls) {
      if (!(t.rls && t.forcada && t.grants)) pendencias.push(`3A: ${tabela} precisa de RLS forçada e SELECT/INSERT/UPDATE/DELETE para erp_tenant.`);
      const ps = policies.filter(x => x.tabela === tabela);
      if (ps.length !== 1 || !ps.some(p => p.nome === `${tabela}_do_parceiro` && p.comando === '*' && p.permissiva && p.papel && normalizar(p.usando) === regra && normalizar(p.gravando) === regra)) pendencias.push(`3A: policy ${tabela}_do_parceiro ausente ou incompatível com o tenant.`);
    }
  }
  const colunas = await db.$queryRaw<{ nome: string; tipo: string; nula: string; padrao: string | null }[]>`
    SELECT column_name AS nome,data_type AS tipo,is_nullable AS nula,column_default AS padrao FROM information_schema.columns
    WHERE table_schema=current_schema() AND table_name='FichaTecnica' AND column_name IN ('secaoId','subsecaoId')`;
  for (const nome of ['secaoId','subsecaoId']) if (!colunas.some(c => c.nome === nome && c.tipo === 'text' && c.nula === 'YES' && c.padrao === null)) pendencias.push(`3A: coluna FichaTecnica.${nome} deve ser TEXT nullable sem default.`);
  const constraints = await db.$queryRaw<{ tabela: string; nome: string; tipo: string; validado: boolean; definicao: string; delete: string; update: string; destino: string | null; mesmoSchema: boolean; de: string[]; para: string[] }[]>`
    SELECT t.relname AS tabela,c.conname AS nome,c.contype::text AS tipo,c.convalidated AS validado,pg_get_constraintdef(c.oid) AS definicao,
      c.confdeltype::text AS delete,c.confupdtype::text AS update,ref.relname AS destino,ref.relnamespace=t.relnamespace AS "mesmoSchema",
      ARRAY(SELECT a.attname FROM unnest(c.conkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num ORDER BY k.ord) AS de,
      ARRAY(SELECT a.attname FROM unnest(c.confkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.num ORDER BY k.ord) AS para
    FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace LEFT JOIN pg_class ref ON ref.oid=c.confrelid
    WHERE n.nspname=current_schema() AND t.relname=ANY(${[...tabelas,'FichaTecnica']})`;
  for (const [tabela,nome] of CHECKS_DA_FICHA_3A) if (!constraints.some(c => c.tabela === tabela && c.nome === nome && c.tipo === 'c' && c.validado)) pendencias.push(`3A: CHECK ${nome} (${tabela}) ausente ou NOT VALID.`);
  for (const tabela of tabelas) {
    if (!constraints.some(c => c.tabela === tabela && c.tipo === 'p' && c.validado && JSON.stringify(c.de) === '["id"]')) pendencias.push(`3A: chave primária de ${tabela} ausente ou incompatível.`);
    const nome = constraints.find(c => c.tabela === tabela && c.nome === `${tabela}_nome_valido`);
    const chave = constraints.find(c => c.tabela === tabela && c.nome === `${tabela}_nomeChave_coerente`);
    if (nome && normalizar(nome.definicao) !== normalizar('CHECK (char_length("nome") >= 2 AND char_length("nome") <= 80 AND "nome" = erp_limpar_nome_classificacao_ficha("nome"))')) pendencias.push(`3A: CHECK ${tabela}_nome_valido tem definição incorreta.`);
    if (chave && normalizar(chave.definicao) !== normalizar('CHECK ("nomeChave" = erp_chave_nome_classificacao_ficha("nome") AND "nomeChave" <> \'\'::text)')) pendencias.push(`3A: CHECK ${tabela}_nomeChave_coerente tem definição incorreta.`);
  }
  const par = constraints.find(c => c.nome === 'FichaTecnica_classificacao_par_completo');
  if (par && normalizar(par.definicao) !== normalizar('CHECK ("subsecaoId" IS NULL OR "secaoId" IS NOT NULL)')) pendencias.push('3A: CHECK FichaTecnica_classificacao_par_completo tem definição incorreta.');
  const fks = [
    ['SecaoFicha','SecaoFicha_parceiroId_fkey','ParceiroFlow',['parceiroId'],['id'],'c'],
    ['SubsecaoFicha','SubsecaoFicha_parceiroId_fkey','ParceiroFlow',['parceiroId'],['id'],'c'],
    ['SubsecaoFicha','SubsecaoFicha_parceiroId_secaoId_fkey','SecaoFicha',['parceiroId','secaoId'],['parceiroId','id'],'r'],
    ['FichaTecnica','FichaTecnica_parceiroId_secaoId_fkey','SecaoFicha',['parceiroId','secaoId'],['parceiroId','id'],'r'],
    ['FichaTecnica','FichaTecnica_parceiroId_secaoId_subsecaoId_fkey','SubsecaoFicha',['parceiroId','secaoId','subsecaoId'],['parceiroId','secaoId','id'],'r'],
  ] as const;
  for (const [tabela,nome,destino,de,para,update] of fks) if (!constraints.some(c => c.tabela===tabela && c.nome===nome && c.tipo==='f' && c.validado && c.destino===destino && c.mesmoSchema && c.delete==='r' && c.update===update && JSON.stringify(c.de)===JSON.stringify(de) && JSON.stringify(c.para)===JSON.stringify(para))) pendencias.push(`3A: FK ${nome} ausente, inválida ou com composição/RESTRICT incorretos.`);
  const indices = await db.$queryRaw<{ tabela: string; nome: string; valido: boolean; pronto: boolean; unico: boolean; parcial: boolean; expressao: boolean; colunas: string[] }[]>`
    SELECT t.relname AS tabela,c.relname AS nome,i.indisvalid AS valido,i.indisready AS pronto,i.indisunique AS unico,i.indpred IS NOT NULL AS parcial,i.indexprs IS NOT NULL AS expressao,
      ARRAY(SELECT a.attname FROM unnest(i.indkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.num ORDER BY k.ord) AS colunas
    FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_class t ON t.oid=i.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname=current_schema() AND t.relname=ANY(${[...tabelas,'FichaTecnica']})`;
  const esperados = [
    ['SecaoFicha',['parceiroId','id'],true],['SecaoFicha',['parceiroId','nomeChave'],true],
    ['SubsecaoFicha',['parceiroId','id'],true],['SubsecaoFicha',['parceiroId','secaoId','id'],true],['SubsecaoFicha',['parceiroId','secaoId','nomeChave'],true],
    ['FichaTecnica',['parceiroId','secaoId'],false],['FichaTecnica',['parceiroId','secaoId','subsecaoId'],false],
  ] as const;
  for (const [tabela,colunas,unico] of esperados) {
    const nome = `${tabela}_${colunas.join('_')}_${unico ? 'key' : 'idx'}`;
    if (!indices.some(i=>i.nome===nome && i.tabela===tabela && i.valido && i.pronto && i.unico===unico && !i.parcial && !i.expressao && JSON.stringify(i.colunas)===JSON.stringify(colunas))) pendencias.push(`3A: índice ${nome} ausente, inválido ou com colunas incorretas.`);
  }
  const gatilhos = await db.$queryRaw<{ tabela: string; nome: string; funcao: string; ligado: string; tipo: number }[]>`
    SELECT c.relname AS tabela,t.tgname AS nome,p.proname AS funcao,t.tgenabled::text AS ligado,t.tgtype::int AS tipo
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE n.nspname=current_schema() AND NOT t.tgisinternal AND c.relname=ANY(${tabelas})`;
  for (const [tabela,nome,funcao] of GATILHOS_DA_FICHA_3A) {
    const tipo = nome.endsWith('_nome_normalizado') ? 23 : 19; // ROW+BEFORE+UPDATE (+INSERT para normalização)
    if (!gatilhos.some(t=>t.tabela===tabela && t.nome===nome && t.funcao===funcao && ['O','A'].includes(t.ligado) && t.tipo===tipo)) pendencias.push(`3A: gatilho ${nome} ausente, desligado ou com função/eventos incorretos.`);
  }
  return pendencias;
}

export const TABELAS_DO_PIPELINE_INTEGRACAO = ['IntegracaoExecucao', 'IntegracaoPayload', 'IntegracaoSnapshot', 'KpiIfoodDia'] as const;
export const CHECKS_DO_PIPELINE_INTEGRACAO = [
  ['IntegracaoControle', 'IntegracaoControle_identidade'], ['IntegracaoControle', 'IntegracaoControle_dono_uuid'],
  ['IntegracaoControle', 'IntegracaoControle_prazo_finito'],
  ['IntegracaoExecucao', 'IntegracaoExecucao_estado'], ['IntegracaoExecucao', 'IntegracaoExecucao_perfil_tipo'],
  ['IntegracaoExecucao', 'IntegracaoExecucao_lease'], ['IntegracaoExecucao', 'IntegracaoExecucao_faixas'],
  ['IntegracaoPayload', 'IntegracaoPayload_corpo'], ['IntegracaoPayload', 'IntegracaoPayload_identidade'],
  ['IntegracaoSnapshot', 'IntegracaoSnapshot_estado'], ['IntegracaoSnapshot', 'IntegracaoSnapshot_totais'],
  ['KpiIfoodDia', 'KpiIfoodDia_grupo'], ['KpiIfoodDia', 'KpiIfoodDia_valores'],
] as const;

/** INT-1.6: somente catálogo; não depende de enxergar linhas de tenant sob FORCE RLS. */
export async function conferirPipelineIntegracao(db: Pick<PrismaClient, '$queryRaw'>): Promise<string[]> {
  const pendencias: string[] = [];
  const tabelas = [...TABELAS_DO_PIPELINE_INTEGRACAO, 'IntegracaoControle'];
  const marcas = await db.$queryRaw<{ n: number; temPrisma: boolean }[]>`
    SELECT (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname=current_schema() AND c.relname=ANY(${tabelas}) AND c.relkind='r') AS n,
      to_regclass('_prisma_migrations') IS NOT NULL AS "temPrisma"`;
  let aplicada = (marcas[0]?.n ?? 0) > 0;
  if (!aplicada && marcas[0]?.temPrisma) {
    const r = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE migration_name='20261123000000_erp_integracao_pipeline' AND rolled_back_at IS NULL`;
    aplicada = (r[0]?.n ?? 0) > 0;
  }
  if (!aplicada) return pendencias;
  const colunas = await db.$queryRaw<{ tabela: string; nome: string; tipo: string; precisao: number | null; nula: string; padrao: string | null }[]>`
    SELECT table_name AS tabela,column_name AS nome,data_type AS tipo,datetime_precision AS precisao,is_nullable AS nula,column_default AS padrao FROM information_schema.columns
    WHERE table_schema=current_schema() AND table_name=ANY(${tabelas})`;
  const prazoGlobal = colunas.filter(c => c.tabela === 'IntegracaoControle' && c.nome === 'bloqueadaAte');
  if (prazoGlobal.length !== 1 || prazoGlobal[0].tipo !== 'timestamp with time zone' || prazoGlobal[0].nula !== 'YES' || prazoGlobal[0].padrao !== null) pendencias.push('INT-1.6: IntegracaoControle.bloqueadaAte deve ser timestamptz nullable sem default.');
  const instantes: [string, string[]][] = [
    ['IntegracaoControle', ['proximaChamadaEm', 'bloqueadaAte', 'atualizadoEm']],
    ['IntegracaoExecucao', ['leaseAte', 'naoAntesDe', 'iniciadaEm', 'concluidaEm', 'ultimaPublicacaoEm', 'criadoEm', 'atualizadoEm']],
    ['IntegracaoPayload', ['recebidoEm']], ['IntegracaoSnapshot', ['criadoEm']],
  ];
  for (const [tabela, campos] of instantes) for (const nome of campos) {
    if (!colunas.some(c => c.tabela === tabela && c.nome === nome && c.tipo === 'timestamp with time zone' && c.precisao === 3)) pendencias.push(`INT-1.6: ${tabela}.${nome} deve preservar o instante como timestamptz(3).`);
  }
  if (!colunas.some(c => c.tabela === 'IntegracaoExecucao' && c.nome === 'dia' && c.tipo === 'date')) pendencias.push('INT-1.6: IntegracaoExecucao.dia deve continuar como date civil.');
  const meta = await db.$queryRaw<{ nome: string; rls: boolean; forcada: boolean; leitura: boolean; inclusao: boolean; atualizacao: boolean; proibidos: boolean }[]>`
    SELECT c.relname AS nome,c.relrowsecurity AS rls,c.relforcerowsecurity AS forcada,
      coalesce(has_table_privilege(r.oid,c.oid,'SELECT'),false) AS leitura,
      coalesce(has_table_privilege(r.oid,c.oid,'INSERT'),false) AS inclusao,
      coalesce(has_table_privilege(r.oid,c.oid,'UPDATE'),false) AS atualizacao,
      coalesce(has_table_privilege(r.oid,c.oid,'DELETE') OR has_table_privilege(r.oid,c.oid,'TRUNCATE')
        OR has_table_privilege(r.oid,c.oid,'REFERENCES') OR has_table_privilege(r.oid,c.oid,'TRIGGER'),false) AS proibidos
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_roles r ON r.rolname='erp_tenant'
    WHERE n.nspname=current_schema() AND c.relname=ANY(${[...tabelas, 'Loja']}) AND c.relkind='r'`;
  const policies = await db.$queryRaw<{ tabela: string; nome: string; comando: string; permissiva: boolean; papel: boolean; usando: string | null; gravando: string | null }[]>`
    SELECT c.relname AS tabela,p.polname AS nome,p.polcmd::text AS comando,p.polpermissive AS permissiva,
      p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='erp_tenant')] AS papel,
      pg_get_expr(p.polqual,p.polrelid) AS usando,pg_get_expr(p.polwithcheck,p.polrelid) AS gravando
    FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname=current_schema() AND c.relname=ANY(${tabelas})`;
  const normalizar = (s: string | null) => (s ?? '').replace(/"([a-z_][a-z0-9_]*)"/g, '$1').replace(/::text|\s+|\(|\)/g, '').toLowerCase();
  const regra = normalizar('"parceiroId" = NULLIF(current_setting(\'app.parceiro_id\'::text, true), \'\'::text)');
  const rls = meta.find(t => t.nome === 'Loja')?.rls ?? false;
  for (const tabela of tabelas) {
    const t = meta.find(x => x.nome === tabela);
    if (!t) { pendencias.push(`INT-1.6: tabela ${tabela} NÃO existe.`); continue; }
    if (tabela === 'IntegracaoControle') {
      if (t.leitura || t.inclusao || t.atualizacao || t.proibidos) pendencias.push('INT-1.6: IntegracaoControle deve permanecer global, sem privilégios de erp_tenant.');
      continue;
    }
    if (t.proibidos || (tabela !== 'IntegracaoExecucao' && t.atualizacao)) pendencias.push(`INT-1.6: privilégios de alteração indevidos em ${tabela}.`);
    if (rls || t.rls) {
      if (!(t.rls && t.forcada && t.leitura && t.inclusao && (tabela !== 'IntegracaoExecucao' || t.atualizacao))) pendencias.push(`INT-1.6: ${tabela} precisa de RLS forçada e privilégios limitados ao seu contrato.`);
      const ps = policies.filter(p => p.tabela === tabela);
      if (ps.length !== 1 || !ps.some(p => p.nome === `${tabela}_do_parceiro` && p.comando === '*' && p.permissiva && p.papel && normalizar(p.usando) === regra && normalizar(p.gravando) === regra)) pendencias.push(`INT-1.6: policy ${tabela}_do_parceiro ausente ou incompatível com o tenant.`);
    }
  }
  const constraints = await db.$queryRaw<{ tabela: string; nome: string; tipo: string; validado: boolean; destino: string | null; mesmoSchema: boolean; delete: string; update: string; de: string[]; para: string[] }[]>`
    SELECT t.relname AS tabela,c.conname AS nome,c.contype::text AS tipo,c.convalidated AS validado,
      ref.relname AS destino,ref.relnamespace=t.relnamespace AS "mesmoSchema",c.confdeltype::text AS delete,c.confupdtype::text AS update,
      ARRAY(SELECT a.attname FROM unnest(c.conkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num ORDER BY k.ord) AS de,
      ARRAY(SELECT a.attname FROM unnest(c.confkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.num ORDER BY k.ord) AS para
    FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace LEFT JOIN pg_class ref ON ref.oid=c.confrelid
    WHERE n.nspname=current_schema() AND t.relname=ANY(${tabelas})`;
  for (const [tabela, nome] of CHECKS_DO_PIPELINE_INTEGRACAO) {
    if (!constraints.some(c => c.tabela === tabela && c.nome === nome && c.tipo === 'c' && c.validado)) pendencias.push(`INT-1.6: CHECK ${nome} ausente ou NOT VALID.`);
  }
  for (const tabela of tabelas) {
    if (!constraints.some(c => c.tabela === tabela && c.tipo === 'p' && c.validado && JSON.stringify(c.de) === '["id"]')) pendencias.push(`INT-1.6: chave primária de ${tabela} ausente ou incompatível.`);
  }
  const fks: [string, string, string[], string[]][] = TABELAS_DO_PIPELINE_INTEGRACAO.map(t => [t, 'ParceiroFlow', ['parceiroId'], ['id']]);
  fks.push(['IntegracaoExecucao', 'IntegracaoConexaoModulo', ['parceiroId', 'moduloId'], ['parceiroId', 'id']],
    ['IntegracaoPayload', 'IntegracaoExecucao', ['parceiroId', 'execucaoId'], ['parceiroId', 'id']],
    ['IntegracaoSnapshot', 'IntegracaoExecucao', ['parceiroId', 'execucaoId'], ['parceiroId', 'id']],
    ['KpiIfoodDia', 'IntegracaoSnapshot', ['parceiroId', 'snapshotId'], ['parceiroId', 'id']]);
  for (const [tabela, destino, de, para] of fks) {
    const nome = `${tabela}_${de.join('_')}_fkey`;
    if (!constraints.some(c => c.tabela === tabela && c.nome === nome && c.tipo === 'f' && c.validado && c.destino === destino && c.mesmoSchema && c.delete === 'r' && c.update === 'c' && JSON.stringify(c.de) === JSON.stringify(de) && JSON.stringify(c.para) === JSON.stringify(para))) pendencias.push(`INT-1.6: FK ${nome} ausente ou com composição/RESTRICT incorretos.`);
  }
  const indices = await db.$queryRaw<{ tabela: string; nome: string; valido: boolean; pronto: boolean; unico: boolean; nulosIguais: boolean; parcial: boolean; expressao: boolean; colunas: string[] }[]>`
    SELECT t.relname AS tabela,c.relname AS nome,i.indisvalid AS valido,i.indisready AS pronto,i.indisunique AS unico,i.indnullsnotdistinct AS "nulosIguais",
      i.indpred IS NOT NULL AS parcial,i.indexprs IS NOT NULL AS expressao,
      ARRAY(SELECT a.attname FROM unnest(i.indkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.num ORDER BY k.ord) AS colunas
    FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_class t ON t.oid=i.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname=current_schema() AND t.relname=ANY(${tabelas})`;
  const esperados: [string, string[], boolean][] = TABELAS_DO_PIPELINE_INTEGRACAO.map(t => [t, ['parceiroId', 'id'], true]);
  esperados.push(['IntegracaoExecucao', ['parceiroId', 'moduloId', 'dia', 'perfil'], true],
    ['IntegracaoExecucao', ['parceiroId', 'estado', 'naoAntesDe', 'prioridade'], false],
    ['IntegracaoPayload', ['parceiroId', 'execucaoId', 'geracao', 'pagina'], true],
    ['IntegracaoSnapshot', ['parceiroId', 'execucaoId', 'geracao'], true],
    ['IntegracaoSnapshot', ['parceiroId', 'execucaoId', 'situacao', 'geracao'], false],
    ['KpiIfoodDia', ['parceiroId', 'snapshotId', 'chaveGrupo'], true]);
  for (const [tabela, colunas, unico] of esperados) {
    const nome = `${tabela}_${colunas.join('_')}_${unico ? 'key' : 'idx'}`;
    if (!indices.some(i => i.nome === nome && i.tabela === tabela && i.valido && i.pronto && i.unico === unico && !i.parcial && !i.expressao && JSON.stringify(i.colunas) === JSON.stringify(colunas))) pendencias.push(`INT-1.6: índice ${nome} ausente ou incompatível.`);
  }
  if (!indices.some(i => i.nome === 'KpiIfoodDia_grao_semantico_key' && i.tabela === 'KpiIfoodDia' && i.valido && i.pronto && i.unico && i.nulosIguais && !i.parcial && !i.expressao && JSON.stringify(i.colunas) === '["parceiroId","snapshotId","orderStatus","salesChannel","deliveredBy","category"]')) pendencias.push('INT-1.6: índice KpiIfoodDia_grao_semantico_key sem o grão completo e NULLS NOT DISTINCT.');
  const gatilhos = await db.$queryRaw<{ tabela: string; nome: string; funcao: string; mesmoSchema: boolean; ligado: string; tipo: number; adiavel: boolean; adiado: boolean }[]>`
    SELECT c.relname AS tabela,t.tgname AS nome,p.proname AS funcao,p.pronamespace=c.relnamespace AS "mesmoSchema",t.tgenabled::text AS ligado,
      t.tgtype::int AS tipo,t.tgdeferrable AS adiavel,t.tginitdeferred AS adiado
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE n.nspname=current_schema() AND NOT t.tgisinternal AND c.relname=ANY(${tabelas})`;
  const triggers: [string, string, string, number, boolean][] = TABELAS_DO_PIPELINE_INTEGRACAO.map(t => [t, `${t}_parceiro_imutavel`, 'erp_parceiro_imutavel', 19, false]);
  triggers.push(['IntegracaoExecucao', 'IntegracaoExecucao_identidade_imutavel', 'erp_integracao_execucao_imutavel', 19, false],
    ['IntegracaoPayload', 'IntegracaoPayload_confere', 'erp_integracao_payload_confere', 7, false],
    ['IntegracaoSnapshot', 'IntegracaoSnapshot_confere', 'erp_integracao_snapshot_confere', 7, false],
    ['KpiIfoodDia', 'KpiIfoodDia_confere', 'erp_integracao_kpi_confere', 7, false],
    ['IntegracaoSnapshot', 'IntegracaoSnapshot_completude', 'erp_integracao_snapshot_totais', 5, true]);
  for (const t of ['IntegracaoPayload', 'IntegracaoSnapshot', 'KpiIfoodDia']) {
    triggers.push([t, `${t}_imutavel`, 'erp_integracao_so_inclusao', 27, false], [t, `${t}_sem_truncate`, 'erp_integracao_so_inclusao', 34, false]);
  }
  for (const [tabela, nome, funcao, tipo, adiado] of triggers) {
    if (!gatilhos.some(t => t.tabela === tabela && t.nome === nome && t.funcao === funcao && t.mesmoSchema && ['O', 'A'].includes(t.ligado) && t.tipo === tipo && t.adiavel === adiado && t.adiado === adiado)) pendencias.push(`INT-1.6: gatilho ${nome} ausente, desligado ou com função/eventos/adiamento incorretos.`);
  }
  const nomesFuncoes = ['erp_integracao_posse_viva', 'erp_integracao_exigir_acesso', 'erp_integracao_fence', 'erp_integracao_adiar', 'erp_integracao_execucao_imutavel', 'erp_integracao_so_inclusao', 'erp_integracao_payload_confere', 'erp_integracao_snapshot_confere', 'erp_integracao_kpi_confere', 'erp_integracao_snapshot_totais'];
  const funcoes = await db.$queryRaw<{ nome: string; argumentos: string; retorno: string; definer: boolean; padroes: number; config: string[] | null; caminho: string; publica: boolean; tenant: boolean }[]>`
    SELECT p.proname AS nome,oidvectortypes(p.proargtypes) AS argumentos,format_type(p.prorettype,NULL) AS retorno,p.prosecdef AS definer,p.pronargdefaults::int AS padroes,
      p.proconfig AS config,format('search_path=%I, pg_temp',n.nspname) AS caminho,
      EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS publica,
      coalesce(has_function_privilege(r.oid,p.oid,'EXECUTE'),false) AS tenant
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace LEFT JOIN pg_roles r ON r.rolname='erp_tenant'
    WHERE n.nspname=current_schema() AND p.proname=ANY(${nomesFuncoes})`;
  const papel = await db.$queryRaw<{ existe: boolean }[]>`SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='erp_tenant') AS existe`;
  for (const nome of nomesFuncoes) {
    const acesso = nome === 'erp_integracao_exigir_acesso';
    const fence = nome === 'erp_integracao_fence';
    const posse = nome === 'erp_integracao_posse_viva';
    const adiar = nome === 'erp_integracao_adiar';
    const argumentos = acesso ? 'text, text, text, boolean' : fence ? 'text, text, integer, text' : posse ? 'text' : adiar ? 'text, text, integer, text, timestamp with time zone, boolean' : '';
    const fs = funcoes.filter(f => f.nome === nome);
    const f = fs[0];
    const definer = !['erp_integracao_execucao_imutavel', 'erp_integracao_so_inclusao'].includes(nome);
    if (fs.length !== 1 || !f || f.argumentos !== argumentos || f.retorno !== (acesso || fence || posse || adiar ? 'boolean' : 'trigger') || f.definer !== definer || f.padroes !== (acesso ? 2 : 0) || !f.config?.includes(f.caminho) || f.publica || f.tenant !== (!!papel[0]?.existe && (acesso || fence || adiar))) pendencias.push(`INT-1.6: função ${nome} com assinatura, segurança, search_path ou EXECUTE incorretos.`);
  }
  return pendencias;
}

export const TABELAS_DA_PONTE_ANALYTICS = ['IntegracaoFaturamentoDia', 'IntegracaoFaturamentoFonte'] as const;
export const FUNCOES_DA_PONTE_ANALYTICS: readonly [string, string, string, boolean, number][] = [
  ['erp_integracao_travar_cobertura', 'text, text', 'void', true, 0],
  ['erp_integracao_faturamento_sinalizar', 'text, text, text', 'text', true, 0],
  ['erp_integracao_faturamento_preparar', 'text, text, date, text', 'jsonb', true, 0],
  ['erp_integracao_faturamento_pendencia', 'text, text, text, text', 'boolean', true, 0],
  ['erp_integracao_faturamento_concluir', 'text, text, text, text, integer, boolean', 'boolean', true, 1],
  ['erp_integracao_faturamento_posse', 'text, text', 'boolean', false, 0],
  ['erp_integracao_faturamento_validar', 'text, text', 'void', false, 0],
  ['erp_integracao_faturamento_travas', 'text', 'boolean', false, 0],
  ...['erp_integracao_conexao_cobertura', 'erp_integracao_faturamento_header', 'erp_integracao_faturamento_fonte', 'erp_integracao_faturamento_destino', 'erp_integracao_faturamento_final'].map(nome => [nome, '', 'trigger', false, 0] as [string, string, string, boolean, number]),
];

/** INT-1.7B: catálogo somente; não altera dados, grants nem a fila. */
export async function conferirPonteAnalytics(db: Pick<PrismaClient, '$queryRaw'>): Promise<string[]> {
  const erros: string[] = [];
  const tabelas = [...TABELAS_DA_PONTE_ANALYTICS];
  const [marcas] = await db.$queryRaw<{ n: number; prisma: boolean; papel: boolean }[]>`
    SELECT (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relname=ANY(${tabelas}) AND c.relkind='r') AS n,
      to_regclass('_prisma_migrations') IS NOT NULL AS prisma,EXISTS(SELECT 1 FROM pg_roles WHERE rolname='erp_tenant') AS papel`;
  let instalada = (marcas?.n ?? 0) > 0;
  if (!instalada && marcas?.prisma) {
    const [m] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE migration_name='20261125000000_erp_integracao_faturamento' AND rolled_back_at IS NULL`;
    instalada = (m?.n ?? 0) > 0;
  }
  if (!instalada) return erros;
  const meta = await db.$queryRaw<{ nome: string; rls: boolean; forcada: boolean; leitura: boolean; inclusao: boolean; atualizacao: boolean; outros: boolean; publica: boolean }[]>`
    SELECT c.relname AS nome,c.relrowsecurity AS rls,c.relforcerowsecurity AS forcada,
      coalesce(has_table_privilege(r.oid,c.oid,'SELECT'),false) AS leitura,coalesce(has_table_privilege(r.oid,c.oid,'INSERT'),false) AS inclusao,
      coalesce(has_table_privilege(r.oid,c.oid,'UPDATE'),false) AS atualizacao,
      coalesce(has_table_privilege(r.oid,c.oid,'DELETE') OR has_table_privilege(r.oid,c.oid,'TRUNCATE') OR has_table_privilege(r.oid,c.oid,'REFERENCES') OR has_table_privilege(r.oid,c.oid,'TRIGGER'),false) AS outros,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee=0) AS publica
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_roles r ON r.rolname='erp_tenant'
    WHERE n.nspname=current_schema() AND c.relname=ANY(${[...tabelas, 'Loja']}) AND c.relkind='r'`;
  const rls = meta.find(t => t.nome === 'Loja')?.rls ?? false;
  const politicas = await db.$queryRaw<{ tabela: string; nome: string; comando: string; permissiva: boolean; papel: boolean; usando: string | null; gravando: string | null }[]>`
    SELECT c.relname AS tabela,p.polname AS nome,p.polcmd::text AS comando,p.polpermissive AS permissiva,
      p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='erp_tenant')] AS papel,
      pg_get_expr(p.polqual,p.polrelid) AS usando,pg_get_expr(p.polwithcheck,p.polrelid) AS gravando
    FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relname=ANY(${tabelas})`;
  const normalizar = (s: string | null) => (s ?? '').replace(/"([a-z_][a-z0-9_]*)"/g, '$1').replace(/::text|\s+|\(|\)/g, '').toLowerCase();
  const regra = normalizar('"parceiroId" = NULLIF(current_setting(\'app.parceiro_id\'::text, true), \'\'::text)');
  for (const tabela of tabelas) {
    const t = meta.find(x => x.nome === tabela);
    if (!t) { erros.push(`INT-1.7B: tabela ${tabela} NÃO existe.`); continue; }
    const fonte = tabela === 'IntegracaoFaturamentoFonte';
    if (t.publica || t.outros || (!fonte && (t.inclusao || t.atualizacao))) erros.push(`INT-1.7B: privilégios indevidos em ${tabela}; recibo é SELECT-only para erp_tenant.`);
    if (rls || t.rls) {
      if (!(t.rls && t.forcada && t.leitura && (!fonte || (t.inclusao && t.atualizacao)))) erros.push(`INT-1.7B: RLS/privilégios incompatíveis em ${tabela}.`);
      const ps = politicas.filter(p => p.tabela === tabela);
      if (ps.length !== 1 || !ps.some(p => p.nome === `${tabela}_do_parceiro` && p.comando === '*' && p.permissiva && p.papel && normalizar(p.usando) === regra && normalizar(p.gravando) === regra)) erros.push(`INT-1.7B: policy ${tabela}_do_parceiro incompatível.`);
    }
  }
  const colunas = await db.$queryRaw<{ tabela: string; nome: string; tipo: string; precisao: number | null; nula: string; padrao: string | null }[]>`
    SELECT table_name AS tabela,column_name AS nome,data_type AS tipo,datetime_precision AS precisao,is_nullable AS nula,column_default AS padrao
    FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=ANY(${tabelas})`;
  for (const tabela of tabelas) {
    if (!colunas.some(c => c.tabela === tabela && c.nome === 'dia' && c.tipo === 'date' && c.nula === 'NO')) erros.push(`INT-1.7B: ${tabela}.dia deve ser date obrigatório.`);
    const instantes = tabela === 'IntegracaoFaturamentoDia' ? ['solicitadaEm', 'conferidaEm', 'aplicadoEm', 'criadoEm', 'atualizadoEm'] : ['atualizadoEm'];
    for (const nome of instantes) if (!colunas.some(c => c.tabela === tabela && c.nome === nome && c.tipo === 'timestamp with time zone' && c.precisao === 3)) erros.push(`INT-1.7B: ${tabela}.${nome} deve ser timestamptz(3).`);
  }
  for (const [nome, tipo] of [['transacaoAplicacao', 'bigint'], ['donoAplicacao', 'text']] as const) if (!colunas.some(c => c.tabela === 'IntegracaoFaturamentoDia' && c.nome === nome && c.tipo === tipo && c.nula === 'YES' && c.padrao === null)) erros.push(`INT-1.7B: marker ${nome} deve ser nullable sem default.`);
  const constraints = await db.$queryRaw<{ tabela: string; nome: string; tipo: string; validado: boolean; expressao: string | null; destino: string | null; schema: boolean; de: string[]; para: string[]; excluir: string; atualizar: string }[]>`
    SELECT t.relname AS tabela,c.conname AS nome,c.contype::text AS tipo,c.convalidated AS validado,ref.relname AS destino,ref.relnamespace=t.relnamespace AS schema,
      pg_get_expr(c.conbin,c.conrelid) AS expressao,
      ARRAY(SELECT a.attname FROM unnest(c.conkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num ORDER BY k.ord) AS de,
      ARRAY(SELECT a.attname FROM unnest(c.confkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.num ORDER BY k.ord) AS para,
      c.confdeltype::text AS excluir,c.confupdtype::text AS atualizar
    FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace LEFT JOIN pg_class ref ON ref.oid=c.confrelid WHERE n.nspname=current_schema() AND t.relname=ANY(${tabelas})`;
  // Forma canônica do catálogo: conserva caixa dos literais/regex e todos os
  // agrupamentos. Um nome correto com CHECK(true) não prova a proteção.
  const checks: Record<string, string> = {
    IFFDia_identidade: `((canal = 'IFOOD'::"CanalVenda") AND (fonte = 'ifood-analytics'::text) AND (dia >= '2020-01-01'::date))`,
    IFFDia_estado: `((estado = ANY (ARRAY['PENDENTE'::text, 'APLICADO'::text, 'PENDENTE_DADOS'::text, 'PENDENTE_PERIODO'::text, 'PENDENTE_ACESSO'::text, 'PENDENTE_VINCULO'::text])) AND ((estado <> 'APLICADO'::text) OR ((motivo IS NULL) AND ("hashAplicado" IS NOT NULL))))`,
    IFFDia_motivo: `((motivo IS NULL) OR (motivo = ANY (ARRAY['PERIODO_FECHADO'::text, 'COBERTURA_INCOMPLETA'::text, 'ACESSO'::text, 'VINCULO_AMBIGUO'::text, 'MARCA_DIVERGENTE'::text, 'OUTRA_INTEGRACAO'::text, 'DESTINO_DIVERGENTE'::text, 'IDENTIDADE'::text, 'SNAPSHOT_NAO_PUBLICADO'::text, 'SNAPSHOT_INCOMPLETO'::text, 'RECORTE_NAO_MAPEADO'::text, 'VALOR_AUSENTE'::text, 'NUMEROS_INVALIDOS'::text, 'LIMITE_FATURAMENTO'::text])))`,
    IFFDia_revisoes: `(("revisaoConferida" >= 0) AND ("revisaoSolicitada" >= "revisaoConferida"))`,
    IFFDia_aplicacao: `((("hashAplicado" IS NULL) AND ("versaoMapaAplicada" IS NULL) AND ("aplicadoEm" IS NULL)) OR (("hashAplicado" IS NOT NULL) AND ("hashAplicado" ~ '^[0-9a-f]{64}$'::text) AND ("versaoMapaAplicada" IS NOT NULL) AND ("versaoMapaAplicada" > 0) AND ("aplicadoEm" IS NOT NULL)))`,
    IFFDia_preparacao: `((("transacaoAplicacao" IS NULL) AND ("donoAplicacao" IS NULL)) OR (("transacaoAplicacao" IS NOT NULL) AND ("transacaoAplicacao" > 0) AND ("donoAplicacao" IS NOT NULL) AND ("donoAplicacao" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text)))`,
    IFFFonte_merchant: `("merchantId" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text)`,
  };
  const canonico = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();
  for (const [nome, expressao] of Object.entries(checks)) if (!constraints.some(c => c.nome === nome && c.tipo === 'c' && c.validado && canonico(c.expressao) === canonico(expressao))) erros.push(`INT-1.7B: CHECK ${nome} ausente, NOT VALID ou incorreto.`);
  for (const tabela of tabelas) if (!constraints.some(c => c.tabela === tabela && c.tipo === 'p' && c.validado && JSON.stringify(c.de) === '["id"]')) erros.push(`INT-1.7B: chave primária de ${tabela} incompatível.`);
  const fks: [string, string, string, string[], string[]][] = [
    ...tabelas.map(t => [t, `${t}_parceiroId_fkey`, 'ParceiroFlow', ['parceiroId'], ['id']] as [string, string, string, string[], string[]]),
    ['IntegracaoFaturamentoDia', 'IFFDia_loja_fkey', 'Loja', ['parceiroId', 'lojaId'], ['parceiroId', 'id']],
    ['IntegracaoFaturamentoFonte', 'IFFFonte_recibo_fkey', 'IntegracaoFaturamentoDia', ['parceiroId', 'reciboId', 'dia'], ['parceiroId', 'id', 'dia']],
    ...[['conexao', 'IntegracaoConexao', 'conexaoId'], ['modulo', 'IntegracaoConexaoModulo', 'moduloId'], ['snapshot', 'IntegracaoSnapshot', 'snapshotId'], ['lancamento', 'FaturamentoLancamento', 'lancamentoId'], ['marca', 'Marca', 'marcaAplicadaId']].map(([n, t, campo]) => ['IntegracaoFaturamentoFonte', `IFFFonte_${n}_fkey`, t, ['parceiroId', campo], ['parceiroId', 'id']] as [string, string, string, string[], string[]]),
  ];
  for (const [tabela, nome, destino, de, para] of fks) if (!constraints.some(c => c.tabela === tabela && c.nome === nome && c.tipo === 'f' && c.validado && c.destino === destino && c.schema && c.excluir === 'r' && c.atualizar === 'c' && JSON.stringify(c.de) === JSON.stringify(de) && JSON.stringify(c.para) === JSON.stringify(para))) erros.push(`INT-1.7B: FK ${nome} incompatível com tenant/RESTRICT.`);
  const indices = await db.$queryRaw<{ tabela: string; nome: string; valido: boolean; pronto: boolean; unico: boolean; parcial: boolean; expressao: boolean; colunas: string[] }[]>`
    SELECT t.relname AS tabela,c.relname AS nome,i.indisvalid AS valido,i.indisready AS pronto,i.indisunique AS unico,i.indpred IS NOT NULL AS parcial,i.indexprs IS NOT NULL AS expressao,
      ARRAY(SELECT a.attname FROM unnest(i.indkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.num ORDER BY k.ord) AS colunas
    FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_class t ON t.oid=i.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname=current_schema() AND t.relname=ANY(${tabelas})`;
  const esperados: [string, string, string[], boolean][] = [
    ['IntegracaoFaturamentoDia', 'IFFDia_tenant_key', ['parceiroId', 'id'], true], ['IntegracaoFaturamentoDia', 'IFFDia_tenant_dia_key', ['parceiroId', 'id', 'dia'], true],
    ['IntegracaoFaturamentoDia', 'IFFDia_grao_key', ['parceiroId', 'lojaId', 'canal', 'dia', 'fonte'], true], ['IntegracaoFaturamentoDia', 'IFFDia_pendentes_idx', ['parceiroId', 'estado', 'conferidaEm', 'id'], false],
    ['IntegracaoFaturamentoFonte', 'IFFFonte_tenant_key', ['parceiroId', 'id'], true], ['IntegracaoFaturamentoFonte', 'IFFFonte_recibo_merchant_key', ['parceiroId', 'reciboId', 'merchantId'], true],
    ['IntegracaoFaturamentoFonte', 'IFFFonte_merchant_dia_key', ['parceiroId', 'merchantId', 'dia'], true], ['IntegracaoFaturamentoFonte', 'IFFFonte_lancamento_key', ['parceiroId', 'lancamentoId'], true],
  ];
  for (const [tabela, nome, campos, unico] of esperados) if (!indices.some(i => i.nome === nome && i.tabela === tabela && i.valido && i.pronto && i.unico === unico && !i.parcial && !i.expressao && JSON.stringify(i.colunas) === JSON.stringify(campos))) erros.push(`INT-1.7B: índice ${nome} incompatível.`);
  const gatilhos = await db.$queryRaw<{ tabela: string; nome: string; funcao: string; schema: boolean; ligado: string; tipo: number; adiavel: boolean; adiado: boolean }[]>`
    SELECT c.relname AS tabela,t.tgname AS nome,p.proname AS funcao,p.pronamespace=c.relnamespace AS schema,t.tgenabled::text AS ligado,t.tgtype::int AS tipo,t.tgdeferrable AS adiavel,t.tginitdeferred AS adiado
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE n.nspname=current_schema() AND NOT t.tgisinternal AND c.relname=ANY(${[...tabelas, 'IntegracaoConexao', 'FaturamentoLancamento']})`;
  const triggers: [string, string, string, number, boolean][] = [
    ['IntegracaoConexao', 'IntegracaoConexao_cobertura', 'erp_integracao_conexao_cobertura', 7, false], ['IntegracaoConexao', 'IntegracaoConexao_sinaliza_cobertura', 'erp_integracao_conexao_cobertura', 5, false],
    ['IntegracaoFaturamentoDia', 'IFFDia_protocolo', 'erp_integracao_faturamento_header', 31, false], ['IntegracaoFaturamentoDia', 'IFFDia_sem_truncate', 'erp_integracao_faturamento_header', 34, false],
    ['IntegracaoFaturamentoFonte', 'IFFFonte_protocolo', 'erp_integracao_faturamento_fonte', 31, false], ['IntegracaoFaturamentoFonte', 'IFFFonte_sem_truncate', 'erp_integracao_faturamento_fonte', 34, false],
    ['FaturamentoLancamento', 'FaturamentoLancamento_analytics', 'erp_integracao_faturamento_destino', 31, false],
    ['IntegracaoFaturamentoDia', 'IFFDia_completo', 'erp_integracao_faturamento_final', 21, true], ['IntegracaoFaturamentoFonte', 'IFFFonte_completa', 'erp_integracao_faturamento_final', 21, true],
    ['FaturamentoLancamento', 'FaturamentoLancamento_analytics_completo', 'erp_integracao_faturamento_final', 21, true],
  ];
  for (const [tabela, nome, funcao, tipo, adiado] of triggers) if (!gatilhos.some(t => t.tabela === tabela && t.nome === nome && t.funcao === funcao && t.schema && ['O', 'A'].includes(t.ligado) && t.tipo === tipo && t.adiavel === adiado && t.adiado === adiado)) erros.push(`INT-1.7B: gatilho ${nome} ausente/desligado/incompatível.`);
  const funcoes = await db.$queryRaw<{ nome: string; argumentos: string; retorno: string; definer: boolean; padroes: number; config: string[] | null; caminho: string; publica: boolean; tenant: boolean }[]>`
    SELECT p.proname AS nome,oidvectortypes(p.proargtypes) AS argumentos,format_type(p.prorettype,NULL) AS retorno,p.prosecdef AS definer,p.pronargdefaults::int AS padroes,
      p.proconfig AS config,format('search_path=%I, pg_temp',n.nspname) AS caminho,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS publica,coalesce(has_function_privilege(r.oid,p.oid,'EXECUTE'),false) AS tenant
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace LEFT JOIN pg_roles r ON r.rolname='erp_tenant' WHERE n.nspname=current_schema() AND p.proname=ANY(${FUNCOES_DA_PONTE_ANALYTICS.map(f => f[0])})`;
  for (const [nome, argumentos, retorno, tenant, padroes] of FUNCOES_DA_PONTE_ANALYTICS) {
    const fs = funcoes.filter(f => f.nome === nome), f = fs[0];
    if (fs.length !== 1 || !f || f.argumentos !== argumentos || f.retorno !== retorno || !f.definer || f.padroes !== padroes || !f.config?.includes(f.caminho) || f.publica || f.tenant !== (!!marcas?.papel && tenant)) erros.push(`INT-1.7B: função ${nome} com assinatura/segurança/EXECUTE incompatíveis.`);
  }
  return erros;
}

export const FUNCOES_DOS_PAGAMENTOS_ANALYTICS: readonly [string, string, string, boolean, string, number][] = [
  ['erp_integracao_pagamento_json_valido', 'json, integer', 'boolean', false, 'i', 1],
  ['erp_integracao_pagamento_normalizar', 'text', 'jsonb', false, 'i', 0],
  ['erp_integracao_pagamento_conferir_corpo', 'text, text, integer, jsonb', 'void', true, 'v', 0],
  ...['erp_integracao_pagamento_snapshot_confere', 'erp_integracao_pagamento_execucao_guard', 'erp_integracao_pagamento_final', 'erp_integracao_payload_confere']
    .map(nome => [nome, '', 'trigger', true, 'v', 0] as [string, string, string, boolean, string, number]),
];

/** INT-1.8C: somente catálogo. Ausente antes de 57; instalação parcial nunca passa como legado. */
export async function conferirPagamentosAnalytics(db: Pick<PrismaClient, '$queryRaw'>): Promise<string[]> {
  const erros: string[] = [], tabela = 'IntegracaoPagamentoSnapshot', tabelaComplementar = 'IntegracaoDistribuicaoSnapshot';
  const [marcas] = await db.$queryRaw<{ tabela: boolean; coluna: boolean; funcao: boolean; complementares: boolean; prisma: boolean }[]>`
    SELECT to_regclass(${`"${tabela}"`}) IS NOT NULL AS tabela,
      EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='IntegracaoPayload' AND column_name='versaoContrato') AS coluna,
      EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=current_schema() AND p.proname='erp_integracao_pagamento_final') AS funcao,
      (to_regclass(${`"${tabelaComplementar}"`}) IS NOT NULL OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=current_schema() AND p.proname=ANY(${FUNCOES_DOS_COMPLEMENTARES_ANALYTICS.map(f => f[0])}))) AS complementares,
      to_regclass('_prisma_migrations') IS NOT NULL AS prisma`;
  let instalada = !!(marcas?.tabela || marcas?.coluna || marcas?.funcao);
  if (!instalada && marcas?.prisma) {
    const [m] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE migration_name='20261126000000_erp_integracao_pagamentos' AND rolled_back_at IS NULL`;
    instalada = (m?.n ?? 0) > 0;
  }
  if (!instalada) return erros;
  const canonico = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();
  const meta = await db.$queryRaw<{ nome: string; rls: boolean; forcada: boolean; leitura: boolean; inclusao: boolean; proibidos: boolean; publica: boolean }[]>`
    SELECT c.relname AS nome,c.relrowsecurity AS rls,c.relforcerowsecurity AS forcada,
      coalesce(has_table_privilege(r.oid,c.oid,'SELECT'),false) AS leitura,coalesce(has_table_privilege(r.oid,c.oid,'INSERT'),false) AS inclusao,
      coalesce(has_table_privilege(r.oid,c.oid,'UPDATE') OR has_table_privilege(r.oid,c.oid,'DELETE') OR has_table_privilege(r.oid,c.oid,'TRUNCATE') OR has_table_privilege(r.oid,c.oid,'REFERENCES') OR has_table_privilege(r.oid,c.oid,'TRIGGER'),false) AS proibidos,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee=0) AS publica
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_roles r ON r.rolname='erp_tenant'
    WHERE n.nspname=current_schema() AND c.relname=ANY(${[tabela, 'Loja']}) AND c.relkind='r'`;
  const base = meta.find(t => t.nome === 'Loja'), marginal = meta.find(t => t.nome === tabela);
  if (!base || !marginal || marginal.rls !== base.rls || marginal.forcada !== base.rls
    || marginal.leitura !== base.rls || marginal.inclusao !== base.rls || marginal.proibidos || marginal.publica) erros.push(`INT-1.8C: ${tabela} ausente ou com RLS/ACL incompatíveis.`);
  const policies = await db.$queryRaw<{ nome: string; comando: string; permissiva: boolean; papel: boolean; usando: string | null; gravando: string | null }[]>`
    SELECT p.polname AS nome,p.polcmd::text AS comando,p.polpermissive AS permissiva,
      p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='erp_tenant')] AS papel,
      pg_get_expr(p.polqual,p.polrelid) AS usando,pg_get_expr(p.polwithcheck,p.polrelid) AS gravando
    FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relname=${tabela}`;
  const regra = `("parceiroId" = NULLIF(current_setting('app.parceiro_id'::text, true), ''::text))`;
  if (base?.rls ? policies.length !== 1 || !policies.some(p => p.nome === 'IPagSnapshot_do_parceiro' && p.comando === '*' && p.permissiva && p.papel && canonico(p.usando) === regra && canonico(p.gravando) === regra) : policies.length !== 0) erros.push('INT-1.8C: policy IPagSnapshot_do_parceiro incompatível ou acesso adicional.');
  const colunas = await db.$queryRaw<{ tabela: string; nome: string; tipo: string; precisao: number | null; nula: string; padrao: string | null }[]>`
    SELECT table_name AS tabela,column_name AS nome,data_type AS tipo,datetime_precision AS precisao,is_nullable AS nula,column_default AS padrao
    FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=ANY(${[tabela, 'IntegracaoPayload']})`;
  const campos: [string, string, string, string | null][] = [
    ...['id', 'parceiroId', 'execucaoId', 'situacao', 'hash'].map(n => [n, 'text', 'NO', null] as [string, string, string, null]),
    ['geracao', 'integer', 'NO', null], ['paginaInicial', 'integer', 'NO', '1'], ['versaoContrato', 'integer', 'NO', null],
    ['parcelas', 'jsonb', 'YES', null], ['criadoEm', 'timestamp with time zone', 'NO', 'CURRENT_TIMESTAMP'],
  ];
  for (const [nome, tipo, nula, padrao] of campos) if (!colunas.some(c => c.tabela === tabela && c.nome === nome && c.tipo === tipo && c.nula === nula && c.padrao === padrao && (nome !== 'criadoEm' || c.precisao === 3))) erros.push(`INT-1.8C: ${tabela}.${nome} incompatível.`);
  if (!colunas.some(c => c.tabela === 'IntegracaoPayload' && c.nome === 'versaoContrato' && c.tipo === 'integer' && c.nula === 'YES' && c.padrao === null)) erros.push('INT-1.8C: IntegracaoPayload.versaoContrato deve ser nullable sem default.');
  const constraints = await db.$queryRaw<{ tabela: string; nome: string; tipo: string; validado: boolean; expressao: string | null; destino: string | null; mesmoSchema: boolean; de: string[]; para: string[]; excluir: string; atualizar: string }[]>`
    SELECT t.relname AS tabela,c.conname AS nome,c.contype::text AS tipo,c.convalidated AS validado,pg_get_expr(c.conbin,c.conrelid) AS expressao,
      ref.relname AS destino,ref.relnamespace=t.relnamespace AS "mesmoSchema",c.confdeltype::text AS excluir,c.confupdtype::text AS atualizar,
      ARRAY(SELECT a.attname FROM unnest(c.conkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num ORDER BY k.ord) AS de,
      ARRAY(SELECT a.attname FROM unnest(c.confkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.num ORDER BY k.ord) AS para
    FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace LEFT JOIN pg_class ref ON ref.oid=c.confrelid
    WHERE n.nspname=current_schema() AND t.relname=ANY(${[tabela, 'IntegracaoExecucao', 'IntegracaoPayload']})`;
  // Literais e parênteses são preservados: CHECK(true), regex em maiúsculas e OR alargado falham.
  const checks: [string, string, string][] = [
    [tabela, 'IPagSnapshot_identidade', `((geracao > 0) AND ("paginaInicial" = 1) AND ("versaoContrato" = 1) AND (hash ~ '^[0-9a-f]{64}$'::text))`],
    [tabela, 'IPagSnapshot_estado', `(situacao = ANY (ARRAY['PUBLICADO'::text, 'PENDENTE_PERIODO'::text]))`],
    [tabela, 'IPagSnapshot_parcelas', `((parcelas IS NULL) OR (jsonb_typeof(parcelas) = 'array'::text))`],
    ['IntegracaoPayload', 'IntegracaoPayload_versao_contrato', `(("versaoContrato" IS NULL) OR ("versaoContrato" = 1))`],
    ['IntegracaoExecucao', 'IntegracaoExecucao_perfil_tipo', `(((perfil = ANY (ARRAY['diario'::text, 'pagamentos'::text${marcas?.complementares ? ", 'complementares'::text" : ''}])) AND (tipo = ANY (ARRAY['D1'::text, 'REVISAO'::text, 'HISTORICO'::text]))) OR ((perfil = 'acesso'::text) AND (tipo = 'ACESSO'::text)))`],
  ];
  for (const [t, nome, expressao] of checks) if (!constraints.some(c => c.tabela === t && c.nome === nome && c.tipo === 'c' && c.validado && canonico(c.expressao) === expressao)) erros.push(`INT-1.8C: CHECK ${nome} ausente, NOT VALID ou incorreto.`);
  if (!constraints.some(c => c.tabela === tabela && c.tipo === 'p' && c.validado && JSON.stringify(c.de) === '["id"]')) erros.push('INT-1.8C: chave primária marginal incompatível.');
  const fks: [string, string, string[], string[]][] = [
    ['IPagSnapshot_parceiro_fkey', 'ParceiroFlow', ['parceiroId'], ['id']],
    ['IPagSnapshot_execucao_fkey', 'IntegracaoExecucao', ['parceiroId', 'execucaoId'], ['parceiroId', 'id']],
    ['IPagSnapshot_payload_fkey', 'IntegracaoPayload', ['parceiroId', 'execucaoId', 'geracao', 'paginaInicial'], ['parceiroId', 'execucaoId', 'geracao', 'pagina']],
  ];
  for (const [nome, destino, de, para] of fks) if (!constraints.some(c => c.tabela === tabela && c.nome === nome && c.tipo === 'f' && c.validado && c.destino === destino && c.mesmoSchema && c.excluir === 'r' && c.atualizar === 'c' && JSON.stringify(c.de) === JSON.stringify(de) && JSON.stringify(c.para) === JSON.stringify(para))) erros.push(`INT-1.8C: FK ${nome} incompatível com tenant/geração/RESTRICT.`);
  const indices = await db.$queryRaw<{ tabela: string; nome: string; valido: boolean; pronto: boolean; unico: boolean; parcial: boolean; expressao: boolean; chaves: number; atributos: number; colunas: string[]; opcoes: number[] }[]>`
    SELECT t.relname AS tabela,c.relname AS nome,i.indisvalid AS valido,i.indisready AS pronto,i.indisunique AS unico,i.indpred IS NOT NULL AS parcial,i.indexprs IS NOT NULL AS expressao,
      i.indnkeyatts::int AS chaves,i.indnatts::int AS atributos,
      ARRAY(SELECT a.attname FROM unnest(i.indkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.num ORDER BY k.ord) AS colunas,
      ARRAY(SELECT valor::int FROM unnest(i.indoption) valor) AS opcoes
    FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_class t ON t.oid=i.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname=current_schema() AND t.relname=ANY(${[tabela, 'IntegracaoExecucao']})`;
  const esperados: [string, string, string[], boolean, number[]][] = [
    [tabela, 'IPagSnapshot_tenant_key', ['parceiroId', 'id'], true, [0, 0]],
    [tabela, 'IPagSnapshot_geracao_key', ['parceiroId', 'execucaoId', 'geracao'], true, [0, 0, 0]],
    [tabela, 'IPagSnapshot_exec_estado_geracao_idx', ['parceiroId', 'execucaoId', 'situacao', 'geracao'], false, [0, 0, 0, 3]],
    ['IntegracaoExecucao', 'IExec_perfil_ultimo_inicio_idx', ['parceiroId', 'perfil', 'iniciadaEm'], false, [0, 0, 3]],
  ];
  for (const [t, nome, colunas, unico, opcoes] of esperados) if (!indices.some(i => i.tabela === t && i.nome === nome && i.valido && i.pronto && i.unico === unico && !i.parcial && !i.expressao && i.chaves === colunas.length && i.atributos === colunas.length && JSON.stringify(i.colunas) === JSON.stringify(colunas) && JSON.stringify(i.opcoes) === JSON.stringify(opcoes))) erros.push(`INT-1.8C: índice ${nome} incompatível.`);
  const gatilhos = await db.$queryRaw<{ tabela: string; nome: string; funcao: string; schema: boolean; ligado: string; tipo: number; adiavel: boolean; adiado: boolean; condicionado: boolean; definicao: string }[]>`
    SELECT c.relname AS tabela,t.tgname AS nome,p.proname AS funcao,p.pronamespace=c.relnamespace AS schema,t.tgenabled::text AS ligado,t.tgtype::int AS tipo,
      t.tgdeferrable AS adiavel,t.tginitdeferred AS adiado,t.tgqual IS NOT NULL AS condicionado,pg_get_triggerdef(t.oid,false) AS definicao
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE n.nspname=current_schema() AND NOT t.tgisinternal AND c.relname=ANY(${[tabela, 'IntegracaoExecucao', 'IntegracaoPayload']})`;
  const triggers: [string, string, string, number, boolean][] = [
    [tabela, 'IPagSnapshot_confere', 'erp_integracao_pagamento_snapshot_confere', 7, false],
    [tabela, 'IPagSnapshot_parceiro_imutavel', 'erp_parceiro_imutavel', 19, false],
    [tabela, 'IPagSnapshot_imutavel', 'erp_integracao_so_inclusao', 27, false],
    [tabela, 'IPagSnapshot_sem_truncate', 'erp_integracao_so_inclusao', 34, false],
    [tabela, 'IPagSnapshot_completude', 'erp_integracao_pagamento_final', 5, true],
    ['IntegracaoExecucao', 'IPagExec_guard', 'erp_integracao_pagamento_execucao_guard', 23, false],
    ['IntegracaoExecucao', 'IPagExec_completude', 'erp_integracao_pagamento_final', 17, true],
    ['IntegracaoPayload', 'IntegracaoPayload_confere', 'erp_integracao_payload_confere', 7, false],
  ];
  for (const [t, nome, funcao, tipo, adiado] of triggers) if (!gatilhos.some(g => g.tabela === t && g.nome === nome && g.funcao === funcao && g.schema && ['O', 'A'].includes(g.ligado) && g.tipo === tipo && g.adiavel === adiado && g.adiado === adiado && g.condicionado === (nome === 'IPagExec_completude'))) erros.push(`INT-1.8C: gatilho ${nome} ausente/desligado/incompatível.`);
  const conclusao = gatilhos.find(g => g.nome === 'IPagExec_completude');
  const condicao = conclusao?.definicao.match(/ WHEN \((.+)\) EXECUTE FUNCTION /)?.[1];
  const quando = `((new.perfil = 'pagamentos'::text) AND (new.estado = ANY (ARRAY['SUCESSO'::text, 'PENDENTE_PERIODO'::text])))`;
  if (canonico(condicao ?? null) !== quando) erros.push('INT-1.8C: condição de IPagExec_completude deve cobrir somente conclusões marginais.');
  const funcoes = await db.$queryRaw<{ nome: string; argumentos: string; retorno: string; conjunto: boolean; definer: boolean; volatilidade: string; linguagem: string; padroes: number; padrao: string | null; config: string[] | null; caminho: string; publica: boolean; tenant: boolean }[]>`
    SELECT p.proname AS nome,oidvectortypes(p.proargtypes) AS argumentos,format_type(p.prorettype,NULL) AS retorno,p.proretset AS conjunto,p.prosecdef AS definer,p.provolatile::text AS volatilidade,l.lanname AS linguagem,
      p.pronargdefaults::int AS padroes,pg_get_expr(p.proargdefaults,0) AS padrao,p.proconfig AS config,format('search_path=%I, pg_temp',n.nspname) AS caminho,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS publica,coalesce(has_function_privilege(r.oid,p.oid,'EXECUTE'),false) AS tenant
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang LEFT JOIN pg_roles r ON r.rolname='erp_tenant'
    WHERE n.nspname=current_schema() AND p.proname=ANY(${FUNCOES_DOS_PAGAMENTOS_ANALYTICS.map(f => f[0])})`;
  for (const [nome, argumentos, retorno, definer, volatilidade, padroes] of FUNCOES_DOS_PAGAMENTOS_ANALYTICS) {
    const encontradas = funcoes.filter(f => f.nome === nome), f = encontradas[0];
    if (encontradas.length !== 1 || !f || f.argumentos !== argumentos || f.retorno !== retorno || f.conjunto || f.definer !== definer || f.volatilidade !== volatilidade || f.linguagem !== 'plpgsql' || f.padroes !== padroes || f.padrao !== (padroes ? '0' : null) || JSON.stringify(f.config) !== JSON.stringify([f.caminho]) || f.publica || f.tenant) erros.push(`INT-1.8C: função ${nome} com assinatura/segurança/EXECUTE incompatíveis.`);
  }
  return erros;
}

export const FUNCOES_DOS_COMPLEMENTARES_ANALYTICS: readonly [string, string, string, boolean, string, number][] = [
  ['erp_integracao_complementares_termos', 'jsonb', 'jsonb', false, 'i', 0],
  ['erp_integracao_complementares_normalizar', 'text', 'jsonb', false, 'i', 0],
  ['erp_integracao_complementares_conferir_corpo', 'text, text, integer, jsonb, jsonb', 'void', true, 'v', 0],
  ...['erp_integracao_complementares_snapshot_confere', 'erp_integracao_complementares_execucao_guard', 'erp_integracao_complementares_final']
    .map(nome => [nome, '', 'trigger', true, 'v', 0] as [string, string, string, boolean, string, number]),
];

/** INT-1.8D: somente catálogo. Ausente antes de 58; instalação parcial nunca passa como legado. */
export async function conferirComplementaresAnalytics(db: Pick<PrismaClient, '$queryRaw'>): Promise<string[]> {
  const erros: string[] = [], tabela = 'IntegracaoDistribuicaoSnapshot';
  const [marcas] = await db.$queryRaw<{ tabela: boolean; funcao: boolean; prisma: boolean }[]>`
    SELECT to_regclass(${`"${tabela}"`}) IS NOT NULL AS tabela,
      EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=current_schema() AND p.proname=ANY(${FUNCOES_DOS_COMPLEMENTARES_ANALYTICS.map(f => f[0])})) AS funcao,
      to_regclass('_prisma_migrations') IS NOT NULL AS prisma`;
  let instalada = !!(marcas?.tabela || marcas?.funcao);
  if (!instalada && marcas?.prisma) {
    const [m] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE migration_name='20261127000000_erp_integracao_complementares' AND rolled_back_at IS NULL`;
    instalada = (m?.n ?? 0) > 0;
  }
  if (!instalada) return erros;
  const canonico = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();
  const meta = await db.$queryRaw<{ nome: string; rls: boolean; forcada: boolean; leitura: boolean; inclusao: boolean; proibidos: boolean; publica: boolean }[]>`
    SELECT c.relname AS nome,c.relrowsecurity AS rls,c.relforcerowsecurity AS forcada,
      coalesce(has_table_privilege(r.oid,c.oid,'SELECT'),false) AS leitura,coalesce(has_table_privilege(r.oid,c.oid,'INSERT'),false) AS inclusao,
      coalesce(has_table_privilege(r.oid,c.oid,'UPDATE') OR has_table_privilege(r.oid,c.oid,'DELETE') OR has_table_privilege(r.oid,c.oid,'TRUNCATE') OR has_table_privilege(r.oid,c.oid,'REFERENCES') OR has_table_privilege(r.oid,c.oid,'TRIGGER'),false) AS proibidos,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee=0) AS publica
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_roles r ON r.rolname='erp_tenant'
    WHERE n.nspname=current_schema() AND c.relname=ANY(${[tabela, 'Loja']}) AND c.relkind='r'`;
  const base = meta.find(t => t.nome === 'Loja'), marginal = meta.find(t => t.nome === tabela);
  if (!base || !marginal || marginal.rls !== base.rls || marginal.forcada !== base.rls
    || marginal.leitura !== base.rls || marginal.inclusao !== base.rls || marginal.proibidos || marginal.publica) erros.push(`INT-1.8D: ${tabela} ausente ou com RLS/ACL incompatíveis.`);
  const policies = await db.$queryRaw<{ nome: string; comando: string; permissiva: boolean; papel: boolean; usando: string | null; gravando: string | null }[]>`
    SELECT p.polname AS nome,p.polcmd::text AS comando,p.polpermissive AS permissiva,
      p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='erp_tenant')] AS papel,
      pg_get_expr(p.polqual,p.polrelid) AS usando,pg_get_expr(p.polwithcheck,p.polrelid) AS gravando
    FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relname=${tabela}`;
  const regra = `("parceiroId" = NULLIF(current_setting('app.parceiro_id'::text, true), ''::text))`;
  if (base?.rls ? policies.length !== 1 || !policies.some(p => p.nome === 'ICompSnapshot_do_parceiro' && p.comando === '*' && p.permissiva && p.papel && canonico(p.usando) === regra && canonico(p.gravando) === regra) : policies.length !== 0) erros.push('INT-1.8D: policy ICompSnapshot_do_parceiro incompatível ou acesso adicional.');
  const colunas = await db.$queryRaw<{ tabela: string; nome: string; tipo: string; precisao: number | null; nula: string; padrao: string | null }[]>`
    SELECT table_name AS tabela,column_name AS nome,data_type AS tipo,datetime_precision AS precisao,is_nullable AS nula,column_default AS padrao
    FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=ANY(${[tabela, 'IntegracaoPayload']})`;
  const campos: [string, string, string, string | null][] = [
    ...['id', 'parceiroId', 'execucaoId', 'situacao', 'hash'].map(n => [n, 'text', 'NO', null] as [string, string, string, null]),
    ['geracao', 'integer', 'NO', null], ['paginaInicial', 'integer', 'NO', '1'], ['versaoContrato', 'integer', 'NO', null],
    ['horarios', 'jsonb', 'YES', null], ['primeirosPedidos', 'jsonb', 'YES', null], ['criadoEm', 'timestamp with time zone', 'NO', 'CURRENT_TIMESTAMP'],
  ];
  for (const [nome, tipo, nula, padrao] of campos) if (!colunas.some(c => c.tabela === tabela && c.nome === nome && c.tipo === tipo && c.nula === nula && c.padrao === padrao && (nome !== 'criadoEm' || c.precisao === 3))) erros.push(`INT-1.8D: ${tabela}.${nome} incompatível.`);
  if (!colunas.some(c => c.tabela === 'IntegracaoPayload' && c.nome === 'versaoContrato' && c.tipo === 'integer' && c.nula === 'YES' && c.padrao === null)) erros.push('INT-1.8D: IntegracaoPayload.versaoContrato deve ser nullable sem default.');
  const constraints = await db.$queryRaw<{ tabela: string; nome: string; tipo: string; validado: boolean; expressao: string | null; destino: string | null; mesmoSchema: boolean; de: string[]; para: string[]; excluir: string; atualizar: string }[]>`
    SELECT t.relname AS tabela,c.conname AS nome,c.contype::text AS tipo,c.convalidated AS validado,pg_get_expr(c.conbin,c.conrelid) AS expressao,
      ref.relname AS destino,ref.relnamespace=t.relnamespace AS "mesmoSchema",c.confdeltype::text AS excluir,c.confupdtype::text AS atualizar,
      ARRAY(SELECT a.attname FROM unnest(c.conkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num ORDER BY k.ord) AS de,
      ARRAY(SELECT a.attname FROM unnest(c.confkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.num ORDER BY k.ord) AS para
    FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace LEFT JOIN pg_class ref ON ref.oid=c.confrelid
    WHERE n.nspname=current_schema() AND t.relname=ANY(${[tabela, 'IntegracaoExecucao', 'IntegracaoPayload']})`;
  // Literais e parênteses são preservados: CHECK(true), regex em maiúsculas e OR alargado falham.
  const checks: [string, string, string][] = [
    [tabela, 'ICompSnapshot_identidade', `((geracao > 0) AND ("paginaInicial" = 1) AND ("versaoContrato" = 1) AND (hash ~ '^[0-9a-f]{64}$'::text))`],
    [tabela, 'ICompSnapshot_estado', `(situacao = ANY (ARRAY['PUBLICADO'::text, 'PENDENTE_PERIODO'::text]))`],
    [tabela, 'ICompSnapshot_horarios', `((horarios IS NULL) OR (jsonb_typeof(horarios) = 'array'::text))`],
    [tabela, 'ICompSnapshot_primeiros_pedidos', `(("primeirosPedidos" IS NULL) OR (jsonb_typeof("primeirosPedidos") = 'array'::text))`],
    ['IntegracaoPayload', 'IntegracaoPayload_versao_contrato', `(("versaoContrato" IS NULL) OR ("versaoContrato" = 1))`],
    ['IntegracaoExecucao', 'IntegracaoExecucao_perfil_tipo', `(((perfil = ANY (ARRAY['diario'::text, 'pagamentos'::text, 'complementares'::text])) AND (tipo = ANY (ARRAY['D1'::text, 'REVISAO'::text, 'HISTORICO'::text]))) OR ((perfil = 'acesso'::text) AND (tipo = 'ACESSO'::text)))`],
  ];
  for (const [t, nome, expressao] of checks) if (!constraints.some(c => c.tabela === t && c.nome === nome && c.tipo === 'c' && c.validado && canonico(c.expressao) === expressao)) erros.push(`INT-1.8D: CHECK ${nome} ausente, NOT VALID ou incorreto.`);
  if (!constraints.some(c => c.tabela === tabela && c.tipo === 'p' && c.validado && JSON.stringify(c.de) === '["id"]')) erros.push('INT-1.8D: chave primária marginal incompatível.');
  const fks: [string, string, string[], string[]][] = [
    ['ICompSnapshot_parceiro_fkey', 'ParceiroFlow', ['parceiroId'], ['id']],
    ['ICompSnapshot_execucao_fkey', 'IntegracaoExecucao', ['parceiroId', 'execucaoId'], ['parceiroId', 'id']],
    ['ICompSnapshot_payload_fkey', 'IntegracaoPayload', ['parceiroId', 'execucaoId', 'geracao', 'paginaInicial'], ['parceiroId', 'execucaoId', 'geracao', 'pagina']],
  ];
  for (const [nome, destino, de, para] of fks) if (!constraints.some(c => c.tabela === tabela && c.nome === nome && c.tipo === 'f' && c.validado && c.destino === destino && c.mesmoSchema && c.excluir === 'r' && c.atualizar === 'c' && JSON.stringify(c.de) === JSON.stringify(de) && JSON.stringify(c.para) === JSON.stringify(para))) erros.push(`INT-1.8D: FK ${nome} incompatível com tenant/geração/RESTRICT.`);
  const indices = await db.$queryRaw<{ tabela: string; nome: string; valido: boolean; pronto: boolean; unico: boolean; parcial: boolean; expressao: boolean; chaves: number; atributos: number; colunas: string[]; opcoes: number[] }[]>`
    SELECT t.relname AS tabela,c.relname AS nome,i.indisvalid AS valido,i.indisready AS pronto,i.indisunique AS unico,i.indpred IS NOT NULL AS parcial,i.indexprs IS NOT NULL AS expressao,
      i.indnkeyatts::int AS chaves,i.indnatts::int AS atributos,
      ARRAY(SELECT a.attname FROM unnest(i.indkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.num ORDER BY k.ord) AS colunas,
      ARRAY(SELECT valor::int FROM unnest(i.indoption) valor) AS opcoes
    FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_class t ON t.oid=i.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname=current_schema() AND t.relname=ANY(${[tabela, 'IntegracaoExecucao']})`;
  const esperados: [string, string, string[], boolean, number[]][] = [
    [tabela, 'ICompSnapshot_tenant_key', ['parceiroId', 'id'], true, [0, 0]],
    [tabela, 'ICompSnapshot_geracao_key', ['parceiroId', 'execucaoId', 'geracao'], true, [0, 0, 0]],
    [tabela, 'ICompSnapshot_exec_estado_geracao_idx', ['parceiroId', 'execucaoId', 'situacao', 'geracao'], false, [0, 0, 0, 3]],
    ['IntegracaoExecucao', 'IExec_perfil_ultimo_inicio_idx', ['parceiroId', 'perfil', 'iniciadaEm'], false, [0, 0, 3]],
  ];
  for (const [t, nome, colunas, unico, opcoes] of esperados) if (!indices.some(i => i.tabela === t && i.nome === nome && i.valido && i.pronto && i.unico === unico && !i.parcial && !i.expressao && i.chaves === colunas.length && i.atributos === colunas.length && JSON.stringify(i.colunas) === JSON.stringify(colunas) && JSON.stringify(i.opcoes) === JSON.stringify(opcoes))) erros.push(`INT-1.8D: índice ${nome} incompatível.`);
  const gatilhos = await db.$queryRaw<{ tabela: string; nome: string; funcao: string; schema: boolean; ligado: string; tipo: number; adiavel: boolean; adiado: boolean; condicionado: boolean; definicao: string }[]>`
    SELECT c.relname AS tabela,t.tgname AS nome,p.proname AS funcao,p.pronamespace=c.relnamespace AS schema,t.tgenabled::text AS ligado,t.tgtype::int AS tipo,
      t.tgdeferrable AS adiavel,t.tginitdeferred AS adiado,t.tgqual IS NOT NULL AS condicionado,pg_get_triggerdef(t.oid,false) AS definicao
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE n.nspname=current_schema() AND NOT t.tgisinternal AND c.relname=ANY(${[tabela, 'IntegracaoExecucao', 'IntegracaoPayload']})`;
  const triggers: [string, string, string, number, boolean][] = [
    [tabela, 'ICompSnapshot_confere', 'erp_integracao_complementares_snapshot_confere', 7, false],
    [tabela, 'ICompSnapshot_parceiro_imutavel', 'erp_parceiro_imutavel', 19, false],
    [tabela, 'ICompSnapshot_imutavel', 'erp_integracao_so_inclusao', 27, false],
    [tabela, 'ICompSnapshot_sem_truncate', 'erp_integracao_so_inclusao', 34, false],
    [tabela, 'ICompSnapshot_completude', 'erp_integracao_complementares_final', 5, true],
    ['IntegracaoExecucao', 'ICompExec_guard', 'erp_integracao_complementares_execucao_guard', 23, false],
    ['IntegracaoExecucao', 'ICompExec_completude', 'erp_integracao_complementares_final', 17, true],
    ['IntegracaoPayload', 'IntegracaoPayload_confere', 'erp_integracao_payload_confere', 7, false],
  ];
  for (const [t, nome, funcao, tipo, adiado] of triggers) if (!gatilhos.some(g => g.tabela === t && g.nome === nome && g.funcao === funcao && g.schema && ['O', 'A'].includes(g.ligado) && g.tipo === tipo && g.adiavel === adiado && g.adiado === adiado && g.condicionado === (nome === 'ICompExec_completude'))) erros.push(`INT-1.8D: gatilho ${nome} ausente/desligado/incompatível.`);
  const conclusao = gatilhos.find(g => g.nome === 'ICompExec_completude');
  const condicao = conclusao?.definicao.match(/ WHEN \((.+)\) EXECUTE FUNCTION /)?.[1];
  const quando = `((new.perfil = 'complementares'::text) AND (new.estado = ANY (ARRAY['SUCESSO'::text, 'PENDENTE_PERIODO'::text])))`;
  if (canonico(condicao ?? null) !== quando) erros.push('INT-1.8D: condição de ICompExec_completude deve cobrir somente conclusões marginais.');
  const funcoes = await db.$queryRaw<{ nome: string; argumentos: string; retorno: string; conjunto: boolean; definer: boolean; volatilidade: string; linguagem: string; padroes: number; padrao: string | null; config: string[] | null; caminho: string; publica: boolean; tenant: boolean }[]>`
    SELECT p.proname AS nome,oidvectortypes(p.proargtypes) AS argumentos,format_type(p.prorettype,NULL) AS retorno,p.proretset AS conjunto,p.prosecdef AS definer,p.provolatile::text AS volatilidade,l.lanname AS linguagem,
      p.pronargdefaults::int AS padroes,pg_get_expr(p.proargdefaults,0) AS padrao,p.proconfig AS config,format('search_path=%I, pg_temp',n.nspname) AS caminho,
      EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS publica,coalesce(has_function_privilege(r.oid,p.oid,'EXECUTE'),false) AS tenant
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang LEFT JOIN pg_roles r ON r.rolname='erp_tenant'
    WHERE n.nspname=current_schema() AND p.proname=ANY(${FUNCOES_DOS_COMPLEMENTARES_ANALYTICS.map(f => f[0])})`;
  for (const [nome, argumentos, retorno, definer, volatilidade, padroes] of FUNCOES_DOS_COMPLEMENTARES_ANALYTICS) {
    const encontradas = funcoes.filter(f => f.nome === nome), f = encontradas[0];
    if (encontradas.length !== 1 || !f || f.argumentos !== argumentos || f.retorno !== retorno || f.conjunto || f.definer !== definer || f.volatilidade !== volatilidade || f.linguagem !== 'plpgsql' || f.padroes !== padroes || f.padrao !== (padroes ? '0' : null) || JSON.stringify(f.config) !== JSON.stringify([f.caminho]) || f.publica || f.tenant) erros.push(`INT-1.8D: função ${nome} com assinatura/segurança/EXECUTE incompatíveis.`);
  }
  return erros;
}

/** Os CHECKs que a 2.2a acrescentou em tabelas que já existiam (a tabela nova tem os dela de nascença). */
export const CHECKS_DA_2_2A = [
  ['DreLinha', 'DreLinha_nome_curto'],
  ['DreLinha', 'DreLinha_codigo_curto'],
  ['DreLinha', 'DreLinha_calculada_tem_codigo'],
  ['Despesa', 'Despesa_valor_faixa'],
  ['Despesa', 'Despesa_competencia_minima'],
  ['Despesa', 'Despesa_competencia_fim'],
  ['Despesa', 'Despesa_descricao_curta'],
  ['Despesa', 'Despesa_canal_nulo'],
  ['Despesa', 'Despesa_textos_curtos'],
  ['Despesa', 'Despesa_recorrente_de_mes_inteiro'],
] as const;

/** Os CHECKs que a 2.2b acrescentou em tabelas que já existiam (as duas tabelas novas têm os dela de nascença). */
export const CHECKS_DA_2_2B = [
  ['DreMeta', 'DreMeta_sem_meta_zera'],
  ['DreMeta', 'DreMeta_nome_curto'],
  ['PeriodoApuracao', 'PeriodoApuracao_fechado_tem_data'],
  ['PeriodoApuracao', 'PeriodoApuracao_fechadoPor_curto'],
] as const;

/** O CHECK que a 2.3 acrescentou em tabela que já existia (a coluna `itensSemPreco` da contagem). */
export const CHECKS_DA_2_3 = [['Contagem', 'Contagem_itensSemPreco_nao_negativo']] as const;

/** Os CHECKs que a 3.1 acrescentou em tabelas que já existiam (a ordem de produção e o razão do estoque). */
export const CHECKS_DA_3_1 = [
  ['OrdemProducao', 'OrdemProducao_concluida_tem_resultado'],
  ['OrdemProducao', 'OrdemProducao_versao_naoneg'],
  ['OrdemProducao', 'OrdemProducao_cancelada_tem_motivo'],
  ['OrdemProducao', 'OrdemProducao_iniciada_tem_data'],
  ['OrdemProducao', 'OrdemProducao_quantidades_teto'],
  ['OrdemProducao', 'OrdemProducao_codigo_do_lote'],
  ['OrdemProducao', 'OrdemProducao_validade_faixa'],
  ['OrdemProducao', 'OrdemProducao_sem_preco_naoneg'],
  ['OrdemProducao', 'OrdemProducao_textos_curtos'],
  ['MovimentoEstoque', 'MovimentoEstoque_producao_entrada_tem_ordem'],
] as const;

/** O índice único (parceiro, requisição) da 3.1: não nasce se dado antigo repetir a requisição. */
export const INDICE_DA_REQUISICAO_DO_LOTE = 'OrdemProducao_parceiroId_requisicaoId_key';

/** Os gatilhos da 3.1: sem eles o lote concluído mudaria e a entrada do lote poderia cair em outra loja. */
export const GATILHOS_DA_3_1 = ['OrdemProducao_concluida_imutavel', 'MovimentoEstoque_producao_confere'] as const;

/** As duas tabelas da 3.2 (nascem com os CHECKs validados; o que se confere é a RLS, os índices únicos e os gatilhos). */
export const TABELAS_DA_3_2 = ['ListaProducao', 'ListaProducaoItem'] as const;

/** Uma lista por loja e dia; uma linha por lote. Sem eles, dois cliques duplicariam a lista ou dois itens o mesmo lote. */
export const INDICES_DA_3_2 = ['ListaProducao_parceiroId_lojaId_dia_key', 'ListaProducaoItem_parceiroId_ordemProducaoId_key'] as const;

/** Os gatilhos da 3.2: sem eles a linha que virou lote mudaria (ou apontaria lote de outra loja) e a lista mudaria de loja ou de dia. */
export const GATILHOS_DA_3_2 = ['ListaProducao_parceiro_imutavel', 'ListaProducaoItem_parceiro_imutavel', 'ListaProducao_loja_dia_imutaveis', 'ListaProducaoItem_lote_confere'] as const;

/** Os CHECKs que a 3.3 acrescentou na ordem de produção (quem pegou o lote e desde quando). */
export const CHECKS_DA_3_3 = [
  ['OrdemProducao', 'OrdemProducao_responsavel_com_pessoa'],
  ['OrdemProducao', 'OrdemProducao_responsavel_so_em_producao'],
  ['OrdemProducao', 'OrdemProducao_responsavel_antes_do_fim'],
  ['OrdemProducao', 'OrdemProducao_responsavel_nome_curto'],
] as const;

/** Os índices da 3.3: o histórico e os indicadores leem os lotes encerrados da loja por período. */
export const INDICES_DA_3_3 = ['OrdemProducao_parceiroId_lojaId_concluidaEm_idx', 'OrdemProducao_parceiroId_lojaId_canceladaEm_idx'] as const;

/** As três tabelas da 3.4 (de tenant: RLS forçada como as outras; nascem com os CHECKs validados). */
export const TABELAS_DA_3_4 = ['EtiquetaImpressao', 'LoteDeInsumo', 'AberturaDeLote'] as const;

/** Os CHECKs que a 3.4 acrescentou em "Etiqueta" (NOT VALID + VALIDATE que só avisa: etiqueta antiga de banco de prova). */
export const CHECKS_DA_3_4 = [
  ['Etiqueta', 'Etiqueta_origem_da_emissao'],
  ['Etiqueta', 'Etiqueta_validade_nunca_inventada'],
  ['Etiqueta', 'Etiqueta_quantas_faixa'],
  ['Etiqueta', 'Etiqueta_textos_curtos'],
] as const;

/** Os índices únicos da 3.4: a chave do envio (duplo clique = o mesmo registro) e a sequência do pedido (primeira, reimpressões). */
export const INDICES_DA_3_4 = [
  'Etiqueta_parceiroId_chaveEnvio_key',
  'EtiquetaImpressao_parceiroId_chaveEnvio_key',
  'EtiquetaImpressao_parceiroId_etiquetaId_sequencia_key',
  'LoteDeInsumo_parceiroId_chaveEnvio_key',
  'AberturaDeLote_parceiroId_chaveEnvio_key',
] as const;

/** Os gatilhos da 3.4: sem eles a emissão e a abertura mudariam depois de gravadas, ou apontariam lote de outra loja ou insumo. */
export const GATILHOS_DA_3_4 = [
  'Etiqueta_origem_confere',
  'EtiquetaImpressao_confere',
  'EtiquetaImpressao_parceiro_imutavel',
  'LoteDeInsumo_confere',
  'LoteDeInsumo_parceiro_imutavel',
  'AberturaDeLote_confere',
  'AberturaDeLote_parceiro_imutavel',
] as const;

/** INT-1.1: as três tabelas de tenant da Central de Integrações (RLS forçada como as outras) e as duas globais (sem o tenant). */
export const TABELAS_DA_INT_1_1 = ['IntegracaoConexao', 'IntegracaoConexaoModulo', 'LiberacaoDeModulo'] as const;
export const GLOBAIS_DA_INT_1_1 = ['IntegracaoApp', 'IntegracaoToken'] as const;

/** Os CHECKs da INT-1.1 (nascem validados: tabelas novas). */
export const CHECKS_DA_INT_1_1 = [
  ['IntegracaoApp', 'IntegracaoApp_nome_do_segredo'],
  ['IntegracaoApp', 'IntegracaoApp_categoria_do_ambiente'],
  ['IntegracaoConexao', 'IntegracaoConexao_id_externo'],
  ['IntegracaoConexao', 'IntegracaoConexao_desligada'],
  ['IntegracaoConexaoModulo', 'IntegracaoConexaoModulo_ativo_tem_autor'],
  ['IntegracaoConexaoModulo', 'IntegracaoConexaoModulo_erro_dito'],
  ['LiberacaoDeModulo', 'LiberacaoDeModulo_modulo'],
] as const;

/** O índice único parcial (uma loja do provedor ativa num parceiro só, em toda a base) e os únicos da liberação e do módulo. */
export const INDICES_DA_INT_1_1 = ['IntegracaoConexao_externa_ativa_key', 'IntegracaoConexaoModulo_parceiroId_conexaoId_modulo_key', 'LiberacaoDeModulo_parceiroId_modulo_key'] as const;

/** Os gatilhos da INT-1.1: sem eles, loja de teste cairia em parceiro real, ou um app sem o módulo serviria a uma conexão. */
export const GATILHOS_DA_INT_1_1 = [
  'IntegracaoConexao_confere',
  'IntegracaoConexao_parceiro_imutavel',
  'IntegracaoConexaoModulo_confere',
  'IntegracaoConexaoModulo_parceiro_imutavel',
  'LiberacaoDeModulo_parceiro_imutavel',
  'IntegracaoApp_nao_apaga',
] as const;

/** Decisão 487: as funções SECURITY DEFINER com `pg_temp` no fim do search_path (sem isso, tabela temporária engana o gatilho). */
export const FUNCOES_SEGURAS_DA_487 = ['erp_integracao_conexao_confere', 'erp_integracao_modulo_confere', 'erp_exigir_parceiro_ativo'] as const;
export const GATILHOS_DA_487 = ['IntegracaoApp_imutavel'] as const;
/** Todos os privilégios de tabela: o papel do tenant não pode ter nenhum nas globais da Central. */
const PRIVILEGIOS_DE_TABELA = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] as const;

/** Os CHECKs que a I.1a acrescentou em "Insumo" (a tabela nova nasce com os dela validados). */
export const CHECKS_DA_I_1A = [
  ['Insumo', 'Insumo_classificadoPor_valido'],
  ['Insumo', 'Insumo_classificacaoMotivo_curto'],
  ['Insumo', 'Insumo_classificacao_so_com_categoria'],
  ['Insumo', 'Insumo_classificacaoLote_da_migracao'],
  ['Insumo', 'Insumo_chaveEnvio_completa'],
] as const;

/** Os índices da I.1a: a chave de envio é o que faz o reenvio do cadastro não duplicar; a chave da categoria, a semeadura repetida. */
export const INDICES_DA_I_1A = ['Insumo_parceiroId_chaveEnvio_key', 'Insumo_parceiroId_categoriaId_idx', 'CategoriaInsumo_parceiroId_chave_key', 'CategoriaInsumo_parceiroId_nome_key'] as const;

/** Os gatilhos da I.1a: sem eles a categoria do sistema poderia ser renomeada, desativada ou excluída. */
export const GATILHOS_DA_I_1A = ['CategoriaInsumo_parceiro_imutavel', 'CategoriaInsumo_sistema_protegida'] as const;

/** O CHECK que a I.1b acrescentou em "Insumo" (a marca de referência). */
export const CHECKS_DA_I_1B = [['Insumo', 'Insumo_marcaReferencia_curta']] as const;

/** O CHECK que a I.2a acrescentou em "Contagem" (as quatro tabelas novas nascem com os dela validados). */
export const CHECKS_DA_I_2A = [['Contagem', 'Contagem_retrato_so_na_fechada']] as const;

/** As quatro tabelas da I.2a (de tenant: RLS forçada como as outras). */
export const TABELAS_DA_I_2A = ['ContagemRetratoItem', 'CategoriaNaLoja', 'MetaCmvConjunto', 'MetaCmvCategoria'] as const;

/** Os índices da I.2a: o grão do conjunto de metas (NULLS NOT DISTINCT: a rede tem loja nula), o do retrato e o da meta por categoria. */
export const INDICES_DA_I_2A = [
  'MetaCmvConjunto_parceiroId_lojaId_vigenteDesde_key',
  'MetaCmvCategoria_parceiroId_conjuntoId_categoriaId_key',
  'ContagemRetratoItem_parceiroId_contagemId_insumoId_key',
  'CategoriaNaLoja_parceiroId_lojaId_categoriaId_key',
] as const;

/** O CHECK que a I.2b acrescentou em "MetaCmvConjunto" (a meta total da loja, de 0 a 100 %, só na loja que não segue a rede). */
export const CHECKS_DA_I_2B = [['MetaCmvConjunto', 'MetaCmvConjunto_total_proprio']] as const;

/** Os gatilhos da I.2a: sem eles o retrato mudaria, a soma dele não conferiria com a contagem e o conjunto de metas do passado seria reescrito. */
export const GATILHOS_DA_I_2A = [
  'ContagemRetratoItem_parceiro_imutavel',
  'ContagemRetratoItem_so_inclusao',
  'ContagemRetratoItem_sem_truncate',
  'ContagemRetratoItem_da_contagem_aberta',
  'Contagem_retrato_confere',
  'CategoriaNaLoja_parceiro_imutavel',
  'MetaCmvConjunto_parceiro_imutavel',
  'MetaCmvConjunto_so_o_mais_novo',
  'MetaCmvConjunto_sem_retroativo',
  'MetaCmvCategoria_parceiro_imutavel',
  'MetaCmvCategoria_do_conjunto_novo',
] as const;

/** Os CHECKs que a F.1a acrescentou em "Fornecedor" e "Loja" (nenhuma tabela nova: portão e RLS são os de sempre). */
export const CHECKS_DA_F_1A = [
  ['Fornecedor', 'Fornecedor_documento_formato'],
  ['Fornecedor', 'Fornecedor_inscricao_formato'],
  ['Fornecedor', 'Fornecedor_uf_valida'],
  ['Fornecedor', 'Fornecedor_cep_formato'],
  ['Fornecedor', 'Fornecedor_whatsapp_formato'],
  ['Fornecedor', 'Fornecedor_email_formato'],
  ['Fornecedor', 'Fornecedor_prazo_faixa'],
  ['Fornecedor', 'Fornecedor_textos_curtos'],
  ['Fornecedor', 'Fornecedor_chaveEnvio_completa'],
  ['Fornecedor', 'Fornecedor_completo_tem_o_basico'],
  ['Loja', 'Loja_cnpj_formato'],
] as const;

/** Os índices únicos da F.1a: a chave de envio (reenvio não duplica) e o documento fiscal (um fornecedor por CNPJ/CPF e parceiro). */
/** CPF é dado de pessoa: na saída do conferidor só aparece o miolo ("***.982.247-**"). CNPJ (empresa) aparece inteiro. */
export function documentoParaSaida(d: string): string {
  return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : (formatarDocumento(d) ?? d);
}

export const INDICE_DO_DOCUMENTO_DO_FORNECEDOR = 'Fornecedor_parceiroId_documento_key';
export const INDICES_DA_F_1A = ['Fornecedor_parceiroId_chaveEnvio_key', INDICE_DO_DOCUMENTO_DO_FORNECEDOR] as const;

/** As três tabelas da F.1b (de tenant: RLS forçada como as outras). */
export const TABELAS_DA_F_1B = ['DocumentoFiscal', 'DocumentoFiscalItem', 'VinculoItemFornecedor'] as const;

/** Os CHECKs da F.1b (as tabelas nascem com eles validados; o que se confere é que existem). */
export const CHECKS_DA_F_1B = [
  ['DocumentoFiscal', 'DocumentoFiscal_chave_44'],
  ['DocumentoFiscal', 'DocumentoFiscal_modelo_55'],
  ['DocumentoFiscal', 'DocumentoFiscal_emitente_formato'],
  ['DocumentoFiscal', 'DocumentoFiscal_destinatario_formato'],
  ['DocumentoFiscal', 'DocumentoFiscal_uf_valida'],
  ['DocumentoFiscal', 'DocumentoFiscal_textos_curtos'],
  ['DocumentoFiscal', 'DocumentoFiscal_valores_faixa'],
  ['DocumentoFiscal', 'DocumentoFiscal_sha256_formato'],
  ['DocumentoFiscal', 'DocumentoFiscal_xml_tamanho'],
  ['DocumentoFiscal', 'DocumentoFiscal_conciliado_tem_nota'],
  ['DocumentoFiscal', 'DocumentoFiscal_conciliado_tem_loja_e_fornecedor'],
  ['DocumentoFiscal', 'DocumentoFiscal_cancelado_tem_motivo'],
  ['DocumentoFiscalItem', 'DocumentoFiscalItem_nItem_faixa'],
  ['DocumentoFiscalItem', 'DocumentoFiscalItem_textos_curtos'],
  ['DocumentoFiscalItem', 'DocumentoFiscalItem_quantidade_faixa'],
  ['DocumentoFiscalItem', 'DocumentoFiscalItem_valores_faixa'],
  ['DocumentoFiscalItem', 'DocumentoFiscalItem_resolucao_inteira'],
  ['DocumentoFiscalItem', 'DocumentoFiscalItem_fator_faixa'],
  ['DocumentoFiscalItem', 'DocumentoFiscalItem_granel_sem_embalagem'],
  ['DocumentoFiscalItem', 'DocumentoFiscalItem_embalagem_precisa_insumo'],
  ['DocumentoFiscalItem', 'DocumentoFiscalItem_vinculo_precisa_insumo'],
  ['VinculoItemFornecedor', 'VinculoItemFornecedor_textos_curtos'],
  ['VinculoItemFornecedor', 'VinculoItemFornecedor_fator_faixa'],
  ['VinculoItemFornecedor', 'VinculoItemFornecedor_granel_sem_embalagem'],
] as const;

/**
 * Os índices da F.1b: a chave de acesso única por parceiro (um documento só), a nota de um documento só, a memória única por
 * fornecedor + código + unidade e a chave de acesso única entre as NOTAS que valem (parcial, só no SQL). Sem eles, o mesmo XML
 * entraria duas vezes ou duas notas ativas teriam a mesma chave.
 */
export const INDICE_DA_CHAVE_ATIVA_DA_NOTA = 'NotaEntrada_chave_ativa_key';
export const INDICES_DA_F_1B = [
  'DocumentoFiscal_parceiroId_chaveAcesso_key',
  'DocumentoFiscal_parceiroId_notaEntradaId_key',
  'DocumentoFiscalItem_parceiroId_documentoId_nItem_key',
  'VinculoItemFornecedor_parceiroId_fornecedorId_codigoProduto_key',
  INDICE_DA_CHAVE_ATIVA_DA_NOTA,
] as const;

/** O índice único TOTAL antigo da chave da nota: tem de ter saído (ele impediria conciliar de novo depois de cancelar a nota). */
export const INDICE_ANTIGO_DA_CHAVE_DA_NOTA = 'NotaEntrada_parceiroId_chaveAcesso_key';

/** Os gatilhos da F.1b: sem eles o conteúdo do documento mudaria, o cancelado voltaria e o item mudaria depois de conciliado. */
export const GATILHOS_DA_F_1B = [
  'DocumentoFiscal_parceiro_imutavel',
  'DocumentoFiscalItem_parceiro_imutavel',
  'VinculoItemFornecedor_parceiro_imutavel',
  'DocumentoFiscal_conteudo_imutavel',
  'DocumentoFiscalItem_so_na_conferencia',
  'VinculoItemFornecedor_chave_imutavel',
] as const;

/** Os índices da L.2 (relatórios de compras): sem eles o relatório pela emissão ou pelo lançamento varre as notas da loja inteira. */
export const INDICES_DA_L_2 = ['NotaEntrada_parceiroId_lojaId_emitidaEm_idx', 'NotaEntrada_parceiroId_lojaId_lancadaEm_idx'] as const;

export interface RelatorioDeFornecedores {
  /** O mesmo CNPJ/CPF em mais de um fornecedor do mesmo parceiro (o índice único não nasce enquanto isso existir). */
  repetidos: { parceiro: string; documento: string; nomes: string[] }[];
  /** Documento gravado que não passa nos dígitos verificadores (cadastro antigo): a tela mostra "Documento a conferir". */
  documentosAConferir: { parceiro: string; nome: string; documento: string }[];
  /** Quantos fornecedores ficaram "a completar" (todos os que existiam antes da F.1a). */
  aCompletar: number;
}

/**
 * Lê os fornecedores POR PARCEIRO, pelo portão (`doParceiro`): a RLS forçada só deixa o papel do tenant ver a linha, e o portão é o
 * único caminho para dado de tenant (o catálogo do Postgres não basta para listar nomes). Só leitura.
 */
export async function relatorioDeFornecedores(db: PrismaClient): Promise<RelatorioDeFornecedores> {
  const relatorio: RelatorioDeFornecedores = { repetidos: [], documentosAConferir: [], aCompletar: 0 };
  const parceiros = await db.$queryRaw<{ id: string; slug: string }[]>`SELECT "id", "slug" FROM "ParceiroFlow" ORDER BY "slug"`;
  for (const p of parceiros) {
    const linhas = await doParceiro(p.id, db).fornecedor.findMany({ select: { nome: true, documento: true, situacaoCadastro: true }, orderBy: { nome: 'asc' } });
    const porDocumento = new Map<string, string[]>();
    for (const f of linhas) {
      if (f.situacaoCadastro === 'A_COMPLETAR') relatorio.aCompletar += 1;
      if (!f.documento) continue;
      porDocumento.set(f.documento, [...(porDocumento.get(f.documento) ?? []), f.nome]);
      if (!documentoValido(f.documento)) relatorio.documentosAConferir.push({ parceiro: p.slug, nome: f.nome, documento: f.documento });
    }
    for (const [documento, nomes] of Array.from(porDocumento)) if (nomes.length > 1) relatorio.repetidos.push({ parceiro: p.slug, documento, nomes });
  }
  return relatorio;
}

/** O que a migration deixou pendente (frases prontas para o terminal); lista vazia = tudo no lugar. */
export async function conferirMigracao(db: Pick<PrismaClient, '$queryRaw'>): Promise<string[]> {
  const pendencias: string[] = [];
  const checks = await db.$queryRaw<{ tabela: string; nome: string; validado: boolean }[]>`
    SELECT c.conrelid::regclass::text AS tabela, c.conname AS nome, c.convalidated AS validado
    FROM pg_constraint c
    WHERE c.conname = ANY(${CHECKS_DA_2_1.map(([, nome]) => nome)})`;
  for (const [tabela, nome] of CHECKS_DA_2_1) {
    const achado = checks.find((c) => c.nome === nome);
    if (!achado) pendencias.push(`CHECK ${nome} (${tabela}) NÃO existe: a migration 20261025000000_erp_faturamento não foi aplicada por inteiro.`);
    else if (!achado.validado) {
      pendencias.push(`CHECK ${nome} ficou NOT VALID: corrija a linha antiga que o viola e rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
    }
  }
  const indice = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_indexes WHERE indexname = ${INDICE_DO_GRAO}`;
  if (!indice[0] || indice[0].n === 0) {
    pendencias.push(`Índice ${INDICE_DO_GRAO} NÃO existe: há mais de uma linha humana no mesmo loja × canal × dia. Corrija as duplicadas e rode o CREATE UNIQUE INDEX da migration.`);
  }
  // 2.2a: só se a migration dela já rodou (o catálogo não passa pela RLS).
  const aplicada = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_class WHERE relname = 'RegraDoPeriodo' AND relkind = 'r'`;
  if (aplicada[0]?.n) {
    const dela = await db.$queryRaw<{ nome: string; validado: boolean }[]>`
      SELECT c.conname AS nome, c.convalidated AS validado FROM pg_constraint c WHERE c.conname = ANY(${CHECKS_DA_2_2A.map(([, nome]) => nome)})`;
    for (const [tabela, nome] of CHECKS_DA_2_2A) {
      const achado = dela.find((c) => c.nome === nome);
      if (!achado) pendencias.push(`CHECK ${nome} (${tabela}) NÃO existe: a migration 20261026000000_erp_dre_despesas não foi aplicada por inteiro.`);
      else if (!achado.validado) {
        pendencias.push(`CHECK ${nome} ficou NOT VALID: corrija a linha antiga que o viola e rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
      }
    }
  }
  // 2.2b: só se a migration dela já rodou (o catálogo não passa pela RLS).
  const fechamento = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_class WHERE relname = 'DreFotografia' AND relkind = 'r'`;
  if (fechamento[0]?.n) {
    const dela = await db.$queryRaw<{ nome: string; validado: boolean }[]>`
      SELECT c.conname AS nome, c.convalidated AS validado FROM pg_constraint c WHERE c.conname = ANY(${CHECKS_DA_2_2B.map(([, nome]) => nome)})`;
    for (const [tabela, nome] of CHECKS_DA_2_2B) {
      const achado = dela.find((c) => c.nome === nome);
      if (!achado) pendencias.push(`CHECK ${nome} (${tabela}) NÃO existe: a migration 20261027000000_erp_dre_fechamento não foi aplicada por inteiro.`);
      else if (!achado.validado) {
        pendencias.push(`CHECK ${nome} ficou NOT VALID: corrija a linha antiga que o viola e rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
      }
    }
    // Os gatilhos que fazem a fotografia valer (sem eles o fechado não seria imutável).
    const gatilhos = await db.$queryRaw<{ nome: string }[]>`
      SELECT tgname AS nome FROM pg_trigger
      WHERE NOT tgisinternal AND tgname = ANY(${['DreFotografia_imutavel', 'DreFotografiaLinha_so_inclusao', 'PeriodoApuracao_fechado_imutavel', 'PeriodoApuracao_fechado_tem_fotografia', 'DreFotografia_substituida_reabre_periodo', 'DreFotografia_so_periodo_aberto', 'PeriodoApuracao_aberto_sem_fotografia_vigente', 'DreFotografia_vigente_so_em_periodo_fechado', 'DreFotografia_sem_truncate', 'DreFotografiaLinha_sem_truncate']})`;
    for (const t of ['DreFotografia_imutavel', 'DreFotografiaLinha_so_inclusao', 'PeriodoApuracao_fechado_imutavel', 'PeriodoApuracao_fechado_tem_fotografia', 'DreFotografia_substituida_reabre_periodo', 'DreFotografia_so_periodo_aberto', 'PeriodoApuracao_aberto_sem_fotografia_vigente', 'DreFotografia_vigente_so_em_periodo_fechado', 'DreFotografia_sem_truncate', 'DreFotografiaLinha_sem_truncate']) {
      if (!gatilhos.some((g) => g.nome === t)) pendencias.push(`Gatilho ${t} NÃO existe: a migration 20261027000000_erp_dre_fechamento não foi aplicada por inteiro.`);
    }
  }
  // 2.3: só se a migration dela já rodou (a coluna existe; o catálogo não passa pela RLS).
  const cmv = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'Contagem' AND column_name = 'itensSemPreco'`;
  if (cmv[0]?.n) {
    const dela = await db.$queryRaw<{ nome: string; validado: boolean }[]>`
      SELECT c.conname AS nome, c.convalidated AS validado FROM pg_constraint c WHERE c.conname = ANY(${CHECKS_DA_2_3.map(([, nome]) => nome)})`;
    for (const [tabela, nome] of CHECKS_DA_2_3) {
      const achado = dela.find((c) => c.nome === nome);
      if (!achado) pendencias.push(`CHECK ${nome} (${tabela}) NÃO existe: a migration 20261028000000_erp_cmv não foi aplicada por inteiro.`);
      else if (!achado.validado) {
        pendencias.push(`CHECK ${nome} ficou NOT VALID: corrija a linha antiga que o viola e rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
      }
    }
  }
  // 3.1: só se a migration dela já rodou (a coluna `versao` existe; o catálogo não passa pela RLS).
  const producao = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'OrdemProducao' AND column_name = 'versao'`;
  if (producao[0]?.n) {
    const dela = await db.$queryRaw<{ nome: string; validado: boolean }[]>`
      SELECT c.conname AS nome, c.convalidated AS validado FROM pg_constraint c WHERE c.conname = ANY(${CHECKS_DA_3_1.map(([, nome]) => nome)})`;
    for (const [tabela, nome] of CHECKS_DA_3_1) {
      const achado = dela.find((c) => c.nome === nome);
      if (!achado) pendencias.push(`CHECK ${nome} (${tabela}) NÃO existe: a migration 20261029000000_erp_producao não foi aplicada por inteiro.`);
      else if (!achado.validado) {
        pendencias.push(`CHECK ${nome} ficou NOT VALID: corrija a linha antiga que o viola e rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
      }
    }
    const indiceDoLote = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_indexes WHERE indexname = ${INDICE_DA_REQUISICAO_DO_LOTE}`;
    if (!indiceDoLote[0] || indiceDoLote[0].n === 0) {
      pendencias.push(`Índice ${INDICE_DA_REQUISICAO_DO_LOTE} NÃO existe: duas ordens de produção apontam a mesma requisição. Corrija a repetida e rode o CREATE UNIQUE INDEX da migration 20261029000000_erp_producao.`);
    }
    const gatilhos = await db.$queryRaw<{ nome: string }[]>`SELECT tgname AS nome FROM pg_trigger WHERE NOT tgisinternal AND tgname = ANY(${[...GATILHOS_DA_3_1]})`;
    for (const t of GATILHOS_DA_3_1) {
      if (!gatilhos.some((g) => g.nome === t)) pendencias.push(`Gatilho ${t} NÃO existe: a migration 20261029000000_erp_producao não foi aplicada por inteiro.`);
    }
  }
  // 3.2: só se a migration dela já rodou (a tabela existe; o catálogo não passa pela RLS).
  const lista = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_class WHERE relname = 'ListaProducao' AND relkind = 'r'`;
  if (lista[0]?.n) {
    const tabelas = await db.$queryRaw<{ nome: string; rls: boolean; forcada: boolean }[]>`
      SELECT relname AS nome, relrowsecurity AS rls, relforcerowsecurity AS forcada FROM pg_class WHERE relkind = 'r' AND relname = ANY(${[...TABELAS_DA_3_2, 'Loja']})`;
    const loja = tabelas.find((t) => t.nome === 'Loja');
    for (const t of TABELAS_DA_3_2) {
      const achada = tabelas.find((x) => x.nome === t);
      if (!achada) pendencias.push(`Tabela ${t} NÃO existe: a migration 20261030000000_erp_lista_do_dia não foi aplicada por inteiro.`);
      // As antigas com RLS e a nova sem: o papel do tenant não alcançaria a tabela (o ERP quebraria) ou ela ficaria sem o cinto.
      else if (loja?.rls && !(achada.rls && achada.forcada)) pendencias.push(`Tabela ${t} sem RLS forçada (as outras têm): rode o bloco da RLS da migration 20261030000000_erp_lista_do_dia como dono das tabelas.`);
    }
    const indices = await db.$queryRaw<{ nome: string }[]>`SELECT indexname AS nome FROM pg_indexes WHERE indexname = ANY(${[...INDICES_DA_3_2]})`;
    for (const i of INDICES_DA_3_2) {
      if (!indices.some((x) => x.nome === i)) pendencias.push(`Índice ${i} NÃO existe: a migration 20261030000000_erp_lista_do_dia não foi aplicada por inteiro.`);
    }
    const gatilhos = await db.$queryRaw<{ nome: string }[]>`SELECT tgname AS nome FROM pg_trigger WHERE NOT tgisinternal AND tgname = ANY(${[...GATILHOS_DA_3_2]})`;
    for (const t of GATILHOS_DA_3_2) {
      if (!gatilhos.some((g) => g.nome === t)) pendencias.push(`Gatilho ${t} NÃO existe: a migration 20261030000000_erp_lista_do_dia não foi aplicada por inteiro.`);
    }
  }
  // 3.3: só se a migration dela já rodou (a coluna existe; o catálogo não passa pela RLS).
  const equipe = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'OrdemProducao' AND column_name = 'responsavelDesde'`;
  if (equipe[0]?.n) {
    const dela = await db.$queryRaw<{ nome: string; validado: boolean }[]>`
      SELECT c.conname AS nome, c.convalidated AS validado FROM pg_constraint c WHERE c.conname = ANY(${CHECKS_DA_3_3.map(([, nome]) => nome)})`;
    for (const [tabela, nome] of CHECKS_DA_3_3) {
      const achado = dela.find((c) => c.nome === nome);
      if (!achado) pendencias.push(`CHECK ${nome} (${tabela}) NÃO existe: a migration 20261031000000_erp_producao_equipe não foi aplicada por inteiro.`);
      else if (!achado.validado) {
        pendencias.push(`CHECK ${nome} ficou NOT VALID: corrija a linha antiga que o viola e rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
      }
    }
    const indices = await db.$queryRaw<{ nome: string }[]>`SELECT indexname AS nome FROM pg_indexes WHERE indexname = ANY(${[...INDICES_DA_3_3]})`;
    for (const i of INDICES_DA_3_3) {
      if (!indices.some((x) => x.nome === i)) pendencias.push(`Índice ${i} NÃO existe: a migration 20261031000000_erp_producao_equipe não foi aplicada por inteiro.`);
    }
  }
  // I.1a: só se a migration dela já rodou (a tabela existe; o catálogo não passa pela RLS).
  const categorias = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_class WHERE relname = 'CategoriaInsumo' AND relkind = 'r'`;
  if (categorias[0]?.n) {
    const tabelas = await db.$queryRaw<{ nome: string; rls: boolean; forcada: boolean }[]>`
      SELECT relname AS nome, relrowsecurity AS rls, relforcerowsecurity AS forcada FROM pg_class WHERE relkind = 'r' AND relname = ANY(${['CategoriaInsumo', 'Loja']})`;
    const loja = tabelas.find((t) => t.nome === 'Loja');
    const dela = tabelas.find((t) => t.nome === 'CategoriaInsumo');
    // As antigas com RLS e a nova sem: o papel do tenant não alcançaria a tabela (o ERP quebraria) ou ela ficaria sem o cinto.
    if (loja?.rls && !(dela?.rls && dela.forcada)) {
      pendencias.push('Tabela CategoriaInsumo sem RLS forçada (as outras têm): rode o bloco da RLS da migration 20261101000000_erp_insumo_categorias como dono das tabelas.');
    }
    const checks = await db.$queryRaw<{ nome: string; validado: boolean }[]>`
      SELECT c.conname AS nome, c.convalidated AS validado FROM pg_constraint c WHERE c.conname = ANY(${CHECKS_DA_I_1A.map(([, nome]) => nome)})`;
    for (const [tabela, nome] of CHECKS_DA_I_1A) {
      const achado = checks.find((c) => c.nome === nome);
      if (!achado) pendencias.push(`CHECK ${nome} (${tabela}) NÃO existe: a migration 20261101000000_erp_insumo_categorias não foi aplicada por inteiro.`);
      else if (!achado.validado) {
        pendencias.push(`CHECK ${nome} ficou NOT VALID: corrija a linha antiga que o viola e rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
      }
    }
    const indices = await db.$queryRaw<{ nome: string }[]>`SELECT indexname AS nome FROM pg_indexes WHERE indexname = ANY(${[...INDICES_DA_I_1A]})`;
    for (const i of INDICES_DA_I_1A) {
      if (!indices.some((x) => x.nome === i)) pendencias.push(`Índice ${i} NÃO existe: a migration 20261101000000_erp_insumo_categorias não foi aplicada por inteiro.`);
    }
    const gatilhos = await db.$queryRaw<{ nome: string }[]>`SELECT tgname AS nome FROM pg_trigger WHERE NOT tgisinternal AND tgname = ANY(${[...GATILHOS_DA_I_1A]})`;
    for (const t of GATILHOS_DA_I_1A) {
      if (!gatilhos.some((g) => g.nome === t)) pendencias.push(`Gatilho ${t} NÃO existe: a migration 20261101000000_erp_insumo_categorias não foi aplicada por inteiro.`);
    }
  }
  // I.1b: só se a migration dela já rodou (a coluna existe; o catálogo não passa pela RLS).
  const clareza = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'Insumo' AND column_name = 'marcaReferencia'`;
  if (clareza[0]?.n) {
    const dela = await db.$queryRaw<{ nome: string; validado: boolean }[]>`
      SELECT c.conname AS nome, c.convalidated AS validado FROM pg_constraint c WHERE c.conname = ANY(${CHECKS_DA_I_1B.map(([, nome]) => nome)})`;
    for (const [tabela, nome] of CHECKS_DA_I_1B) {
      const achado = dela.find((c) => c.nome === nome);
      if (!achado) pendencias.push(`CHECK ${nome} (${tabela}) NÃO existe: a migration 20261102000000_erp_insumo_clareza não foi aplicada por inteiro.`);
      else if (!achado.validado) {
        pendencias.push(`CHECK ${nome} ficou NOT VALID: corrija a linha antiga que o viola e rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
      }
    }
    // O valor novo do tipo (material de limpeza e uso) e a coluna da confirmação da conservação.
    const material = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'InsumoTipo' AND e.enumlabel = 'MATERIAL'`;
    if (!material[0]?.n) pendencias.push('O tipo MATERIAL NÃO existe em InsumoTipo: a migration 20261102000000_erp_insumo_clareza não foi aplicada por inteiro.');
    const confirmada = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'Insumo' AND column_name = 'conservacaoConfirmadaEm'`;
    if (!confirmada[0]?.n) pendencias.push('A coluna Insumo.conservacaoConfirmadaEm NÃO existe: a migration 20261102010000_erp_insumo_conservacao_confirmada não foi aplicada.');
  }
  // I.2a: só se a migration dela já rodou (a coluna existe; o catálogo não passa pela RLS).
  const cmvCategorias = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'Contagem' AND column_name = 'retratoGravadoEm'`;
  if (cmvCategorias[0]?.n) {
    const tabelas = await db.$queryRaw<{ nome: string; rls: boolean; forcada: boolean }[]>`
      SELECT relname AS nome, relrowsecurity AS rls, relforcerowsecurity AS forcada FROM pg_class WHERE relkind = 'r' AND relname = ANY(${[...TABELAS_DA_I_2A, 'Loja']})`;
    const loja = tabelas.find((t) => t.nome === 'Loja');
    for (const t of TABELAS_DA_I_2A) {
      const achada = tabelas.find((x) => x.nome === t);
      if (!achada) pendencias.push(`Tabela ${t} NÃO existe: a migration 20261103000000_erp_cmv_categorias não foi aplicada por inteiro.`);
      // As antigas com RLS e a nova sem: o papel do tenant não alcançaria a tabela (o ERP quebraria) ou ela ficaria sem o cinto.
      else if (loja?.rls && !(achada.rls && achada.forcada)) pendencias.push(`Tabela ${t} sem RLS forçada (as outras têm): rode o bloco da RLS da migration 20261103000000_erp_cmv_categorias como dono das tabelas.`);
    }
    const dela = await db.$queryRaw<{ nome: string; validado: boolean }[]>`
      SELECT c.conname AS nome, c.convalidated AS validado FROM pg_constraint c WHERE c.conname = ANY(${CHECKS_DA_I_2A.map(([, nome]) => nome)})`;
    for (const [tabela, nome] of CHECKS_DA_I_2A) {
      const achado = dela.find((c) => c.nome === nome);
      if (!achado) pendencias.push(`CHECK ${nome} (${tabela}) NÃO existe: a migration 20261103000000_erp_cmv_categorias não foi aplicada por inteiro.`);
      else if (!achado.validado) {
        pendencias.push(`CHECK ${nome} ficou NOT VALID: corrija a linha antiga que o viola e rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
      }
    }
    const indices = await db.$queryRaw<{ nome: string }[]>`SELECT indexname AS nome FROM pg_indexes WHERE indexname = ANY(${[...INDICES_DA_I_2A]})`;
    for (const i of INDICES_DA_I_2A) {
      if (!indices.some((x) => x.nome === i)) pendencias.push(`Índice ${i} NÃO existe: a migration 20261103000000_erp_cmv_categorias não foi aplicada por inteiro.`);
    }
    const gatilhos = await db.$queryRaw<{ nome: string }[]>`SELECT tgname AS nome FROM pg_trigger WHERE NOT tgisinternal AND tgname = ANY(${[...GATILHOS_DA_I_2A]})`;
    for (const t of GATILHOS_DA_I_2A) {
      if (!gatilhos.some((g) => g.nome === t)) pendencias.push(`Gatilho ${t} NÃO existe: a migration 20261103000000_erp_cmv_categorias (e a 20261103010000_erp_cmv_categorias_endurecimento) não foi aplicada por inteiro.`);
    }
  }
  // I.2b: só se a migration dela já rodou (a coluna existe; o catálogo não passa pela RLS).
  const metaTotal = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'MetaCmvConjunto' AND column_name = 'metaTotalBp'`;
  if (metaTotal[0]?.n) {
    const dela = await db.$queryRaw<{ nome: string; validado: boolean }[]>`
      SELECT c.conname AS nome, c.convalidated AS validado FROM pg_constraint c WHERE c.conname = ANY(${CHECKS_DA_I_2B.map(([, nome]) => nome)})`;
    for (const [tabela, nome] of CHECKS_DA_I_2B) {
      const achado = dela.find((c) => c.nome === nome);
      if (!achado) pendencias.push(`CHECK ${nome} (${tabela}) NÃO existe: a migration 20261104000000_erp_cmv_real_categorias não foi aplicada por inteiro.`);
      else if (!achado.validado) {
        pendencias.push(`CHECK ${nome} ficou NOT VALID: corrija a linha antiga que o viola e rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
      }
    }
  }
  // F.1a: só se a migration dela já rodou (a coluna existe; o catálogo não passa pela RLS).
  const cadastro = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'Fornecedor' AND column_name = 'situacaoCadastro'`;
  if (cadastro[0]?.n) {
    const dela = await db.$queryRaw<{ nome: string; validado: boolean }[]>`
      SELECT c.conname AS nome, c.convalidated AS validado FROM pg_constraint c WHERE c.conname = ANY(${CHECKS_DA_F_1A.map(([, nome]) => nome)})`;
    for (const [tabela, nome] of CHECKS_DA_F_1A) {
      const achado = dela.find((c) => c.nome === nome);
      if (!achado) pendencias.push(`CHECK ${nome} (${tabela}) NÃO existe: a migration 20261105000000_erp_fornecedor_cadastro não foi aplicada por inteiro.`);
      else if (!achado.validado) {
        pendencias.push(`CHECK ${nome} ficou NOT VALID: corrija a linha antiga que o viola e rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
      }
    }
    const indices = await db.$queryRaw<{ nome: string }[]>`SELECT indexname AS nome FROM pg_indexes WHERE indexname = ANY(${[...INDICES_DA_F_1A]})`;
    for (const i of INDICES_DA_F_1A) {
      if (indices.some((x) => x.nome === i)) continue;
      if (i !== INDICE_DO_DOCUMENTO_DO_FORNECEDOR) {
        pendencias.push(`Índice ${i} NÃO existe: a migration 20261105000000_erp_fornecedor_cadastro não foi aplicada por inteiro.`);
        continue;
      }
      pendencias.push(
        `Índice ${i} NÃO existe: há fornecedores do mesmo parceiro com o mesmo CNPJ/CPF. Corrija o cadastro de cada um (o documento certo, ou "Compras sem nota fiscal" e o documento em branco) e rode o CREATE UNIQUE INDEX "${i}" ON "Fornecedor"("parceiroId", "documento") WHERE "documento" IS NOT NULL; da migration 20261105000000_erp_fornecedor_cadastro. Enquanto isso o servidor já recusa documento repetido.`,
      );
      // O objeto de teste só com `$queryRaw` (sem cliente completo) não lista os pares; o cliente de verdade lista.
      const rel = typeof (db as Partial<PrismaClient>).$transaction === 'function' ? await relatorioDeFornecedores(db as PrismaClient) : null;
      for (const r of rel?.repetidos ?? []) {
        pendencias.push(`  CNPJ/CPF repetido no parceiro ${r.parceiro}: ${documentoParaSaida(r.documento)} em ${r.nomes.map((n) => `“${n}”`).join(' e ')}.`);
      }
    }
  }
  // F.1b: só se a migration dela já rodou (a tabela existe; o catálogo não passa pela RLS).
  const documentos = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_class WHERE relname = 'DocumentoFiscal' AND relkind = 'r'`;
  if (documentos[0]?.n) {
    const tabelas = await db.$queryRaw<{ nome: string; rls: boolean; forcada: boolean }[]>`
      SELECT relname AS nome, relrowsecurity AS rls, relforcerowsecurity AS forcada FROM pg_class WHERE relkind = 'r' AND relname = ANY(${[...TABELAS_DA_F_1B, 'Loja']})`;
    const loja = tabelas.find((t) => t.nome === 'Loja');
    for (const t of TABELAS_DA_F_1B) {
      const achada = tabelas.find((x) => x.nome === t);
      if (!achada) pendencias.push(`Tabela ${t} NÃO existe: a migration 20261106000000_erp_documento_fiscal não foi aplicada por inteiro.`);
      // As antigas com RLS e a nova sem: o papel do tenant não alcançaria a tabela (o ERP quebraria) ou ela ficaria sem o cinto.
      else if (loja?.rls && !(achada.rls && achada.forcada)) pendencias.push(`Tabela ${t} sem RLS forçada (as outras têm): rode o bloco da RLS da migration 20261106000000_erp_documento_fiscal como dono das tabelas.`);
    }
    const dela = await db.$queryRaw<{ nome: string; validado: boolean }[]>`
      SELECT c.conname AS nome, c.convalidated AS validado FROM pg_constraint c WHERE c.conname = ANY(${CHECKS_DA_F_1B.map(([, nome]) => nome)})`;
    for (const [tabela, nome] of CHECKS_DA_F_1B) {
      const achado = dela.find((c) => c.nome === nome);
      if (!achado) pendencias.push(`CHECK ${nome} (${tabela}) NÃO existe: a migration 20261106000000_erp_documento_fiscal não foi aplicada por inteiro.`);
      else if (!achado.validado) pendencias.push(`CHECK ${nome} ficou NOT VALID: corrija a linha que o viola e rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
    }
    const indices = await db.$queryRaw<{ nome: string }[]>`SELECT indexname AS nome FROM pg_indexes WHERE indexname = ANY(${[...INDICES_DA_F_1B, INDICE_ANTIGO_DA_CHAVE_DA_NOTA]})`;
    for (const i of INDICES_DA_F_1B) {
      if (indices.some((x) => x.nome === i)) continue;
      pendencias.push(
        i === INDICE_DA_CHAVE_ATIVA_DA_NOTA
          ? `Índice ${i} NÃO existe: há duas notas ativas com a mesma chave de acesso. Cancele a repetida e rode o CREATE UNIQUE INDEX "${i}" ON "NotaEntrada"("parceiroId", "chaveAcesso") WHERE "chaveAcesso" IS NOT NULL AND "status" <> 'CANCELADA'; da migration 20261106000000_erp_documento_fiscal.`
          : `Índice ${i} NÃO existe: a migration 20261106000000_erp_documento_fiscal não foi aplicada por inteiro.`,
      );
    }
    if (indices.some((x) => x.nome === INDICE_ANTIGO_DA_CHAVE_DA_NOTA)) {
      pendencias.push(`O índice antigo ${INDICE_ANTIGO_DA_CHAVE_DA_NOTA} (chave única TOTAL) continua: com ele, cancelar a nota conciliada não libera a chave. Rode DROP INDEX "${INDICE_ANTIGO_DA_CHAVE_DA_NOTA}"; depois de criar o ${INDICE_DA_CHAVE_ATIVA_DA_NOTA}.`);
    }
    const gatilhos = await db.$queryRaw<{ nome: string }[]>`SELECT tgname AS nome FROM pg_trigger WHERE NOT tgisinternal AND tgname = ANY(${[...GATILHOS_DA_F_1B]})`;
    for (const t of GATILHOS_DA_F_1B) {
      if (!gatilhos.some((g) => g.nome === t)) pendencias.push(`Gatilho ${t} NÃO existe: a migration 20261106000000_erp_documento_fiscal não foi aplicada por inteiro.`);
    }
  }
  // L.2: dois índices aditivos (o catálogo não passa pela RLS). Esperados quando a migration consta como aplicada OU quando um dos dois
  // já existe (aplicada pela metade); antes dela, o banco da fase anterior fica limpo.
  const indicesL2 = await db.$queryRaw<{ nome: string }[]>`SELECT indexname AS nome FROM pg_indexes WHERE indexname = ANY(${[...INDICES_DA_L_2]})`;
  const registro = await db.$queryRaw<{ existe: boolean }[]>`SELECT to_regclass('public."_prisma_migrations"') IS NOT NULL AS existe`;
  const constaAplicada = registro[0]?.existe
    ? ((await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE migration_name = '20261107000000_erp_relatorio_compras' AND finished_at IS NOT NULL`)[0]?.n ?? 0) > 0
    : false;
  if (indicesL2.length > 0 || constaAplicada) {
    for (const i of INDICES_DA_L_2) {
      if (!indicesL2.some((x) => x.nome === i)) pendencias.push(`Índice ${i} NÃO existe: a migration 20261107000000_erp_relatorio_compras não foi aplicada por inteiro. Rode o CREATE INDEX dela.`);
    }
  }
  // 3.4: só se a migration dela já rodou (a tabela existe; o catálogo não passa pela RLS).
  const etiquetas = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_class WHERE relname = 'EtiquetaImpressao' AND relkind = 'r'`;
  if (etiquetas[0]?.n) {
    const M = '20261110000000_erp_etiquetas';
    const tabelas = await db.$queryRaw<{ nome: string; rls: boolean; forcada: boolean }[]>`
      SELECT relname AS nome, relrowsecurity AS rls, relforcerowsecurity AS forcada FROM pg_class WHERE relkind = 'r' AND relname = ANY(${[...TABELAS_DA_3_4, 'Loja']})`;
    const loja = tabelas.find((t) => t.nome === 'Loja');
    for (const t of TABELAS_DA_3_4) {
      const achada = tabelas.find((x) => x.nome === t);
      if (!achada) pendencias.push(`Tabela ${t} NÃO existe: a migration ${M} não foi aplicada por inteiro.`);
      // As antigas com RLS e a nova sem: o papel do tenant não alcançaria a tabela (o ERP quebraria) ou ela ficaria sem o cinto.
      else if (loja?.rls && !(achada.rls && achada.forcada)) pendencias.push(`Tabela ${t} sem RLS forçada (as outras têm): rode o bloco da RLS da migration ${M} como dono das tabelas.`);
    }
    const dela = await db.$queryRaw<{ nome: string; validado: boolean }[]>`
      SELECT c.conname AS nome, c.convalidated AS validado FROM pg_constraint c WHERE c.conname = ANY(${CHECKS_DA_3_4.map(([, nome]) => nome)})`;
    for (const [tabela, nome] of CHECKS_DA_3_4) {
      const achado = dela.find((c) => c.nome === nome);
      if (!achado) pendencias.push(`CHECK ${nome} (${tabela}) NÃO existe: a migration ${M} não foi aplicada por inteiro.`);
      else if (!achado.validado) pendencias.push(`CHECK ${nome} ficou NOT VALID: corrija a etiqueta antiga que o viola e rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
    }
    const indices = await db.$queryRaw<{ nome: string }[]>`SELECT indexname AS nome FROM pg_indexes WHERE indexname = ANY(${[...INDICES_DA_3_4]})`;
    for (const i of INDICES_DA_3_4) {
      if (!indices.some((x) => x.nome === i)) pendencias.push(`Índice ${i} NÃO existe: a migration ${M} não foi aplicada por inteiro.`);
    }
    const gatilhos = await db.$queryRaw<{ nome: string }[]>`SELECT tgname AS nome FROM pg_trigger WHERE NOT tgisinternal AND tgname = ANY(${[...GATILHOS_DA_3_4]})`;
    for (const t of GATILHOS_DA_3_4) {
      if (!gatilhos.some((g) => g.nome === t)) pendencias.push(`Gatilho ${t} NÃO existe: a migration ${M} não foi aplicada por inteiro.`);
    }
  }
  // INT-1.1: só se a migration dela já rodou (a tabela existe; o catálogo não passa pela RLS).
  const integracao = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_class WHERE relname = 'IntegracaoConexao' AND relkind = 'r'`;
  if (integracao[0]?.n) {
    const M = '20261115000000_erp_integracao_fundacao';
    const tabelas = await db.$queryRaw<{ nome: string; rls: boolean; forcada: boolean }[]>`
      SELECT relname AS nome, relrowsecurity AS rls, relforcerowsecurity AS forcada FROM pg_class WHERE relkind = 'r' AND relname = ANY(${[...TABELAS_DA_INT_1_1, ...GLOBAIS_DA_INT_1_1, 'Loja']})`;
    const loja = tabelas.find((t) => t.nome === 'Loja');
    for (const t of [...TABELAS_DA_INT_1_1, ...GLOBAIS_DA_INT_1_1]) {
      const achada = tabelas.find((x) => x.nome === t);
      if (!achada) pendencias.push(`Tabela ${t} NÃO existe: a migration ${M} não foi aplicada por inteiro.`);
      else if (loja?.rls && (TABELAS_DA_INT_1_1 as readonly string[]).includes(t) && !(achada.rls && achada.forcada)) {
        pendencias.push(`Tabela ${t} sem RLS forçada (as outras têm): rode o bloco da RLS da migration ${M} como dono das tabelas.`);
      }
    }
    // As globais não podem ficar ao alcance do papel do tenant (nenhum privilégio); nas de tenant, sem DELETE e com a política.
    const papel = await db.$queryRaw<{ existe: boolean }[]>`SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_tenant') AS existe`;
    if (papel[0]?.existe) {
      for (const t of GLOBAIS_DA_INT_1_1) {
        for (const p of PRIVILEGIOS_DE_TABELA) {
          const alcance = await db.$queryRaw<{ pode: boolean }[]>`SELECT has_table_privilege('erp_tenant', ${`"${t}"`}, ${p}) AS pode`;
          if (alcance[0]?.pode) pendencias.push(`O papel erp_tenant tem ${p} na tabela global ${t}: rode o REVOKE da migration ${M}.`);
        }
      }
      for (const t of TABELAS_DA_INT_1_1) {
        const apaga = await db.$queryRaw<{ pode: boolean }[]>`SELECT has_table_privilege('erp_tenant', ${`"${t}"`}, 'DELETE') AS pode`;
        if (apaga[0]?.pode) pendencias.push(`O papel erp_tenant pode apagar em ${t} (desligar e bloquear são estados): rode REVOKE DELETE ON "${t}" FROM erp_tenant;`);
      }
    }
    if (loja?.rls) {
      const politicas = await db.$queryRaw<{ tabela: string; permissiva: string; usando: string | null; gravando: string | null }[]>`
        SELECT tablename AS tabela, permissive AS permissiva, qual AS usando, with_check AS gravando FROM pg_policies WHERE policyname = ANY(${TABELAS_DA_INT_1_1.map((t) => `${t}_do_parceiro`)})`;
      for (const t of TABELAS_DA_INT_1_1) {
        const pol = politicas.find((x) => x.tabela === t);
        // Decisão 488: a leitura (USING) E a gravação (WITH CHECK) filtram pelo parceiro.
        if (!pol || !/app\.parceiro_id/.test(pol.usando ?? '') || !/app\.parceiro_id/.test(pol.gravando ?? '')) {
          pendencias.push(`Política ${t}_do_parceiro ausente ou sem o filtro do parceiro na leitura ou na gravação: rode o bloco da RLS da migration ${M}.`);
        }
      }
      const outras = await db.$queryRaw<{ tabela: string; nome: string }[]>`
        SELECT tablename AS tabela, policyname AS nome FROM pg_policies WHERE tablename = ANY(${[...TABELAS_DA_INT_1_1]}) AND policyname <> ALL(${TABELAS_DA_INT_1_1.map((t) => `${t}_do_parceiro`)})`;
      for (const o of outras) pendencias.push(`Política a mais em ${o.tabela} (${o.nome}): políticas somam acesso; confira e apague.`);
    }
    const dela = await db.$queryRaw<{ nome: string; validado: boolean }[]>`
      SELECT c.conname AS nome, c.convalidated AS validado FROM pg_constraint c WHERE c.conname = ANY(${CHECKS_DA_INT_1_1.map(([, nome]) => nome)})`;
    for (const [tabela, nome] of CHECKS_DA_INT_1_1) {
      const achado = dela.find((c) => c.nome === nome);
      if (!achado) pendencias.push(`CHECK ${nome} (${tabela}) NÃO existe: a migration ${M} não foi aplicada por inteiro.`);
      else if (!achado.validado) pendencias.push(`CHECK ${nome} ficou NOT VALID: rode ALTER TABLE "${tabela}" VALIDATE CONSTRAINT "${nome}";`);
    }
    const indices = await db.$queryRaw<{ nome: string }[]>`SELECT indexname AS nome FROM pg_indexes WHERE indexname = ANY(${[...INDICES_DA_INT_1_1]})`;
    for (const i of INDICES_DA_INT_1_1) {
      if (!indices.some((x) => x.nome === i)) pendencias.push(`Índice ${i} NÃO existe: a migration ${M} não foi aplicada por inteiro.`);
    }
    const gatilhos = await db.$queryRaw<{ nome: string }[]>`SELECT tgname AS nome FROM pg_trigger WHERE NOT tgisinternal AND tgname = ANY(${[...GATILHOS_DA_INT_1_1]})`;
    for (const t of GATILHOS_DA_INT_1_1) {
      if (!gatilhos.some((g) => g.nome === t)) pendencias.push(`Gatilho ${t} NÃO existe: a migration ${M} não foi aplicada por inteiro.`);
    }
    // Decisão 488: gatilho existente mas desligado não protege nada.
    const desligados = await db.$queryRaw<{ nome: string; tabela: string }[]>`
      SELECT t.tgname AS nome, c.relname AS tabela FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      WHERE NOT t.tgisinternal AND t.tgenabled = 'D' AND t.tgname = ANY(${[...GATILHOS_DA_INT_1_1, ...GATILHOS_DA_487]})`;
    for (const d of desligados) pendencias.push(`Gatilho ${d.nome} está DESLIGADO: rode ALTER TABLE "${d.tabela}" ENABLE TRIGGER "${d.nome}";`);
    // A correção do pg_temp supõe que o tenant não cria objeto no schema (senão, troca uma tabela de verdade pela dele).
    if (papel[0]?.existe) {
      const cria = await db.$queryRaw<{ pode: boolean }[]>`SELECT has_schema_privilege('erp_tenant', current_schema(), 'CREATE') AS pode`;
      if (cria[0]?.pode) pendencias.push('O papel erp_tenant pode criar objetos no schema do banco: rode REVOKE CREATE ON SCHEMA <schema> FROM erp_tenant, PUBLIC;');
    }
    // Decisão 487 (só depois que a migration dela rodou: o gatilho do app é dela).
    const M2 = '20261116000000_erp_integracao_endurecimento';
    const dela487 = await db.$queryRaw<{ nome: string }[]>`SELECT tgname AS nome FROM pg_trigger WHERE NOT tgisinternal AND tgname = ANY(${[...GATILHOS_DA_487]})`;
    // O CHECK novo do nome do segredo também é dela: com ele ou com o gatilho, a 487 rodou (vale para banco montado sem o Prisma).
    const aplicada487 = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_constraint WHERE conname = 'IntegracaoApp_nome_do_segredo' AND pg_get_constraintdef(oid) LIKE '%CLIENT_SECRET%'`;
    if (dela487.length > 0 || (aplicada487[0]?.n ?? 0) > 0) {
      for (const t of GATILHOS_DA_487) {
        if (!dela487.some((g) => g.nome === t)) pendencias.push(`Gatilho ${t} NÃO existe: a migration ${M2} não foi aplicada por inteiro.`);
      }
      const funcoes = await db.$queryRaw<{ nome: string; config: string[] | null }[]>`SELECT proname AS nome, proconfig AS config FROM pg_proc WHERE proname = ANY(${[...FUNCOES_SEGURAS_DA_487]})`;
      for (const f of FUNCOES_SEGURAS_DA_487) {
        const achada = funcoes.find((x) => x.nome === f);
        const caminho = achada?.config?.find((c) => c.startsWith('search_path='));
        if (!achada) pendencias.push(`Função ${f} NÃO existe: a migration ${M2} não foi aplicada por inteiro.`);
        else if (!caminho || !/,\s*pg_temp$/.test(caminho)) pendencias.push(`Função ${f} sem pg_temp no fim do search_path (tabela temporária engana o gatilho): rode o último bloco da migration ${M2}.`);
      }
    }
  }
  // A coluna marca a aplicação desta migration, como as demais fases opcionais deste conferidor.
  const taxaIndependente = await db.$queryRaw<{ tipo: string; nula: string; padrao: string | null }[]>`
    SELECT data_type AS tipo, is_nullable AS nula, column_default AS padrao FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'CanalConfig' AND column_name = 'taxaConfigurada'`;
  if (taxaIndependente.length) {
    const c = taxaIndependente[0];
    if (c.tipo !== 'boolean' || c.nula !== 'NO' || c.padrao !== 'true') {
      pendencias.push('Coluna CanalConfig.taxaConfigurada deve ser BOOLEAN NOT NULL DEFAULT true: confira a migration 20261119000000_erp_taxa_ifood_independente.');
    }
    const check = await db.$queryRaw<{ validado: boolean }[]>`
      SELECT c.convalidated AS validado FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
      WHERE c.conname = ${CHECK_DA_META_SEM_TAXA} AND t.relname = ${'CanalConfig'} AND n.nspname = current_schema()`;
    if (!check.length) pendencias.push(`CHECK ${CHECK_DA_META_SEM_TAXA} (CanalConfig) NÃO existe: a migration 20261119000000_erp_taxa_ifood_independente não foi aplicada por inteiro.`);
    else if (!check[0].validado) pendencias.push(`CHECK ${CHECK_DA_META_SEM_TAXA} ficou NOT VALID: rode ALTER TABLE "CanalConfig" VALIDATE CONSTRAINT "${CHECK_DA_META_SEM_TAXA}";`);
  }
  pendencias.push(...await conferirClassificacaoDeFichas(db));
  pendencias.push(...await conferirFaixasDeCmv(db));
  pendencias.push(...await conferirEnvioDaFicha(db));
  pendencias.push(...await conferirPistaQuente(db));
  pendencias.push(...await conferirPipelineIntegracao(db));
  pendencias.push(...await conferirClientesDoFaturamento(db));
  pendencias.push(...await conferirPonteAnalytics(db));
  pendencias.push(...await conferirPagamentosAnalytics(db));
  pendencias.push(...await conferirComplementaresAnalytics(db));
  return pendencias;
}

async function principal() {
  const db = new PrismaClient();
  try {
    const pendencias = await conferirMigracao(db);
    // F.1a: o que NÃO é pendência da migration, mas é dado antigo que a equipe precisa resolver (não muda o código de saída).
    const rel = await relatorioDeFornecedores(db).catch((e: unknown) => {
      console.error(`Não consegui montar o relatório de fornecedores (a conferência da migration segue): ${e instanceof Error ? e.message : String(e)}`);
      return null;
    });
    if (rel && (rel.aCompletar > 0 || rel.documentosAConferir.length > 0)) {
      console.log(`Fornecedores: ${rel.aCompletar} a completar (cadastro anterior à F.1a: falta e-mail, WhatsApp e, se for o caso, razão social).`);
      for (const d of rel.documentosAConferir) console.log(`  Documento a conferir no parceiro ${d.parceiro}: “${d.nome}” tem ${documentoParaSaida(d.documento)}, que não passa nos dígitos verificadores.`);
    }
    if (pendencias.length === 0) {
      console.log('Migrations da 2.1, da 2.2a, da 2.2b, da 2.3, da 3.1, da 3.2, da 3.3, da I.1a, da I.1b, da I.2a, da I.2b, da F.1a, da F.1b, da L.2, da 3.4, da INT-1.1 e do endurecimento da Central (decisão 487) conferidas: os CHECKs estão validados, o índice do grão humano, o da requisição do lote, as tabelas da lista do dia, das categorias, das metas por categoria, da nota fiscal por XML, das etiquetas e da Central de Integrações (com RLS, sem DELETE para o tenant e as globais fora do alcance dele), os índices e os gatilhos existem, e as funções que rodam como dono têm o search_path fechado.');
      return 0;
    }
    console.error(`Migrations da 2.1, da 2.2a, da 2.2b, da 2.3, da 3.1, da 3.2, da 3.3, da I.1a, da I.1b, da I.2a, da I.2b, da F.1a, da F.1b, da L.2 e da 3.4: ${pendencias.length} pendência(s):`);
    for (const p of pendencias) console.error(`  - ${p}`);
    return 1;
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1]?.endsWith('erp-conferir-migracao.ts')) {
  principal().then((c) => process.exit(c), (e) => {
    console.error(e);
    process.exit(2);
  });
}
