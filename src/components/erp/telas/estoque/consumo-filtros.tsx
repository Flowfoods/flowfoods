/**
 * Consumo e conciliação de estoque (L.4) — os filtros: período com atalhos, lojas do acesso, insumo (por nome ou um só), categoria e o
 * que mostrar. A busca e o diálogo fazem GET separados. A planilha e a impressão leem o mesmo recorte da URL.
 */

import Link from 'next/link';
import type { OpcoesDoConsumo } from '@/lib/erp/consumo-estoque';
import { atalhosDePeriodo, lerFiltrosDoConsumo, POR_PAGINA_PADRAO, queryDoConsumo, type FiltrosDoConsumo } from '@/lib/erp/consumo-estoque-campos';
import { formatarData } from '@/lib/erp/compra-campos';
import { CAMPO, ROTULO } from '../../ui/campos';
import { AtalhosDoFiltro } from '../../ui/atalhos-do-filtro';
import { CampoData } from '../../ui/campo-data';
import { classeDeBotao, LINK_DE_TEXTO } from '../../ui/estilos';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { RodapeDoFiltro } from '../../ui/filtros';
import { SELECT, SeletorDeLojas } from '../compras/relatorio-filtros';

export const hrefDoConsumo = (caminho: string, f: FiltrosDoConsumo, mudar: Partial<FiltrosDoConsumo> = {}, opcoes: { semPagina?: boolean } = {}) => {
  const q = queryDoConsumo(f, mudar, opcoes);
  return q ? `${caminho}?${q}` : caminho;
};

/** Fecha o que foi aberto e volta à primeira página: o que se faz ao mudar de recorte. */
export const RECORTE_NOVO_DO_CONSUMO: Partial<FiltrosDoConsumo> = { col: '', bucket: '', pagina: 1 };

export function FormularioDoConsumo({ caminho, f, opcoes, hoje }: { caminho: string; f: FiltrosDoConsumo; opcoes: OpcoesDoConsumo; hoje: string }) {
  const padrao = lerFiltrosDoConsumo({}, hoje);
  const temFiltro = f.lojaIds.length || f.insumoId || f.categoriaId || f.so || f.de !== padrao.de || f.ate !== padrao.ate;
  const limpar = temFiltro ? hrefDoConsumo(caminho, padrao, { q: f.q, porPagina: f.porPagina, volta: f.volta }) : undefined;
  // O insumo exato tem precedência sobre q no relatório. Uma nova busca por nome substitui só essa escolha.
  const levarNaBusca = new URLSearchParams(queryDoConsumo(f, { ...RECORTE_NOVO_DO_CONSUMO, q: '', insumoId: '' }));
  return (
    <div className="flex min-w-0 flex-wrap items-start gap-2">
      <form key={queryDoConsumo(f)} role="search" action={caminho} className="flex min-w-[min(19rem,100%)] max-w-xl flex-1 items-start gap-2">
        {Array.from(levarNaBusca, ([nome, valor]) => <input key={`${nome}:${valor}`} type="hidden" name={nome} value={valor} />)}
        <div className="min-w-0 flex-1">
          <label htmlFor="cons-q" className="sr-only">Nome do insumo</label>
          <input id="cons-q" name="q" type="search" defaultValue={f.q} placeholder="Nome do insumo" maxLength={80} autoComplete="off" aria-describedby="cons-ajuda" className={`${CAMPO} sm:!min-h-11`} />
          <p id="cons-ajuda" className="mt-1 text-[12px] text-suave">
            {f.insumoId ? 'Buscar por nome substitui o insumo selecionado.' : 'A busca também funciona sem acentos.'}
          </p>
        </div>
        <button type="submit" className={classeDeBotao('secundario', 'shrink-0 sm:!min-h-11')}>Buscar</button>
      </form>
      <BotaoFiltro id="consumo-filtros">
        <form action={caminho}>
          {f.porPagina !== POR_PAGINA_PADRAO && <input type="hidden" name="por" value={f.porPagina} />}
          {f.volta && <input type="hidden" name="volta" value={f.volta} />}
          {f.q && <input type="hidden" name="q" value={f.q} />}
          <div className="space-y-4 p-4">
            <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
              <div className="min-w-0">
                <label htmlFor="cons-de" className={ROTULO}>De</label>
                <CampoData id="cons-de" name="de" defaultValue={formatarData(f.de)} aria-label="Data inicial (dd/mm/aaaa)" className="sm:!min-h-11" />
              </div>
              <div className="min-w-0">
                <label htmlFor="cons-ate" className={ROTULO}>Até</label>
                <CampoData id="cons-ate" name="ate" defaultValue={formatarData(f.ate)} aria-label="Data final (dd/mm/aaaa)" className="sm:!min-h-11" />
              </div>
            </div>
            <AtalhosDoFiltro opcoes={atalhosDePeriodo(hoje)} inicial={{ de: f.de, ate: f.ate }} />
            <div className="grid grid-cols-2 gap-3">
              <SeletorDeLojas lojas={opcoes.lojas} marcadas={f.lojaIds} />
              <div className="col-span-2 min-w-0 sm:col-span-1">
                <label htmlFor="cons-insumo" className={ROTULO}>
                  Um insumo só
                </label>
                <select id="cons-insumo" name="insumo" defaultValue={f.insumoId} className={SELECT}>
                  <option value="">Todos os insumos</option>
                  {f.insumoId && !opcoes.listaDeInsumos.some(i => i.id === f.insumoId) && <option value={f.insumoId}>Insumo selecionado</option>}
                  {opcoes.listaDeInsumos.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.nome}
                    </option>
                  ))}
                </select>
                {opcoes.insumosTruncados && <p className="mt-1 text-[12px] text-suave">São muitos insumos; procure pelo nome para encurtar a lista.</p>}
              </div>
              <div className="col-span-2 min-w-0 sm:col-span-1">
                <label htmlFor="cons-categoria" className={ROTULO}>
                  Categoria do insumo
                </label>
                <select id="cons-categoria" name="categoria" defaultValue={f.categoriaId} className={SELECT}>
                  <option value="">Todas as categorias</option>
                  {f.categoriaId && !opcoes.categorias.some(c => c.id === f.categoriaId) && <option value={f.categoriaId}>Categoria selecionada</option>}
                  {opcoes.categorias.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2 min-w-0 sm:col-span-1">
                <label htmlFor="cons-so" className={ROTULO}>
                  Mostrar
                </label>
                <select id="cons-so" name="so" defaultValue={f.so} className={SELECT}>
                  <option value="">Todos com movimento ou saldo</option>
                  <option value="atencao">Só o que pede atenção</option>
                  <option value="semcontagem">Só o que ficou sem contagem no período</option>
                </select>
              </div>
            </div>
          </div>
          <RodapeDoFiltro limparHref={limpar} />
        </form>
      </BotaoFiltro>
    </div>
  );
}

/** Os filtros que estão valendo, cada um com o seu "tirar este". */
export function ChipsDoConsumo({ caminho, f, opcoes, insumoNome }: { caminho: string; f: FiltrosDoConsumo; opcoes: OpcoesDoConsumo; insumoNome?: string }) {
  const itens: { chave: string; rotulo: string; sem: Partial<FiltrosDoConsumo> }[] = [];
  if (f.lojaIds.length) {
    const nomes = f.lojaIds.map((id) => opcoes.lojas.find((l) => l.id === id)?.nome).filter(Boolean);
    itens.push({ chave: 'loja', rotulo: `Lojas: ${nomes.length ? nomes.join(', ') : 'fora do seu acesso'}`, sem: { lojaIds: [] } });
  }
  if (f.insumoId) itens.push({ chave: 'insumo', rotulo: `Insumo: ${insumoNome ?? opcoes.listaDeInsumos.find((x) => x.id === f.insumoId)?.nome ?? 'outro'}`, sem: { insumoId: '', q: '' } });
  if (f.q && !f.insumoId) itens.push({ chave: 'q', rotulo: `Nome: “${f.q}”`, sem: { q: '' } });
  if (f.categoriaId) itens.push({ chave: 'categoria', rotulo: `Categoria: ${opcoes.categorias.find((x) => x.id === f.categoriaId)?.nome ?? 'outra'}`, sem: { categoriaId: '' } });
  if (f.so) itens.push({ chave: 'so', rotulo: f.so === 'atencao' ? 'Só o que pede atenção' : 'Só sem contagem no período', sem: { so: '' } });
  if (itens.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtros valendo">
      <span className="text-[13px] text-suave">Valendo:</span>
      <ul className="flex flex-wrap gap-2">
        {itens.map((x) => (
          <li key={x.chave} className="min-w-0 max-w-full">
            <Link
              href={hrefDoConsumo(caminho, f, { ...x.sem, ...RECORTE_NOVO_DO_CONSUMO })}
              className="ff-transicao inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-linha-forte px-3 text-[13px] text-texto hover:border-texto/35 hover:bg-texto/5"
            >
              <span className="min-w-0 truncate">{x.rotulo}</span>
              <span aria-hidden>×</span>
              <span className="sr-only">. Tirar este filtro</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link
        href={hrefDoConsumo(caminho, f, { lojaIds: [], insumoId: '', q: '', categoriaId: '', so: '', ...RECORTE_NOVO_DO_CONSUMO })}
        className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}
      >
        Limpar filtros
      </Link>
    </div>
  );
}
