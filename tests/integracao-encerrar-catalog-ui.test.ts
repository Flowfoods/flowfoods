import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Pagina from '@/app/rodolfo/(painel)/integracoes/[slug]/page';
import { acaoEncerrarCatalogSemLeitura } from '@/app/rodolfo/(painel)/integracoes/actions';

const mocks = vi.hoisted(() => ({
  exigir: vi.fn(), encerrar: vi.fn(), conexoes: vi.fn(), apps: vi.fn(), revalidar: vi.fn(),
}));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidar }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/rodolfo/integracoes', useRouter: () => ({ replace: vi.fn() }),
  redirect: (url: string) => { throw new Error('REDIRECT ' + url); },
}));
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(), useActionState: () => [null, undefined, false],
}));
vi.mock('react-dom', async original => ({
  ...await original<typeof import('react-dom')>(), useFormStatus: () => ({ pending: false }),
}));
vi.mock('@/lib/db', () => ({ prisma: {} }));
vi.mock('@/lib/erp/contexto', () => ({ exigirParceiro: mocks.exigir }));
vi.mock('@/lib/erp/liberacao', () => ({ liberacoesDoParceiro: () => [] }));
vi.mock('@/lib/erp/historico', () => ({ ENTIDADES_DE_INTEGRACAO: [], listarHistorico: () => [] }));
vi.mock('@/lib/integracoes/core/apps', () => ({ listarApps: mocks.apps }));
vi.mock('@/lib/integracoes/core/conexoes', () => ({ conexoesDoParceiro: mocks.conexoes }));
vi.mock('@/lib/integracoes/core/encerrar-catalog-producao', () => ({ encerrarCatalogSemLeitura: mocks.encerrar }));
vi.mock('@/lib/integracoes/core/emissao-catalog-producao', () => ({ prepararDecisaoCatalog: () => null }));
vi.mock('@/lib/integracoes/core/situacao-analytics', () => ({ lerSituacaoAnalyticsDaLoja: () => ({ ok: false }) }));
vi.mock('@/components/erp/telas/integracoes/painel-situacao-analytics', () => ({ PainelSituacaoAnalytics: () => null }));

const slug = 'parceiro-sintetico';
const pedido = { appId: 'app-a', moduloId: 'modulo-a', versaoApp: '2026-01-02T00:00:00.000Z' };
const app = {
  id: pedido.appId, provedor: 'IFOOD', nome: 'Catálogo sintético', ambiente: 'PRODUCAO', categoria: 'CATALOG',
  clientId: 'publico-sintetico', modulos: ['CATALOG'], estadoHomologacao: 'HOMOLOGADO', atualizadoEm: new Date(pedido.versaoApp),
};
const modulo = { id: pedido.moduloId, appId: app.id, modulo: 'CATALOG', estado: 'AUTORIZADO', _count: { autorizacoesCatalog: 0 } };
const conexao = {
  id: 'conexao-a', estado: 'ATIVA', ambiente: 'PRODUCAO', provedor: 'IFOOD', loja: { nome: 'Unidade sintética' },
  nomeExterno: 'Loja sintética', criadoEm: new Date(pedido.versaoApp), modulos: [modulo],
};
const contexto = {
  parceiro: { id: 'rede-a', slug, status: 'ATIVO', homologacaoDeIntegracao: false },
  cliente: { loja: { findMany: () => [] }, marca: { findMany: () => [] }, somenteLeitura: false },
  podeEscrever: true, bloqueio: null, alcance: { nivel: 'FLOWFOODS' },
};
const tela = async () => renderToStaticMarkup(await Pagina({ params: Promise.resolve({ slug }) }));
const abertura = 'Arquivar app de Catálogo desativado';
const enviar = (form: FormData, alvo = pedido) => acaoEncerrarCatalogSemLeitura(slug, alvo, null, form);
function confirmado() {
  const f = new FormData();
  f.set('confirmado', 'sim');
  f.set('identificador', app.clientId);
  return f;
}

describe('Central de nível 1 · arquivar Catálogo sem leitura', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.exigir.mockResolvedValue(contexto);
    mocks.conexoes.mockResolvedValue([conexao]);
    mocks.apps.mockResolvedValue([app]);
  });

  it('começa recolhido, sem enviar o campo de cópia ou preencher o ID', async () => {
    const html = await tela();
    expect(html).toMatch(/<details(?![^>]* open)[^>]*><summary[^>]*>Arquivar app de Catálogo desativado/);
    expect(html).toContain('O novo app não herda aprovações');
    expect(html).toContain('Client ID público do app desativado');
    expect(html).toContain('Nunca cole o Client Secret');
    expect(html).not.toContain('name="identificador"');
    expect(html).not.toContain(app.clientId);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Arquivar app e vínculo/);
    expect(mocks.encerrar).not.toHaveBeenCalled();
  });

  it.each([
    { estado: 'SOLICITADO' }, { estado: 'ERRO_PERMISSAO' }, { _count: { autorizacoesCatalog: 1 } }, { _count: undefined },
  ])('oculta sem aprovação ou sem prova de ausência de autorizações %o', async alteracao => {
    mocks.conexoes.mockResolvedValue([{ ...conexao, modulos: [{ ...modulo, ...alteracao }] }]);
    expect(await tela()).not.toContain(abertura);
  });

  it('oculta no teste e com outro vínculo do app', async () => {
    mocks.conexoes.mockResolvedValue([{ ...conexao, ambiente: 'TEST' }]);
    expect(await tela()).not.toContain(abertura);
    mocks.conexoes.mockResolvedValue([conexao, { ...conexao, id: 'conexao-b', modulos: [{ ...modulo, id: 'modulo-b' }] }]);
    expect(await tela()).not.toContain(abertura);
  });

  it.each([{ podeEscrever: false }, { alcance: { nivel: 'REDE' } }])('recusa na tela e na ação %o', async alteracao => {
    mocks.exigir.mockResolvedValue({ ...contexto, ...alteracao });
    expect(await tela()).not.toContain(abertura);
    expect((await enviar(confirmado()))?.ok).toBe(false);
    expect(mocks.encerrar).not.toHaveBeenCalled();
  });

  it('exige a sessão e rejeita campos extras, repetidos ou inválidos sem ecoar o dado', async () => {
    mocks.exigir.mockRejectedValueOnce(new Error('SEM_SESSAO'));
    await expect(enviar(confirmado())).rejects.toThrow('SEM_SESSAO');
    for (const chave of ['confirmado', 'identificador', 'inesperado']) {
      const f = confirmado();
      f.append(chave, 'entrada indevida');
      const r = await enviar(f);
      expect(r?.ok).toBe(false);
      expect(JSON.stringify(r)).not.toContain('entrada indevida');
    }
    const f = confirmado();
    f.delete('confirmado');
    expect((await enviar(f))?.ok).toBe(false);
    expect((await enviar(confirmado(), { ...pedido, versaoApp: 'ontem' }))?.ok).toBe(false);
    const extra = { ...pedido, parceiroId: 'outro' };
    expect((await enviar(confirmado(), extra))?.ok).toBe(false);
    expect(mocks.encerrar).not.toHaveBeenCalled();
  });

  it('repassa apenas o pedido e a confirmação ao serviço, sem duplicar a auditoria', async () => {
    mocks.encerrar.mockResolvedValueOnce({ ok: false, mensagem: 'O vínculo mudou.' });
    expect((await enviar(confirmado()))?.erros?.geral).toBe('O vínculo mudou.');
    expect(mocks.revalidar).not.toHaveBeenCalled();
    mocks.encerrar.mockResolvedValueOnce({ ok: true });
    await expect(enviar(confirmado())).rejects.toThrow(`REDIRECT /rodolfo/integracoes/${slug}?feito=catalogo-arquivado`);
    expect(mocks.encerrar).toHaveBeenLastCalledWith(contexto, pedido, 'sim', app.clientId);
    expect(mocks.revalidar).toHaveBeenCalledWith('/rodolfo/integracoes');
    expect(mocks.revalidar).toHaveBeenCalledWith('/rodolfo/integracoes/apps/' + app.id);
  });
});
