import { Painel } from '@/components/erp/ui/superficies';
import type { ResultadoConferenciaFinancial } from '@/lib/integracoes/core/conferencia-financial';
import { dinheiroAnalytics, instanteAnalytics } from './formato-analytics';
import { formatarCompetenciaFinancial, MedidaFinancial } from './medidas-conferencia-financial';

type Consulta = Extract<ResultadoConferenciaFinancial, { ok: true }>;

const pendenciasDaSoma = new Map<string, string>([
  ['MOEDA_NAO_COMPROVADA', 'A fonte não confirmou a moeda dos valores.'],
  ['IMPACTO_EVENTO_DESCONHECIDO', 'Há eventos sem indicação de impacto no repasse.'],
  ['VALOR_EVENTO_DESCONHECIDO', 'Falta o valor de um ou mais eventos com impacto no repasse.'],
  ['PRODUTO_INCOMPATIVEL', 'O produto de um ou mais eventos precisa de conferência.'],
]);

export function LeiturasEventosFinancial({ loja, competencia, evidenciasEventos }: Pick<Consulta, 'loja' | 'competencia' | 'evidenciasEventos'>) {
  if (!loja) return null;
  return <Painel id="leituras-api" titulo="Leituras da API Financial Events"
    subtitulo={`${loja.nome} · ${formatarCompetenciaFinancial(competencia)} · Produção`}>
    {evidenciasEventos.length === 0
      ? <p className="text-sm text-suave">Nenhuma leitura da API disponível para esta loja e competência.</p>
      : <>
        <p className="text-sm text-suave">Última leitura com eventos da competência por conexão iFood. A cobertura do mês continua pendente de conferência.</p>
        <ul className="mt-2 divide-y divide-linha">
          {evidenciasEventos.map(leitura => <li key={leitura.id} className="space-y-2 py-3 last:pb-0">
            <h3 className="break-words text-sm font-semibold">{leitura.nomeMarca ?? leitura.nomeConexao}</h3>
            {leitura.nomeMarca && leitura.nomeMarca !== leitura.nomeConexao &&
              <p className="break-words text-[13px] text-suave">Conexão iFood · {leitura.nomeConexao}</p>}
            <p className="text-[13px] text-suave">Leitura em <time dateTime={leitura.observadoEm.toISOString()}>
              {instanteAnalytics(leitura.observadoEm.toISOString())}</time> (São Paulo)</p>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <MedidaFinancial rotulo="Páginas lidas" valor={leitura.paginas.toLocaleString('pt-BR')} />
              <MedidaFinancial rotulo="Eventos observados" valor={leitura.eventos.toLocaleString('pt-BR')} />
              <MedidaFinancial rotulo="Soma com impacto no repasse" valor={leitura.impactoCentavos === null ? 'Indisponível' : dinheiroAnalytics(leitura.impactoCentavos)} />
            </dl>
            {leitura.pendencias.length > 0 && <ul aria-label="Pendências da soma" className="space-y-1 text-[13px] text-suave">
              {leitura.pendencias.map(pendencia => <li key={pendencia}>
                {pendenciasDaSoma.get(pendencia) ?? 'A soma dos eventos precisa de conferência.'}
              </li>)}
            </ul>}
          </li>)}
        </ul>
      </>}
  </Painel>;
}
