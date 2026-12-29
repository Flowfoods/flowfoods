'use client';

import { useRef, useState } from 'react';
import { CAMPO, Campo } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { Metrica, Painel, Selo, Vazio } from '@/components/erp/ui/superficies';
import { normalizarBusca } from '@/lib/erp/busca-local';
import type { ResumoPausas } from '@/lib/integracoes/core/itens-pausados';

const POR_PAGINA = 20;
const contexto = {
  padrao: 'Contexto padrão',
  'nao-confirmado': 'Contexto não confirmado',
  ambiguo: 'Contexto ambíguo',
};
const inicio = { busca: '', categoria: '', tipo: '', pagina: 0 };
const normalizar = (texto: string) => normalizarBusca(texto.trim().replace(/\s+/g, ' '));

export function ItensPausados({ resumo }: { resumo: ResumoPausas }) {
  const { categorias, itens, totalItens } = resumo;
  const [filtros, definir] = useState(inicio);
  const { busca, categoria, tipo } = filtros;
  const resultados = useRef<HTMLParagraphElement>(null);
  const termo = normalizar(busca);
  const pausadas = categorias.map((c, indice) => ({ ...c, indice })).filter(c => c.pausada);
  const porItem = itens.filter(i => i.itemPausado).length;
  // A posição na lista completa distingue ofertas homônimas mesmo depois de filtrar.
  const encontrados = itens.map((item, indice) => ({ item, indice })).filter(({ item }) => {
    if (categoria && String(item.categoria) !== categoria) return false;
    if ((tipo === 'item' || tipo === 'ambos') && !item.itemPausado) return false;
    if ((tipo === 'categoria' || tipo === 'ambos') && !categorias[item.categoria].pausada) return false;
    return !termo || [item.nome, item.codigo].some(valor => valor && normalizar(valor).includes(termo));
  });
  const paginas = Math.ceil(encontrados.length / POR_PAGINA);
  const pagina = Math.min(filtros.pagina, Math.max(0, paginas - 1));
  const de = pagina * POR_PAGINA;
  const visiveis = encontrados.slice(de, de + POR_PAGINA);

  function mudarPagina(destino: number) {
    definir({ ...filtros, pagina: destino });
    resultados.current?.focus();
  }

  return <>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <Metrica rotulo="Itens pausados" valor={porItem} detalhe={`De ${totalItens} ${totalItens === 1 ? 'item' : 'itens'}`} />
      <Metrica rotulo="Categorias pausadas" valor={pausadas.length} detalhe={`De ${categorias.length} ${categorias.length === 1 ? 'categoria' : 'categorias'}`} />
      <div className="col-span-2 sm:col-span-1">
        <Metrica rotulo="Ofertas afetadas" valor={itens.length} detalhe="Sem repetir ofertas" />
      </div>
    </div>
    <Painel titulo="Pausas na leitura do cardápio"
      subtitulo="Uma oferta pode ter pausa no item, na categoria ou em ambos.">
      <p className="text-sm leading-relaxed text-suave">
        A leitura não confirma pausa manual, estoque zerado ou restrição de horário.
        Grupos de adicionais, opções e contextos fora do padrão não aparecem nesta consulta.
      </p>
      {pausadas.length > 0 && <details className="mt-2 text-sm">
        <summary className="min-h-11 cursor-pointer py-3 font-medium">Ver categorias pausadas ({pausadas.length})</summary>
        <ul className="mb-3 space-y-1 break-words text-suave">
          {pausadas.map(c => <li key={c.indice}>{c.indice + 1}. {c.nome} · {c.total} {c.total === 1 ? 'item' : 'itens'}</li>)}
        </ul>
      </details>}
      {itens.length === 0 ? <Vazio titulo="Nenhuma oferta afetada nesta leitura." /> : <>
        <fieldset className="mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <legend className="sr-only">Filtrar ofertas afetadas</legend>
          <Campo id="pausas-busca" rotulo="Buscar por nome ou código">
            <input id="pausas-busca" className={CAMPO} type="search" value={busca}
              onChange={e => definir({ ...filtros, busca: e.target.value, pagina: 0 })} />
          </Campo>
          <Campo id="pausas-categoria" rotulo="Categoria do iFood">
            <select id="pausas-categoria" className={CAMPO} value={categoria}
              onChange={e => definir({ ...filtros, categoria: e.target.value, pagina: 0 })}>
              <option value="">Todas as categorias</option>
              {categorias.map((c, i) => <option key={i} value={i}>{i + 1}. {c.nome}</option>)}
            </select>
          </Campo>
          <Campo id="pausas-tipo" rotulo="Tipo de pausa">
            <select id="pausas-tipo" className={CAMPO} value={tipo}
              onChange={e => definir({ ...filtros, tipo: e.target.value, pagina: 0 })}>
              <option value="">Todas as pausas</option>
              <option value="item">Item pausado</option>
              <option value="categoria">Categoria pausada</option>
              <option value="ambos">Item e categoria pausados</option>
            </select>
          </Campo>
        </fieldset>
        <div className="mt-3 flex min-h-11 flex-wrap items-center justify-between gap-2">
          <p className="scroll-mt-24 text-sm tabular-nums text-suave" aria-live="polite" aria-atomic="true"
            ref={resultados} tabIndex={-1}>
            {visiveis.length ? `${de + 1}–${de + visiveis.length} de ` : ''}{encontrados.length} {encontrados.length === 1 ? 'oferta' : 'ofertas'}
          </p>
          {(busca || categoria || tipo) && <button type="button" className={classeDeBotao('fantasma')}
            onClick={() => definir(inicio)}>Limpar filtros</button>}
        </div>
        {encontrados.length === 0 ? <Vazio titulo="Nenhuma oferta corresponde aos filtros." /> :
          <ul className="divide-y divide-linha border-t border-linha text-sm">
            {visiveis.map(({ item, indice }) => {
              const grupo = categorias[item.categoria];
              return <li key={indice} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1 break-words">
                  <p className="text-[13px] text-suave">Oferta {indice + 1} · {item.categoria + 1}. {grupo.nome}</p>
                  <h3 className="font-semibold">{item.nome || 'Item sem nome'}</h3>
                  <p className="text-suave">{item.codigo ? `Código ${item.codigo}` : 'Sem código'} · {contexto[item.contexto]}</p>
                </div>
                <div className="flex flex-wrap gap-2 sm:justify-end">
                  {item.itemPausado && <Selo tom="alerta">Item pausado</Selo>}
                  {grupo.pausada && <Selo tom="alerta">Categoria pausada</Selo>}
                  {item.pendente && <Selo>Identificação pendente</Selo>}
                </div>
              </li>;
            })}
          </ul>}
        {paginas > 1 && <nav aria-label="Páginas das ofertas" className="flex flex-wrap items-center justify-between gap-2 border-t border-linha pt-3 text-sm">
          <button type="button" className={classeDeBotao()} disabled={pagina === 0}
            onClick={() => mudarPagina(pagina - 1)}>Anterior</button>
          <span>Página {pagina + 1} de {paginas}</span>
          <button type="button" className={classeDeBotao()} disabled={pagina + 1 === paginas}
            onClick={() => mudarPagina(pagina + 1)}>Próxima</button>
        </nav>}
      </>}
    </Painel>
  </>;
}
