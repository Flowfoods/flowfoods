/**
 * Histórico do parceiro (antes → depois, quem, quando), a MESMA tela para o
 * nível 1 e para a pessoa com "ver o histórico". Só se acrescenta; correção é
 * linha nova.
 */

import { HistoricoRecolhivel } from './historico-recolhivel';
import type { LinhaDeHistorico } from '@/lib/erp/historico';
import { CAMPO, ROTULO } from '../../ui/campos';
import { RodapeDoFiltro } from '../../ui/filtros';
import { FiltroDaRede } from './filtro-da-rede';
import { Vazio } from '../../ui/superficies';
import { ListaHistorico } from './lista-historico';

export const FILTROS: { valor: string; rotulo: string; entidades?: string[] }[] = [
  { valor: '', rotulo: 'Tudo' },
  { valor: 'ParceiroFlow', rotulo: 'Parceiro' },
  { valor: 'Loja', rotulo: 'Lojas' },
  { valor: 'Marca', rotulo: 'Marcas' },
  // Insumos e as outras embalagens de compra deles.
  { valor: 'Insumo', rotulo: 'Insumos', entidades: ['Insumo', 'InsumoVariante'] },
  // 1.9: a taxa do iFood (canal de venda) mora com as fichas: é o custo do prato por canal.
  { valor: 'FichaTecnica', rotulo: 'Fichas técnicas', entidades: ['FichaTecnica', 'CanalConfig', 'SecaoFicha', 'SubsecaoFicha'] },
  // 1.5: notas de compra e fornecedores.
  { valor: 'NotaEntrada', rotulo: 'Compras', entidades: ['NotaEntrada', 'Fornecedor', 'DocumentoFiscal', 'VinculoItemFornecedor'] },
  // 3.1: os lotes de produção (o custo deles só para quem tem "ver insumos e custos"). 3.2: e a lista do dia.
  { valor: 'OrdemProducao', rotulo: 'Produção', entidades: ['OrdemProducao', 'ListaProducao'] },
  // 3.4: etiquetas emitidas, lotes do fornecedor e embalagens abertas (nenhum valor em R$).
  { valor: 'Etiqueta', rotulo: 'Etiquetas', entidades: ['Etiqueta', 'LoteDeInsumo', 'AberturaDeLote'] },
  // 2.1: faturamento por canal e dia (só para quem tem "ver faturamento").
  { valor: 'FaturamentoLancamento', rotulo: 'Faturamento' },
  // 2.2a: despesas, linhas do plano e a regra do período (só para quem tem "ver DRE").
  { valor: 'Despesa', rotulo: 'DRE e despesas', entidades: ['Despesa', 'DreLinha', 'RegraDoPeriodo', 'DreMeta', 'MetaCmvConjunto', 'CategoriaNaLoja', 'PeriodoApuracao', 'DreFotografia'] },
  { valor: 'AcessoParceiro', rotulo: 'Acessos' },
  { valor: 'PerfilAcesso', rotulo: 'Perfis' },
];
export const LIMITE_DO_HISTORICO = 100;

/** Entidade do filtro, só se for uma das conhecidas. */
export function entidadeDoFiltro(valor: string | undefined): string | undefined {
  return FILTROS.some((f) => f.valor && f.valor === valor) ? valor : undefined;
}

/** O que o filtro lê do histórico (Insumos inclui as embalagens). */
export function entidadesDoFiltro(valor: string | undefined): string[] | undefined {
  const f = FILTROS.find((x) => x.valor && x.valor === valor);
  return f ? (f.entidades ?? [f.valor]) : undefined;
}

export function TelaHistorico({
  linhas,
  entidade,
  hrefBase,
  verFaturamento = false,
  verDre = false,
}: {
  linhas: LinhaDeHistorico[];
  entidade: string | undefined;
  hrefBase: string;
  /** O filtro "Faturamento" só aparece para quem tem "ver faturamento" (as linhas já vêm filtradas do servidor). */
  verFaturamento?: boolean;
  /** O filtro "DRE e despesas" só aparece para quem tem "ver DRE" (as linhas já vêm filtradas do servidor). */
  verDre?: boolean;
}) {
  const LIMITE = LIMITE_DO_HISTORICO;
  // As páginas só passam a entidade que a pessoa pode ver; as opções seguem a mesma régua.
  const opcoes = FILTROS.filter((f) => (verFaturamento || f.valor !== 'FaturamentoLancamento') && (verDre || f.valor !== 'Despesa'));
  const atual = opcoes.find((f) => f.valor === (entidade ?? '')) ?? opcoes[0];
  return (
    <div className="space-y-4">
      {/* FILTRO-POPUP (decisão 551): o tipo de registro fica atrás do botão Filtro; fora dele, só o que está valendo. No
          Barney a tela abre na janela de módulo: `FiltroDaRede` mantém o pop-up e o Aplicar dentro dela. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <FiltroDaRede id="historico-filtro" acao={hrefBase}>
          <div className="p-4">
            <label htmlFor="historico-entidade" className={ROTULO}>
              Alterações de
            </label>
            <select id="historico-entidade" name="entidade" defaultValue={atual.valor} className={`${CAMPO} pr-8 sm:!min-h-11`}>
              {opcoes.map((f) => (
                <option key={f.valor} value={f.valor}>
                  {f.rotulo}
                </option>
              ))}
            </select>
          </div>
          <RodapeDoFiltro limparHref={atual.valor ? hrefBase : undefined} />
        </FiltroDaRede>
        <p className="min-w-0 text-[13px] text-suave">Alterações de: {atual.rotulo}</p>
      </div>
      <HistoricoRecolhivel chave={hrefBase} quantidade={linhas.length}
        titulo={linhas.length === LIMITE ? `Últimas ${LIMITE} alterações` : `${linhas.length} alterações`}
        semRespiro
      >
        {linhas.length === 0 ? (
          <Vazio titulo="Nada registrado ainda.">
            Criar, renomear, ativar e cadastrar aparecem aqui, com antes e depois.
          </Vazio>
        ) : (
          <>
            <div className="hidden grid-cols-[112px_150px_minmax(0,1fr)_140px] gap-x-4 border-b border-linha bg-forte px-5 py-2.5 text-[12px] font-semibold text-suave sm:grid">
              <span>Quando</span>
              <span>O quê</span>
              <span>Antes → depois</span>
              <span className="text-right">Quem</span>
            </div>
            <ListaHistorico linhas={linhas} />
          </>
        )}
      </HistoricoRecolhivel>
    </div>
  );
}
