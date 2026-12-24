import Image from 'next/image';
import { Painel, Selo } from '@/components/erp/ui/superficies';
import { formatarDinheiro as valor } from '@/lib/erp/unidades';
import type { lerGestaoCatalogTeste } from '@/lib/integracoes/core/gestao-catalog-test';
import { modeloOficial as modelo } from '@/lib/integracoes/ifood/catalog-oficial-plano';
import { solicitarEtapaOficial, type ModoOficial } from './acoes-oficial';
import { AtualizarAndamento } from './atualizar-andamento';
import { AcompanharFila, FormularioOficial, RelogioLocal } from './formulario-oficial';

type Gestao = NonNullable<Awaited<ReturnType<typeof lerGestaoCatalogTeste>>>;
type Oficial = NonNullable<Gestao['oficial']>;
type Passo = {
  acao: string;
  detalhes: string;
  fotos?: { nome: string; arquivo: string }[];
};

const cenarios = [
  { nome: 'Categoria e produto', inicio: 9, fim: 10 },
  { nome: 'Complementos', inicio: 11, fim: 11 },
  { nome: 'Alterações', inicio: 12, fim: 17 },
];
const passos: Record<number, Passo> = {
  9: { acao: 'Criar categoria', detalhes: `Criar “${modelo.categoria}” vazia. Se esse nome já existir no Portal, interrompa o teste.` },
  10: {
    acao: 'Cadastrar produto',
    detalhes: `${modelo.item} · ${valor(modelo.precoItem)} · Ativo na entrega`,
    fotos: [{ nome: modelo.item, arquivo: 'sanduiche' }],
  },
  11: {
    acao: 'Adicionar complementos',
    detalhes: `Criar o grupo ${modelo.grupo} em ${modelo.item} com duas opções ativas. O cliente pode escolher até duas ou nenhuma.`,
    fotos: [
      { nome: `${modelo.primeira} · ${valor(modelo.precoPrimeira)}`, arquivo: 'queijo' },
      { nome: `${modelo.segunda} · ${valor(modelo.precoSegunda)}`, arquivo: 'tomate' },
    ],
  },
  12: {
    acao: 'Editar produto',
    detalhes: `Mudar o nome de ${modelo.item} para ${modelo.atualizado} e substituir a foto. Preço mantido em ${valor(modelo.precoItem)}.`,
    fotos: [{ nome: modelo.atualizado, arquivo: 'especial' }],
  },
  13: {
    acao: 'Editar complemento',
    detalhes: `Mudar o nome de ${modelo.segunda} para ${modelo.alterada} e substituir a foto. Preço mantido em ${valor(modelo.precoSegunda)}.`,
    fotos: [{ nome: modelo.alterada, arquivo: 'assado' }],
  },
  14: {
    acao: 'Alterar preço do produto',
    detalhes: `${modelo.atualizado} · De ${valor(modelo.precoItem)} para ${valor(modelo.novoPrecoItem)} na entrega`,
  },
  15: {
    acao: 'Alterar preço da opção',
    detalhes: `${modelo.alterada} · De ${valor(modelo.precoSegunda)} para ${valor(modelo.novoPrecoSegunda)} na entrega`,
  },
  16: { acao: 'Pausar complemento', detalhes: `Pausar somente ${modelo.alterada} em ${modelo.atualizado}. Manter ${modelo.primeira} ativo.` },
  17: { acao: 'Pausar produto', detalhes: `Pausar ${modelo.atualizado} na entrega e manter o preço de ${valor(modelo.novoPrecoItem)}.` },
};

const dataRecibo = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium',
});
const estados = new Map([
  ['PENDENTE', 'Na fila'], ['EM_EXECUCAO', 'Em andamento'], ['CONFIRMADO', 'Confirmada'],
  ['INCERTO', 'Sem confirmação'], ['FALHA', 'Falha'],
]);

function Recibo({ linha }: { linha: Oficial['historico'][number] }) {
  const ok = linha.estado === 'CONFIRMADO';
  const problema = linha.estado === 'FALHA' || linha.estado === 'INCERTO';
  return <li className="space-y-1 py-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="font-semibold">
        {linha.tentativa === 2 && linha.retomada ? 'Retomada manual · '
          : linha.tentativa > 1 && 'Conferência por leitura · '}{passos[linha.etapa]?.acao}
      </span>
      <Selo tom={ok ? 'ok' : problema ? 'alerta' : 'neutro'}>{estados.get(linha.estado) ?? 'A conferir'}</Selo>
    </div>
    {linha.mensagem && <p>{linha.mensagem}</p>}
    <p className="text-[13px] tabular-nums text-suave">
      Solicitada em {dataRecibo.format(linha.solicitadoEm)}
      {linha.concluidoEm && <> · Concluída em {dataRecibo.format(linha.concluidoEm)}</>}
      {linha.duracaoMs !== null && <> · {linha.duracaoMs.toLocaleString('pt-BR')} ms</>}
      {!!linha.http.length && <> · HTTP {linha.http.join(', ')}</>}
    </p>
  </li>;
}

function Previa({ passo, conferir }: { passo: Passo; conferir: boolean }) {
  return <div className="space-y-2">
    <h3 className="text-base font-semibold">{conferir ? 'Conferir a operação por leitura' : passo.acao}</h3>
    <p>{conferir ? <>Operação a conferir · {passo.acao}. O ERP consultará o catálogo sem repetir o envio.</> : passo.detalhes}</p>
    {!conferir && passo.fotos && <div className="flex flex-wrap gap-3">
      {passo.fotos.map(f => <figure key={f.arquivo} className="flex min-w-0 items-center gap-3">
        <Image src={`/catalogo-test/${f.arquivo}.jpg`} alt={`Foto de exemplo · ${f.nome}`}
          width={72} height={72} className="h-[72px] w-[72px] rounded-campo object-cover" unoptimized />
        <figcaption className="font-medium">{f.nome}</figcaption>
      </figure>)}
    </div>}
  </div>;
}

function modoDaEtapa({ proxima, historico, conferir, retomar }: Oficial): ModoOficial | null {
  if (proxima === null) return null;
  const ultima = historico.at(-1);
  if (retomar) {
    return !conferir && proxima >= 14 && proxima <= 17 && ultima?.etapa === proxima &&
      ultima.estado === 'FALHA' && ultima.tentativa === 1 && !ultima.retomada ? 'retomar' : null;
  }
  if (conferir) {
    if (ultima?.etapa !== proxima || ultima.estado !== 'INCERTO') return null;
    if (ultima.tentativa === 1 && !ultima.retomada) return 'conferir';
    const original = historico.at(-2);
    return proxima >= 14 && proxima <= 17 && ultima.tentativa === 2 && ultima.retomada &&
      original?.etapa === proxima && original.estado === 'FALHA' && original.tentativa === 1 ? 'conferir' : null;
  }
  return !ultima || (ultima.estado === 'CONFIRMADO' && ultima.etapa + 1 === proxima) ? 'enviar' : null;
}

export function PainelOficial({ oficial, slug, ofertaId, loja, merchantFinal }: {
  oficial: Oficial; slug: string; ofertaId: string; loja: string; merchantFinal: string;
}) {
  const { historico, proxima, conferir } = oficial;
  const confirmadas = new Set(historico.filter(l => l.estado === 'CONFIRMADO').map(l => l.etapa));
  const esperada = Object.keys(passos).map(Number).find(n => !confirmadas.has(n));
  const ultima = historico.at(-1);
  const terminou = esperada === undefined;
  const emCurso = ultima?.estado === 'PENDENTE' || ultima?.estado === 'EM_EXECUCAO';
  const modo = modoDaEtapa(oficial);
  const passo = proxima !== null && proxima === esperada ? passos[proxima] : null;
  const finalizados = cenarios.filter(c => !esperada || esperada > c.fim).length;
  return <Painel id="catalogo-oficial" titulo="Homologação do catálogo iFood"
    subtitulo={`${loja} · Loja TEST final ${merchantFinal} · Entrega (DEFAULT)`}
    acessorio={<Selo tom={terminou ? 'ok' : 'neutro'}>{finalizados} de 3 cenários</Selo>}>
    <div className="space-y-4 break-words text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-campo bg-preenchimento px-3 py-2">
        <div className="min-w-0"><p className="text-[12px] text-suave">Aplicativo TEST · client_id</p>
          <p className="break-all font-mono">{oficial.clientId}</p></div>
        <div><p className="text-[12px] text-suave">Horário do computador</p><RelogioLocal /></div>
      </div>
      <ol aria-label="Cenários da gravação" className="grid gap-2 sm:grid-cols-3">
        {cenarios.map((c, i) => {
          const atual = esperada !== undefined && esperada >= c.inicio && esperada <= c.fim;
          return <li key={c.inicio} aria-current={atual ? 'step' : undefined}
            className={`min-w-0 rounded-campo border p-2 ${atual ? 'border-linha-forte bg-preenchimento' : 'border-linha'}`}>
            <p className="text-[12px] text-suave">Cenário {i + 1} · {i < finalizados ? 'Confirmado' : atual ? 'Atual' : 'A seguir'}</p>
            <span className={atual ? 'font-semibold' : 'font-medium'}>{c.nome}</span>
          </li>;
        })}
      </ol>
      <p>Categoria · <strong>{modelo.categoria}</strong></p>
      {passo && proxima !== null && modo ? <>
        {modo === 'retomar' && <p className="rounded-campo border border-atencao/40 px-3 py-2 text-atencao">
          A tentativa anterior parou antes de enviar a alteração ao iFood. Confira o recibo e o cardápio
          no Portal do Parceiro antes de retomar.
        </p>}
        <Previa passo={passo} conferir={conferir} />
        <FormularioOficial key={`${slug}/${ofertaId}/${proxima}/${modo}`}
          etapa={proxima} modo={modo}
          solicitar={solicitarEtapaOficial.bind(null, slug, ofertaId, proxima, modo)}
          rotulo={conferir ? 'Conferir por leitura' : modo === 'retomar' ? 'Retomar alteração' : passo.acao}
          aviso={conferir ? 'Autorizo somente a consulta ao iFood TEST, sem nova alteração.'
            : modo === 'retomar' ? `Conferi o Portal e o recibo. Autorizo retomar esta alteração em ${modelo.categoria} na loja TEST final ${merchantFinal}.`
            : `Conferi os dados e autorizo esta operação na categoria ${modelo.categoria} da loja TEST final ${merchantFinal}.`} />
      </> : emCurso ? <AcompanharFila /> : <p role="status">
        {terminou ? 'Os três cenários foram confirmados pelo ERP. Confira o resultado no Portal do Parceiro.'
          : 'Envio bloqueado. Confira os recibos e a categoria no Portal do Parceiro.'}
      </p>}
      <AtualizarAndamento />
      {!!ultima && <section className="border-t border-linha pt-3">
        <h3 className="font-semibold">Último recibo · horário de Brasília</h3>
        <ol aria-live="polite"><Recibo linha={ultima} /></ol>
        {historico.length > 1 && <details>
          <summary className="cursor-pointer py-2 font-medium">Recibos anteriores ({historico.length - 1})</summary>
          <ol className="divide-y divide-linha">{historico.slice(0, -1).map(l =>
            <Recibo key={`${l.etapa}/${l.tentativa}`} linha={l} />)}</ol>
        </details>}
      </section>}
    </div>
  </Painel>;
}
