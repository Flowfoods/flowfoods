/** Migration do recorte com marcas de várias lojas, com marca adicional já gravada, nos três perfis de banco do ERP. */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { argumentosDoPrefixo, falhaDoPsql } from './erp-psql-apoio';

const URL_TESTE = process.env.ERP_DB_TESTE;
if (URL_TESTE && !['localhost', '127.0.0.1'].includes(new URL(URL_TESTE).hostname)) throw new Error('Migration de teste exige banco local.');
const MIGRACOES = join(process.cwd(), 'prisma', 'migrations');
const ESTA = '20261223000000_erp_consultoria_varias_lojas';
const temPsql = spawnSync('psql', ['--version']).status === 0;
function urlDe(banco: string, papel?: string) {
  const u = new URL(URL_TESTE!); u.pathname = `/${banco}`; u.search = '';
  if (papel) { u.username = papel; u.password = papel; }
  return u.toString();
}
function psql(url: string, args: string[]) {
  const r = spawnSync('psql', ['-v', 'ON_ERROR_STOP=1', '-X', '-q', '-t', '-A', '-d', url, ...args], { encoding: 'utf8' });
  return { ok: r.status === 0, saida: (r.stdout ?? '').trim(), aviso: r.stderr ?? '' };
}
const PERFIS = [{ nome: 'superusuário', papel: undefined, rls: true }, { nome: 'dono COM RLS', papel: 'ff_dono', rls: true }, { nome: 'dono SEM RLS', papel: 'ff_semrls', rls: false }];
const papelExiste = (papel: string) => !!URL_TESTE && temPsql && psql(urlDe('postgres'), ['-c', `SELECT count(*) FROM pg_roles WHERE rolname = '${papel}'`]).saida === '1';

const conexao = (id: string, loja: string, merchant: string) =>
  `('${id}','p1','${loja}','IFOOD','PRODUCAO','${merchant}','Marca ${id}','Pessoa de teste',now())`;

describe.skipIf(!URL_TESTE || !temPsql)('Consultoria com várias lojas: migration com marca adicional já gravada', { timeout: 360_000 }, () => {
  const sufixo = crypto.randomUUID().slice(0, 8), criados: string[] = [];
  afterAll(() => { for (const b of criados) psql(urlDe('postgres'), ['-c', `DROP DATABASE IF EXISTS ${b} WITH (FORCE)`]); });
  for (const perfil of PERFIS) {
    it.skipIf(!!perfil.papel && !papelExiste(perfil.papel))(`${perfil.nome}: preenche a loja da principal, mantém RLS e passa a aceitar marca de outra loja`, () => {
      const nome = `ff_migvarias_${perfil.papel ?? 'su'}_${sufixo}`;
      expect(psql(urlDe('postgres'), ['-c', `CREATE DATABASE ${nome}${perfil.papel ? ` OWNER ${perfil.papel}` : ''}`]).ok).toBe(true);
      criados.push(nome);
      const dono = urlDe(nome, perfil.papel), admin = urlDe(nome);
      if (perfil.papel) expect(psql(admin, ['-c', `ALTER SCHEMA public OWNER TO ${perfil.papel}`]).ok).toBe(true);
      const prefixo = psql(dono, argumentosDoPrefixo(readdirSync(MIGRACOES).filter(m => /^\d{14}_/.test(m) && m < ESTA).sort().map((m) => join(MIGRACOES, m, 'migration.sql'))));
      expect(prefixo.ok, falhaDoPsql(prefixo.aviso)).toBe(true);
      const rls = () => psql(admin, ['-c', `SELECT relrowsecurity::text || relforcerowsecurity::text FROM pg_class WHERE relname = 'ConsultoriaFonteAdicional'`]).saida;
      const rlsAntes = rls();
      expect(rlsAntes).toBe(perfil.rls ? 'truetrue' : 'falsefalse');

      // Recorte já gravado antes da migration: principal e uma adicional na loja A (o superusuário grava por cima da RLS;
      // dados sintéticos, merchant fictício).
      const semente = [
        `INSERT INTO "ParceiroFlow"(id,nome,slug) VALUES ('p1','P1','p1')`,
        `INSERT INTO "Loja"(id,"parceiroId",nome,slug) VALUES ('la','p1','Loja A','loja-a'),('lb','p1','Loja B','loja-b')`,
        `INSERT INTO "IntegracaoConexao"(id,"parceiroId","lojaId",provedor,ambiente,"idExterno","nomeExterno","criadoPorNome","atualizadoEm") VALUES ${[
          conexao('ca1', 'la', '00000000-0000-4000-8000-000000000001'),
          conexao('ca2', 'la', '00000000-0000-4000-8000-000000000002'),
          conexao('cb1', 'lb', '00000000-0000-4000-8000-000000000003'),
        ].join(',')}`,
        `INSERT INTO "LiberacaoDeModulo"(id,"parceiroId",modulo,liberado,"mudadoPorNome","consultoriaLojaId","consultoriaConexaoId") VALUES ('lib','p1','consultoria-de-delivery',true,'Pessoa de teste','la','ca1')`,
        `INSERT INTO "ConsultoriaFonteAdicional"("parceiroId","lojaId","principalId","conexaoId") VALUES ('p1','la','ca1','ca2')`,
      ];
      // A trava de cobertura do Faturamento exige o parceiro da sessão ao criar conexão de produção.
      for (const sql of semente) {
        const r = psql(admin, ['-c', `SELECT set_config('app.parceiro_id','p1',false); ${sql}`]);
        expect(r.ok, `${sql.slice(0, 60)}: ${r.aviso}`).toBe(true);
      }
      // Antes: a FK antiga recusa marca de outra loja.
      expect(psql(admin, ['-c', `INSERT INTO "ConsultoriaFonteAdicional"("parceiroId","lojaId","principalId","conexaoId") VALUES ('p1','lb','ca1','cb1')`]).ok).toBe(false);

      const r = psql(dono, ['-f', join(MIGRACOES, ESTA, 'migration.sql')]);
      expect(r.ok, r.aviso).toBe(true);
      expect(r.aviso).not.toContain('WARNING');

      expect(psql(admin, ['-c', `SELECT "lojaId" || '/' || "principalLojaId" || '/' || "principalId" || '/' || "conexaoId" FROM "ConsultoriaFonteAdicional"`]).saida).toBe('la/la/ca1/ca2');
      expect(psql(admin, ['-c', `SELECT is_nullable FROM information_schema.columns WHERE table_name='ConsultoriaFonteAdicional' AND column_name='principalLojaId'`]).saida).toBe('NO');
      expect(rls()).toBe(rlsAntes);

      // Depois: marca de outra loja entra apontando o recorte pela loja da principal; apontar pela própria loja é recusado.
      expect(psql(admin, ['-c', `INSERT INTO "ConsultoriaFonteAdicional"("parceiroId","lojaId","principalLojaId","principalId","conexaoId") VALUES ('p1','lb','lb','ca1','cb1')`]).ok).toBe(false);
      expect(psql(admin, ['-c', `INSERT INTO "ConsultoriaFonteAdicional"("parceiroId","lojaId","principalLojaId","principalId","conexaoId") VALUES ('p1','la','la','ca1','cb1')`]).ok).toBe(false);
      const outraLoja = psql(admin, ['-c', `INSERT INTO "ConsultoriaFonteAdicional"("parceiroId","lojaId","principalLojaId","principalId","conexaoId") VALUES ('p1','lb','la','ca1','cb1')`]);
      expect(outraLoja.ok, outraLoja.aviso).toBe(true);
      // Sem a loja da principal a linha não entra.
      expect(psql(admin, ['-c', `DELETE FROM "ConsultoriaFonteAdicional" WHERE "conexaoId"='cb1'`]).ok).toBe(true);
      expect(psql(admin, ['-c', `INSERT INTO "ConsultoriaFonteAdicional"("parceiroId","lojaId","principalId","conexaoId") VALUES ('p1','lb','ca1','cb1')`]).ok).toBe(false);

      if (perfil.rls) {
        // O papel do parceiro continua vendo só as próprias linhas.
        const doParceiro = (p: string) => psql(dono, ['-c', `BEGIN; SELECT set_config('app.parceiro_id','${p}',true), set_config('role','erp_tenant',true); SELECT count(*) FROM "ConsultoriaFonteAdicional"; COMMIT;`]).saida.split('\n').pop();
        expect(doParceiro('p1')).toBe('1');
        expect(doParceiro('p2')).toBe('0');
      }
    });
  }
});
