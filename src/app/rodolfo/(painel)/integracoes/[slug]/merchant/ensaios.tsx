import { classeDeBotao } from '@/components/erp/ui/estilos';
import { Aviso, Painel, Selo } from '@/components/erp/ui/superficies';
import type { lerCicloMerchantTest } from '@/lib/integracoes/core/ciclo-merchant-test';
import { FormEnsaio } from './form-ensaio';
import { dias } from './opcoes-ensaio';
import { etapas, Instante, intervalo, validacoes } from './recibo';

type Ciclo = NonNullable<Awaited<ReturnType<typeof lerCicloMerchantTest>>>;
type PassoCiclo = NonNullable<Ciclo['ultimo']>['passos'][number];
const situacoes = new Map([
  ['PENDENTE', 'Em andamento'], ['CONFERIDO', 'Estado final conferido'],
  ['FALHOU', 'Ensaio incompleto'], ['RECUPERAR', 'Recuperação necessária'],
]);
const motivos = new Map([
  ['origem-indisponivel', 'Confira o vínculo desta loja com o aplicativo de teste.'],
  ['prazo-vencido', 'A autorização expirou. Confira o histórico antes de iniciar outro ensaio.'],
  ['recibo-invalido', 'O ERP não conseguiu validar o recibo. Confira os registros no iFood Developer.'],
  ['recuperacao-pendente', 'A alteração anterior ainda precisa ser conferida.'],
  ['ciclo-interrompido', 'O ensaio foi interrompido. Confira as chamadas no iFood Developer.'],
  ['pausas-existentes', 'A loja já tem pausas registradas. Preserve as pausas existentes.'],
  ['pausa-inconclusiva', 'A criação e a remoção da pausa não foram totalmente demonstradas.'],
  ['conflito-pausa-inconclusivo', 'A remoção foi conferida, mas o conflito de pausa não foi confirmado.'],
  ['pausa-pendente', 'Ainda falta confirmar a remoção da pausa do ensaio.'],
  ['pausa-divergente', 'O ERP não conseguiu confirmar se a pausa corresponde ao ensaio. Não remova pausas sem confirmar a origem.'],
  ['grade-insegura', 'Não foi possível garantir a restauração da grade. A alteração foi bloqueada.'],
  ['grade-divergente', 'Os turnos mudaram desde a última conferência. Não sobrescreva a grade atual.'],
  ['grade-pendente', 'Ainda falta conferir a restauração dos horários originais.'],
  ['grade-inconclusiva', 'A grade original foi conferida, mas o ensaio ficou incompleto.'],
  ['conflito-grade-inconclusivo', 'Os turnos originais foram conferidos. A recusa dos turnos sobrepostos não foi confirmada.'],
]);

function Historico({ passos }: { passos: PassoCiclo[] }) {
  return <ol aria-label="Etapas do ensaio Merchant" className="divide-y divide-linha">
    {passos.map((p, i) => <li key={i} className="grid min-w-0 gap-2 py-3 md:grid-cols-[11rem_1fr]">
      <div className="text-suave"><Instante em={p.em} /></div>
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <strong>{i + 1}. {p.metodo} · {etapas[p.rota]}</strong>
          <Selo>{p.http === null ? 'Sem retorno HTTP' : `HTTP ${p.http}`}</Selo>
          {p.conflito && <Selo tom="alerta">Teste de conflito · esperado {p.rota === 'PAUSAS' ? '409 InterruptionOverlap' : '400'}</Selo>}
        </div>
        {p.disponivel !== undefined && <p>Entrega pelo aplicativo · {p.disponivel ? 'Disponível' : 'Indisponível'}
          {p.estado && <> · {p.estado}</>}</p>}
        {!!p.validacoes?.length && <ul className="space-y-1 text-xs text-suave">
          {p.validacoes.map(v => <li className="break-words" key={v.codigo + v.estado}>
            {validacoes.get(v.codigo) ?? 'Outra validação'} ({v.codigo}) · {v.estado}
          </li>)}
        </ul>}
        {p.quantidade !== undefined && <p>{p.metodo === 'PUT' ? 'Turnos enviados' : 'Registros recebidos'} · {p.quantidade}</p>}
        {!!p.turnos?.length && <ul className="grid gap-x-3 text-xs tabular-nums sm:grid-cols-2" aria-label="Turnos em horário local">
          {p.turnos.map((t, j) => <li key={j}>{dias.get(t.diaDaSemana)} · {intervalo(t.inicioLocal, t.duracaoEmMinutos)}</li>)}
        </ul>}
      </div>
    </li>)}
  </ol>;
}

function ReciboEnsaio({ ultimo: u }: { ultimo: NonNullable<Ciclo['ultimo']> }) {
  const pendente = u.situacao === 'PENDENTE';
  const conferido = u.situacao === 'CONFERIDO';
  const titulo = u.acao === 'PAUSA' ? 'Pausa' : u.acao === 'GRADE' ? 'Horários' : 'Recuperação';
  const motivo = u.motivo && motivos.get(u.motivo);
  const status = u.passos.filter(p => p.metodo === 'GET' && p.rota === 'STATUS');
  const sequenciaEsperada = status.length === 3 && status.every((p, i) => p.http === 200 && p.disponivel === (i !== 1));
  return <section aria-label="Último ensaio Merchant" className="space-y-3 border-t border-linha pt-4">
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="font-semibold">{u.recuperacao && 'Recuperação · '}{titulo}{u.dia && <> · {dias.get(u.dia)}</>}
        {!u.recuperacao && u.conflito && ' · com teste de conflito'}</h3>
      <Selo tom={pendente ? 'neutro' : conferido ? 'ok' : 'alerta'}>{situacoes.get(u.situacao) ?? 'Sem confirmação'}</Selo>
    </div>
    <p className="text-suave">Solicitado em <Instante em={u.solicitadoEm} />
      {u.concluidoEm && <> · Finalizado em <Instante em={u.concluidoEm} /></>}</p>
    {pendente ? <p>Aguarde a conferência e atualize o recibo. Não repita a solicitação.</p>
      : conferido && u.recuperacao ? <p>O ERP conferiu a recuperação. O ensaio original continua sem comprovação completa.</p>
      : conferido ? <p>O ERP conferiu o estado final da loja. A homologação do módulo depende do parecer do iFood.</p>
      : <p>{motivo || 'Confira o histórico de chamadas no iFood Developer antes de prosseguir.'}</p>}
    {u.acao === 'PAUSA' && !u.recuperacao && !pendente &&
      <Aviso tom="alerta" titulo="O efeito da pausa exige conferência separada do estado final.">
        {!sequenciaEsperada && 'O recibo não mostra a sequência esperada. '}
        Compare os três status de entrega com o vídeo. Confira se a loja estava disponível antes da pausa,
        ficou indisponível durante a pausa e voltou a receber pedidos após a remoção.
        Verifique o motivo da indisponibilidade e a conexão com o iFood.
      </Aviso>}
    {u.passos.length > 0 && <Historico passos={u.passos} />}
  </section>;
}

export function EnsaiosMerchant({ ciclo, base, slug, lojaId, nomeLoja, merchantFinal, habilitado }: {
  ciclo: Ciclo; base: string; slug: string; lojaId: string; nomeLoja: string; merchantFinal: string; habilitado: boolean;
}) {
  const { anterior, ultimo } = ciclo;
  const recuperar = ultimo?.situacao === 'RECUPERAR';
  const podeSolicitar = habilitado && (!ultimo || recuperar || ultimo.situacao === 'CONFERIDO' || ultimo.situacao === 'FALHOU');
  return <Painel id="ensaios-merchant" titulo="Ensaios de alteração · Merchant TEST"
    subtitulo="Recibos em horário de Brasília · Turnos em hora local da loja">
    <div className="space-y-4 text-sm">
      <h3 className="break-words font-semibold">{nomeLoja} · ID iFood final {merchantFinal}</h3>
      {recuperar && <Aviso tom="erro" titulo="Recupere a alteração antes de outro ensaio.">
        O ERP vai consultar a loja e só pode reverter uma alteração que reconheça como sua.
        {ultimo.acao === 'PAUSA' && ' Se a criação da pausa ficou sem confirmação, aguarde o fim dos 5 minutos antes de recuperar.'}{' '}
        Se houver divergência, preserve a configuração atual e confira manualmente o Portal do Parceiro e os registros do iFood.
      </Aviso>}
      <form method="get" action={`${base}#ensaios-merchant`} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="loja" value={lojaId} />
        <button type="submit" className={classeDeBotao('secundario')}>Atualizar recibo</button>
        <p className="text-xs text-suave">A atualização consulta somente o ERP.</p>
      </form>
      {ultimo && <ReciboEnsaio ultimo={ultimo} />}
      {podeSolicitar && <div className="space-y-3 border-t border-linha pt-4">
        {!recuperar && <Aviso tom="alerta" titulo="Este ensaio altera temporariamente a loja TEST.">
          Inicie a gravação com data e hora antes de autorizar. Ao terminar, confira o recibo e o estado final da loja.
        </Aviso>}
        <FormEnsaio key={JSON.stringify([lojaId, anterior, recuperar])} slug={slug} lojaId={lojaId}
          anterior={anterior} merchantFinal={merchantFinal} recuperar={recuperar} />
      </div>}
    </div>
  </Painel>;
}
