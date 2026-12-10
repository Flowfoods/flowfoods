/**
 * Diálogo com o título escondido (só a busca ⌘K usa): fica só o título, para o leitor de tela. Sem a barra e sem um
 * "Fechar" invisível que ainda recebia o foco no Tab; a busca tem o próprio "Fechar a busca", e o Escape fecha.
 * Os outros diálogos mantêm a barra com o título e o fechar.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Dialogo } from '@/components/erp/ui/Dialogo';

type Props = ComponentProps<typeof Dialogo>;
const marcar = (props: Partial<Props>) => renderToStaticMarkup(createElement(Dialogo,
  { aberto: true, aoFechar: () => {}, titulo: 'Buscar', ...props } as Props, createElement('p', null, 'corpo')));

describe('diálogo com o título escondido', () => {
  it('fica só o título para o leitor de tela, sem a barra e sem botão invisível na ordem do Tab', () => {
    const h = marcar({ esconderTitulo: true, sheet: true });
    expect(h).toContain('<div class="flex h-full flex-col"><h2 data-ff-titulo="true" tabindex="-1" class="sr-only">Buscar</h2><p>corpo</p></div>');
    expect(h).not.toContain('<header');
    expect(h).not.toContain('<button');
  });

  it('os outros diálogos e as gavetas mantêm a barra visível com o título e o fechar', () => {
    for (const props of [{}, { gaveta: true }, { sheet: true }]) {
      const h = marcar(props);
      const barra = h.match(/<header class="([^"]*)">([\s\S]*?)<\/header>/);
      expect(barra).not.toBeNull();
      expect(barra![1].split(/\s+/)).not.toContain('sr-only');
      expect(barra![2]).toContain('>Buscar</h2>');
      expect(barra![2]).toContain('aria-label="Fechar"');
      expect(h).not.toContain('sr-only');
    }
  });

  it('a busca ⌘K é a única que esconde o título, e tem o próprio fechar', () => {
    // Um diálogo novo com o título escondido precisa do próprio fechar; este teste obriga a olhar para ele.
    const arquivos = (readdirSync('src', { recursive: true }) as string[])
      .filter(f => /\.tsx?$/.test(f) && !f.endsWith(join('ui', 'Dialogo.tsx')))
      .filter(f => /\besconderTitulo\b/.test(readFileSync(join('src', f), 'utf8')));
    expect(arquivos).toEqual([join('components', 'erp', 'shell', 'BuscaGlobal.tsx')]);
    const busca = readFileSync('src/components/erp/shell/BuscaGlobal.tsx', 'utf8');
    expect(busca).toContain('aria-label="Fechar a busca"');
  });
});
