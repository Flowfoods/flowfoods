/**
 * Porta única com a tela aberta antes de um deploy (16/12/2026): o envio caía na página genérica do Next, em inglês,
 * mesmo com a senha certa. O limite de erro de `/entrar` diz o que aconteceu e o que fazer; a entrada pelo rosto também.
 * Sem banco e sem navegador: o caminho real (envio com a ação de outro deploy) fica no e2e `entrar-versao-nova.spec.ts`.
 */
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
// A classe e o detector OFICIAIS do Next (o módulo real, sem mock).
import { UnrecognizedActionError, unstable_isUnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import ErroDaEntrada from '@/app/entrar/error';
import {
  ehVersaoNova,
  FRASE_SEM_RESPOSTA_NA_ENTRADA,
  FRASE_VERSAO_NOVA_NA_ENTRADA,
  FRASE_VERSAO_NOVA_NO_CARTAO,
  fraseDoErroDoRosto,
  TITULO_SEM_RESPOSTA,
  TITULO_VERSAO_NOVA,
} from '@/app/entrar/falhas';
import { AJUDA_DE_ACESSO_ERP } from '@/lib/constants';

// Fora de um componente: o foco no título (efeito e referência) não roda aqui.
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useRef: (current: unknown) => ({ current }),
  useEffect: () => {},
}));

/** O primeiro elemento da árvore que satisfaz o teste (a árvore que a função do componente devolve, sem renderizar). */
function achar(no: ReactNode, teste: (el: ReactElement<Record<string, unknown>>) => boolean): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(no)) {
    for (const f of no) {
      const r = achar(f, teste);
      if (r) return r;
    }
    return null;
  }
  if (!isValidElement<Record<string, unknown>>(no)) return null;
  if (teste(no)) return no;
  return achar(no.props.children as ReactNode, teste);
}

const versaoVelha = () => new UnrecognizedActionError('Server Action "603e05ba" was not found on the server.');
const botao = (arvore: ReactNode) => achar(arvore, (el) => el.type === 'button');
afterEach(() => vi.unstubAllGlobals());

describe('o erro de versão do Next é reconhecido na entrada como o próprio Next o reconhece', () => {
  it('a classe real do Next: os dois detectores dizem sim', () => {
    const e = versaoVelha();
    expect(unstable_isUnrecognizedActionError(e)).toBe(true);
    expect(ehVersaoNova(e)).toBe(true);
  });
  it('falha de rede, erro do servidor e o redirecionamento: não é versão nova', () => {
    const redirecionar = Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/erp;307;' });
    for (const e of [new TypeError('Failed to fetch'), new Error('An error occurred in the Server Components render.'), redirecionar, null]) {
      expect(ehVersaoNova(e), String(e)).toBe(false);
    }
  });
});

describe('limite de erro de /entrar', () => {
  it('sistema atualizado com a tela aberta: em português, diz que o envio não foi processado e recarrega a página inteira', () => {
    const html = renderToStaticMarkup(ErroDaEntrada({ error: versaoVelha(), retry: () => {} }));
    expect(html).toContain(TITULO_VERSAO_NOVA);
    expect(html).toContain(FRASE_VERSAO_NOVA_NO_CARTAO);
    // O corpo não repete o título.
    expect(FRASE_VERSAO_NOVA_NO_CARTAO).not.toContain(TITULO_VERSAO_NOVA);
    expect(html).toContain('Recarregar a página');
    expect(html).not.toContain('Tentar de novo');
    // Nada do erro aparece (nem o identificador da ação).
    expect(html).not.toMatch(/Server Action|603e05ba|not found/i);

    const recarregar = vi.fn();
    vi.stubGlobal('window', { location: { reload: recarregar } });
    const retry = vi.fn();
    (botao(ErroDaEntrada({ error: versaoVelha(), retry }))!.props.onClick as () => void)();
    expect(recarregar).toHaveBeenCalledOnce();
    expect(retry).not.toHaveBeenCalled();
  });

  it('outra falha (internet, servidor): "Tentar de novo" busca a tela de novo; nada do servidor aparece', () => {
    const erro = new Error('connect ECONNREFUSED 10.0.0.5:5432 senha=segredo');
    const html = renderToStaticMarkup(ErroDaEntrada({ error: erro, retry: () => {} }));
    expect(html).toContain(TITULO_SEM_RESPOSTA);
    expect(html).toContain(FRASE_SEM_RESPOSTA_NA_ENTRADA);
    expect(html).toContain('Tentar de novo');
    expect(html).not.toContain('Recarregar a página');
    expect(html).not.toMatch(/ECONNREFUSED|segredo|5432/);

    const recarregar = vi.fn();
    vi.stubGlobal('window', { location: { reload: recarregar } });
    const retry = vi.fn();
    (botao(ErroDaEntrada({ error: erro, retry }))!.props.onClick as () => void)();
    expect(retry).toHaveBeenCalledOnce();
    expect(recarregar).not.toHaveBeenCalled();
  });

  it('os dois casos: título com foco programável, ajuda da FlowFoods à mão e nenhuma frase em inglês do Next', () => {
    for (const error of [versaoVelha(), new TypeError('Failed to fetch')]) {
      const html = renderToStaticMarkup(ErroDaEntrada({ error, retry: () => {} }));
      expect(html).toMatch(/<h1[^>]*id="entrada-erro-titulo"[^>]*tabindex="-1"/i);
      expect(html).toContain(`href="${AJUDA_DE_ACESSO_ERP.url.replace(/&/g, '&amp;')}"`);
      expect(html).not.toMatch(/couldn.t load|Reload to try again|Application error/i);
    }
  });
});

describe('entrada pelo rosto', () => {
  it('sistema atualizado: pede para recarregar (a senha cairia no mesmo erro)', () => {
    expect(fraseDoErroDoRosto(versaoVelha())).toBe(FRASE_VERSAO_NOVA_NA_ENTRADA);
  });
  it('cancelado no aparelho e qualquer outra falha: as frases de antes', () => {
    for (const nome of ['NotAllowedError', 'AbortError']) {
      expect(fraseDoErroDoRosto(Object.assign(new Error('x'), { name: nome }))).toBe('Cancelado. Tente de novo ou entre com a senha.');
    }
    for (const e of [new TypeError('Failed to fetch'), new Error('x'), 'texto', null]) {
      expect(fraseDoErroDoRosto(e)).toBe('Não deu para entrar com o rosto. Use e-mail e senha.');
    }
  });
});
