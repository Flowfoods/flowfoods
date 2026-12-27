import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comPosseCatalogProducao } from '@/lib/integracoes/core/posse-analytics';
import { executarComandoCatalogProducao } from '@/lib/integracoes/ifood/comando-catalog-producao';

vi.mock('@/lib/integracoes/core/posse-analytics', () => ({ comPosseCatalogProducao: vi.fn() }));
const posse = vi.mocked(comPosseCatalogProducao);
const args = ['--parceiro', 'parceiro-teste', '--autorizacao', 'decisao-teste'];
const deps = () => ({
  transporte: vi.fn(), env: {
    SERVICO_DA_INTEGRACAO: '1', INTEGRACAO_IFOOD_ATIVA: 'true',
    DATABASE_URL: 'postgresql://127.0.0.1:1/fixture', INTEGRACAO_CHAVE_CIFRAGEM: 'b'.repeat(64),
    IFOOD_CATALOG_CLIENT_SECRET: 'referencia-ficticia',
  },
});

describe('Comando manual de Catalog antes de consultar o cadastro', () => {
  beforeEach(() => { posse.mockReset(); });

  it.each([
    [], args.slice(0, 2), [...args, '--token-novo'], [...args, '--loja', 'outra'],
    ['--parceiro', 'rede', '--parceiro', 'rede'], ['--app', 'app', '--autorizacao', 'aut'],
    ['--parceiro', 'rede', '--autorizacao', ''], ['--parceiro', '--autorizacao', '--autorizacao', 'outra'],
    ['--parceiro', 'rede', '--autorizacao', 'a/b'], ['--parceiro', 'rede', '--autorizacao', 'a'.repeat(129)],
  ].map(entrada => ({ entrada })))('recusa parâmetros ambíguos ou extras (%#)', async ({ entrada }) => {
    const d = deps();
    expect(await executarComandoCatalogProducao(entrada, d)).toMatchObject({
      codigo: 2, recibo: { motivo: 'parametros-invalidos' },
    });
    expect(posse).not.toHaveBeenCalled();
    expect(d.transporte).not.toHaveBeenCalled();
  });

  it.each(['SERVICO_DA_INTEGRACAO', 'INTEGRACAO_IFOOD_ATIVA', 'DATABASE_URL', 'INTEGRACAO_CHAVE_CIFRAGEM',
    'IFOOD_CATALOG_CLIENT_SECRET'] as const)('não inicia o comando sem %s', async campo => {
    const d = deps();
    d.env[campo] = '';
    expect((await executarComandoCatalogProducao(args, d)).codigo).toBe(2);
    expect(posse).not.toHaveBeenCalled();
    expect(d.transporte).not.toHaveBeenCalled();
  });

  it('respeita o encerramento do serviço antes da posse', async () => {
    const controle = new AbortController();
    controle.abort();
    expect((await executarComandoCatalogProducao(args, { ...deps(), signal: controle.signal })).codigo).toBe(2);
    expect(posse).not.toHaveBeenCalled();
  });

  it('aceita a ordem inversa e não espera outra execução nem a repete', async () => {
    posse.mockResolvedValue(null);
    const d = deps();
    const resultado = await executarComandoCatalogProducao([...args.slice(2), ...args.slice(0, 2)], d);
    expect(resultado).toMatchObject({ codigo: 2, recibo: { motivo: 'em-execucao' } });
    expect(posse).toHaveBeenCalledTimes(1);
    expect(d.transporte).not.toHaveBeenCalled();
  });

  it('descarta detalhes internos quando a sessão exclusiva falha', async () => {
    const d = deps();
    posse.mockRejectedValue(new Error(JSON.stringify(d.env)));
    const resultado = await executarComandoCatalogProducao(args, d);
    expect(resultado).toMatchObject({ codigo: 1, recibo: { motivo: 'execucao-interrompida' } });
    expect(JSON.stringify(resultado)).not.toMatch(/fixture|ficticia|parceiro-teste|decisao-teste/);
    expect(d.transporte).not.toHaveBeenCalled();
  });
});
