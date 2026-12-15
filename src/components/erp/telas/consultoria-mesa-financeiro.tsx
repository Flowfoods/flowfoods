import Link from 'next/link';
import type { ReactNode } from 'react';
import { LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { Selo, type Tom } from '@/components/erp/ui/superficies';
import type { ColetaDaVitrine, ColetaFinancial, DoPedidoAoDinheiro } from '@/lib/integracoes/core/consultoria-financeiro';
import { instanteAnalytics } from './integracoes/formato-analytics';
import { pendenciasDaSoma } from './integracoes/leituras-eventos-financial';
import { formatarCompetenciaFinancial } from './integracoes/medidas-conferencia-financial';

type Apresentacao = { texto: string; tom: Tom; explicacao: string };

/** Estados sem cálculo nesta fatia; a fatia B troca o estado no contrato e o rótulo aqui. */
const REPASSE: Record<DoPedidoAoDinheiro['repasse'], Apresentacao> = {
  'nao-verificado': { texto: 'Não verificado', tom: 'neutro', explicacao: 'Depende da conciliação de eventos e liquidações da mesma competência.' },
};
const CREDITO: Record<DoPedidoAoDinheiro['credito'], Apresentacao> = {
  'sem-extrato': { texto: 'Sem extrato conferido', tom: 'neutro', explicacao: 'Só com extrato bancário autorizado.' },
};

const contagem = (n: number, singular: string, plural: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? singular : plural}`;

/** Coleta nunca fica verde: prova recebimento de eventos, não a cobertura do mês nem o repasse. */
function seloDaColeta(coleta: ColetaFinancial): Omit<Apresentacao, 'explicacao'> {
  if (coleta.estado === 'indisponivel') return { texto: 'Leitura indisponível', tom: 'alerta' };
  if (coleta.estado === 'sem-acesso') return { texto: 'Sem acesso ao Financeiro', tom: 'neutro' };
  if (coleta.estado === 'homologacao') return { texto: 'Não se aplica em homologação', tom: 'neutro' };
  if (coleta.vitrines.every(v => v.estado === 'sem-origem')) return { texto: 'Financeiro não ativo', tom: 'neutro' };
  // Vitrine sem Financeiro autorizado não entra na contagem: a linha dela explica por que não haverá coleta.
  const comOrigem = coleta.vitrines.filter(v => v.estado !== 'sem-origem');
  const observadas = comOrigem.filter(v => v.estado === 'observada');
  if (observadas.length === 0) return { texto: 'Sem leitura da competência', tom: 'neutro' };
  if (observadas.length < comOrigem.length) return { texto: `${observadas.length} de ${comOrigem.length} vitrines com coleta`, tom: 'alerta' };
  if (observadas.some(v => v.antesDoFimDoDia)) return { texto: 'Coleta anterior ao fim do dia', tom: 'alerta' };
  if (observadas.some(v => v.pendencias.length > 0)) return { texto: 'Coleta com pendência no valor', tom: 'alerta' };
  return { texto: 'Coleta observada', tom: 'neutro' };
}

function Etapa({ numero, titulo, selo, children }: { numero: number; titulo: string; selo: Omit<Apresentacao, 'explicacao'>; children: ReactNode }) {
  return <li className="min-w-0 space-y-2 rounded-lg border border-linha p-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <h4 className="min-w-0 text-sm font-semibold text-texto"><span className="text-suave">{numero}.</span> {titulo}</h4>
      <Selo tom={selo.tom}>{selo.texto}</Selo>
    </div>
    <div className="space-y-2 text-sm text-suave">{children}</div>
  </li>;
}

function ColetaDeUmaVitrine({ vitrine, rotulo }: { vitrine: ColetaDaVitrine; rotulo: string }) {
  if (vitrine.estado === 'sem-origem') {
    return <li className="break-words"><span className="font-medium text-texto">{rotulo}</span>: Financeiro não ativo nesta vitrine; sem autorização da origem, não há coleta.</li>;
  }
  if (vitrine.estado === 'sem-leitura') {
    return <li className="break-words"><span className="font-medium text-texto">{rotulo}</span>: Sem leitura da competência.</li>;
  }
  return <li className="break-words">
    <span className="font-medium text-texto">{rotulo}</span>: Coleta observada em{' '}
    <time dateTime={vitrine.observadoEm}>{instanteAnalytics(vitrine.observadoEm)}</time> (São Paulo)
    {' · '}{contagem(vitrine.paginas, 'página', 'páginas')} · {contagem(vitrine.eventos, 'evento', 'eventos')}
    {vitrine.antesDoFimDoDia ? '. Feita antes do fim do dia: não inclui eventos posteriores à coleta.' : '.'}
    {vitrine.pendencias.length > 0 && <ul aria-label={`Pendências do valor somado em ${rotulo}`} className="mt-1 list-disc space-y-0.5 pl-5">
      {vitrine.pendencias.map(p => <li key={p}>{pendenciasDaSoma.get(p) ?? 'A leitura precisa de conferência.'}</li>)}
    </ul>}
  </li>;
}

function hrefDaConferencia(base: string, { loja, competencia, conexao }: NonNullable<DoPedidoAoDinheiro['conferencia']>) {
  return `${base}?${new URLSearchParams([['loja', loja], ['competencia', competencia], ...(conexao ? [['conexao', conexao]] : [])])}`;
}

/**
 * Fatia A.2 da mesa: coleta, repasse e crédito como etapas distintas. Nenhum valor em reais aparece aqui: a coleta
 * prova recebimento de eventos, não repasse; e ausência de leitura nunca vira zero.
 */
export function DoPedidoAoDinheiroDaMesa({ dinheiro, rotulos, baseFinanceiro }: {
  dinheiro: DoPedidoAoDinheiro; rotulos: Map<string, string>; baseFinanceiro: string;
}) {
  const { coleta, conferencia } = dinheiro;
  const repasse = REPASSE[dinheiro.repasse], credito = CREDITO[dinheiro.credito];
  return <section id="mesa-dinheiro" aria-labelledby="mesa-dinheiro-titulo" className="space-y-3">
    <div>
      <h3 id="mesa-dinheiro-titulo" className="text-sm font-semibold text-texto">Do pedido ao dinheiro</h3>
      <p className="text-sm text-suave">
        Vitrines incluídas · competência {formatarCompetenciaFinancial(dinheiro.competencia)}, o mês do dia escolhido. Cada etapa é conferida em separado; uma não confirma a seguinte.
      </p>
    </div>
    <ol className="grid gap-3 lg:grid-cols-3">
      <Etapa numero={1} titulo="Coleta do Financeiro iFood" selo={seloDaColeta(coleta)}>
        <p>Eventos financeiros da competência: a coleta prova que foram recebidos, não o repasse.</p>
        {coleta.estado === 'indisponivel' && <p>Não foi possível consultar o Financeiro agora. Tente novamente mais tarde.</p>}
        {coleta.estado === 'sem-acesso' && <p>Sem acesso à conferência financeira desta loja: faltam as permissões de Integração e Faturamento ou a liberação do módulo Integração.</p>}
        {coleta.estado === 'homologacao' && <p>Eventos financeiros são coletados só em produção.</p>}
        {coleta.estado === 'leitura' && coleta.vitrines.some(v => v.estado === 'observada') && <p>A cobertura do mês continua pendente de conferência. Pendências de valor somado são conferidas na conferência financeira.</p>}
        {coleta.estado === 'leitura' && coleta.vitrines.length > 0 && <ul aria-label="Coleta do Financeiro por vitrine" className="space-y-1">
          {coleta.vitrines.map(v => <ColetaDeUmaVitrine key={v.chave} vitrine={v} rotulo={rotulos.get(v.chave) ?? 'Vitrine'} />)}
        </ul>}
      </Etapa>
      <Etapa numero={2} titulo="Repasse previsto" selo={repasse}><p>{repasse.explicacao}</p></Etapa>
      <Etapa numero={3} titulo="Crédito confirmado" selo={credito}><p>{credito.explicacao}</p></Etapa>
    </ol>
    {conferencia && <Link href={hrefDaConferencia(baseFinanceiro, conferencia)} prefetch={false}
      className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>Abrir conferência financeira</Link>}
  </section>;
}
