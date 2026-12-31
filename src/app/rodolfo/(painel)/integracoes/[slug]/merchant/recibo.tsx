import { classeDeBotao } from '@/components/erp/ui/estilos';
import { Aviso, Painel, Selo } from '@/components/erp/ui/superficies';
import type { lerConsultaMerchantTest } from '@/lib/integracoes/core/consulta-merchant-test';
import { dias } from './opcoes-ensaio';

type Recibo = NonNullable<NonNullable<Awaited<ReturnType<typeof lerConsultaMerchantTest>>>['recibo']>;
type PainelConferido = NonNullable<NonNullable<Recibo['resultado']>['painel']>;
const horario = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Sao_Paulo' });
export const etapas = { LISTA: 'Lista de lojas', DETALHE: 'Dados da loja', STATUS: 'Disponibilidade', PAUSAS: 'Pausas', HORARIOS: 'Horários' };
const operacoes = new Map([
  ['DELIVERY', 'Entrega'], ['TAKEOUT', 'Retirada'], ['INDOOR', 'No estabelecimento'], ['DINE_IN', 'Consumo no local'],
]);
export const validacoes = new Map([
  ['is-connected', 'Conexão com o iFood'], ['is.connected.config', 'Conexão com o iFood'],
  ['is.not.connected.config', 'Sem conexão com o iFood'], ['opening-hours', 'Horário de funcionamento'],
  ['during.opening-hours.config', 'Dentro do horário de funcionamento'], ['catalog-enabled', 'Cardápio habilitado'],
  ['delivery-area', 'Área de entrega'], ['unavailabilities', 'Interrupções'], ['logistics-blocked', 'Bloqueio de logística'],
  ['payout-blocked', 'Bloqueio de repasse'], ['terms-service-violation', 'Termos de serviço'],
  ['radius-restriction', 'Restrição do raio de entrega'], ['status-availability', 'Disponibilidade da loja'],
]);
const motivos = new Map([
  ['origem-invalida', 'Confira o aplicativo de teste e a loja selecionada.'],
  ['origem-indisponivel', 'O vínculo da loja com o aplicativo de teste mudou ou está indisponível.'],
  ['prazo-vencido', 'O prazo da consulta expirou.'],
  ['consulta-interrompida', 'A consulta foi interrompida antes de confirmar todos os dados.'],
  ['acesso-negado', 'Confira a autorização de Merchant para a loja selecionada.'],
  ['consulta-recusada', 'O iFood recusou a consulta. Confira o histórico de requisições.'],
  ['sem-resposta', 'O ERP não recebeu uma resposta do iFood.'],
  ['lista-invalida', 'A lista de lojas não confirmou o vínculo com a unidade.'],
  ['detalhe-invalido', 'Os dados da unidade não confirmaram a loja TEST.'],
  ['status-invalido', 'Não foi possível confirmar a disponibilidade por canal.'],
  ['pausas-invalidas', 'O ERP não conseguiu conferir os intervalos de pausa.'],
  ['pausas-loja', 'A identificação de loja da pausa está inválida ou diverge da seleção. Preserve o registro.'],
  ['pausas-tempos-distintos', 'O início e o fim da pausa vieram em formatos diferentes.'],
  ['pausas-local', 'O início e o fim da pausa vieram sem fuso. O ERP não presumiu a hora local.'],
  ['pausas-local-literal', 'O marcador confere. Os horários repetem os números enviados em UTC, sem informar o fuso. Preserve a pausa até confirmar a vigência.'],
  ['pausas-local-acre', 'O marcador confere. Os horários coincidem com a proposta no relógio do Acre. O iFood não indicou o fuso. Preserve a pausa.'],
  ['pausas-local-divergente', 'O marcador confere, mas os horários sem fuso divergem da proposta em UTC e no Acre. Preserve a pausa.'],
  ['pausas-local-id', 'O identificador da pausa sem fuso difere do salvo pelo ERP. Preserve o registro.'],
  ['pausas-local-marcador', 'A pausa sem fuso não tem o mesmo marcador do ensaio. Preserve o registro.'],
  ['pausas-local-incompativel', 'Os dados da pausa sem fuso não permitem uma comparação exata com a proposta. Preserve o registro.'],
  ['pausas-local-extras', 'A pausa veio com horários sem fuso e campos adicionais. O intervalo precisa de conferência.'],
  ['pausas-precisao', 'Os horários da pausa têm precisão ou deslocamento incompatível com a conferência.'],
  ['pausas-tempos-ausentes', 'O início e o fim esperados estão ausentes ou não vieram como texto.'],
  ['pausas-formato', 'Não foi possível interpretar o formato dos horários da pausa.'],
  ['pausas-id', 'O identificador da pausa está ausente ou tem formato incompatível.'],
  ['pausas-descricao', 'A descrição da pausa está ausente ou fora do formato esperado.'],
  ['pausas-ordem', 'O fim da pausa precisa ser posterior ao início.'],
  ['pausas-extras', 'A pausa contém campos adicionais ao formato aceito pelo ERP. A validação continua bloqueada.'],
  ['horarios-invalidos', 'O ERP não conseguiu conferir os turnos da loja.'],
  ['sequencia-invalida', 'Não foi possível confirmar a sequência das leituras.'],
  ['recibo-invalido', 'O recibo da consulta está incompleto.'],
]);

export function Instante({ em }: { em: Date | string }) {
  const data = new Date(em);
  return <time className="tabular-nums" dateTime={data.toISOString()}>{horario.format(data)}</time>;
}

export function intervalo(inicio: string, minutos: number) {
  const [h, m, s] = inicio.split(':').map(Number);
  const fim = h * 60 + m + minutos;
  const extras = Math.floor(fim / 1440);
  const dois = (v: number) => String(v).padStart(2, '0');
  const inicioLocal = s ? inicio : inicio.slice(0, 5);
  const fimLocal = dois(Math.floor(fim / 60) % 24) + ':' + dois(fim % 60) + (s ? ':' + dois(s) : '');
  const virada = extras === 1 ? ' (+1 dia)' : extras > 1 ? ` (+${extras} dias)` : '';
  return `${inicioLocal} às ${fimLocal}${virada}`;
}

function DadosDaLoja({ painel }: { painel: PainelConferido }) {
  const { grade, pausas, canais } = painel;
  return <>
    <Painel titulo="Disponibilidade por canal" subtitulo="Situação no momento da consulta">
      <ul className="grid gap-4 text-sm lg:grid-cols-2">
        {canais.map((c, i) => <li key={i} className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{operacoes.get(c.operacao) ?? 'Outra operação'} · {c.canal}</h3>
            <Selo tom={c.disponivel && c.estado === 'OK' ? 'ok' : 'alerta'}>{c.disponivel ? 'Disponível' : 'Indisponível'} · {c.estado}</Selo>
          </div>
          {c.validacoes.length ? <ul className="space-y-1">
            {c.validacoes.map(v => <li key={v.codigo + v.estado} className="flex flex-wrap justify-between gap-x-3 border-b border-linha py-1">
              <span className="min-w-0 break-words">{validacoes.get(v.codigo) ?? 'Outra validação'} <span className="text-xs text-suave">({v.codigo})</span></span>
              <strong>{v.estado}</strong>
            </li>)}
          </ul> : <p className="text-suave">O iFood não informou validações para este canal.</p>}
        </li>)}
      </ul>
    </Painel>
    <div className="grid items-start gap-5 text-sm lg:grid-cols-2">
      <Painel titulo="Pausas informadas" subtitulo="Início e fim em horário de Brasília">
        {pausas.length ? <ul className="divide-y divide-linha">
          {pausas.map((p, i) => <li key={i} className="flex flex-wrap gap-x-2 py-2">
            <Instante em={p.inicio} /> até <Instante em={p.fim} />
            {Date.parse(p.fim) <= Date.parse(painel.inicio) &&
              <span className="text-atencao">Prazo encerrado antes da consulta. O iFood ainda lista a pausa.</span>}
          </li>)}
        </ul> : <p>O iFood retornou a lista de pausas vazia.</p>}
        <p className="mt-3 text-suave">A disponibilidade também depende da conexão e dos horários de cada canal.</p>
      </Painel>
      <Painel titulo="Horários de funcionamento" subtitulo="Hora local da loja · Turnos informados pelo iFood">
        {grade.turnos.length ? <dl className="divide-y divide-linha">
          {[...dias].map(([codigo, nome]) => {
            const turnos = grade.turnos.filter(t => t.diaDaSemana === codigo).sort((a, b) => a.inicioLocal.localeCompare(b.inicioLocal));
            return <div key={codigo} className="flex flex-wrap justify-between gap-x-3 py-2">
              <dt className="font-medium">{nome}</dt>
              <dd className="tabular-nums">{turnos.length ? turnos.map((t, i) => <div key={i}>
                {intervalo(t.inicioLocal, t.duracaoEmMinutos)}
                {t.habilitado === false && <span className="ml-2 text-atencao">Desativado</span>}
              </div>) : <span className="text-suave">Sem turno informado</span>}</dd>
            </div>;
          })}
        </dl> : <p>O iFood não informou turnos nesta consulta.</p>}
        <div className="mt-3">
          <Selo tom={grade.restauravel ? 'neutro' : 'alerta'}>{grade.restauravel ? 'Grade reproduzível' : 'Restauração bloqueada'}</Selo>
          <p className="mt-2 text-suave">{grade.restauravel
            ? 'Os turnos permitem preparar a restauração. Um teste de alteração exige salvar a grade original e conferir a leitura final.'
            : 'A consulta não permite reproduzir toda a grade com segurança. Preserve os horários atuais.'}</p>
        </div>
      </Painel>
    </div>
  </>;
}

export function ReciboMerchant({ recibo: r, base, lojaId }: { recibo: Recibo; base: string; lojaId: string }) {
  const pendente = r.situacao === 'PENDENTE' && !r.prazoEsgotado;
  const painel = r.situacao === 'CONFERIDA' ? r.resultado?.painel : null;
  const chamadas = r.resultado?.chamadas;
  const motivo = r.prazoEsgotado
    ? 'O prazo da consulta expirou. Use “Ver recibo no ERP” para conferir o encerramento antes de tentar novamente.'
    : motivos.get(r.motivo ?? '');
  return <>
    <Painel titulo="Última consulta" subtitulo="Horário de Brasília">
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Selo tom={pendente ? 'neutro' : painel ? 'ok' : 'alerta'}>
            {pendente ? 'Em andamento' : painel ? 'Leitura conferida' : r.situacao === 'BLOQUEADA' ? 'Bloqueada' : 'Inconclusiva'}
          </Selo>
          <span>Solicitada em <Instante em={r.solicitadoEm} /></span>
          {r.concluidoEm && <span>Finalizada em <Instante em={r.concluidoEm} /></span>}
        </div>
        {pendente ? <>
          <p>Prazo da consulta até <Instante em={r.limiteEm} />. Atualizar lê somente o recibo do ERP.</p>
          <form method="get" action={base}>
            <input type="hidden" name="loja" value={lojaId} />
            <button type="submit" className={classeDeBotao('secundario')}>Atualizar andamento</button>
          </form>
        </> : painel ? <p>Loja TEST conferida na lista e no detalhe do iFood. Operações cadastradas na loja · {painel.quantidadeOperacoes}.</p>
          : <Aviso tom="alerta" titulo="Sem resultado confirmado.">{motivo ?? 'Confira o vínculo da loja e o histórico de requisições.'}</Aviso>}
        {!!chamadas?.length && <ol aria-label="Requisições ao iFood" className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5">
          {chamadas.map((c, i) => <li key={i} className="min-w-0 rounded-campo bg-campo p-3">
            <div className="font-medium">{etapas[c.etapa]}</div>
            <div className="my-1 text-xs text-suave"><Instante em={c.em} /></div>
            <span className="tabular-nums">{c.http === null ? 'Sem retorno HTTP' : `HTTP ${c.http}`}</span>
          </li>)}
        </ol>}
      </div>
    </Painel>
    {painel && <DadosDaLoja painel={painel} />}
  </>;
}
