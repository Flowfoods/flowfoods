'use client';

import Link from 'next/link';
import { Eye, Percent } from 'lucide-react';
import { useContext, useId, useState } from 'react';
import { COR } from '@/lib/erp/modulos';
import { rotuloDaVisao, type Visao } from '@/lib/erp/visao';
import type { ResultadoDoFarol } from '@/lib/erp/cmv-faixas-campos';
import { periodoVendas, type PeriodoVendas } from '@/lib/erp/ficha-vendas';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { FecharFiltro } from '../../ui/limpar-filtro';
import { RodapeDoFiltro } from '../../ui/filtros';
import { CAMPO, ROTULO } from '../../ui/campos';
import { PageHeader } from '../../ui/cabecalho';
import { classeDeBotao } from '../../ui/estilos';
import { ICONE_DE_ACAO } from './acao-quadrada';
import { Miniatura } from './miniatura';
import { APRESENTACAO_DA_FAIXA, SeloDaFaixa } from './farol';
import { MatrizEmEspera } from './engenharia';
import { AvisoDeVendas, SemDado } from './engenharia-sem-dados';
import { CartoesMargem } from './margem';

type Secao = { id: string; nome: string } | null;
type Ficha = {
  id: string; nome: string; foto: string | null; setor: Secao; subsetor: Secao; ambiguo?: boolean;
  cmv: string | null; preco: string | null; custo: string | null; faixa: ResultadoDoFarol['faixa'];
};
type Dados = {
  base: string; empresa: string; recorte: Visao; periodo: PeriodoVendas; fichas: Ficha[]; parcial: boolean; margem: boolean;
};
type Selecao = { setor: string; subsetor: string; faixa: string; periodo: PeriodoVendas };
const texto = (v: string) => v.trim().normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');
const data = (v: string) => v.split('-').reverse().join('/');
const todos = (p: PeriodoVendas) => ({ setor: '', subsetor: '', faixa: '', periodo: p });
const idDe = (s: Secao) => s?.id ?? 'sem';

export function recortarFichasEngenharia(fichas: Ficha[], termo: string, filtro: Selecao) {
  const q = texto(termo);
  return fichas.filter(f => texto(f.nome).includes(q) && (!filtro.setor || filtro.setor === idDe(f.setor))
    && (!filtro.subsetor || filtro.subsetor === idDe(f.subsetor)) && (!filtro.faixa || filtro.faixa === f.faixa));
}

function FiltroCadastro({ fichas, selecao, aplicar, limpar }: {
  fichas: Ficha[]; selecao: Selecao; aplicar: (s: Selecao) => void; limpar: () => void;
}) {
  const fechar = useContext(FecharFiltro);
  const [erro, informar] = useState(false);
  const [setor, escolher] = useState(selecao.setor);
  const secoes = new Map(fichas.map(f => [idDe(f.setor), f.setor?.nome ?? 'Sem setor']));
  const subsecoes = new Map(fichas.filter(f => idDe(f.setor) === setor)
    .map(f => [idDe(f.subsetor), f.subsetor?.nome ?? 'Sem subsetor']));
  return <form className="grid gap-4 p-4" onSubmit={e => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const periodo = periodoVendas(String(form.get('de')), String(form.get('ate')));
    if (!periodo) return informar(true);
    aplicar({ periodo, setor, subsetor: String(form.get('subsetor') ?? ''), faixa: String(form.get('faixa') ?? '') });
    fechar?.();
  }}>
    <button className={classeDeBotao('secundario', 'justify-self-end')} type="button" onClick={() => { limpar(); fechar?.(); }}>Limpar</button>
    <label>Setor<select className={CAMPO} value={setor} onChange={e => escolher(e.target.value)}>
      <option value="">Todos</option>{[...secoes].map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
    </select></label>
    <label>Subsetor<select key={setor} disabled={!setor || setor === 'sem'} className={CAMPO} name="subsetor"
      defaultValue={setor === selecao.setor ? selecao.subsetor : ''}>
      <option value="">Todos</option>{[...subsecoes].map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
    </select></label>
    <label>Farol do CMV teórico<select name="faixa" defaultValue={selecao.faixa} className={CAMPO}>
      <option value="">Todos</option>{[...new Set(fichas.map(f => f.faixa))].map(f =>
        <option key={f} value={f}>{APRESENTACAO_DA_FAIXA[f].rotulo}</option>)}
    </select></label>
    <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2"><legend>Período da análise</legend>
      <label>De<input type="date" className={CAMPO} required name="de" defaultValue={selecao.periodo.de}/></label>
      <label>Até<input type="date" className={CAMPO} required name="ate" defaultValue={selecao.periodo.ate}/></label>
    </fieldset>
    {erro && <p role="alert">Confira as datas de início e fim.</p>}
    <p className="text-sm text-suave">O período define a janela de vendas. As fichas mostram o cadastro atual da rede.</p>
    <RodapeDoFiltro/>
  </form>;
}

export function CadastroEngenharia({ base, empresa, recorte, periodo, fichas, parcial, margem }: Dados) {
  const [busca, digitar] = useState('');
  const [termo, buscar] = useState('');
  const [selecao, filtrar] = useState<Selecao>(todos(periodo));
  const [pagina, paginar] = useState(0);
  const id = useId();
  const visiveis = recortarFichasEngenharia(fichas, termo, selecao);
  const inicio = pagina * 4;
  const rota = base + '/engenharia';
  const janela = data(selecao.periodo.de) + ' a ' + data(selecao.periodo.ate);
  const visao = recorte.tipo === 'rede' ? 'Visão da rede' : 'Visão selecionada · ' + rotuloDaVisao(recorte);
  const colunas = margem ? ['Produto', 'Preço e custo', 'CMV teórico', 'Receita com e sem promoção', 'Investimento da loja', 'Subsídio iFood', 'Margem final', 'Farol de margem']
    : ['Item', 'Classificação', 'Popularidade', 'Contribuição por unidade', 'CMV teórico'];
  return <div className="eng-matriz">
    <PageHeader titulo={margem ? 'Margem pós-promoção' : 'Engenharia de cardápio'} icone="fichas" cor={COR.fichas}
      subtitulo={empresa + ' · ' + visao + ' · Fichas internas da rede · Período de vendas ' + janela}
      acao={<Link href={margem ? rota : rota + '?analise=margem'} className={classeDeBotao('secundario')}>
        {margem ? 'Voltar à engenharia' : <><Percent size={16} aria-hidden/> Margem pós-promoção</>}</Link>}>
      <div className="flex min-w-0 flex-wrap items-end gap-2">
        <form className="flex min-w-0 flex-1 basis-60 items-end gap-2" role="search" onSubmit={e => {
          e.preventDefault(); buscar(busca); paginar(0);
        }}>
          <label className="min-w-0 flex-1"><span className={ROTULO}>Buscar produto pelo nome</span>
            <input type="search" maxLength={80} placeholder="Nome do item" value={busca} className={CAMPO} onChange={e => {
              digitar(e.target.value); if (!e.target.value) { buscar(''); paginar(0); }
            }}/></label>
          <button className={classeDeBotao('secundario', 'sm:!min-h-11')} type="submit">Buscar</button>
        </form>
        <BotaoFiltro contornado id={id}><FiltroCadastro fichas={fichas} selecao={selecao}
          aplicar={s => { filtrar(s); paginar(0); }}
          limpar={() => { filtrar(todos(periodo)); buscar(''); digitar(''); paginar(0); }}/></BotaoFiltro>
      </div>
    </PageHeader>
    <AvisoDeVendas margem={margem} />
    {margem ? <CartoesMargem atual={null} anterior={null}/> : <MatrizEmEspera/>}
    <div className="eng-base">
      <h2 className="font-semibold">{margem ? 'Resultado por produto' : 'Pratos da rede'}</h2>
      <p role="status">{visiveis.length ? (inicio + 1) + '–' + Math.min(inicio + 4, visiveis.length) + ' de ' + visiveis.length : 'Nenhuma ficha neste recorte'}</p>
    </div>
    <p className="mb-2 text-sm text-suave">Preço, custo e CMV teórico vêm da ficha atual para o canal iFood. O período selecionado não altera o cadastro da rede.
      {parcial && ' Consulta parcial dos primeiros 5.000 pratos.'}</p>
    <div className="eng-tabela border border-linha bg-painel"><table aria-label={margem ? 'Fichas e margem pós-promoção' : 'Fichas e classificação'}>
      <thead><tr>{[...colunas, 'Ficha'].map(t => <th scope="col" key={t}>{t}</th>)}</tr></thead>
      <tbody>{visiveis.slice(inicio, inicio + 4).map(f => <tr key={f.id}>
        <th scope="row"><div className="flex items-center gap-2 py-2"><Miniatura id={f.id} base={base} foto={f.foto}/>
          <div className="min-w-0 [overflow-wrap:anywhere]">{f.nome}
            {f.ambiguo && <small className="block">Confira os produtos de venda desta ficha.</small>}
          </div>
        </div></th>
        {margem ? <>
          <td data-rotulo="Preço e custo">{f.preco ?? <SemDado motivo="Preço indisponível"/>}<br/>{f.custo ?? <SemDado motivo="Custo indisponível"/>}</td>
          <td data-rotulo="CMV">{f.cmv ?? <SemDado/>}</td>
          {colunas.slice(3).map(c => <td key={c} data-rotulo={c}><SemDado/></td>)}
        </> : <>
          <td data-rotulo="Classificação"><SemDado motivo="Sem classificação"/></td>
          <td data-rotulo="Popularidade"><SemDado/></td><td data-rotulo="Contribuição"><SemDado/></td>
          <td data-rotulo="CMV">{f.cmv ?? <SemDado/>} {f.cmv && <SeloDaFaixa faixa={f.faixa}/>}</td>
        </>}
        <td><Link className={ICONE_DE_ACAO} href={base + '/' + encodeURIComponent(f.id)} aria-label={'Abrir ficha de ' + f.nome}>
          <Eye size={16} aria-hidden/></Link></td>
      </tr>)}</tbody>
    </table></div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
      {!margem && <Link href={base} className="underline">Ver fichas técnicas</Link>}
      {visiveis.length > 4 && <nav aria-label="Páginas de pratos" className="flex gap-2">
        <button type="button" className={classeDeBotao('secundario')} disabled={!pagina} onClick={() => paginar(pagina - 1)}>Anterior</button>
        <button type="button" className={classeDeBotao('secundario')} disabled={inicio + 4 >= visiveis.length} onClick={() => paginar(pagina + 1)}>Próxima</button>
      </nav>}
    </div>
  </div>;
}
