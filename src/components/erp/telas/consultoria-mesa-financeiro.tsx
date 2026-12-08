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

function seloDaColeta(coleta: ColetaFinancial): Omit<Apresentacao, 'explicacao'> {
  if (coleta.estado === 'sem-acesso') return { texto: 'Sem acesso ao Financeiro', tom: 'neutro' };
  if (coleta.estado === 'homologacao') return { texto: 'Não se aplica em homologação', tom: 'neutro' };
  const recebidas = coleta.vitrines.filter(v => v.estado === 'recebida');
  if (recebidas.length === 0) return { texto: 'Sem leitura da competência', tom: 'neutro' };
  if (recebidas.length < coleta.vitrines.length) return { texto: `${recebidas.length} de ${coleta.vitrines.length} vitrines com coleta`, tom: 'alerta' };
  return recebidas.some(v => v.pendencias.length > 0) ? { texto: 'Recebida com pendências', tom: 'alerta' } : { texto: 'Recebida', tom: 'ok' };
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
  if (vitrine.estado === 'sem-leitura') {
    return <li className="break-words"><span className="font-medium text-texto">{rotulo}</span>: Sem leitura da competência.</li>;
  }
  return <li className="break-words">
    <span className="font-medium text-texto">{rotulo}</span>: Recebida em{' '}
    <time dateTime={vitrine.observadoEm}>{instanteAnalytics(vitrine.observadoEm)}</time> (São Paulo)
    {' · '}{contagem(vitrine.paginas, 'página', 'páginas')} · {contagem(vitrine.eventos, 'evento', 'eventos')}
    {vitrine.pendencias.length > 0 && <ul aria-label={`Pendências da coleta de ${rotulo}`} className="mt-1 list-disc space-y-0.5 pl-5">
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
        Vitrines incluídas · competência {formatarCompetenciaFinancial(dinheiro.competencia)}. Cada etapa é conferida em separado; uma não confirma a seguinte.
      </p>
    </div>
    <ol className="grid gap-3 lg:grid-cols-3">
      <Etapa numero={1} titulo="Coleta Financial" selo={seloDaColeta(coleta)}>
        <p>Financial Events da competência: prova que os eventos foram recebidos, não o repasse.</p>
        {coleta.estado === 'sem-acesso' && <p>Seu acesso não inclui a conferência financeira desta loja.</p>}
        {coleta.estado === 'homologacao' && <p>Financial Events são coletados só em produção.</p>}
        {coleta.estado === 'leitura' && coleta.vitrines.length > 0 && <ul aria-label="Coleta Financial por vitrine" className="space-y-1">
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
