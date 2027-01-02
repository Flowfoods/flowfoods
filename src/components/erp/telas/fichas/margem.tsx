'use client';

import { useRef, useState } from 'react';
import { Eye } from 'lucide-react';
import type { Margem, ProdutoMargem } from '@/lib/erp/cardapio-margem';
import { formatarDinheiro } from '@/lib/erp/unidades';
import { Dialogo } from '../../ui/Dialogo';
import { ICONE_DE_ACAO } from './acao-quadrada';
import { DESTAQUE_DA_MARGEM } from './farol';
import { SemDado } from './engenharia-sem-dados';
import { CAMPO } from '../../ui/campos';

const moeda = (n: number | null) => n == null ? '—' : formatarDinheiro(n === 0 ? 0 : n);
const pct = (n: number | null) => n == null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + '%';
const tom = (faixa: ProdutoMargem['faixa']) => ({
  'Sem dados': 'border-linha-forte bg-forte', 'Na meta': DESTAQUE_DA_MARGEM.meta,
  'Atenção': DESTAQUE_DA_MARGEM.atencao, 'Crítico': DESTAQUE_DA_MARGEM.critico,
})[faixa];

function variacao(valor: number | null, anterior: number | null, efeito: 'direto' | 'neutro' | 'custo') {
  if (valor == null || anterior == null || anterior <= 0) return <span>— Sem comparação confiável</span>;
  const delta = (valor - anterior) / anterior;
  const efeitoPositivo = efeito === 'custo' ? delta < 0 : delta > 0;
  const cor = !delta || efeito === 'neutro' ? 'text-suave' : efeitoPositivo ? 'text-ok' :
    efeito === 'custo' ? DESTAQUE_DA_MARGEM.custo : 'text-erro';
  return <span className={cor}>{delta > 0 ? '↑' : delta < 0 ? '↓' : '→'} {pct(Math.abs(delta) * 100)} no período</span>;
}

type Dados = { atual: Margem | null; anterior: Margem | null };

export function CartoesMargem({ atual: a, anterior: b }: Dados) {
  const faixa = a?.produtos.filter(p => p.faixa !== 'Sem dados') ?? [];
  const abaixo = faixa.filter(p => p.faixa !== 'Na meta').length;
  const anteriores = b?.produtos.filter(p => p.faixa !== 'Sem dados') ?? [];
  const anterioresAbaixo = anteriores.filter(p => p.faixa !== 'Na meta').length;
  const mesmaMeta = a?.meta && b?.meta && a.meta.metaBp === b.meta.metaBp && a.meta.atencaoBp === b.meta.atencaoBp;
  const cards = [
    ['Receita total', a?.receita, b?.receita, a && a.unidades + ' unidades'],
    ['Receita com promoção', a?.receitaCom, b?.receitaCom, a && a.unidadesCom + ' un. · ' + pct(a.participacaoCom) + ' da receita'],
    ['Receita sem promoção', a?.receitaSem, b?.receitaSem, a && a.unidadesSem + ' un. · ' + pct(a.participacaoSem) + ' da receita'],
    ['Investimento da loja', a?.loja, b?.loja, a && pct(a.parteLoja) + ' do bruto promocional'],
    ['Subsídio do iFood', a?.subsidio, b?.subsidio, a && pct(a.parteIfood) + ' do bruto promocional'],
    ['Margem pós-promoção', a?.contribuicao, b?.contribuicao, a && pct(a.margem) + ' de contribuição'],
    ['Farol de margem', null, null, a?.meta && 'Meta de ' + pct(a.meta.metaBp / 100)],
  ] as const;
  return <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-12">
    {cards.map(([titulo, atual, anterior, nota], i) => {
      const cor = a == null || i === 4 ? 'Sem dados' : i >= 5 ? a.faixa : i === 3 ? 'Atenção' : 'Na meta';
      return <section key={titulo}
        className={`min-w-0 rounded-xl border border-t-[3px] p-3 ${tom(cor)} ${i === 0 ? 'col-span-2' : ''} ${i < 3 ? 'lg:col-span-4' : 'lg:col-span-3'}`}>
        <h3 className="text-sm font-semibold">{titulo}</h3>
        {a ? <strong className="mt-2 block text-lg">{i !== 6 ? moeda(atual ?? null) : faixa.length ? abaixo + ' de ' + faixa.length + ' abaixo' : '—'}</strong>
          : <strong className="mt-2 block text-lg text-suave"><SemDado motivo="Sem dados para comparar"/></strong>}
        {nota && <p className="text-xs">{nota}</p>}
        {a && <div className="mt-2 text-xs">
          {i === 6 && (faixa.length ? (['Na meta', 'Atenção', 'Crítico'] as const).map(f =>
            <span key={f} className={'mb-1 mr-1 inline-block rounded-full border px-1.5 ' + tom(f)}>{faixa.filter(p => p.faixa === f).length} {f}</span>)
            : 'Sem meta ou base de cálculo')}
          {i === 6 ? variacao(faixa.length ? abaixo : null, mesmaMeta ? anterioresAbaixo : null, 'custo')
            : variacao(atual ?? null, anterior ?? null, i === 4 ? 'neutro' : i === 3 ? 'custo' : 'direto')}
          {i === 5 && a?.margem != null && b?.margem != null && <p className={a.margem < b.margem ? 'text-erro' : a.margem > b.margem ? 'text-ok' : 'text-suave'}>
            {(a.margem - b.margem).toLocaleString('pt-BR', { maximumFractionDigits: 1, signDisplay: 'exceptZero' })} p.p. na margem
          </p>}
        </div>}
      </section>;
    })}
  </div>;
}

export function ContaMargem({ produto: p }: { produto: ProdutoMargem }) {
  return <div className="space-y-4 p-4 text-sm">
    <strong className={'inline-block rounded-lg border px-2 py-1 ' + tom(p.faixa)}>{p.nome} · {pct(p.margem)} · {p.faixa}</strong>
    <div className="grid grid-cols-2 gap-3">
      <div className={'rounded-xl border p-3 ' + DESTAQUE_DA_MARGEM.investimento}>Investimento da loja<strong className="block">{moeda(p.loja)}</strong>{pct(p.parteLoja)} do bruto · {pct(p.parteDescontoLoja)} dos descontos</div>
      <div className="rounded-xl border border-linha bg-forte p-3">Subsídio do iFood<strong className="block">{moeda(p.subsidio)}</strong>{pct(p.parteIfood)} do bruto · {pct(p.parteDescontoIfood)} dos descontos</div>
    </div>
    <h3 className="font-semibold">Conta da margem · {p.unidadesCom} unidades com promoção</h3>
    <dl>{([['Preço cheio × unidades', p.bruto], ['Desconto da loja', -p.loja], ['Receita reconhecida', p.receitaCom],
      ['Custo de ficha', p.custo === null ? null : -p.custo], ['Taxas', p.taxas === null ? null : -p.taxas],
      ['Contribuição final', p.contribuicao]] as const).map(([nome, n]) =>
      <div className="flex justify-between gap-2 border-b border-linha py-1" key={nome}><dt>{nome}</dt><dd>{moeda(n)}</dd></div>)}</dl>
    <p>O subsídio do iFood já compõe a receita reconhecida. Dependência de promoção de {pct(p.dependencia)} das unidades.</p>
    <p className="rounded-xl bg-forte p-3">{p.minimo == null ? 'Equilíbrio indisponível sem contribuição positiva e base de comparação.'
      : 'Mantida a contribuição média por unidade em promoção, o mínimo para atingir os ' + moeda(p.referencia)
        + ' de contribuição sem promoção é de ' + p.minimo
        + (p.minimo === 1 ? ' unidade promocional' : ' unidades promocionais')
        + (p.extras ? ', ' + p.extras + ' a mais.' : '. Nenhuma unidade adicional é necessária.')}</p>
    <h3 className="font-semibold">Campanha por campanha</h3>
    {p.campanhas.map(c => <section key={c.id} className="rounded-xl border border-linha p-3">
      <h4 className="font-semibold">{c.nome}</h4><p>{c.unidades} unidades · Bruto {moeda(c.bruto)}</p>
      <p>Loja {moeda(c.loja)} ({pct(c.parteLoja)}) · iFood {moeda(c.subsidio)} ({pct(c.parteIfood)})</p>
      <p>Receita {moeda(c.receitaCom)} · Custo {moeda(c.custo)} · Taxas {moeda(c.taxas)}</p>
      <p>Contribuição {moeda(c.contribuicao)} · {pct(c.margem)}</p>
    </section>)}
  </div>;
}

/** Apenas bancada de testes. A rota real sempre monta CartoesMargem sem fonte. */
export function DemonstracaoMargem({ atual, anterior }: Dados) {
  const [busca, filtrar] = useState('');
  const [id, escolher] = useState('');
  const origem = useRef<HTMLButtonElement>(null);
  const produto = atual?.produtos.find(p => p.id === id);
  const termo = busca.trim().toLocaleLowerCase('pt-BR');
  const produtos = atual?.produtos.filter(p => [p.nome, ...p.campanhas.map(c => c.nome)].some(n => n.toLocaleLowerCase('pt-BR').includes(termo)));
  return <section className="space-y-3">
    <h2>Margem pós-promoção · Dados ilustrativos</h2>
    <CartoesMargem atual={atual} anterior={anterior}/>
    {atual && <p>Valores separados da mercadoria · Carrinho {moeda(atual.cupomCarrinho)} · Entrega {moeda(atual.entrega)}</p>}
    <label>Buscar produto ou campanha<input type="search" className={CAMPO} value={busca} onChange={e => filtrar(e.target.value)}/></label>
    <h3 className="font-semibold">Resultado por produto</h3>
    {produtos?.map(p => <article key={p.id} className={`grid grid-cols-2 gap-2 rounded-lg border p-3 text-sm lg:grid-cols-7 ${tom(p.faixa)}`}>
      <h4 className="font-semibold">{p.nome}<small className="block">{p.unidadesCom} com · {p.unidadesSem} sem</small>{p.altaDependencia && <small className="block">Alta dependência · {pct(p.dependencia)}</small>}</h4>
      <p>CMV antes e após<br/>{pct(p.cmvAntes)} / {pct(p.cmvDepois)}</p><p>Receita com e sem<br/>{moeda(p.receitaCom)} / {moeda(p.receitaSem)}</p>
      <p>Investimento da loja<br/>{moeda(p.loja)} · {pct(p.parteLoja)}</p><p>Subsídio iFood<br/>{moeda(p.subsidio)} · {pct(p.parteIfood)}</p>
      <p>{moeda(p.contribuicao)} · {pct(p.margem)}<br/>{p.faixa}
        {p.contribuicao != null && p.unidadesCom > 0 && <small className="block">{moeda(p.contribuicao / p.unidadesCom)} por unidade</small>}</p>
      {!!p.unidadesCom && <button className={ICONE_DE_ACAO} type="button" aria-label={'Ver conta da margem de ' + p.nome}
        onClick={e => { origem.current = e.currentTarget; escolher(p.id); }}><Eye aria-hidden size={16}/></button>}
    </article>)}
    {!produtos?.length && <p role="status">Sem produtos nesta seleção.</p>}
    <Dialogo aberto={!!produto} titulo="Detalhe da margem" gaveta lado="direita" voltarPara={origem} aoFechar={() => escolher('')}
      className="w-[min(32rem,100vw)]">{produto && <ContaMargem produto={produto}/>}</Dialogo>
  </section>;
}
