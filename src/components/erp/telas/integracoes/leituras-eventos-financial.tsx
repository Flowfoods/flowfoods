import Link from 'next/link';
import { classeDeBotao, LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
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

export function LeiturasEventosFinancial({ loja, competencia, evidenciasEventos, filtroEventos, retorno }:
  Pick<Consulta, 'loja' | 'competencia' | 'evidenciasEventos' | 'filtroEventos'> & { retorno: string }) {
  if (!loja) return null;
  const conexaoId = filtroEventos?.conexaoId;
  const origem = filtroEventos?.origens.find(o => o.conexaoId === conexaoId);
  const nome = origem?.nomeMarca ?? origem?.nomeConexao;
  const href = (id: string, antes?: string) => {
    const params = new URLSearchParams({ fonteLeitura: id });
    if (antes) params.set('antesLeitura', antes);
    return `${retorno}&${params}#leituras-api`;
  };
  let vazio = 'Nenhuma leitura da API disponível para esta loja e competência.';
  if (conexaoId) {
    if (!origem) vazio = 'As leituras desta conexão estão indisponíveis. Confira a autorização da origem.';
    else if (filtroEventos?.antes) vazio = 'Nenhuma leitura anterior disponível neste recorte.';
    else vazio = `Nenhuma leitura da API disponível para ${nome} nesta competência.`;
  }
  return <Painel id="leituras-api" titulo="Leituras da API Financial Events"
    subtitulo={`${loja.nome} · ${formatarCompetenciaFinancial(competencia)} · Produção`}>
    {!!filtroEventos?.origens.length && <nav aria-label="Marca ou conexão das leituras da API" className="mb-3 flex flex-wrap gap-2">
      <Link prefetch={false} href={href('*')} aria-current={!conexaoId ? 'page' : undefined}
        className={classeDeBotao(!conexaoId ? 'primario' : 'secundario')}>Todas as origens</Link>
      {filtroEventos.origens.map(o => <Link key={o.conexaoId} prefetch={false} href={href(o.conexaoId)}
        aria-current={conexaoId === o.conexaoId ? 'page' : undefined}
        className={classeDeBotao(conexaoId === o.conexaoId ? 'primario' : 'secundario')}>
        {o.nomeMarca && o.nomeMarca !== o.nomeConexao ? `${o.nomeMarca} · ${o.nomeConexao}` : o.nomeConexao}
      </Link>)}
    </nav>}
    {evidenciasEventos.length === 0
      ? <p className="text-sm text-suave">{vazio}</p>
      : <>
        <p className="text-sm text-suave">{conexaoId
          ? `Histórico de ${nome}. Cada leitura mostra o resultado observado naquele instante.`
          : 'Última leitura com eventos da competência por conexão iFood.'} A cobertura do mês continua pendente de conferência.</p>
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
    {conexaoId && (filtroEventos?.antes || filtroEventos?.proxima) && <nav aria-label="Histórico das leituras da API" className="mt-3 flex flex-wrap gap-4 text-sm">
      {filtroEventos.antes && <Link prefetch={false} className={LINK_DE_TEXTO} href={href(conexaoId)}>Voltar às leituras mais recentes</Link>}
      {filtroEventos.proxima && <Link prefetch={false} className={LINK_DE_TEXTO} href={href(conexaoId, filtroEventos.proxima)}>Ver leituras anteriores</Link>}
    </nav>}
  </Painel>;
}
