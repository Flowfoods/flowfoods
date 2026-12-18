import Link from 'next/link';
import { classeDeBotao, LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { Painel } from '@/components/erp/ui/superficies';
import { rotularOrigensDaConsultoria } from '@/lib/erp/consultoria-rotulos';
import type { ResultadoConferenciaFinancial } from '@/lib/integracoes/core/conferencia-financial';
import { ehDiagnosticoDoColetor, orientacaoDoColetor } from '@/lib/integracoes/core/diagnostico-coletor';
import type { TentativaFinancial } from '@/lib/integracoes/core/tentativas-financial';
import { dinheiroAnalytics, instanteAnalytics } from './formato-analytics';
import { formatarCompetenciaFinancial, MedidaFinancial } from './medidas-conferencia-financial';

type Consulta = Extract<ResultadoConferenciaFinancial, { ok: true }>;

export const pendenciasDaSoma = new Map<string, string>([
  ['MOEDA_NAO_COMPROVADA', 'A fonte não confirmou a moeda dos valores.'],
  ['IMPACTO_EVENTO_DESCONHECIDO', 'Há eventos sem indicação de impacto no repasse.'],
  ['VALOR_EVENTO_DESCONHECIDO', 'Falta o valor de um ou mais eventos com impacto no repasse.'],
  ['PRODUTO_INCOMPATIVEL', 'O produto de um ou mais eventos precisa de conferência.'],
]);

/** O motivo de cada tentativa sem leitura confirmada, em código (`leitura-financial-producao.ts`), para quem opera a loja. */
export const motivosDaTentativa = new Map<string, string>([
  ['parametros-invalidos', 'Os dados da conexão enviados à coleta eram inválidos.'],
  ['fora-do-worker', 'A coleta só roda no serviço de integração.'],
  ['integracao-desligada', 'A integração iFood estava desligada.'],
  ['origem-nao-autorizada', 'A conexão não tinha autorização Financial válida (app, vínculo ou loja).'],
  ['configuracao-indisponivel', 'A integração iFood não estava ligada no serviço.'],
  ['origem-ou-configuracao-indisponivel', 'Não foi possível conferir o vínculo ou a configuração da coleta.'],
  ['consulta-origem-indisponivel', 'O ERP não conseguiu consultar o vínculo da loja.'],
  ['preparo-indisponivel', 'O serviço não conseguiu preparar a consulta ao iFood.'],
  ['configuracao-do-coletor', 'A FlowFoods precisa conferir a configuração da coleta.'],
  ['consulta-merchant', 'O iFood não confirmou a loja vinculada.'],
  ['merchant-nao-confirmado', 'A loja devolvida pelo iFood não corresponde ao vínculo.'],
  ['origem-alterada', 'O vínculo ou a autorização mudou durante a leitura.'],
  ['credencial-alterada', 'A credencial mudou durante a leitura.'],
  ['recebedor-fora-da-loja', 'Há eventos com recebedor fora desta loja; a leitura não foi registrada.'],
  ['registro-erp-recusado', 'O ERP recusou o registro da leitura porque a origem mudou.'],
  ['registro-erp-nao-confirmado', 'Não foi possível confirmar o registro da leitura no ERP.'],
  ['escopo-ou-moeda-divergente', 'O iFood devolveu loja, período ou moeda diferentes do pedido.'],
  ['limite-paginas-eventos', 'O iFood indicou mais eventos após 1.000 páginas. A leitura ficou incompleta.'],
  ['paginacao-inconclusiva', 'A lista de eventos do iFood não terminou de forma conferível.'],
  ['id-evento-invalido', 'Um evento veio com o identificador fora do formato UUID. A leitura foi descartada.'],
  ['id-evento-repetido', 'O mesmo identificador apareceu em mais de um evento. A leitura foi descartada.'],
  ['consulta-eventos-inconclusiva', 'A consulta de eventos ao iFood falhou.'],
  ['leitura-inconclusiva', 'A leitura terminou sem resultado conferível.'],
  ['recibo-sem-contagem', 'A leitura terminou sem a contagem de eventos.'],
  ['falha-interna', 'A coleta parou por um erro interno do serviço.'],
]);

/** Pendências de uma leitura inconclusiva: as da soma e as da própria leitura. */
const pendenciasDaTentativa = new Map<string, string>([
  ['SEM_EVENTOS', 'O iFood não devolveu eventos financeiros para esta competência.'],
  ['COMPETENCIA_EVENTO_INCOMPATIVEL', 'Há eventos de outra competência na resposta.'],
  ['EVENTOS_AUSENTES', 'A resposta do iFood veio sem a lista de eventos.'],
  ['LOJA_DIVERGENTE', 'A resposta do iFood é de outra loja.'],
  ['JANELA_EVENTOS_DIVERGENTE', 'O período devolvido pelo iFood difere do pedido.'],
  ...pendenciasDaSoma,
]);

function textosDaTentativa(t: TentativaFinancial): string[] {
  if (t.estado === 'COLETADA') {
    const n = t.eventos ?? 0;
    return [`Leitura confirmada com ${n.toLocaleString('pt-BR')} ${n === 1 ? 'evento' : 'eventos'}.`];
  }
  const textos: string[] = [];
  if (t.motivo) textos.push(ehDiagnosticoDoColetor(t.motivo)
    ? orientacaoDoColetor(t.motivo) : motivosDaTentativa.get(t.motivo) ?? 'A leitura não foi concluída.');
  for (const p of t.pendencias) textos.push(pendenciasDaTentativa.get(p) ?? 'A leitura precisa de conferência.');
  if (t.http !== null) textos.push(`Código de resposta do iFood: ${t.http}.`);
  return textos;
}

function TentativasDaColeta({ tentativas, conexaoId, rotulosDasLeituras }: {
  tentativas: TentativaFinancial[]; conexaoId?: string | null; rotulosDasLeituras: Map<string, string>;
}) {
  // A conexão que também tem leituras usa o mesmo nome do seletor acima.
  const proprios = new Map(rotularOrigensDaConsultoria(tentativas.map(t => ({
    id: t.conexaoId, rotulo: t.nomeMarca && t.nomeMarca !== t.nomeConexao ? `${t.nomeMarca} · ${t.nomeConexao}` : t.nomeConexao,
  }))).map(o => [o.id, o.rotulo]));
  const rotulo = (id: string) => rotulosDasLeituras.get(id) ?? proprios.get(id);
  return <section aria-labelledby="coleta-automatica" className="mt-4 border-t border-linha pt-3">
    <h3 id="coleta-automatica" className="text-sm font-semibold">Coleta automática</h3>
    <p className="mt-1 text-[13px] text-suave">O serviço de integração lê cada competência a partir do dia 8 do mês seguinte.
      Sem leitura confirmada, tenta de novo nos dias seguintes, até o fim desse mês.</p>
    {tentativas.length === 0
      ? <p className="mt-2 text-sm text-suave">{conexaoId
        ? 'Nenhuma tentativa da coleta automática registrada para esta origem nesta competência.'
        : 'Nenhuma tentativa da coleta automática registrada nesta competência.'}</p>
      : <ul className="mt-2 divide-y divide-linha">
        {tentativas.map(t => <li key={t.conexaoId} className="space-y-1 py-2 last:pb-0">
          <h4 className="break-words text-sm font-semibold">{rotulo(t.conexaoId)}</h4>
          <p className="text-[13px] text-suave">Última tentativa em <time dateTime={t.tentadaEm.toISOString()}>
            {instanteAnalytics(t.tentadaEm.toISOString())}</time> (São Paulo) · {t.estado === 'COLETADA' ? 'Coletada'
              : t.estado === 'RECUSADA' ? 'Recusada' : 'Inconclusiva'}</p>
          <ul className="space-y-1 text-[13px] text-texto">
            {textosDaTentativa(t).map((texto, i) => <li key={i}>{texto}</li>)}
          </ul>
        </li>)}
      </ul>}
  </section>;
}

export function LeiturasEventosFinancial({ loja, competencia, evidenciasEventos, tentativasColeta = [], filtroEventos, retorno }:
  Pick<Consulta, 'loja' | 'competencia' | 'evidenciasEventos' | 'filtroEventos'> & Partial<Pick<Consulta, 'tentativasColeta'>> & { retorno: string }) {
  if (!loja) return null;
  const conexaoId = filtroEventos?.conexaoId;
  const opcoes = rotularOrigensDaConsultoria((filtroEventos?.origens ?? []).map(o => ({
    id: o.conexaoId, rotulo: o.nomeMarca && o.nomeMarca !== o.nomeConexao ? `${o.nomeMarca} · ${o.nomeConexao}` : o.nomeConexao,
  })));
  const rotulos = new Map(opcoes.map(o => [o.id, o.rotulo]));
  const nome = conexaoId ? rotulos.get(conexaoId) : undefined;
  const href = (id: string, antes?: string) => {
    const params = new URLSearchParams({ fonteLeitura: id });
    if (antes) params.set('antesLeitura', antes);
    return `${retorno}&${params}#leituras-api`;
  };
  let vazio = 'Nenhuma leitura da API disponível para esta loja e competência.';
  if (conexaoId) {
    if (!nome) vazio = 'As leituras desta conexão estão indisponíveis. Confira a autorização da origem.';
    else if (filtroEventos?.antes) vazio = 'Nenhuma leitura anterior disponível neste recorte.';
    else vazio = `Nenhuma leitura da API disponível para ${nome} nesta competência.`;
  }
  return <Painel id="leituras-api" titulo="Leituras da API Financial Events"
    subtitulo={`${loja.nome} · ${formatarCompetenciaFinancial(competencia)} · Produção`}>
    {opcoes.length > 0 && <nav aria-label="Marca ou conexão das leituras da API" className="mb-3 flex flex-wrap gap-2">
      <Link prefetch={false} href={href('*')} aria-current={!conexaoId ? 'page' : undefined}
        className={classeDeBotao(!conexaoId ? 'primario' : 'secundario')}>Todas as origens</Link>
      {opcoes.map(o => <Link key={o.id} prefetch={false} href={href(o.id)}
        aria-current={conexaoId === o.id ? 'page' : undefined}
        className={classeDeBotao(conexaoId === o.id ? 'primario' : 'secundario')}>
        {o.rotulo}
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
            <h3 className="break-words text-sm font-semibold">{rotulos.get(leitura.conexaoId)}</h3>
            <p className="text-[13px] text-suave">Leitura em <time dateTime={leitura.observadoEm.toISOString()}>
              {instanteAnalytics(leitura.observadoEm.toISOString())}</time> (São Paulo)</p>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <MedidaFinancial rotulo="Páginas lidas" valor={leitura.paginas.toLocaleString('pt-BR')} />
              <MedidaFinancial rotulo="Eventos observados" valor={leitura.eventos.toLocaleString('pt-BR')} />
              <MedidaFinancial rotulo="Eventos com UUID" valor={leitura.eventosComId == null ? 'Não aferido'
                : `${leitura.eventosComId.toLocaleString('pt-BR')} de ${leitura.eventos.toLocaleString('pt-BR')}`} />
              <MedidaFinancial rotulo="Soma com impacto no repasse" valor={leitura.impactoCentavos === null ? 'Indisponível' : dinheiroAnalytics(leitura.impactoCentavos)} />
            </dl>
            {leitura.eventosComId != null && leitura.eventosComId < leitura.eventos &&
              <p className="text-[13px] text-suave">Sem UUID, não é possível identificar reenvios desses eventos nesta leitura.</p>}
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
    {!filtroEventos?.antes && <TentativasDaColeta tentativas={tentativasColeta} conexaoId={conexaoId} rotulosDasLeituras={rotulos} />}
  </Painel>;
}
