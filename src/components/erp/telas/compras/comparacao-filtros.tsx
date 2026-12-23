/**
 * Comparação de fornecedores e de períodos (L.3) — os filtros. Formulário GET (o estado todo mora na URL;
 * a planilha e a impressão leem a MESMA URL). Rótulo sempre à vista. Os mesmos critérios (lojas, data usada, fornecedor, insumo,
 * categoria) valem para os dois períodos: o formulário só tem UM de cada, e os dois lados nascem deles.
 */

import Link from 'next/link';
import type { Opcoes } from '@/lib/erp/compras-relatorio';
import { atalhosDeComparacao, lerFiltrosDeFornecedores, lerFiltrosDePeriodos, LISTA_DE_MEDIDAS, MEDIDAS, queryDosPeriodos, type FiltrosDePeriodos, type MudancaDosPeriodos } from '@/lib/erp/compras-comparacao-campos';
import { queryDoRelatorio, type FiltrosDoRelatorio } from '@/lib/erp/compras-relatorio-campos';
import { formatarData } from '@/lib/erp/compra-campos';
import { ROTULO } from '../../ui/campos';
import { AtalhosDoFiltro } from '../../ui/atalhos-do-filtro';
import { CampoData } from '../../ui/campo-data';
import { LINK_DE_TEXTO } from '../../ui/estilos';
import { AtalhosDePeriodo, BarraDoRelatorio, DatasDoRelatorio, InsumoDoRelatorio, RecorteDoRelatorio, SELECT } from './relatorio-filtros';

export const hrefDosPeriodos = (caminho: string, f: FiltrosDePeriodos, mudar: MudancaDosPeriodos = {}, opcoes: { semPagina?: boolean } = {}) => {
  const q = queryDosPeriodos(f, mudar, opcoes);
  return q ? `${caminho}?${q}` : caminho;
};

// ------------------------------------------------------------- períodos

export function FormularioDosPeriodos({ caminho, f, opcoes, hoje }: { caminho: string; f: FiltrosDePeriodos; opcoes: Opcoes; hoje: string }) {
  const r = f.rel;
  const pares = <AtalhosDoFiltro opcoes={atalhosDeComparacao(hoje)} inicial={{ de: r.de, ate: r.ate, deB: f.deB, ateB: f.ateB }} />;
  return (
    <>
      <BarraDoRelatorio id="cmp" caminho={caminho} query={queryDosPeriodos(f)} padrao={queryDosPeriodos(lerFiltrosDePeriodos({}, hoje))}
        procura={false} atalhos={pares}>
        <fieldset className="col-span-2 grid min-w-0 gap-2 min-[380px]:grid-cols-2 [&>*]:min-w-0">
          <legend className={ROTULO}>Período A (a base da comparação)</legend>
          <div>
            <label htmlFor="cmp-de" className={ROTULO}>
              De
            </label>
            <CampoData id="cmp-de" name="de" defaultValue={formatarData(r.de)} aria-label="Período A, data inicial (dd/mm/aaaa)" className="sm:!min-h-11" />
          </div>
          <div>
            <label htmlFor="cmp-ate" className={ROTULO}>
              Até
            </label>
            <CampoData id="cmp-ate" name="ate" defaultValue={formatarData(r.ate)} aria-label="Período A, data final (dd/mm/aaaa)" className="sm:!min-h-11" />
          </div>
        </fieldset>
        <fieldset className="col-span-2 grid min-w-0 gap-2 min-[380px]:grid-cols-2 [&>*]:min-w-0">
          <legend className={ROTULO}>Período B (o que você compara com A)</legend>
          <div>
            <label htmlFor="cmp-de2" className={ROTULO}>
              De
            </label>
            <CampoData id="cmp-de2" name="de2" defaultValue={formatarData(f.deB)} aria-label="Período B, data inicial (dd/mm/aaaa)" className="sm:!min-h-11" />
          </div>
          <div>
            <label htmlFor="cmp-ate2" className={ROTULO}>
              Até
            </label>
            <CampoData id="cmp-ate2" name="ate2" defaultValue={formatarData(f.ateB)} aria-label="Período B, data final (dd/mm/aaaa)" className="sm:!min-h-11" />
          </div>
        </fieldset>
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="cmp-medida" className={ROTULO}>
            Medir o gasto por
          </label>
          <select id="cmp-medida" name="medida" defaultValue={f.medida} className={SELECT}>
            {LISTA_DE_MEDIDAS.map((m) => (
              <option key={m} value={m}>
                {MEDIDAS[m].rotulo}
              </option>
            ))}
          </select>
        </div>
        <RecorteDoRelatorio id="cmp" f={r} opcoes={opcoes} fornecedor categoria />
        <InsumoDoRelatorio id="cmp-insumo" f={r} opcoes={opcoes} obrigatorio={false} />
      </BarraDoRelatorio>
      <p className="text-[12px] text-suave">{MEDIDAS[f.medida].explica} As lojas, o fornecedor, o insumo, a categoria e a data usada valem para os dois períodos.</p>
    </>
  );
}

/** Os filtros que estão valendo na comparação de períodos, cada um com o seu "tirar este". */
export function ChipsDosPeriodos({ caminho, f, opcoes, insumoNome }: { caminho: string; f: FiltrosDePeriodos; opcoes: Opcoes; insumoNome?: string }) {
  const r = f.rel;
  const itens: { chave: string; rotulo: string; sem: MudancaDosPeriodos }[] = [];
  if (r.lojaIds.length) {
    const nomes = r.lojaIds.map((id) => opcoes.lojas.find((l) => l.id === id)?.nome).filter(Boolean);
    itens.push({ chave: 'loja', rotulo: `Lojas: ${nomes.length ? nomes.join(', ') : 'fora do seu acesso'}`, sem: { rel: { lojaIds: [] } } });
  }
  if (r.fornecedorId) itens.push({ chave: 'fornecedor', rotulo: `Fornecedor: ${opcoes.fornecedores.find((x) => x.id === r.fornecedorId)?.nome ?? 'outro'}`, sem: { rel: { fornecedorId: '' } } });
  if (r.insumoId) itens.push({ chave: 'insumo', rotulo: `Insumo: ${insumoNome ?? opcoes.listaDeInsumos.find((x) => x.id === r.insumoId)?.nome ?? 'outro'}`, sem: { rel: { insumoId: '' } } });
  if (r.q && !r.insumoId) itens.push({ chave: 'q', rotulo: `Nome: “${r.q}”`, sem: { rel: { q: '' } } });
  if (r.categoriaId) itens.push({ chave: 'categoria', rotulo: `Categoria: ${opcoes.categorias.find((x) => x.id === r.categoriaId)?.nome ?? 'outra'}`, sem: { rel: { categoriaId: '' } } });
  if (itens.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtros valendo">
      <span className="text-[13px] text-suave">Valendo nos dois períodos:</span>
      <ul className="flex min-w-0 flex-wrap gap-2">
        {itens.map((x) => (
          <li key={x.chave} className="min-w-0 max-w-full">
            <Link
              href={hrefDosPeriodos(caminho, f, { ...x.sem, pagina: 1 })}
              className="ff-transicao inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-linha-forte px-3 text-[13px] text-texto hover:border-texto/35 hover:bg-texto/5"
            >
              <span className="min-w-0 truncate">{x.rotulo}</span>
              <span aria-hidden>×</span>
              <span className="sr-only">. Tirar este filtro</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link href={hrefDosPeriodos(caminho, f, { rel: { lojaIds: [], fornecedorId: '', insumoId: '', q: '', categoriaId: '' }, pagina: 1 })} className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>
        Limpar filtros
      </Link>
    </div>
  );
}

// ------------------------------------------------------------ fornecedores

const hrefDosFornecedores = (caminho: string, f: FiltrosDoRelatorio, mudar: Partial<FiltrosDoRelatorio> = {}) => {
  const q = queryDoRelatorio(f, mudar, { semPagina: true });
  return q ? `${caminho}?${q}` : caminho;
};

export function FormularioDosFornecedores({ caminho, f, opcoes, hoje }: { caminho: string; f: FiltrosDoRelatorio; opcoes: Opcoes; hoje: string }) {
  return (
    <BarraDoRelatorio id="cmpf" caminho={caminho} query={queryDoRelatorio(f)} padrao={queryDoRelatorio(lerFiltrosDeFornecedores({}, hoje))}
      procura atalhos={<AtalhosDePeriodo f={f} hoje={hoje} />}>
      <InsumoDoRelatorio id="cmpf-insumo" f={f} opcoes={opcoes} obrigatorio />
      <DatasDoRelatorio id="cmpf" f={f} />
      <RecorteDoRelatorio id="cmpf" f={f} opcoes={opcoes} fornecedor={false} categoria={false} />
    </BarraDoRelatorio>
  );
}

/** Os filtros valendo na comparação de fornecedores (insumo e lojas), cada um com o seu "tirar este". */
export function ChipsDosFornecedores({ caminho, f, opcoes, insumoNome }: { caminho: string; f: FiltrosDoRelatorio; opcoes: Opcoes; insumoNome?: string }) {
  const itens: { chave: string; rotulo: string; sem: Partial<FiltrosDoRelatorio> }[] = [];
  if (f.lojaIds.length) {
    const nomes = f.lojaIds.map((id) => opcoes.lojas.find((l) => l.id === id)?.nome).filter(Boolean);
    itens.push({ chave: 'loja', rotulo: `Lojas: ${nomes.length ? nomes.join(', ') : 'fora do seu acesso'}`, sem: { lojaIds: [] } });
  }
  if (f.fornecedorId) itens.push({ chave: 'fornecedor', rotulo: `Fornecedor: ${opcoes.fornecedores.find(x => x.id === f.fornecedorId)?.nome ?? 'outro'}`, sem: { fornecedorId: '' } });
  if (f.categoriaId) itens.push({ chave: 'categoria', rotulo: `Categoria: ${opcoes.categorias.find(c => c.id === f.categoriaId)?.nome ?? 'outra'}`, sem: { categoriaId: '' } });
  if (f.insumoId) itens.push({ chave: 'insumo', rotulo: `Insumo: ${insumoNome ?? opcoes.listaDeInsumos.find((x) => x.id === f.insumoId)?.nome ?? 'outro'}`, sem: { insumoId: '', q: '' } });
  if (itens.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtros valendo">
      <span className="text-[13px] text-suave">Valendo:</span>
      <ul className="flex min-w-0 flex-wrap gap-2">
        {itens.map((x) => (
          <li key={x.chave} className="min-w-0 max-w-full">
            <Link
              href={hrefDosFornecedores(caminho, f, x.sem)}
              className="ff-transicao inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-linha-forte px-3 text-[13px] text-texto hover:border-texto/35 hover:bg-texto/5"
            >
              <span className="min-w-0 truncate">{x.rotulo}</span>
              <span aria-hidden>×</span>
              <span className="sr-only">. Tirar este filtro</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
