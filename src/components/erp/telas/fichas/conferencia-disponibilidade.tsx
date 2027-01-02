'use client';

import { useRef, type ReactNode } from 'react';
import type { LinhaGrade } from '@/lib/erp/grade-cardapio-campos';
import { MARCAR } from '../../ui/campos';
import { classeDeBotao } from '../../ui/estilos';

export type Selecao = {
  marcadas: ReadonlySet<string>;
  anterior: ReadonlySet<string> | null;
  revisando: boolean;
};
export const semSelecao = (): Selecao => ({ marcadas: new Set(), anterior: null, revisando: false });

const rotulo = (l: LinhaGrade) => [l.nome, l.categoria, l.grupo, l.principal, l.contexto].filter(Boolean).join(' · ');
const visivel = (s: string) => s.normalize('NFKC').replace(/\p{Cf}/gu, '').trim().replace(/\s+/g, ' ');
const nomeVisivel = (l: LinhaGrade) => visivel(rotulo(l)).toLocaleLowerCase('pt-BR');

// Conferir toda a captura antes do filtro. Nem a posição da linha, nem um
// nome igual em outra categoria ou contexto substituem a chave da ocorrência.
export function conferirRecorte(todas: LinhaGrade[], linhas: LinhaGrade[], marcadas: ReadonlySet<string>) {
  const chaves = new Map<string, number>();
  const nomes = new Map<string, number>();
  for (const l of todas) {
    const nome = nomeVisivel(l);
    chaves.set(l.chave, (chaves.get(l.chave) ?? 0) + 1);
    nomes.set(nome, (nomes.get(nome) ?? 0) + 1);
  }
  function impedimento(l: LinhaGrade) {
    if (l.pendente || l.semNomeNaCaptura || !l.chave.trim() || !visivel(l.nome) || !l.categoriaId.trim() || !visivel(l.categoria)
      || !['Padrão', 'Salão', 'Canal próprio'].includes(l.contexto)
      || (l.grupo !== null || l.principal !== null) && (!visivel(l.grupo ?? '') || !visivel(l.principal ?? ''))) {
      return 'A identificação da oferta ou do contexto está pendente.';
    }
    if (chaves.get(l.chave) !== 1 || nomes.get(nomeVisivel(l)) !== 1) {
      return 'Não é possível distinguir esta ocorrência de outra na captura.';
    }
    return null;
  }
  const elegiveis = linhas.filter(l => !impedimento(l));
  const selecionadas = elegiveis.filter(l => marcadas.has(l.chave));
  const restritas = selecionadas.filter(l => l.pausas.length).length;
  return { impedimento, elegiveis, selecionadas, restritas };
}

const estilo = classeDeBotao('secundario', 'max-w-full !whitespace-normal sm:!min-h-11');

export function ConferenciaDisponibilidade({ todas, linhas, selecao, mudar, renderizarLista }: {
  todas: LinhaGrade[];
  linhas: LinhaGrade[];
  selecao: Selecao;
  mudar: (nova: Selecao) => void;
  renderizarLista: (exibir: LinhaGrade[], marcar?: (l: LinhaGrade) => ReactNode) => ReactNode;
}) {
  const resumo = useRef<HTMLParagraphElement>(null);
  const { impedimento, elegiveis, selecionadas, restritas } = conferirRecorte(todas, linhas, selecao.marcadas);
  const total = selecionadas.length;
  const revisando = selecao.revisando && total > 0;

  // Se o próprio botão ficar indisponível ao concluir, preservar um ponto de
  // leitura e a ordem de tabulação. A marcação individual mantém o foco.
  function atualizar(nova: Selecao) {
    mudar(nova);
    resumo.current?.focus();
  }
  function marcar(l: LinhaGrade) {
    const motivo = impedimento(l);
    if (motivo) return <p className="text-sm text-suave">Impedido · {motivo}</p>;
    return <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-medium">
      <input type="checkbox" className={MARCAR} autoComplete="off" checked={selecao.marcadas.has(l.chave)}
        aria-label={'Selecionar ' + rotulo(l)} onChange={e => {
          const marcadas = new Set(selecao.marcadas);
          if (e.target.checked) marcadas.add(l.chave);
          else marcadas.delete(l.chave);
          mudar({ marcadas, anterior: selecao.marcadas, revisando: false });
        }}/>
      Selecionar
    </label>;
  }
  return <>
    <section aria-label="Conferência em lote" className="min-w-0 space-y-3 rounded-xl border border-linha bg-painel p-4 text-sm">
      <h2 className="text-base font-semibold">{revisando ? 'Revisão da seleção' : 'Conferência em lote'}</h2>
      <p className="text-suave">Conferência local da captura. Nada é salvo ou enviado ao iFood.
        A busca e os filtros limpam a seleção.</p>
      <p role="status" aria-atomic="true" tabIndex={-1} ref={resumo} className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
        <strong>Selecionados: {total} de {linhas.length}</strong>
        <span>Ativos no cadastro: {total - restritas}</span>
        <span>Com restrição: {restritas}</span>
        <span>Impedidos no recorte: {linhas.length - elegiveis.length}</span>
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={estilo} disabled={revisando || total === elegiveis.length}
          onClick={() => atualizar({ marcadas: new Set(elegiveis.map(l => l.chave)), anterior: selecao.marcadas, revisando: false })}>
          Selecionar recorte
        </button>
        <button type="button" className={estilo} disabled={!total} onClick={() => mudar({ ...selecao, revisando: !revisando })}>
          {revisando ? 'Voltar ao recorte' : 'Revisar seleção'}
        </button>
        <button type="button" className={estilo} disabled={!selecao.anterior}
          onClick={() => selecao.anterior && atualizar({ ...semSelecao(), marcadas: selecao.anterior })}>Desfazer</button>
        <button type="button" className={estilo} disabled={!total && !selecao.anterior}
          onClick={() => atualizar(semSelecao())}>Limpar seleção</button>
      </div>
    </section>
    {renderizarLista(revisando ? selecionadas : linhas, revisando ? undefined : marcar)}
  </>;
}
