/**
 * Fronteira entre servidor e cliente (decisão 551): um módulo sem 'use client' que importa de um módulo 'use client' recebe,
 * no servidor, uma REFERÊNCIA de cliente, não o valor. Para um componente isso é o esperado; para uma constante, não. Numa
 * versão local dos filtros de Insumos, que não chegou a ser publicada, a classe de dois botões vinha de uma constante de um
 * módulo 'use client' e chegou ao HTML como o texto de um erro ("Attempted to call … from the server"); os botões perderam
 * o tamanho. O teste de componente, que renderiza no Node sem essa fronteira, não via. Agora a lista (servidor) importa do
 * cliente só o componente `BotaoFiltro`. Regra: de um módulo 'use client', quem não é cliente só importa componentes
 * (nome em PascalCase) e tipos. Constantes compartilhadas ficam em módulo sem a diretiva (por exemplo, `ui/estilos.ts`).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const ehCliente = (texto: string) => /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*['"]use client['"]/.test(texto);
const ehComponente = (nome: string) => /^[A-Z][A-Za-z0-9]*$/.test(nome) && !/^[A-Z0-9_]+$/.test(nome);

/** Os nomes que cada módulo sem 'use client' importa de um módulo 'use client' e que não são componentes nem tipos. */
function furosDaFronteira(arquivos: Map<string, string>, raizDoSrc: string): string[] {
  const resolver = (de: string, especificador: string): string | null => {
    let base: string;
    if (especificador.startsWith('@/')) base = join(raizDoSrc, especificador.slice(2));
    else if (especificador.startsWith('.')) base = resolve(dirname(de), especificador);
    else return null;
    for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) if (arquivos.has(c)) return c;
    return null;
  };
  const caminho = (arquivo: string) => relative(dirname(raizDoSrc), arquivo).split(sep).join('/');
  const furos: string[] = [];
  for (const [arquivo, texto] of arquivos) {
    if (ehCliente(texto)) continue;
    // A cláusula não tem aspas nem ponto e vírgula: um `import './x.css';` (sem `from`) não entra no casamento.
    for (const [, tipoSo, clausula, especificador] of texto.matchAll(/^import\s+(type\s+)?([^'";]+?)\s+from\s+['"]([^'"]+)['"]/gm)) {
      if (tipoSo) continue;
      const alvo = resolver(arquivo, especificador);
      if (!alvo || !ehCliente(arquivos.get(alvo)!)) continue;
      const nomes: string[] = [];
      const chaves = clausula.match(/\{([\s\S]*)\}/);
      for (const parte of chaves?.[1].split(',') ?? []) {
        const t = parte.trim();
        if (t && !t.startsWith('type ')) nomes.push(t.split(/\s+as\s+/)[0].trim());
      }
      const fora = clausula.replace(/\{[\s\S]*\}/, '').split(',').map((x) => x.trim()).filter(Boolean);
      nomes.push(...fora);
      for (const nome of nomes) if (!ehComponente(nome)) furos.push(`${caminho(arquivo)}: ${nome} (de ${caminho(alvo)})`);
    }
  }
  return furos;
}

function lerSrc(raiz: string): Map<string, string> {
  const mapa = new Map<string, string>();
  const andar = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) andar(p);
      else if (/\.(ts|tsx)$/.test(n) && !n.endsWith('.d.ts')) mapa.set(p, readFileSync(p, 'utf8'));
    }
  };
  andar(raiz);
  return mapa;
}

describe('Fronteira servidor × cliente', () => {
  it('a regra pega constante e namespace vindos de módulo de cliente, e deixa passar componente e tipo', () => {
    const raiz = resolve('projeto', 'src');
    const arquivos = new Map<string, string>([
      [join(raiz, 'ui', 'barra.tsx'), "'use client';\nexport const BOTAO = 'x';\nexport function Barra() { return null; }\nexport type Props = {};\n"],
      [join(raiz, 'telas', 'lista.tsx'), "import { Barra, BOTAO, type Props } from '../ui/barra';\nimport * as tudo from '../ui/barra';\nimport './estilo.css';\n"],
      [join(raiz, 'telas', 'outra.tsx'), "import type { Props } from '@/ui/barra';\nimport { Barra } from '@/ui/barra';\n"],
      [join(raiz, 'telas', 'cliente.tsx'), "'use client';\nimport { BOTAO } from '../ui/barra';\n"],
    ]);
    expect(furosDaFronteira(arquivos, raiz)).toEqual(['src/telas/lista.tsx: BOTAO (de src/ui/barra.tsx)', 'src/telas/lista.tsx: * as tudo (de src/ui/barra.tsx)']);
  });

  it('nenhum módulo sem "use client" importa constante (ou outro valor que não seja componente) de um módulo "use client"', () => {
    const raiz = resolve('src');
    expect(existsSync(raiz)).toBe(true);
    expect(furosDaFronteira(lerSrc(raiz), raiz)).toEqual([]);
  });
});
