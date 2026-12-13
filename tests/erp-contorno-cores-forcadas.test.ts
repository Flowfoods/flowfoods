import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { lerFonte } from './fonte-apoio';
import { join, relative } from 'node:path';
import ts from 'typescript';

// Decisão 543. O `outline-none` do Tailwind é um contorno transparente; no modo
// de cores forçadas (alto contraste) o navegador pinta esse contorno. Num
// elemento que não é campo nem botão e recebe foco por `tabIndex` (título,
// aviso, painel, gráfico), o `outline-none` sempre ligado desenha uma caixa em
// volta dele mesmo sem foco. O certo é `focus:outline-none`: tira o contorno só
// com o foco, e nas cores forçadas ele aparece como indicador de foco. Campos e
// botões têm o anel próprio e ficam fora desta regra. Limites conhecidos: não vê
// `className` vindo de variável nem `tabindex` posto por `setAttribute`.
const raiz = process.cwd();
const CONTROLES = new Set(['input', 'textarea', 'select', 'button', 'a']);

function arquivos(pasta: string): string[] {
  return readdirSync(pasta, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.tsx'))
    .map((d) => join(d.parentPath, d.name));
}

type Alvo = { onde: string; tag: string; tab: string; classes: string };

function focaveisPorTabIndex(): Alvo[] {
  const achados: Alvo[] = [];
  for (const arquivo of [...arquivos(join(raiz, 'src'))]) {
    const texto = lerFonte(arquivo);
    const fonte = ts.createSourceFile(arquivo, texto, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visitar = (no: ts.Node) => {
      if (ts.isJsxOpeningElement(no) || ts.isJsxSelfClosingElement(no)) {
        const atributos = no.attributes.properties.filter(ts.isJsxAttribute);
        const tab = atributos.find((a) => a.name.getText(fonte) === 'tabIndex');
        if (tab) {
          const valor = tab.initializer && ts.isJsxExpression(tab.initializer) ? tab.initializer.expression?.getText(fonte) : tab.initializer?.getText(fonte);
          const classe = atributos.find((a) => a.name.getText(fonte) === 'className');
          const { line } = fonte.getLineAndCharacterOfPosition(no.getStart(fonte));
          achados.push({
            onde: `${relative(raiz, arquivo).replace(/\\/g, '/')}:${line + 1}`,
            tag: no.tagName.getText(fonte),
            tab: valor ?? '',
            classes: classe?.initializer?.getText(fonte) ?? '',
          });
        }
      }
      ts.forEachChild(no, visitar);
    };
    visitar(fonte);
  }
  return achados;
}

// Cada classe que é o utilitário `outline-none` (com `!` ou não), com ou sem variantes (`md:`, `dark:`): só vale
// se alguma variante for de foco (`focus:`, `focus-visible:`, `focus-within:`). Classe própria que só termina em
// `outline-none` (`ff-sem-outline-none`) não é o utilitário.
const temOutlineNoneSempre = (classes: string) =>
  (classes.match(/[^\s"'`{}()]*outline-none(?![\w-])/g) ?? []).some((classe) => {
    const partes = classe.split(':');
    const utilitario = partes.pop();
    return (utilitario === 'outline-none' || utilitario === '!outline-none') && !partes.some((v) => v.startsWith('focus'));
  });

describe('contorno nas cores forçadas', () => {
  const alvos = focaveisPorTabIndex().filter((a) => !CONTROLES.has(a.tag));

  it('a varredura acha os elementos focáveis por tabIndex, por programa e pelo Tab', () => {
    expect(alvos.filter((a) => a.tab === '-1').length).toBeGreaterThanOrEqual(20);
    expect(alvos.filter((a) => a.tab === '0').length).toBeGreaterThanOrEqual(15);
    expect(alvos.filter((a) => a.classes.includes('focus:outline-none')).length).toBeGreaterThanOrEqual(12);
    expect(alvos.some((a) => a.onde.startsWith('src/components/erp/ui/grafico-colunas.tsx'))).toBe(true);
  });

  it('nenhum título, aviso, painel ou gráfico focável tem o outline-none sempre ligado', () => {
    expect(alvos.filter((a) => temOutlineNoneSempre(a.classes)).map((a) => a.onde)).toEqual([]);
  });

  it('a regra distingue o contorno sempre ligado do que só vale no foco', () => {
    expect(temOutlineNoneSempre('"mt-1 outline-none"')).toBe(true);
    expect(temOutlineNoneSempre('"outline-none focus-visible:ring-2"')).toBe(true);
    expect(temOutlineNoneSempre('"mt-1 focus:outline-none"')).toBe(false);
    expect(temOutlineNoneSempre('"focus-visible:outline-none"')).toBe(false);
    expect(temOutlineNoneSempre('"outline-none-x"')).toBe(false);
    expect(temOutlineNoneSempre('"ff-sem-outline-none"')).toBe(false);
    expect(temOutlineNoneSempre('"!outline-none"')).toBe(true);
    expect(temOutlineNoneSempre('"md:!outline-none"')).toBe(true);
    expect(temOutlineNoneSempre('"md:outline-none"')).toBe(true);
    expect(temOutlineNoneSempre('"dark:outline-none focus:ring-2"')).toBe(true);
    expect(temOutlineNoneSempre('"focus-within:outline-none"')).toBe(false);
    expect(temOutlineNoneSempre('"md:focus:outline-none"')).toBe(false);
    expect(temOutlineNoneSempre('`a ${b ? "outline-none" : ""}`')).toBe(true);
  });
});
