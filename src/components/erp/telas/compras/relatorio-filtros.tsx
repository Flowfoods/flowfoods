/**
 * Relatórios de compras (L.2) — os filtros: período com atalhos, data usada, lojas do acesso, fornecedor, insumo, categoria e como
 * agrupar. A busca e os filtros usam GET. A planilha e a impressão leem a mesma URL.
 * Rótulo sempre à vista (nada de placeholder no lugar de rótulo): quem não programa precisa saber o que cada caixa pergunta.
 */

import type { ReactNode } from 'react';
import Link from 'next/link';
import type { Opcoes } from '@/lib/erp/compras-relatorio';
import {
  atalhosDePeriodo,
  lerFiltrosDoRelatorio,
  somarDias,
  LISTA_DE_AGRUPAMENTOS,
  LISTA_DE_BASES,
  OPCAO_DA_BASE,
  queryDoRelatorio,
  ROTULO_DO_AGRUPAMENTO,
  type FiltrosDoRelatorio,
} from '@/lib/erp/compras-relatorio-campos';
import { formatarData } from '@/lib/erp/compra-campos';
import { CAMPO, MARCAR, ROTULO } from '../../ui/campos';
import { AtalhosDoFiltro } from '../../ui/atalhos-do-filtro';
import { CampoData } from '../../ui/campo-data';
import { classeDeBotao, LINK_DE_TEXTO } from '../../ui/estilos';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { RodapeDoFiltro } from '../../ui/filtros';

type Modo = 'insumo' | 'periodo';

export const SELECT = `${CAMPO} min-w-0 pr-8 sm:!min-h-11`;

export const hrefDoRelatorio = (caminho: string, f: FiltrosDoRelatorio, mudar: Partial<FiltrosDoRelatorio> = {}, opcoes: { semPagina?: boolean } = {}) => {
  const q = queryDoRelatorio(f, mudar, opcoes);
  return q ? `${caminho}?${q}` : caminho;
};

/** Fecha o que foi aberto numa linha (grupo, unidade, sem base) e volta à primeira página: o que se faz ao mudar de recorte. */
export const RECORTE_NOVO: Partial<FiltrosDoRelatorio> = { grupo: '', unidade: '', so: '', pagina: 1 };

/**
 * `rede`: o endereço pediu a rede inteira (decisão 478). Sem loja marcada, o formulário a mantém ao aplicar outro filtro; marcar
 * uma loja vale mais que ela.
 */
export function SeletorDeLojas({ lojas, marcadas, rede = false }: { lojas: Opcoes['lojas']; marcadas: string[]; rede?: boolean }) {
  // Uma URL que pediu só lojas fora do acesso continua sem resultados até a pessoa escolher outra ou limpar.
  const semCorrespondencia = marcadas.length > 0 && !lojas.some(l => marcadas.includes(l.id));
  const fixas = marcadas.map(id => <input key={id} type="hidden" name="loja" value={id} />);
  const daRede = rede && marcadas.length === 0 ? <input type="hidden" name="rede" value="1" /> : null;
  if (lojas.length <= 1) {
    return (
      <div className="col-span-2">
        {daRede}
        {fixas}
        <span className={ROTULO}>Loja</span>
        <p className="flex min-h-11 items-center text-sm text-texto">{semCorrespondencia ? 'Fora do seu acesso' : lojas[0]?.nome ?? 'Nenhuma loja no seu acesso'}</p>
      </div>
    );
  }
  const resumo = marcadas.length === 0 ? `Todas as minhas lojas (${lojas.length})` : marcadas.length === 1 ? (lojas.find((l) => l.id === marcadas[0])?.nome ?? '1 loja') : `${marcadas.length} lojas`;
  return (
    <div className="col-span-2 sm:col-span-1">
      {daRede}
      <span id="rel-lojas-rotulo" className={ROTULO}>
        Lojas
      </span>
      <details className="group relative">
        <summary
          aria-labelledby="rel-lojas-rotulo rel-lojas-resumo"
          className={`${CAMPO} sm:!min-h-11 flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden`}
        >
          <span id="rel-lojas-resumo" className="min-w-0 truncate">
            {semCorrespondencia ? 'Fora do seu acesso' : resumo}
          </span>
          <span aria-hidden className="text-suave group-open:rotate-180">
            ▾
          </span>
        </summary>
        <fieldset className="mt-1 rounded-[7px] border border-linha-forte bg-campo p-1">
          <legend className="sr-only">Escolha as lojas. Sem marcar nenhuma, vale todas as lojas do seu acesso.</legend>
          <p className="px-2 pb-1 pt-1 text-[12px] text-suave">{semCorrespondencia ? 'Escolha outra loja ou limpe os filtros.' : 'Sem marcar nenhuma, vale todas as suas lojas.'}</p>
          <ul className="max-h-64 overflow-y-auto">
            {lojas.map((l) => (
              <li key={l.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[5px] px-2 text-sm hover:bg-texto/5">
                  <input type="checkbox" name="loja" value={l.id} defaultChecked={marcadas.includes(l.id)} className={MARCAR} />
                  <span className="min-w-0 truncate">
                    {l.nome}
                    {!l.ativa ? <span className="text-suave"> (desativada)</span> : null}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      </details>
      {/* A seleção nova precisa entrar antes do limite de 100 lojas do endereço. */}
      {semCorrespondencia && fixas}
    </div>
  );
}

/**
 * O que a loja escolhida no topo fez no recorte: decidiu (a pessoa não marcou loja) ou foi deixada de lado porque o endereço
 * pediu a rede (decisão 478), com o caminho para ver só ela.
 */
export function NotaDaVisao({ soALoja, alemDaLoja }: { soALoja?: string | null; alemDaLoja?: { nome: string; href: string } | null }) {
  if (soALoja) {
    return (
      <p className="text-[13px] text-suave">
        Mostrando só <strong className="font-semibold text-texto">{soALoja}</strong>, a loja escolhida no topo. Para ver outras, marque-as em “Lojas”.
      </p>
    );
  }
  if (!alemDaLoja) return null;
  return (
    <p className="text-[13px] text-suave">
      Mostrando todas as suas lojas, não só <strong className="font-semibold text-texto">{alemDaLoja.nome}</strong>, a loja escolhida no topo.{' '}
      <Link href={alemDaLoja.href} className={`${LINK_DE_TEXTO} ff-toque`}>
        Ver só {alemDaLoja.nome}
      </Link>
    </p>
  );
}

export function AtalhosDePeriodo({ f, hoje }: { f: FiltrosDoRelatorio; hoje: string }) {
  return <AtalhosDoFiltro opcoes={atalhosDePeriodo(hoje)} inicial={{ de: f.de, ate: f.ate }} />;
}

/** A busca pelo nome substitui a escolha exata, que teria precedência sobre q no relatório.
 * Os dois GETs partem do mesmo endereço já validado. Loja pode se repetir, inclusive no retorno.
 */
export function BarraDoRelatorio({
  id, caminho, query, padrao, procura, children, atalhos,
}: {
  id: 'rel' | 'cmp' | 'cmpf';
  caminho: string;
  query: string;
  padrao: string;
  procura: boolean;
  children: ReactNode;
  atalhos: ReactNode;
}) {
  const atuais = new URLSearchParams(query);
  const busca = new URLSearchParams(atuais);
  // Assim como nos atalhos, fecha as linhas abertas e volta à página 1 ao trocar o recorte.
  for (const nome of ['q', 'insumo', 'grupo', 'unidade', 'so', 'pagina']) busca.delete(nome);
  const criterios = new URLSearchParams(atuais);
  const manter = new URLSearchParams();
  for (const nome of ['q', 'por', 'ver', 'volta', 'rede']) {
    const valor = criterios.get(nome);
    if (valor) manter.set(nome, valor);
    criterios.delete(nome);
  }
  criterios.delete('pagina');
  const limpar = criterios.toString() === padrao ? undefined : caminho + (manter.size ? '?' + manter.toString() : '');
  // A rede é um campo do seletor, sem duplicá-la no formulário.
  manter.delete('rede');
  const ocultos = (pares: URLSearchParams) =>
    Array.from(pares, ([nome, valor]) => <input key={nome + ':' + valor} type="hidden" name={nome} value={valor} />);
  const q = atuais.get('q') ?? '';
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-w-0 flex-wrap items-end gap-2">
        <form key={query} role="search" action={caminho} className="flex min-w-[min(20rem,100%)] max-w-xl flex-1 items-end gap-2">
          {ocultos(busca)}
          <div className="min-w-0 flex-1">
            <label htmlFor={id + '-q'} className={ROTULO}>{procura ? 'Procurar o insumo' : 'Nome do insumo'}</label>
            <input id={id + '-q'} name="q" type="search" defaultValue={q} maxLength={80} placeholder={procura ? 'Nome ou marca' : 'Ex.: queijo, açaí'} autoComplete="off" className={`${CAMPO} sm:!min-h-11`} />
          </div>
          <button type="submit" className={classeDeBotao('secundario', 'shrink-0 sm:!min-h-11')}>Buscar</button>
        </form>
        <BotaoFiltro id={id === 'rel' ? 'relatorio-filtros' : id === 'cmp' ? 'comparacao-filtros' : 'comparacao-fornecedores-filtros'}>
          <form action={caminho} className="grid max-h-[calc(100dvh-8rem)] min-w-0 grid-rows-[minmax(0,1fr)_auto]">
            {ocultos(manter)}
            {/* Expandir as lojas só rola os campos. O rodapé tem a própria linha, sem cobrir a seleção. */}
            <div className="min-h-0 min-w-0 space-y-4 overflow-y-auto overscroll-contain p-4">
              <div className="grid min-w-0 grid-cols-2 gap-3 [&>*]:min-w-0">{children}</div>
              {atalhos}
            </div>
            <RodapeDoFiltro limparHref={limpar} />
          </form>
        </BotaoFiltro>
      </div>
      {atuais.has('insumo') ? (
        <p className="text-[12px] text-suave">Uma nova busca substitui o insumo escolhido.</p>
      ) : procura ? (
        <p className="text-[12px] text-suave">A busca aceita nomes sem acento. Para escolher na lista, abra Filtro.</p>
      ) : null}
    </div>
  );
}

/** Um item de um link antigo pode faltar na lista limitada. Aplicar outro filtro não deve apagá-lo. */
function OpcoesDoCampo({ itens, atual }: { itens: { id: string; nome: string }[]; atual: string }) {
  return (
    <>
      {atual && !itens.some(i => i.id === atual) && <option value={atual}>Seleção fora da lista</option>}
      {itens.map(i => <option key={i.id} value={i.id}>{i.nome}</option>)}
    </>
  );
}

export function InsumoDoRelatorio({ id, f, opcoes, obrigatorio }: {
  id: string; f: FiltrosDoRelatorio; opcoes: Opcoes; obrigatorio: boolean;
}) {
  return (
    <div className="col-span-2 sm:col-span-1">
      <label htmlFor={id} className={ROTULO}>{obrigatorio ? 'Insumo' : 'Um insumo só'}</label>
      <select id={id} name="insumo" defaultValue={f.insumoId} className={SELECT}>
        <option value="">{obrigatorio ? (opcoes.listaDeInsumos.length ? 'Escolha o insumo' : 'Nenhum insumo com compra') : 'Todos os insumos'}</option>
        <OpcoesDoCampo itens={opcoes.listaDeInsumos} atual={f.insumoId} />
      </select>
      {opcoes.insumosTruncados && <p className="mt-1 text-[12px] text-suave">São muitos insumos. Use a busca pelo nome para encurtar a lista.</p>}
    </div>
  );
}

export function DatasDoRelatorio({ id, f }: { id: string; f: FiltrosDoRelatorio }) {
  return (
    <>
      <div className="col-span-2 min-[380px]:col-span-1">
        <label htmlFor={id + '-de'} className={ROTULO}>De</label>
        <CampoData id={id + '-de'} name="de" defaultValue={formatarData(f.de)} aria-label="Data inicial (dd/mm/aaaa)" className="sm:!min-h-11" />
      </div>
      <div className="col-span-2 min-[380px]:col-span-1">
        <label htmlFor={id + '-ate'} className={ROTULO}>Até</label>
        <CampoData id={id + '-ate'} name="ate" defaultValue={formatarData(f.ate)} aria-label="Data final (dd/mm/aaaa)" className="sm:!min-h-11" />
      </div>
    </>
  );
}

export function RecorteDoRelatorio({ id, f, opcoes, categoria, fornecedor }: {
  id: string; f: FiltrosDoRelatorio; opcoes: Opcoes; categoria: boolean; fornecedor: boolean;
}) {
  return (
    <>
      <div className="col-span-2 sm:col-span-1">
        <label htmlFor={id + '-base'} className={ROTULO}>Data usada</label>
        <select id={id + '-base'} name="base" defaultValue={f.base} className={SELECT}>
          {LISTA_DE_BASES.map(b => <option key={b} value={b}>{OPCAO_DA_BASE[b]}</option>)}
        </select>
      </div>
      <SeletorDeLojas lojas={opcoes.lojas} marcadas={f.lojaIds} rede={f.rede} />
      {(fornecedor || f.fornecedorId) && (
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor={id + '-fornecedor'} className={ROTULO}>Fornecedor</label>
          <select id={id + '-fornecedor'} name="fornecedor" defaultValue={f.fornecedorId} className={SELECT}>
            <option value="">Todos os fornecedores</option>
            <OpcoesDoCampo itens={opcoes.fornecedores} atual={f.fornecedorId} />
          </select>
        </div>
      )}
      {(categoria || f.categoriaId) && (
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor={id + '-categoria'} className={ROTULO}>Categoria do insumo</label>
          <select id={id + '-categoria'} name="categoria" defaultValue={f.categoriaId} className={SELECT}>
            <option value="">Todas as categorias</option>
            <OpcoesDoCampo itens={opcoes.categorias} atual={f.categoriaId} />
          </select>
        </div>
      )}
    </>
  );
}

export function FormularioDoRelatorio({
  modo,
  caminho,
  f,
  opcoes,
  hoje,
}: {
  modo: Modo;
  caminho: string;
  f: FiltrosDoRelatorio;
  opcoes: Opcoes;
  hoje: string;
}) {
  const padrao = lerFiltrosDoRelatorio({}, hoje, modo === 'insumo' ? { de: somarDias(hoje, -89) } : {});
  return (
    <BarraDoRelatorio id="rel" caminho={caminho} query={queryDoRelatorio(f)} padrao={queryDoRelatorio(padrao)}
      procura={modo === 'insumo'} atalhos={<AtalhosDePeriodo f={f} hoje={hoje} />}>
      {modo === 'insumo' && <InsumoDoRelatorio id="rel-insumo" f={f} opcoes={opcoes} obrigatorio />}
      <DatasDoRelatorio id="rel" f={f} />
      <RecorteDoRelatorio id="rel" f={f} opcoes={opcoes} fornecedor categoria={modo === 'periodo'} />
      {modo === 'periodo' ? (
        <>
          <InsumoDoRelatorio id="rel-insumo" f={f} opcoes={opcoes} obrigatorio={false} />
          <div className="col-span-2 sm:col-span-1">
            <label htmlFor="rel-agrupar" className={ROTULO}>Agrupar por</label>
            <select id="rel-agrupar" name="agrupar" defaultValue={f.agrupar} className={SELECT}>
              {LISTA_DE_AGRUPAMENTOS.map(a => <option key={a} value={a}>{ROTULO_DO_AGRUPAMENTO[a]}</option>)}
            </select>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label htmlFor="rel-situacao" className={ROTULO}>Notas</label>
            <select id="rel-situacao" name="situacao" defaultValue={f.situacao} className={SELECT}>
              <option value="lancadas">Lançadas (as compras)</option>
              <option value="canceladas">Canceladas (só para conferir)</option>
            </select>
          </div>
        </>
      ) : (
        <>
          <input type="hidden" name="agrupar" value={f.agrupar} />
          <input type="hidden" name="situacao" value={f.situacao} />
        </>
      )}
    </BarraDoRelatorio>
  );
}

/** Os filtros que estão valendo, cada um com o seu "tirar este" (os outros ficam), e como se abriu uma linha. */
export function ChipsDoRelatorio({
  caminho,
  f,
  opcoes,
  modo,
  rotuloDoGrupo,
}: {
  caminho: string;
  f: FiltrosDoRelatorio;
  opcoes: Opcoes;
  modo: Modo;
  /** O nome do grupo aberto na tela (o fornecedor, o insumo ou o dia). */
  rotuloDoGrupo?: string;
}) {
  const itens: { chave: string; rotulo: string; sem: Partial<FiltrosDoRelatorio> }[] = [];
  if (f.lojaIds.length) {
    const nomes = f.lojaIds.map((id) => opcoes.lojas.find((l) => l.id === id)?.nome).filter(Boolean);
    itens.push({ chave: 'loja', rotulo: `Lojas: ${nomes.length ? nomes.join(', ') : 'fora do seu acesso'}`, sem: { lojaIds: [] } });
  }
  if (f.fornecedorId) itens.push({ chave: 'fornecedor', rotulo: `Fornecedor: ${opcoes.fornecedores.find((x) => x.id === f.fornecedorId)?.nome ?? 'outro'}`, sem: { fornecedorId: '' } });
  if (modo === 'periodo' && f.insumoId) itens.push({ chave: 'insumo', rotulo: `Insumo: ${opcoes.listaDeInsumos.find((x) => x.id === f.insumoId)?.nome ?? 'outro'}`, sem: { insumoId: '' } });
  if (f.q && !(modo === 'insumo' && f.insumoId)) itens.push({ chave: 'q', rotulo: `Nome: “${f.q}”`, sem: { q: '' } });
  if (f.categoriaId) itens.push({ chave: 'categoria', rotulo: `Categoria: ${opcoes.categorias.find((x) => x.id === f.categoriaId)?.nome ?? 'outra'}`, sem: { categoriaId: '' } });
  if (f.situacao === 'canceladas') itens.push({ chave: 'situacao', rotulo: 'Só notas canceladas', sem: { situacao: 'lancadas' } });
  if (f.grupo) itens.push({ chave: 'grupo', rotulo: `Aberto: ${rotuloDoGrupo ?? ROTULO_DO_AGRUPAMENTO[f.agrupar]}`, sem: { grupo: '' } });
  if (f.unidade) itens.push({ chave: 'unidade', rotulo: `Só a unidade: ${f.unidade === 'sem' ? 'sem unidade gravada' : f.unidade === 'KG' ? 'kg' : f.unidade === 'L' ? 'L' : 'un'}`, sem: { unidade: '' } });
  if (f.so) itens.push({ chave: 'so', rotulo: 'Só as linhas sem base', sem: { so: '' } });
  if (itens.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtros valendo">
      <span className="text-[13px] text-suave">Valendo:</span>
      <ul className="flex min-w-0 flex-wrap gap-2">
        {itens.map((x) => (
          <li key={x.chave} className="min-w-0 max-w-full">
            <Link
              href={hrefDoRelatorio(caminho, f, { ...x.sem, pagina: 1 })}
              className="ff-transicao inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-linha-forte px-3 text-[13px] text-texto hover:border-texto/35 hover:bg-texto/5"
            >
              <span className="min-w-0 truncate">{x.rotulo}</span>
              <span aria-hidden>×</span>
              <span className="sr-only">. Tirar este filtro</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link href={hrefDoRelatorio(caminho, { ...f, lojaIds: [], fornecedorId: '', insumoId: '', q: '', categoriaId: '', situacao: 'lancadas', grupo: '', unidade: '', so: '' })} className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>
        Limpar filtros
      </Link>
    </div>
  );
}
