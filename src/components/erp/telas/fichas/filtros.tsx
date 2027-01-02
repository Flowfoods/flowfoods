'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { ChevronDown, Plus, X } from 'lucide-react';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { RodapeDoFiltro } from '../../ui/filtros';
import { FormularioComAcao } from '@/components/erp/ui/formulario-com-acao';
import { CANAIS, ORDEM_DOS_CANAIS } from '@/lib/erp/canal-campos';
import { formatarData } from '@/lib/erp/compra-campos';
import { periodoVendas, type PeriodoVendas } from '@/lib/erp/ficha-vendas';
import { STATUS_DO_CMV } from '@/lib/erp/cmv-produto-campos';
import { ESTADOS_DAS_FAIXAS_DO_CMV, FAIXAS_DO_CMV, valorDoFiltroDaFaixaDoCmv } from '@/lib/erp/cmv-faixas-campos';
import { FILTROS_DE_FICHA_PADRAO, filtrosDaFichaPermitidos, queryDosFiltrosDeFicha, STATUS_DO_FILTRO_DE_CMV, TIPOS_DE_FICHA, valorDoFiltroDoCmv, type FiltrosDeFicha } from '@/lib/erp/ficha-campos';
import type { AcaoBuscarClassificacao, AcaoGerirClassificacao, PaginaDeClassificacao, RegistroDeClassificacao } from '@/lib/erp/ficha-secoes-campos';
import { CAMPO, MARCAR, ROTULO } from '../../ui/campos';
import { classeDeBotao } from '../../ui/estilos';
import { AmostraDaFaixa, APRESENTACAO_DA_FAIXA } from './farol';
import { SeletorDeItem } from './seletor-de-item';
import { CriarClassificacao } from './criar-classificacao';
import { opcaoDaClassificacao, PAGINA_VAZIA, useBuscaClassificacao } from './busca-classificacao';
import { assinaturaDaSelecao, resumirFiltrosAplicados, SITUACOES_DAS_FICHAS } from './filtros-resumo';

export type ClassificacaoDosFiltros = { secoesIniciais: PaginaDeClassificacao; subsecoesIniciais: PaginaDeClassificacao | null; buscar: AcaoBuscarClassificacao; gerir?: AcaoGerirClassificacao };
const CAMPO_DO_FILTRO = `${CAMPO} sm:!min-h-11`;
const BOTAO_DO_FILTRO = 'min-h-11 !whitespace-normal sm:!min-h-11';
/** Orientação da subseção sem seção: lida pelo leitor de tela; na tela, o próprio controle diz o que falta. */
const ORIENTACAO_DA_SUBSECAO = 'filtros-subsecao-orientacao';

function FiltroClassificacao({ nivel, valor, secaoId, semSecaoEscolhida = false, aoEscolher, classificacao, registros }: { nivel: 'secao' | 'subsecao'; valor: string | null; secaoId?: string; semSecaoEscolhida?: boolean; aoEscolher: (id: string, registro?: RegistroDeClassificacao) => void; classificacao: ClassificacaoDosFiltros; registros: RegistroDeClassificacao[] }) {
  const dados = useBuscaClassificacao(classificacao.buscar, { contexto: 'filtro', nivel, secaoId, selecionados: valor && valor !== 'sem' ? [valor] : [] }, nivel === 'secao' ? classificacao.secoesIniciais : classificacao.subsecoesIniciais ?? PAGINA_VAZIA);
  const rotulo = nivel === 'secao' ? 'Seção' : 'Subseção';
  const todas = `Todas as ${nivel === 'secao' ? 'seções' : 'subseções'}`;
  const fixas = [{ valor: '', nome: todas, grupo: 'Filtro', ordemDoGrupo: -1 }, { valor: 'sem', nome: `Sem ${rotulo.toLowerCase()}`, grupo: 'Filtro', ordemDoGrupo: 0 }];
  const locais = registros.filter(r => r.nivel === nivel && (r.nivel !== 'subsecao' || r.registro.secaoId === secaoId));
  const itens = [...locais, ...dados.pagina.itens.filter(r => !locais.some(l => l.registro.id === r.registro.id))];
  const selecionada = [...locais, ...dados.pagina.selecionados, ...dados.pagina.itens].find(r => r.registro.id === valor);
  const id = `filtros-${nivel}`;
  const semSecao = nivel === 'subsecao' && !secaoId;
  return <div className="min-w-0 [&_[role=combobox]]:min-h-11 [&_[role=option]]:min-h-11 [&_[role=option]>span]:whitespace-normal [&_[role=option]>span]:overflow-visible [&_[role=option]>span]:break-words">
    <label htmlFor={id} className={ROTULO}>{rotulo}</label>
    <SeletorDeItem id={id} name={nivel} valor={valor ?? ''} aoEscolher={id => aoEscolher(id, [...itens, ...dados.pagina.selecionados].find(r => r.registro.id === id))} opcoes={semSecao ? [] : [...fixas, ...itens.map(opcaoDaClassificacao)]} selecionada={selecionada ? opcaoDaClassificacao(selecionada) : valor && valor !== 'sem' ? { valor, nome: `${rotulo} indisponível`, grupo: 'Filtro', ordemDoGrupo: 0 } : null} rotulo={rotulo} placeholder={semSecao ? semSecaoEscolhida ? 'Sem subseção' : 'Escolha uma seção' : todas} vazio="Nenhum registro encontrado." desabilitado={semSecao} descritoPor={semSecao ? ORIENTACAO_DA_SUBSECAO : undefined} buscaExterna={dados.buscaExterna} />
    {semSecao && <p id={ORIENTACAO_DA_SUBSECAO} className="sr-only">{semSecaoEscolhida ? 'Fichas sem seção não têm subseção. ' : ''}{classificacao.gerir ? 'Escolha uma seção para filtrar ou criar uma subseção.' : 'Escolha uma seção para filtrar por subseção.'}</p>}
    {dados.erro && <p role="status" className="mt-1 text-[12px] text-erro">{dados.erro}</p>}
  </div>;
}

type Props = { base: string; filtros: FiltrosDeFicha; verCustos?: boolean; classificacao?: ClassificacaoDosFiltros; periodoPadrao?: PeriodoVendas };

/** O GET da busca repete cada par de canal e critério já aplicado e volta à página 1. */
function criteriosDoPopup(filtros: FiltrosDeFicha) {
  return queryDosFiltrosDeFicha({ ...filtros, q: '', pagina: 1 });
}

export function FiltrosDasFichas({ base, filtros: f, verCustos = true, classificacao, periodoPadrao }: Props) {
  const aplicados = filtrosDaFichaPermitidos(f, verCustos);
  const periodo = aplicados.periodoVendas ?? periodoPadrao;
  const resumo = resumirFiltrosAplicados(base, aplicados, classificacao);
  const criterios = new URLSearchParams(criteriosDoPopup(aplicados));

  return <div className="min-w-0 space-y-3">
    <div className="flex min-w-0 flex-wrap items-end gap-2 [&>button]:!min-h-11">
      <FormularioComAcao role="search" action={base} className="flex min-w-0 max-w-xl flex-1 basis-52 items-end gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor="fichas-q" className={ROTULO}>Buscar ficha pelo nome</label>
          <input id="fichas-q" type="search" name="q" defaultValue={aplicados.q} maxLength={80} placeholder="Nome da ficha" className={CAMPO_DO_FILTRO} />
        </div>
        {Array.from(criterios, ([nome, valor]) => <input key={nome + ':' + valor} type="hidden" name={nome} value={valor} />)}
        <button type="submit" className={classeDeBotao('secundario', BOTAO_DO_FILTRO)}>Buscar</button>
      </FormularioComAcao>
      <BotaoFiltro id="fichas-filtro" contornado>
        <FormularioDeFiltrosDaFicha base={base} filtros={aplicados} verCustos={verCustos} classificacao={classificacao} />
      </BotaoFiltro>
      {verCustos && periodo && <p className="mb-1 text-[12px] text-suave sm:ml-auto">
        <span className="block font-medium text-texto">Vendas iFood · {formatarData(periodo.de)} a {formatarData(periodo.ate)}</span>
        Altere o período em Filtro.
      </p>}
    </div>
    {resumo.length > 0 && <section aria-labelledby="fichas-aplicados-titulo" className="flex min-w-0 flex-wrap items-center gap-2">
      <h2 id="fichas-aplicados-titulo" className="text-[13px] font-semibold">Filtros aplicados ({resumo.length})</h2>
      <ul className="flex min-w-0 flex-wrap gap-2" aria-label="Filtros aplicados à lista">{resumo.map(item => <li key={item.chave} className="min-w-0 max-w-full"><Link href={item.removerHref} aria-label={`Remover ${item.rotulo}`} className={classeDeBotao('secundario', `${BOTAO_DO_FILTRO} max-w-full justify-between text-left text-[12px]`)}><span className="min-w-0 break-words [overflow-wrap:anywhere]">{item.rotulo}</span><X size={14} aria-hidden className="shrink-0" /></Link></li>)}</ul>
      {aplicados.situacao === 'ativas' && <p className="text-[12px] text-suave">Situação: Ativas (padrão).</p>}
    </section>}
  </div>;
}

/** Ao fechar, o diálogo desmonta este formulário e descarta o rascunho. Limpar mantém a busca. */
export function FormularioDeFiltrosDaFicha({ base, filtros: f, verCustos = true, classificacao }: Props) {
  const aplicados = filtrosDaFichaPermitidos(f, verCustos);
  const [selecao, setSelecao] = useState<FiltrosDeFicha>({ ...aplicados, pagina: 1 });
  const [criando, setCriando] = useState<'secao' | 'subsecao' | null>(null);
  const [registros, setRegistros] = useState<RegistroDeClassificacao[]>([]);
  const [secaoConsultada, setSecaoConsultada] = useState<RegistroDeClassificacao>();
  const [aviso, setAviso] = useState('');
  const [maisFiltros, setMaisFiltros] = useState(false);
  const [de, definirDe] = useState(aplicados.periodoVendas?.de ?? '');
  const [ate, definirAte] = useState(aplicados.periodoVendas?.ate ?? '');
  const situacao = useRef<HTMLSelectElement>(null);
  const { secao, subsecao, cmv, faixasCmv: faixas } = selecao;
  const periodo = periodoVendas(de, ate);
  const pendente = assinaturaDaSelecao({ ...selecao, periodoVendas: periodo }) !== assinaturaDaSelecao(aplicados)
    || (!!(de || ate) && !periodo);
  const avancados = cmv.length + faixas.length + Number(selecao.incompleto) + Number(!!selecao.precoPendente);
  const secaoId = secao && secao !== 'sem' ? secao : undefined;
  const secaoEscolhida = secaoConsultada?.registro.id === secao ? secaoConsultada : [...registros, ...(classificacao?.secoesIniciais.selecionados ?? []), ...(classificacao?.secoesIniciais.itens ?? [])].find(r => r.nivel === 'secao' && r.registro.id === secao);
  const subsecaoIndisponivel = secaoEscolhida?.registro.ativa === false ? 'Esta seção está arquivada. Escolha uma seção ativa para criar uma subseção.' : undefined;
  const soBusca = queryDosFiltrosDeFicha({ ...FILTROS_DE_FICHA_PADRAO, q: aplicados.q });
  const limparHref = criteriosDoPopup(aplicados) ? base + (soBusca ? '?' + soBusca : '') : undefined;
  function abrirCriacao(botao: HTMLButtonElement, nivel: 'secao' | 'subsecao') {
    // No WebKit, o toque pode deixar o foco no campo anterior. O diálogo guarda o elemento ativo para o retorno.
    botao.focus({ preventScroll: true });
    setCriando(nivel);
  }

  function mudar(campos: Partial<FiltrosDeFicha>) { setSelecao(antes => ({ ...antes, ...campos })); }

  function descartar() {
    setSelecao({ ...aplicados, pagina: 1 });
    definirDe(aplicados.periodoVendas?.de ?? '');
    definirAte(aplicados.periodoVendas?.ate ?? '');
    setSecaoConsultada(undefined);
    setAviso('');
    situacao.current?.focus();
  }

  return <>
    <FormularioComAcao action={base} className="min-w-0 [&_[data-rodape-do-dialogo]>*]:!min-h-11">
      <input type="hidden" name="q" value={aplicados.q} />
      <div className="min-w-0 space-y-3 p-4">
        <div className="grid min-w-0 grid-cols-1 items-start gap-3 sm:grid-cols-2">
          {classificacao && <><FiltroClassificacao nivel="secao" valor={secao} aoEscolher={(id, registro) => { setSecaoConsultada(registro); mudar({ secao: id || null, subsecao: null }); }} classificacao={classificacao} registros={registros} /><FiltroClassificacao nivel="subsecao" valor={subsecao} secaoId={secaoId} semSecaoEscolhida={secao === 'sem'} aoEscolher={id => mudar({ subsecao: id || null })} classificacao={classificacao} registros={registros} /></>}
          <div className="min-w-0"><label htmlFor="fichas-tipo" className={ROTULO}>Tipo</label><select id="fichas-tipo" name="tipo" value={selecao.tipo ?? ''} onChange={e => mudar({ tipo: e.target.value as FiltrosDeFicha['tipo'] || null })} className={CAMPO_DO_FILTRO}><option value="">Todos os tipos</option>{Object.entries(TIPOS_DE_FICHA).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></div>
          <div className="min-w-0"><label htmlFor="fichas-situacao" className={ROTULO}>Situação</label><select ref={situacao} id="fichas-situacao" name="situacao" value={selecao.situacao} onChange={e => mudar({ situacao: e.target.value as FiltrosDeFicha['situacao'] })} className={CAMPO_DO_FILTRO}>{Object.entries(SITUACOES_DAS_FICHAS).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></div>
        </div>
        {classificacao?.gerir && <div id="fichas-gestao" className="flex min-w-0 flex-wrap items-center gap-x-3">
          <button type="button" onClick={e => abrirCriacao(e.currentTarget, 'secao')} aria-haspopup="dialog" className={classeDeBotao('fantasma', `${BOTAO_DO_FILTRO} px-1 text-[13px]`)}><Plus size={15} aria-hidden />Nova seção</button>
          <button type="button" disabled={!!subsecaoIndisponivel || !secaoId} onClick={e => abrirCriacao(e.currentTarget, 'subsecao')} aria-haspopup="dialog" aria-describedby={subsecaoIndisponivel ? 'filtros-nova-subsecao-motivo' : !secaoId ? ORIENTACAO_DA_SUBSECAO : undefined} className={classeDeBotao('fantasma', `${BOTAO_DO_FILTRO} px-1 text-[13px]`)}><Plus size={15} aria-hidden />Nova subseção</button>
          {subsecaoIndisponivel && <p id="filtros-nova-subsecao-motivo" className="basis-full text-[12px] text-suave">{subsecaoIndisponivel}</p>}
        </div>}
        {verCustos && <button id="fichas-mais-filtros-alternar" type="button" aria-expanded={maisFiltros} aria-controls="fichas-mais-filtros" onClick={() => setMaisFiltros(aberto => !aberto)} className={classeDeBotao('secundario', `${BOTAO_DO_FILTRO} w-full justify-between text-left`)}><span>Mais filtros <span className="font-normal text-suave">· Custo e CMV{avancados ? ` (${avancados} selecionados)` : ''}</span></span><ChevronDown size={16} aria-hidden className={`shrink-0 ${maisFiltros ? 'rotate-180' : ''}`} /></button>}
        {verCustos && <div id="fichas-mais-filtros" hidden={!maisFiltros} className="min-w-0 space-y-3 rounded-[7px] border border-linha-forte p-3">
          <p className="text-[12px] text-suave">Escolha as condições e clique em Aplicar filtros para atualizar a lista.</p>
          <div className="grid min-w-0 grid-cols-1 items-start gap-3">
            <details className="min-w-0"><summary className={`${CAMPO_DO_FILTRO} flex cursor-pointer list-none items-center justify-between gap-2`}><span>Comparação com a meta{cmv.length ? ` (${cmv.length})` : ''}</span><ChevronDown size={16} aria-hidden className="shrink-0" /></summary><div className="mt-2 space-y-3 rounded-[7px] border border-linha-forte bg-fundo p-3"><p className="text-[12px] text-suave">Basta corresponder a uma das opções escolhidas.</p>{ORDEM_DOS_CANAIS.map(canal => <fieldset key={canal} className="min-w-0"><legend className="text-[13px] font-semibold">{CANAIS[canal].rotulo}</legend><div className="grid sm:grid-cols-2">{STATUS_DO_FILTRO_DE_CMV.map(status => {
              const par = { canal, status }, valor = valorDoFiltroDoCmv(par), marcado = cmv.some(v => valorDoFiltroDoCmv(v) === valor);
              return <label key={status} className="flex min-h-11 cursor-pointer items-center gap-2 px-1 text-sm"><input type="checkbox" name="cmv" value={valor} checked={marcado} onChange={e => setSelecao(antes => ({ ...antes, cmv: e.target.checked ? [...antes.cmv, par] : antes.cmv.filter(v => valorDoFiltroDoCmv(v) !== valor) }))} className={MARCAR} />{STATUS_DO_CMV[status].rotulo}</label>;
            })}</div></fieldset>)}</div></details>
            <details className="min-w-0"><summary className={`${CAMPO_DO_FILTRO} flex cursor-pointer list-none items-center justify-between gap-2`}><span>Faixa do farol{faixas.length ? ` (${faixas.length})` : ''}</span><ChevronDown size={16} aria-hidden className="shrink-0" /></summary><div className="mt-2 space-y-3 rounded-[7px] border border-linha-forte bg-fundo p-3"><p className="text-[12px] text-suave">Basta corresponder a uma das opções escolhidas.</p>{ORDEM_DOS_CANAIS.map(canal => <fieldset key={canal} className="min-w-0"><legend className="text-[13px] font-semibold">{CANAIS[canal].rotulo}</legend><div className="grid sm:grid-cols-2">{[...FAIXAS_DO_CMV, ...ESTADOS_DAS_FAIXAS_DO_CMV].map(faixa => {
              const par = { canal, faixa }, valor = valorDoFiltroDaFaixaDoCmv(par), marcado = faixas.some(v => valorDoFiltroDaFaixaDoCmv(v) === valor);
              return <label key={faixa} className="flex min-h-11 cursor-pointer items-center gap-2 px-1 text-sm"><input type="checkbox" name="faixaCmv" value={valor} checked={marcado} onChange={e => setSelecao(antes => ({ ...antes, faixasCmv: e.target.checked ? [...antes.faixasCmv, par] : antes.faixasCmv.filter(v => valorDoFiltroDaFaixaDoCmv(v) !== valor) }))} className={MARCAR} /><AmostraDaFaixa faixa={faixa} />{APRESENTACAO_DA_FAIXA[faixa].rotulo}</label>;
            })}</div></fieldset>)}</div></details>
          </div>
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[7px] border border-linha-forte bg-campo px-3 py-2 text-sm text-texto"><input type="checkbox" name="custo" value="incompleto" checked={selecao.incompleto} onChange={e => mudar({ incompleto: e.target.checked })} className={MARCAR} /><span>Só custo incompleto</span></label>
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[7px] border border-linha-forte bg-campo px-3 py-2 text-sm text-texto">
            <input type="checkbox" name="preco" value="pendente" checked={!!selecao.precoPendente} onChange={e => mudar({ precoPendente: e.target.checked })} className={MARCAR} />
            <span>Preço de venda a definir<span className="block text-[12px] text-suave">Em pelo menos um canal com custo e meta definidos.</span></span>
          </label>
          {cmv.length > 0 && faixas.length > 0 && <p className="text-[12px] text-suave">Corresponde a uma comparação com a meta e a uma faixa escolhida. Os canais podem ser diferentes.</p>}
          {cmv.length > 0 && <div className="space-y-1"><p className="text-[12px] font-semibold text-suave">Seleção de comparação com a meta</p><div className="flex flex-wrap items-center gap-2" aria-label="Comparações selecionadas">{cmv.map(par => <button key={valorDoFiltroDoCmv(par)} type="button" className={classeDeBotao('secundario', `${BOTAO_DO_FILTRO} max-w-full text-left text-[12px]`)} aria-label={`Tirar comparação ${CANAIS[par.canal].curto}: ${STATUS_DO_CMV[par.status].rotulo}`} onClick={() => mudar({ cmv: cmv.filter(v => valorDoFiltroDoCmv(v) !== valorDoFiltroDoCmv(par)) })}>{CANAIS[par.canal].curto} · {STATUS_DO_CMV[par.status].rotulo}<X size={14} aria-hidden className="shrink-0" /></button>)}<button type="button" className={classeDeBotao('fantasma', BOTAO_DO_FILTRO)} onClick={() => mudar({ cmv: [] })}>Limpar comparação</button></div></div>}
          {faixas.length > 0 && <div className="space-y-1"><p className="text-[12px] font-semibold text-suave">Seleção de faixa do farol</p><div className="flex flex-wrap items-center gap-2" aria-label="Faixas selecionadas">{faixas.map(par => <button key={valorDoFiltroDaFaixaDoCmv(par)} type="button" className={classeDeBotao('secundario', `${BOTAO_DO_FILTRO} max-w-full text-left text-[12px]`)} aria-label={`Tirar faixa ${CANAIS[par.canal].curto}: ${APRESENTACAO_DA_FAIXA[par.faixa].rotulo}`} onClick={() => mudar({ faixasCmv: faixas.filter(v => valorDoFiltroDaFaixaDoCmv(v) !== valorDoFiltroDaFaixaDoCmv(par)) })}>{CANAIS[par.canal].curto} · <AmostraDaFaixa faixa={par.faixa} />{APRESENTACAO_DA_FAIXA[par.faixa].rotulo}<X size={14} aria-hidden className="shrink-0" /></button>)}<button type="button" className={classeDeBotao('fantasma', BOTAO_DO_FILTRO)} onClick={() => mudar({ faixasCmv: [] })}>Limpar faixas</button></div></div>}
        </div>}
        {verCustos && <fieldset className="min-w-0 space-y-2">
          <legend className={ROTULO}>Vendas por item no iFood</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className={ROTULO}>De<input className={CAMPO_DO_FILTRO} type="date" name="vendasDe" value={de} required={!!ate} max={ate || undefined} onChange={e => definirDe(e.target.value)} /></label>
            <label className={ROTULO}>Até<input className={CAMPO_DO_FILTRO} type="date" name="vendasAte" value={ate} required={!!de} min={de || undefined} onChange={e => definirAte(e.target.value)} /></label>
          </div>
          <p className="text-[12px] text-suave">Sem datas, o período abrange os últimos 30 dias fechados. O preço da ficha e os faróis permanecem atuais.</p>
          <label className={ROTULO}>Curva ABC
            <select disabled aria-describedby="fichas-bloqueio-abc" className={CAMPO_DO_FILTRO}>
              <option>Sem cobertura</option>
            </select>
          </label>
          <p id="fichas-bloqueio-abc" className="text-[12px] text-suave">O filtro A, B ou C depende de vendas conciliadas por item e vitrine.</p>
        </fieldset>}
        {pendente && <p role="status" className="text-sm font-medium text-texto">Há alterações não aplicadas. A lista continua usando os filtros aplicados.</p>}
        {aviso && <p role="status" className="text-sm text-suave">{aviso}</p>}
        {pendente && <button type="button" className={classeDeBotao('fantasma', `${BOTAO_DO_FILTRO} w-full sm:w-auto`)} onClick={descartar}>Descartar alterações</button>}
      </div>
      <RodapeDoFiltro limparHref={limparHref} />
    </FormularioComAcao>
    {criando && classificacao?.gerir && <CriarClassificacao nivel={criando} secaoId={criando === 'subsecao' ? secaoId : undefined} gerir={classificacao.gerir} aoFechar={() => setCriando(null)} aoCriar={registro => {
      setRegistros(antes => [...antes.filter(r => r.registro.id !== registro.registro.id), registro]);
      if (registro.nivel === 'secao') mudar({ secao: registro.registro.id, subsecao: null });
      else mudar({ secao: registro.registro.secaoId, subsecao: registro.registro.id });
      setAviso('“' + registro.registro.nome + '” está disponível e foi selecionada. Clique em Aplicar filtros para aplicar.');
      setCriando(null);
    }} />}
  </>;
}
