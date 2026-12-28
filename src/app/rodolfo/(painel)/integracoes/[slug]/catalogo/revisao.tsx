'use client';

import { useState } from 'react';
import { Campo, CAMPO, MARCAR } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { Painel, Selo } from '@/components/erp/ui/superficies';
import { filtrarInventario, type PreviaInventario, type ProdutoParaRevisao } from '@/lib/erp/previa-inventario';

const POR_PAGINA = 20;
const motivos: Record<NonNullable<PreviaInventario['itens'][number]['pendencia']>, string> = {
  PRODUTO_DIVERGENTE: 'Os dados do produto divergem no catálogo do iFood.',
  CONTEXTO_AMBIGUO: 'O identificador do canal de entrega é ambíguo.',
  PRODUTO_AUSENTE: 'Não foi possível confirmar o produto principal deste item.',
};

function rotulo(p: ProdutoParaRevisao) {
  return [p.nome, p.codigo, `Ficha de ${p.ficha}`, p.daMarca ? 'Da marca' : 'Todas as marcas'].filter(Boolean).join(' · ');
}

export function RevisaoCatalogo({ previa, produtos }: { previa: PreviaInventario; produtos: ProdutoParaRevisao[] }) {
  const [categoria, setCategoria] = useState('');
  const [busca, setBusca] = useState('');
  const [somentePendencias, setSomentePendencias] = useState(false);
  const [pagina, setPagina] = useState(0);
  const [aberto, setAberto] = useState('');
  const [escolhas, setEscolhas] = useState<Record<string, string>>({});
  const filtrados = filtrarInventario(previa, categoria, busca, somentePendencias);
  const paginas = Math.ceil(filtrados.length / POR_PAGINA);
  const escolhidos = previa.itens.filter(item => item.pendencia === null && escolhas[item.chave]).length;
  const inicio = pagina * POR_PAGINA;
  function irPara(destino: number) {
    setPagina(destino);
    setAberto('');
  }
  return <Painel titulo="Revisão por item" subtitulo="O status reflete o cadastro na hora da leitura. A disponibilidade para compra depende também de horários e regras da loja.">
    <div className="grid gap-3 sm:grid-cols-2">
      <Campo id="categoria-ifood" rotulo="Categoria do iFood">
        <select id="categoria-ifood" className={CAMPO} value={categoria}
          onChange={e => { setCategoria(e.target.value); irPara(0); }}>
          <option value="">Todas as categorias</option>
          {previa.categorias.map((c, i) => <option key={i} value={i}>
            {c.nome} ({c.total}){c.disponivel ? '' : ' · Indisponível'}
          </option>)}
        </select>
      </Campo>
      <Campo id="busca-ifood" rotulo="Buscar no iFood">
        <input type="search" id="busca-ifood" className={CAMPO} placeholder="Item, produto ou código" value={busca}
          onChange={e => { setBusca(e.target.value); irPara(0); }} />
      </Campo>
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-suave">
      <label className="flex min-h-11 cursor-pointer items-center gap-2 font-medium text-texto">
        <input type="checkbox" className={MARCAR} checked={somentePendencias}
          onChange={e => { setSomentePendencias(e.target.checked); irPara(0); }} />
        Somente pendências
      </label>
      <p aria-live="polite">{filtrados.length} de {previa.itens.length} itens · {escolhidos} com escolha local no catálogo</p>
      {(categoria || busca || somentePendencias) && <button type="button" className={classeDeBotao('fantasma')}
        onClick={() => { setCategoria(''); setBusca(''); setSomentePendencias(false); irPara(0); }}>Limpar filtros</button>}
    </div>
    {!produtos.length && <p className="mt-3 text-sm">Nenhum produto elegível com ficha de prato ativa para esta loja.</p>}
    {!filtrados.length && <p className="py-5 text-sm">
      {somentePendencias ? 'Nenhuma pendência encontrada com estes filtros.'
        : busca.trim() ? 'Nenhum item encontrado. Confira a busca ou mude a categoria.' : 'Esta categoria está sem itens.'}
    </p>}
    <ul className="mt-3 divide-y divide-linha border-t border-linha text-sm">
      {filtrados.slice(inicio, inicio + POR_PAGINA).map(item => {
        const grupo = previa.categorias[item.categoria];
        const podeEscolher = item.pendencia === null && produtos.length > 0;
        const escolhido = podeEscolher ? escolhas[item.chave] || '' : '';
        const editar = podeEscolher && aberto === item.chave;
        const campo = `ficha-${item.chave}`;
        const nome = item.nome || 'Item sem nome';
        return <li key={item.chave} className="space-y-3 py-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1 break-words">
              <p className="text-[13px] text-suave">{grupo.nome}{!grupo.disponivel && ' · Categoria indisponível'}</p>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="min-w-0 font-semibold">{nome}</h3>
                <Selo tom={item.disponivel ? 'neutro' : 'alerta'}>{item.disponivel ? 'Ativo no cadastro' : 'Item pausado'}</Selo>
              </div>
              <p className="text-suave">
                {item.produto ? `Produto iFood · ${item.produto} · ` : !item.pendencia && 'Produto sem nome informado · '}
                {item.codigo ? `Código ${item.codigo}` : 'Sem código'}
              </p>
              {item.pendencia && <div className="flex flex-wrap items-center gap-2">
                <Selo tom="alerta">Pendente</Selo>
                <p>{motivos[item.pendencia]}</p>
              </div>}
              {escolhido && <p aria-live="polite">Prévia · {rotulo(produtos[Number(escolhido)])}</p>}
            </div>
            {podeEscolher && <button type="button" className={classeDeBotao()} aria-expanded={editar}
              onClick={() => setAberto(editar ? '' : item.chave)}>
              {editar ? 'Fechar' : escolhido ? 'Rever ficha' : 'Comparar ficha'}
              <span className="sr-only"> de {nome} · {grupo.nome}</span>
            </button>}
          </div>
          {editar && <Campo id={campo} rotulo="Produto e ficha do ERP para a prévia" ajuda="Escolha manual. Para desfazer, volte à primeira opção.">
            <select id={campo} className={CAMPO} value={escolhido}
              onChange={e => setEscolhas({ ...escolhas, [item.chave]: e.target.value })}>
              <option value="">Sem escolha</option>
              {produtos.map((p, i) => <option key={i} value={i}>{rotulo(p)}</option>)}
            </select>
          </Campo>}
        </li>;
      })}
    </ul>
    {paginas > 1 && <nav aria-label="Páginas de itens" className="flex flex-wrap items-center justify-between gap-2 border-t border-linha pt-4">
      <button type="button" className={classeDeBotao()} disabled={!pagina} onClick={() => irPara(pagina - 1)}>Anterior</button>
      <span className="text-sm" aria-live="polite">Página {pagina + 1} de {paginas}</span>
      <button type="button" className={classeDeBotao()} disabled={pagina + 1 >= paginas} onClick={() => irPara(pagina + 1)}>Próxima</button>
    </nav>}
  </Painel>;
}
