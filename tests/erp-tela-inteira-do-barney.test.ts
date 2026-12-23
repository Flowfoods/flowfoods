/**
 * Tela inteira de Lojas, Equipe e Histórico no Barney (link direto ou recarga), sem banco e sem navegador: quando a proteção
 * entra, o que conta como alteração não salva, o que fica guardado para o foco e o aviso de quem navega sem link. O caminho
 * completo (pergunta, foco, Voltar e recarga) é do navegador: `e2e/rede-equipe-filtro-popup.spec.ts`.
 */
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MolduraDaJanela } from '@/components/erp/shell/MolduraDaJanela';
import { campoComRascunho, filtroDaCarga, lembrarFiltro, NAVEGAR_SEM_LINK, podeNavegarSemLink, registrarEnvio, type EnviosDaTela } from '@/components/erp/shell/saida-da-tela';
import { VOLTAR_DO_NAVEGADOR } from '@/components/erp/shell/voltar-do-navegador';
import { lerFonte } from './fonte-apoio';

const rota = vi.hoisted(() => ({ fundo: [] as string[], janela: [] as string[], caminho: '/rodolfo/erp/alfa' }));
vi.mock('next/navigation', () => ({
  usePathname: () => rota.caminho,
  useSearchParams: () => new URLSearchParams(''),
  useSelectedLayoutSegments: (espaco?: string) => (espaco === 'janela' ? rota.janela : rota.fundo),
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
}));

afterEach(() => vi.unstubAllGlobals());

describe('tela inteira no Barney · quando a proteção entra', () => {
  const PERGUNTA = 'aria-label="Há alteração não salva nesta tela"';
  const desenhar = (fundo: string[], janela: string[], caminho: string) => {
    Object.assign(rota, { fundo, janela, caminho: '/rodolfo/erp/alfa' + caminho });
    return renderToStaticMarkup(createElement(MolduraDaJanela, { base: '/rodolfo/erp/alfa' } as Parameters<typeof MolduraDaJanela>[0], createElement('i', null, 'janela')));
  };

  it.each(['lojas', 'equipe', 'historico'])('%s aberta por link direto ou recarga tem a pergunta, ainda fechada', (tela) => {
    const html = desenhar([tela], [], '/' + tela);
    expect(html).toContain(PERGUNTA);
    expect(html).not.toMatch(/Continuar editando|<dialog[^>]* open/);
    expect(html).toContain('<i>janela</i>');
  });

  it('nas outras páginas e com a janela de módulo aberta, quem pergunta é a janela', () => {
    expect(desenhar([], [], '')).toBe('<i>janela</i>');
    expect(desenhar(['dre'], [], '/dre')).toBe('<i>janela</i>');
    expect(desenhar(['dre'], ['(rede)', '(.)equipe'], '/equipe')).toBe('<i>janela</i>');
  });

  it('a janela que chega por cima da própria tela não aparece, e a proteção fica até a página recarregar', () => {
    const html = desenhar(['equipe'], ['(rede)', '(.)equipe'], '/equipe');
    expect(html).toContain(PERGUNTA);
    expect(html).not.toContain('<i>janela</i>');
  });
});

describe('tela inteira no Barney · alteração não salva', () => {
  const campo = (value: string, defaultValue = '') => ({ tagName: 'INPUT', type: 'text', value, defaultValue });
  class Formulario {
    erro = false;
    constructor(public elements: object[], private atributos: Record<string, string> = {}) {}
    getAttribute = (nome: string) => this.atributos[nome] ?? null;
    hasAttribute = (nome: string) => nome in this.atributos;
    querySelector = () => (this.erro ? {} : null);
  }
  const tela = (...forms: Formulario[]) => ({ querySelectorAll: () => forms }) as unknown as ParentNode;
  const envios = (): EnviosDaTela => new WeakMap();

  it('devolve o campo alterado do primeiro formulário que grava; busca e filtro não contam', () => {
    const alterado = campo('Rascunho');
    const filtro = new Formulario([campo('COZINHA')], { method: 'get', 'data-filtro': '' });
    expect(campoComRascunho(tela(filtro, new Formulario([campo('x', 'x'), alterado])), envios())).toBe(alterado);
    expect(campoComRascunho(tela(filtro, new Formulario([campo('x', 'x')])), envios())).toBeNull();
    expect(campoComRascunho(null, envios())).toBeNull();
  });

  it('o que foi enviado sem erro não pergunta de novo; com erro na tela ou mudado depois, pergunta', () => {
    vi.stubGlobal('HTMLFormElement', Formulario);
    const nome = campo('Rascunho');
    const form = new Formulario([nome]);
    const guardados = envios();
    registrarEnvio(guardados, form as unknown as EventTarget);
    expect(campoComRascunho(tela(form), guardados)).toBeNull();
    form.erro = true;
    expect(campoComRascunho(tela(form), guardados)).toBe(nome);
    form.erro = false;
    nome.value = 'Outro nome';
    expect(campoComRascunho(tela(form), guardados)).toBe(nome);
  });
});

describe('tela inteira no Barney · o foco depois da carga que o filtro pediu', () => {
  const COZINHA = '/rodolfo/erp/alfa/equipe?setor=COZINHA';

  it('a página nova sabe qual filtro a pediu, uma vez só; ficam guardados apenas o id do pop-up e o endereço', () => {
    const guardado = new Map<string, string>();
    vi.stubGlobal('window', {
      sessionStorage: {
        getItem: (chave: string) => guardado.get(chave) ?? null,
        setItem: (chave: string, valor: string) => guardado.set(chave, valor),
        removeItem: (chave: string) => guardado.delete(chave),
      },
    });
    expect(filtroDaCarga(COZINHA)).toBeNull();
    lembrarFiltro('equipe-filtro', COZINHA);
    expect([...guardado.values()]).toEqual(['equipe-filtro ' + COZINHA]);
    expect(filtroDaCarga(COZINHA)).toBe('equipe-filtro');
    expect(filtroDaCarga(COZINHA)).toBeNull();

    // A carga pedida não veio e outra página abriu: ela não herda o foco, e a nota some.
    lembrarFiltro('equipe-filtro', COZINHA);
    expect(filtroDaCarga('/rodolfo/erp/alfa/equipe')).toBeNull();
    expect(guardado.size).toBe(0);
  });

  it('com o armazenamento do navegador bloqueado, o filtro segue sem erro', () => {
    vi.stubGlobal('window', {
      get sessionStorage(): Storage {
        throw new Error('bloqueado');
      },
    });
    expect(() => lembrarFiltro('equipe-filtro', COZINHA)).not.toThrow();
    expect(filtroDaCarga(COZINHA)).toBeNull();
  });
});

describe('tela inteira no Barney · o voltar do navegador', () => {
  it('a tela é avisada antes do Next; se ela segura o passo, o Next não o recebe', async () => {
    const janela = new EventTarget();
    vi.stubGlobal('window', janela);
    await import('@/instrumentation-client');
    const noNext = vi.fn();
    janela.addEventListener('popstate', noNext);
    janela.dispatchEvent(new Event('popstate'));
    expect(noNext).toHaveBeenCalledTimes(1);
    const segurar = vi.fn((e: Event) => e.preventDefault());
    janela.addEventListener(VOLTAR_DO_NAVEGADOR, segurar);
    janela.dispatchEvent(new Event('popstate'));
    expect(segurar).toHaveBeenCalledTimes(1);
    expect(noNext).toHaveBeenCalledTimes(1);
  });

  it('o aviso entra no pacote de todas as páginas: o arquivo não puxa outros', () => {
    expect(lerFonte(join('src', 'instrumentation-client.ts')).match(/^import .*$/gm)).toEqual(["import { VOLTAR_DO_NAVEGADOR } from '@/components/erp/shell/voltar-do-navegador';"]);
    expect(lerFonte(join('src', 'components', 'erp', 'shell', 'voltar-do-navegador.ts'))).not.toMatch(/^import /m);
  });
});

describe('tela inteira no Barney · a busca navega sem link', () => {
  it('avisa antes, com o endereço; segue se ninguém assumir a saída', () => {
    const janela = new EventTarget();
    vi.stubGlobal('window', janela);
    expect(podeNavegarSemLink('/rodolfo/erp/alfa/lojas')).toBe(true);
    const avisos: string[] = [];
    janela.addEventListener(NAVEGAR_SEM_LINK, (e) => {
      avisos.push((e as CustomEvent<string>).detail);
      e.preventDefault();
    });
    expect(podeNavegarSemLink('/rodolfo/erp/alfa/lojas')).toBe(false);
    expect(avisos).toEqual(['/rodolfo/erp/alfa/lojas']);
  });
});
