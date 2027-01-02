'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import type { DadosPrecoOferta } from '@/lib/erp/oferta-preco';
import { paraCampo, precoEmCentavos, reais, simularPrecoOferta, transicaoRascunho,
  type AcaoRascunho, type EtapaRascunho } from '@/lib/erp/oferta-preco-campos';
import { AVISO_CAPTURA_REJEITADA, recortarGrade, semFiltros } from '@/lib/erp/grade-cardapio-campos';
import { CAMPO, ROTULO } from '../../ui/campos';
import { classeDeBotao } from '../../ui/estilos';
import { Painel } from '../../ui/superficies';
import { SeloDaFaixa } from './farol';

const horario = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const nomes = { SALVAR: 'Rascunho salvo', APROVAR: 'Aprovado internamente', REVERTER: 'Rascunho desfeito' };

function Simulador({ dados, oferta, vitrine, salvar }: {
  dados: NonNullable<DadosPrecoOferta['simulacao']>; oferta: string; vitrine: string; salvar?: AcaoRascunho;
}) {
  const { base, revisao } = dados;
  const [historico, setHistorico] = useState(dados.historico);
  const anterior = historico[0];
  const ativo = anterior && anterior.acao !== 'REVERTER' ? anterior : null;
  const [preco, setPreco] = useState(ativo ? paraCampo(ativo.preco) : '');
  const [aviso, setAviso] = useState('');
  const [ocupado, iniciar] = useTransition();
  const conta = simularPrecoOferta(base, preco);
  const pedido = (acao: EtapaRascunho) => ({ vitrine, oferta, revisao, preco, anterior: anterior?.id ?? null, acao });
  function decidir(acao: EtapaRascunho) {
    if (!salvar || ocupado || !transicaoRascunho(base, pedido(acao), anterior)) return;
    iniciar(async () => {
      try {
        const r = await salvar(pedido(acao));
        if (!r.ok) return setAviso(r.mensagem);
        setHistorico(r.historico);
        setAviso(nomes[acao] + ' em laboratório.');
        if (acao === 'REVERTER') setPreco('');
      } catch {
        setAviso('Não foi possível confirmar a gravação. Recarregue para verificar o histórico.');
      }
    });
  }
  return <div className="space-y-4">
    <dl className="grid grid-cols-2 gap-3 rounded-xl bg-forte p-4 text-sm sm:grid-cols-3 xl:grid-cols-6">
      {[
        ['Receita por porção', conta.receita],
        ['Embalagens', base.entrada.embalagens.length ? conta.embalagem : 'Sem cadastro'],
        ['Custo físico', conta.custo], ['Taxa iFood', conta.taxa], ['Meta de CMV', conta.meta], ['Preço sugerido', reais(conta.sugerido)],
      ].map(([nome, valor]) => <div key={nome}>
        <dt className="text-xs text-suave">{nome}</dt><dd className="font-semibold tabular-nums">{valor ?? '—'}</dd>
      </div>)}
    </dl>
    {!conta.completo && <p className="text-sm text-suave">Confira os custos da receita e das embalagens. Sem custo completo, a contribuição fica pendente.</p>}
    {conta.taxa === null && <p className="text-sm text-suave">A taxa iFood ainda não foi configurada. A contribuição fica pendente.</p>}
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-0 basis-full sm:max-w-xs sm:grow sm:basis-60">
        <span className={ROTULO}>Simular preço iFood (R$)</span>
        <input inputMode="decimal" className={CAMPO} placeholder="Ex. 29,90" value={preco} maxLength={20}
          disabled={ocupado} aria-invalid={!!conta.erro} aria-describedby="preco-ajuda"
          onChange={e => { setPreco(e.target.value); setAviso(''); }} />
      </label>
      {conta.sugerido !== null && <button type="button" className={classeDeBotao('secundario')} disabled={ocupado}
        onClick={() => { setPreco(paraCampo(conta.sugerido!)); setAviso(''); }}>Usar sugestão</button>}
      {ativo && preco !== paraCampo(ativo.preco) && <button type="button" className={classeDeBotao('secundario')}
        disabled={ocupado} onClick={() => { setPreco(paraCampo(ativo.preco)); setAviso(''); }}>Recuperar rascunho</button>}
    </div>
    <p id="preco-ajuda" role="status" className={conta.erro ? 'text-sm text-erro' : 'text-sm text-suave'}>
      {conta.erro ?? (conta.variacao ? 'Simulação sobre o preço da captura ' + conta.variacao.seta + ' ' +
        conta.variacao.percentual + ' (' + conta.variacao.valor + ')' : 'A simulação não altera a ficha nem o preço no iFood.')}
    </p>
    <div className="grid gap-3 lg:grid-cols-3">
      {([
        ['Preço da captura', base.atual, conta.atual],
        ['Preço interno da ficha', base.interno, conta.interno],
        ['Preço simulado', conta.preco, conta.simulado],
      ] as const).map(([nome, valor, c]) => <section key={nome} aria-label={nome} className="min-w-0 rounded-xl border border-linha p-4">
        <h3 className="text-sm text-suave">{nome}</h3>
        <p className="mt-1 text-xl font-semibold tabular-nums">{reais(valor)}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          CMV {c?.cmv ?? '—'} {c && <SeloDaFaixa faixa={c.faixa} />}
        </div>
        <p className="mt-2 text-sm text-suave">Taxa {c?.taxa ?? '—'}</p>
        <p className={c?.negativa ? 'text-sm text-erro' : 'text-sm text-texto'}>Contribuição estimada {c?.contribuicao ?? '—'} · {c?.margem ?? '—'}</p>
      </section>)}
    </div>
    <p className="text-sm text-suave">Preço realizado e comparação com o período anterior — aguardando vendas iFood conciliadas por item. Publicação bloqueada até verificar promoções e liberar a integração de escrita.</p>
    {dados.laboratorio && salvar && <section className="space-y-3 rounded-xl border border-linha p-4">
      <h3 className="font-semibold">Rascunho interno · laboratório</h3>
      <p className="text-sm text-suave">A aprovação registra apenas esta simulação. Desfazer encerra o rascunho e mantém o histórico.</p>
      <div className="flex flex-wrap gap-2">
        {([['SALVAR', 'Salvar rascunho'], ['APROVAR', 'Aprovar internamente'], ['REVERTER', 'Desfazer rascunho']] as const)
          .map(([acao, rotulo]) => <button key={acao} type="button" className={classeDeBotao('secundario')}
            disabled={ocupado || !transicaoRascunho(base, pedido(acao), anterior)}
            onClick={() => decidir(acao)}>{rotulo}</button>)}
      </div>
      <p role="status" className="text-sm">{ocupado ? 'Gravando…' : aviso}</p>
      <ul className="text-sm text-suave">{historico.map(h => <li key={h.id}>{horario(h.quando)} · {nomes[h.acao]} · {reais(h.preco)}</li>)}</ul>
    </section>}
  </div>;
}

export function OfertaPreco({ dados, base, salvar }: { dados: DadosPrecoOferta; base: string; salvar?: AcaoRascunho }) {
  const { grade, linha, pendencia, simulacao } = dados;
  const [busca, setBusca] = useState('');
  const [categoria, setCategoria] = useState('');
  const [oferta, setOferta] = useState(linha?.chave ?? '');
  const itens = recortarGrade(grade.linhas, { ...semFiltros, busca, categoria }).linhas;
  const categorias = new Map(grade.linhas.map(l => [l.categoriaId, l.categoria]));
  const selecionada = itens.some(l => l.chave === oferta) ? oferta : itens[0]?.chave ?? '';
  const url = base + '/canais';
  const total = grade.totalVitrinesLoja;
  const cobertura = grade.selecionada && grade.cobertura && total
    ? ' · 1 de ' + total + (total === 1 ? ' vitrine' : ' vitrines') : '';
  return <Painel titulo="Preço por oferta · iFood" subtitulo={!grade.capturaRejeitada && grade.observadoEm
    ? 'Captura de ' + horario(grade.observadoEm) + ' (Brasília)' + cobertura + (grade.cobertura === 'itens' ? ' · Sem complementos consultados' : '')
    : 'Consulta do cardápio salvo no ERP'}>
    <div className="min-w-0 space-y-4 text-texto [overflow-wrap:anywhere]">
      <form method="get" action={url} className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 basis-full sm:basis-80 sm:grow">
          <span className={ROTULO}>Loja e vitrine</span>
          <select required name="vitrine" className={CAMPO} defaultValue={grade.selecionada ?? ''}>
            <option disabled value="">Escolha uma vitrine</option>
            {grade.vitrines.map(v => <option key={v.chave} value={v.chave}>{v.nome}</option>)}
          </select>
        </label>
        <button className={classeDeBotao('secundario')} type="submit">Consultar vitrine</button>
      </form>
      {grade.capturaRejeitada ? <p role="alert" className="rounded-xl border border-linha bg-painel p-4 text-sm">
        <strong className="block">Captura indisponível</strong> {AVISO_CAPTURA_REJEITADA}
      </p> : grade.selecionada && grade.observadoEm && grade.cobertura && !grade.linhas.length
        ? <p role="status">Nenhum item nesta captura.</p> : <>
      {grade.selecionada && grade.linhas.length > 0 && <form method="get" action={url} className="grid min-w-0 items-end gap-3 md:grid-cols-2 xl:grid-cols-[1fr_1fr_2fr_auto]">
        <input type="hidden" name="vitrine" value={grade.selecionada} />
        <label className="min-w-0"><span className={ROTULO}>Buscar por nome</span>
          <input className={CAMPO} type="search" value={busca} onChange={e => setBusca(e.target.value)} /></label>
        <label className="min-w-0"><span className={ROTULO}>Categoria</span>
          <select className={CAMPO} value={categoria} onChange={e => setCategoria(e.target.value)}>
            <option value="">Todas</option>{[...categorias].map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
          </select></label>
        <label className="min-w-0"><span className={ROTULO}>Oferta ({itens.length})</span>
          <select className={CAMPO} name="oferta" value={selecionada} onChange={e => setOferta(e.target.value)}>
            {!itens.length && <option value="">Nenhum resultado</option>}
            {itens.map(l => <option key={l.chave} value={l.chave}>{[l.nome, l.principal, l.grupo, l.categoria, l.contexto].filter(Boolean).join(' · ')}</option>)}
          </select></label>
        <button type="submit" disabled={!selecionada} className={classeDeBotao('secundario')}>Consultar oferta</button>
      </form>}
      {linha && <div className="border-t border-linha pt-4">
        <h3 className="text-lg font-semibold">{[linha.nome, linha.principal, linha.grupo].filter(Boolean).join(' · ')}</h3>
        <p className="text-sm text-suave">{grade.vitrines.find(v => v.chave === grade.selecionada)?.nome} · {linha.categoria} · {linha.contexto}</p>
        {linha.ficha ? <Link className="inline-flex min-h-11 items-center text-sm underline" href={base + '/' + linha.ficha.id}>Abrir ficha · {linha.ficha.nome}</Link>
          : <Link className="inline-flex min-h-11 items-center text-sm underline" href={base + '/integrado?vitrine=' + grade.selecionada}>Ver no Cardápio integrado</Link>}
        {linha.financeiro?.preco === null && <p className="text-sm text-suave">Preço da captura pendente. O preço da ficha é interno.</p>}
        {!simulacao && <p className="text-sm">Preço da captura {reais(precoEmCentavos(linha.financeiro?.preco))}</p>}
        {linha.financeiro?.precoOriginal != null && <p className="text-sm">Preço original informado {reais(precoEmCentavos(linha.financeiro.precoOriginal))}</p>}
      </div>}
      {pendencia && <p className="text-sm text-suave">{pendencia}</p>}
      {simulacao && linha && grade.selecionada && <Simulador key={simulacao.revisao}
        dados={simulacao} oferta={linha.chave} vitrine={grade.selecionada} salvar={salvar} />}
      </>}
    </div>
  </Painel>;
}
