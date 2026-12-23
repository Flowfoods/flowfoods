import type { ReactNode } from 'react';
import { CAMPO, ROTULO } from '../../ui/campos';
import { BotaoFiltro } from '../../ui/filtro-popup';
import { RodapeDoFiltro } from '../../ui/filtros';

/** O formulário só contém os critérios da lista, sem página. A busca por texto tem seu próprio GET. */
export function FiltrosDaListaDeCompras({ base, id, busca, resumo, limparHref, children }: {
  base: string;
  id: string;
  busca?: ReactNode;
  resumo: string[];
  limparHref?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {busca}
        <BotaoFiltro id={id}>
          <form action={base} className="min-w-0">
            <div className="grid min-w-0 grid-cols-1 gap-x-3 gap-y-4 p-4 sm:grid-cols-2">
              {children}
            </div>
            <RodapeDoFiltro limparHref={limparHref} />
          </form>
        </BotaoFiltro>
      </div>
      {resumo.length > 0 && (
        <p className="text-[13px] text-suave [overflow-wrap:anywhere]">
          <span className="sr-only">Filtros aplicados. </span>
          {resumo.join(' · ')}
        </p>
      )}
    </div>
  );
}

type Opcao = { id: string; nome: string };

export function SeletorDaLista({ id, nome, rotulo, valor, opcoes, todas }: {
  id: string;
  nome: string;
  rotulo: string;
  valor: string;
  opcoes: Record<string, string> | Opcao[];
  todas?: string;
}) {
  const itens = Array.isArray(opcoes) ? opcoes : Object.entries(opcoes).map(([id, nome]) => ({ id, nome }));
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={ROTULO}>{rotulo}</label>
      <select id={id} name={nome} defaultValue={valor} className={`${CAMPO} min-w-0 pr-8 sm:!min-h-11`}>
        {todas && <option value="">{todas}</option>}
        {todas && valor && !itens.some((item) => item.id === valor) && (
          <option value={valor}>{rotulo} indisponível</option>
        )}
        {itens.map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}
      </select>
    </div>
  );
}

type OpcoesDaCompra = {
  lojas: Opcao[];
  fornecedores: Opcao[];
  filtros: { lojaId: string; fornecedorId: string };
};

export function LojaEFornecedor({ prefixo, filtros, lojas, fornecedores }: OpcoesDaCompra & { prefixo: string }) {
  return (
    <>
      {/* Sem seletor, um link para loja indisponível continua vazio até a pessoa limpar o filtro. */}
      {lojas.length <= 1 && filtros.lojaId && lojas[0]?.id !== filtros.lojaId && (
        <input type="hidden" name="loja" value={filtros.lojaId} />
      )}
      {lojas.length > 1 && (
        <SeletorDaLista id={`${prefixo}-loja`} nome="loja" rotulo="Loja" valor={filtros.lojaId} opcoes={lojas} todas="Todas as lojas" />
      )}
      <SeletorDaLista id={`${prefixo}-fornecedor`} nome="fornecedor" rotulo="Fornecedor" valor={filtros.fornecedorId} opcoes={fornecedores} todas="Todos os fornecedores" />
    </>
  );
}

/** Só mostra nomes vindos das opções autorizadas, inclusive em links antigos. */
export function resumoDaCompra({ filtros, lojas, fornecedores }: OpcoesDaCompra) {
  return [
    filtros.lojaId && (lojas.find((l) => l.id === filtros.lojaId)?.nome ?? 'Loja indisponível'),
    filtros.fornecedorId && (fornecedores.find((f) => f.id === filtros.fornecedorId)?.nome ?? 'Fornecedor indisponível'),
  ].filter(Boolean);
}
