import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirAgendaDiariaLocal } from '@/lib/erp/agenda-diaria-local';
import type { DestinoDiario, FonteDiaria } from '@/lib/erp/cardapio-diario';
import { ALCANCE_FLOWFOODS, resolverAlcance } from '@/lib/erp/permissoes';

const alcance = resolverAlcance({
  perfilBase: 'GERENTE', perfilProprio: null, redeInteira: false, lojaIds: ['loja-a'],
  permissoesExtras: ['integracao.ver'], permissoesRemovidas: [],
});
const loja: DestinoDiario = { parceiroId: 'teste', pessoaId: 'gerente', papel: 'GERENTE',
  ativo: true, habilitado: true, alcance, lojas: ['loja-a'] };
const admin: DestinoDiario = { ...loja, pessoaId: 'suporte', papel: 'ADMIN',
  lojas: ['loja-a', 'loja-b'], alcance: ALCANCE_FLOWFOODS };
const fonte: FonteDiaria = {
  parceiroId: 'teste', dia: '2026-12-29', lojas: [{ parceiroId: 'teste', lojaId: 'loja-a',
    nome: 'Loja A', cobertura: 'COMPLETA', observadoEm: '2026-12-30T02:00:00Z',
    pausas: [{ ocorrenciaId: 'item-1', nome: 'Pão',
      motivo: 'Reposição', inicio: '2026-12-29T21:35:00-03:00', retorno: null, transicoes: 1 }] }],
};
const config = { ativa: true, horario: '23:00' };
const em = '2026-12-30T02:00:00Z'; // 23h de 29/12 em Brasília
const aceite = { estado: 'ACEITO' as const, recibo: 'sintetico', tentativa: 1, em };
const falha = { estado: 'FALHA' as const, tentativa: 1, em };

describe('C8 · ensaio durável do resumo diário', () => {
  let pasta: string;
  const abrir = () => abrirAgendaDiariaLocal(pasta);
  const iniciar = () => abrir().salvar(loja, config);
  const agendar = () => abrir().agendar(loja, fonte, em);
  beforeEach(async () => {
    pasta = await mkdtemp(join(tmpdir(), 'ff-diaria-'));
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await rm(pasta, { recursive: true, force: true });
  });

  it('salva e retoma a configuração, dispara em Brasília e não duplica sob concorrência', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Sem rede no ensaio'));
    expect(await iniciar()).toEqual({ versao: 0, remoto: false, fuso: 'America/Sao_Paulo', configuracao: config, previas: [] });
    expect((await abrir().ler(loja)).configuracao).toEqual(config);
    expect((await abrir().agendar(loja, fonte, '2026-12-30T01:59:59.999Z')).previas).toEqual([]);
    await expect(abrir().agendar(loja, fonte, '2026-12-30T03:00:00Z')).rejects.toThrow();
    const [a, b, c] = await Promise.all([agendar(), agendar(), agendar()]);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    expect(a.previas).toHaveLength(1);
    const previa = a.previas[0];
    expect(previa.html).toContain('Pausado há 1 h 25 min');
    expect(previa.html).toContain('itens-pausados?loja=loja-a');
    expect(previa.assunto).toContain('[Simulação]');
    expect(previa.historico).toEqual([{ estado: 'NA_FILA', tentativa: 0, em, pessoaId: 'gerente', parceiroId: 'teste', lojas: ['loja-a'] }]);
    expect(await abrir().agendar(loja, fonte, '2026-12-30T02:20:00Z')).toEqual(a);
    await expect(abrir().agendar(loja, { ...fonte, lojas: [] }, em)).rejects.toThrow();
    expect(await abrir().ler(loja)).toEqual(a);
    expect(await readdir(pasta)).toHaveLength(2);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('retoma o envio após falha e confirma entrega em dois processos novos, com uma única mensagem local', async () => {
    await iniciar();
    const { chave, assunto, html } = (await agendar()).previas[0];
    await abrir().registrar(loja, chave, falha);
    const ambiente = Object.fromEntries(['TEMP', 'TMP', 'TMPDIR', 'PATH', 'SystemRoot', 'WINDIR']
      .map(k => [k, process.env[k]]));
    const processo = (acao: string) => promisify(execFile)(process.execPath, [
      '--import', 'tsx', 'tests/fixtures/agenda-diaria-reinicio.ts', pasta, acao,
    ], { windowsHide: true, timeout: 30000, env: { ...ambiente, NODE_ENV: 'test' } });
    await processo('aceitar');
    expect(await abrir().caixaDeTeste(loja)).toEqual([]);
    await processo('entregar');
    const caixa = await abrir().caixaDeTeste(loja);
    expect(caixa).toEqual([{ chave, assunto, html, parceiroId: 'teste', pessoaId: 'gerente', lojas: ['loja-a'],
      em: '2026-12-30T02:06:00Z', recibo: 'sintetico-2', tentativa: 2, remoto: false }]);
    const historico = (await abrir().ler(loja)).previas[0].historico.map(e => e.estado);
    expect(historico).toEqual(['NA_FILA', 'FALHA', 'ACEITO', 'ENTREGUE']);
    await expect(abrir().caixaDeTeste({ ...loja, habilitado: false })).rejects.toThrow();
    await expect(abrir().caixaDeTeste({ ...loja, pessoaId: 'outra' })).rejects.toThrow();
  }, 70000);

  it('serializa falha, reenvio e entrega tardia sem perder a primeira prévia', async () => {
    await iniciar();
    const { chave } = (await agendar()).previas[0];
    const repetir = (evento: Parameters<ReturnType<typeof abrir>['registrar']>[2]) =>
      Promise.all([abrir().registrar(loja, chave, evento), abrir().registrar(loja, chave, evento)]);
    await repetir(falha);
    expect((await abrir().ler(loja)).previas[0].historico.at(-1)?.estado).toBe('FALHA');
    const envio = { ...aceite, tentativa: 2, em: '2026-12-30T02:05:00Z' };
    const [salvo] = await repetir(envio);
    expect(salvo.previas[0].historico.map(e => e.estado)).toEqual(['NA_FILA', 'FALHA', 'ACEITO']);
    await expect(abrir().registrar(loja, chave, { ...envio, tentativa: 3 })).rejects.toThrow();
    await expect(abrir().registrar(loja, chave, { ...envio, estado: 'ENTREGUE', recibo: 'errado' })).rejects.toThrow();
    await abrir().salvar(loja, { ...config, ativa: false });
    await repetir({ ...envio, estado: 'ENTREGUE', em: '2026-12-30T02:10:00Z' });
    const hoje = await abrir().ler(loja);
    expect(hoje.previas[0].historico.map(e => e.estado)).toEqual(['NA_FILA', 'FALHA', 'ACEITO', 'ENTREGUE']);
    const amanha = { ...fonte, dia: '2026-12-30', lojas: [{ ...fonte.lojas[0], observadoEm: '2026-12-31T02:00:00Z', pausas: [] }] };
    const proximo = () => abrir().agendar(loja, amanha, '2026-12-31T02:00:00Z');
    expect(await proximo()).toEqual(hoje);
    await iniciar();
    const r = await proximo();
    expect(r.previas).toHaveLength(2);
    expect(r.previas[0]).toEqual(hoje.previas[0]);
    expect(r.previas[1].html).toContain('Parabéns');
    await expect(abrir().registrar(loja, r.previas[1].chave, { ...aceite, em: '2026-12-31T02:01:00Z' })).rejects.toThrow();
    expect(await abrir().ler(loja)).toEqual(r);
  });

  it.each(['TIMEOUT', 'DEVOLVIDO'] as const)('bloqueia reenvio após %s mesmo em nova instância', async estado => {
    await iniciar();
    const { chave } = (await agendar()).previas[0];
    if (estado === 'DEVOLVIDO') await abrir().registrar(loja, chave, aceite);
    const r = await abrir().registrar(loja, chave, estado === 'TIMEOUT' ? { ...falha, estado } : { ...aceite, estado });
    await expect(abrir().registrar(loja, chave, { ...aceite, tentativa: 2, recibo: 'outro' })).rejects.toThrow();
    expect(await abrir().ler(loja)).toEqual(r);
  });

  it('não aceita duas decisões incompatíveis para uma tentativa', async () => {
    await iniciar();
    const { chave } = (await agendar()).previas[0];
    const disputa = await Promise.allSettled([abrir().registrar(loja, chave, falha), abrir().registrar(loja, chave, aceite)]);
    expect(disputa.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect((await abrir().ler(loja)).previas[0].historico).toHaveLength(2);
  });

  it('revalida escopo, titularidade e permissão a cada leitura e escrita', async () => {
    const semAcesso = { ...loja, alcance: { ...alcance, permissoes: new Set<never>() } };
    await expect(abrir().salvar(semAcesso, config)).rejects.toThrow();
    await expect(abrir().salvar(loja, { ...config, horario: '24:00' })).rejects.toThrow();
    await iniciar();
    const r = await agendar();
    for (const d of [semAcesso, { ...loja, ativo: false }, { ...loja, habilitado: false }, { ...loja, parceiroId: 'outra' },
      { ...loja, pessoaId: 'outra' }, { ...loja, lojas: ['loja-b'] }, admin, { ...admin, alcance }]) {
      await expect(abrir().ler(d)).rejects.toThrow();
      await expect(abrir().registrar(d, r.previas[0].chave, aceite)).rejects.toThrow();
    }
    expect(await abrir().ler(loja)).toEqual(r);
  });

  it('recupera consolidado parcial de duas lojas sem fingir zero', async () => {
    await abrir().salvar(admin, config);
    const r = await abrir().agendar(admin, fonte, em);
    expect(r.previas[0].html).toContain('1 de 2');
    expect(r.previas[0].html).not.toContain('Parabéns');
    expect(await abrir().ler({ ...admin, lojas: ['loja-b', 'loja-a'] })).toEqual(r);
    await expect(abrir().ler({ ...admin, lojas: ['loja-a'] })).rejects.toThrow();
  });

  it('recusa prévia adulterada e diretório fora do ensaio', async () => {
    expect(() => abrirAgendaDiariaLocal(tmpdir())).toThrow();
    const local = abrir();
    await iniciar();
    await agendar();
    const caminho = join(pasta, '000000001.json');
    const salvo = JSON.parse(await readFile(caminho, 'utf8'));
    salvo.evento.previa.html = 'Alterado';
    await writeFile(caminho, JSON.stringify(salvo));
    await expect(abrir().ler(loja)).rejects.toThrow();
    vi.stubEnv('NODE_ENV', 'production');
    expect(abrir).toThrow();
    await expect(local.ler(loja)).rejects.toThrow();
  });
});
