import { Painel, Selo } from '@/components/erp/ui/superficies';
import type { AlvoCasoReview } from '@/lib/integracoes/core/caso-review-test';
import type { OperacaoRegistradaReview, PainelOperacoesReview } from '@/lib/integracoes/core/operacao-review-test';
import { enviaRespostaReview, type TipoOperacaoReview } from '@/lib/integracoes/ifood/review-resposta';
import { AcompanharFila, FormularioConfirmado, RelogioLocal } from '../../fichas/ofertas-ifood/formulario-oficial';
import { solicitarOperacao } from './actions';

const horario = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' });
const operacoes: Record<TipoOperacaoReview, { rotulo: string; aviso: (loja: string, revisao: number) => string }> = {
  RESPONDER: { rotulo: 'Enviar resposta ao iFood',
    aviso: (loja, revisao) => `Autorizo ler a avaliação e enviar a versão ${revisao} da resposta, uma única vez, na loja TEST final ${loja}.` },
  CONFLITO: { rotulo: 'Testar resposta em avaliação publicada',
    aviso: (loja, revisao) => `Autorizo ler a avaliação e tentar um envio na loja TEST final ${loja}. O iFood deve recusar. Se ele aceitar, a versão ${revisao} fica publicada.` },
  CONFERIR: { rotulo: 'Conferir resposta por leitura', aviso: () => 'Autorizo somente a leitura desta avaliação no iFood TEST, sem novo envio.' },
  AUSENTE: { rotulo: 'Consultar avaliação inexistente',
    aviso: () => 'Autorizo três leituras no iFood TEST: esta avaliação, um identificador inexistente e esta avaliação de novo.' },
  LIMITE: { rotulo: 'Pedir 100 avaliações por página', aviso: () => 'Autorizo duas leituras no iFood TEST: uma acima do limite de 50 por página e outra no limite.' },
};
const etapas: Record<OperacaoRegistradaReview['chamadas'][number]['etapa'], string> = {
  ACESSO: 'Acesso ao iFood', LOJA: 'Confirmação da loja', DETALHE: 'Detalhe da avaliação', RESPOSTA: 'Envio da resposta',
  RELEITURA: 'Nova leitura da avaliação', INEXISTENTE: 'Identificador inexistente', ACIMA_DO_LIMITE: '100 avaliações por página', NO_LIMITE: '50 avaliações por página',
};
const semValidade = 'O pedido deixou de valer. Confira a loja, a pessoa autorizada, a versão aprovada e o prazo de 90 segundos.';
const mensagens: Record<string, string> = {
  'consulta-merchant': 'O iFood não confirmou a lista de lojas do aplicativo.',
  'merchant-nao-confirmado': 'O iFood não mostrou esta loja entre as lojas do aplicativo.',
  'servico-parado': 'O serviço de integração parou durante o pedido.',
  'recusa-com-resposta': 'O iFood recusou o envio, mas a leitura mostra uma resposta da loja. Confira no Portal do Parceiro.',
  'recusa-sem-leitura': 'O iFood recusou o envio, mas a leitura seguinte não chegou. Confira por leitura se nada mudou.',
  'resposta-confirmada': 'O iFood aceitou a resposta e a leitura seguinte mostrou o texto enviado.',
  'aceita-sem-leitura': 'O iFood aceitou o envio, mas a leitura ainda não confirmou a resposta. Confira por leitura.',
  'sem-confirmacao': 'A confirmação do envio não chegou. Confira por leitura. O ERP não repete o envio.',
  conflito: 'O iFood informou conflito de estado. Confira por leitura se a loja já respondeu.',
  'acesso-recusado': 'O iFood recusou o acesso. Confira a autorização da loja.',
  'avaliacao-ausente': 'O iFood não encontrou a avaliação.',
  'limite-de-chamadas': 'O iFood limitou as chamadas. Aguarde o prazo antes de continuar.',
  'limite-conferido': 'O iFood recusou 100 avaliações por página. A consulta com 50 funcionou.',
  'limite-divergente': 'O iFood não respondeu como previsto ao limite de 50 avaliações por página.',
  'ausente-conferida': 'O iFood não encontrou o identificador inexistente. A avaliação desta página continua acessível.',
  'ausente-divergente': 'O iFood não respondeu como previsto a uma avaliação inexistente.',
  'sem-resposta': 'A leitura ainda não mostra resposta da loja. O envio continua sem confirmação.',
  'outra-resposta': 'A leitura mostra outra resposta da loja. Confira no Portal do Parceiro.',
  'leitura-indisponivel': 'A leitura da avaliação não foi confirmada.',
  'avaliacao-mudou': 'A avaliação mudou desde a aprovação. Consulte o período de novo e revise a resposta.',
  'avaliacao-indisponivel': 'A avaliação não aceita esta operação.',
};

export function resumoDaOperacao({ operacao, situacao, motivo, http }: Pick<OperacaoRegistradaReview, 'operacao' | 'situacao' | 'motivo' | 'http'>) {
  const envia = enviaRespostaReview(operacao);
  if (situacao === 'PENDENTE') return { selo: 'Na fila', tom: 'neutro', mensagem: 'Aguardando o serviço de integração.' } as const;
  if (situacao === 'ENVIANDO') return { selo: 'Em andamento', tom: 'neutro', mensagem: 'Envio em andamento.' } as const;
  if (operacao === 'CONFLITO' && situacao === 'RECUSADA' && http === 409 && motivo === 'conflito') {
    return { selo: 'Recusa prevista', tom: 'ok', mensagem: 'O iFood recusou o envio por conflito de estado. A nova leitura mostrou os mesmos dados conferidos e nenhuma resposta da loja.' } as const;
  }
  const mensagem = motivo === 'texto-recusado' ? http === 422
      ? 'O iFood não aceitou a resposta. O motivo pode ser o conteúdo ou uma moderação em andamento. Veja a mensagem no iFood Developer antes de aprovar um texto novo.'
      : 'O iFood recusou o tamanho ou o formato do texto. Salve um texto novo e aprove a versão.'
    : motivo === 'resposta-encontrada' ? `A leitura mostra o texto enviado.${operacao === 'CONFERIR' ? '' : ' A confirmação do envio não chegou.'}`
    : motivo === 'prazo-encerrado' ? situacao === 'INCERTA' ? 'O serviço parou depois da reserva do envio. Confira por leitura.' : 'O prazo do pedido terminou sem resultado.'
    : mensagens[motivo ?? ''] ?? (situacao !== 'INCERTA' ? semValidade : mensagens[envia ? 'sem-confirmacao' : 'leitura-indisponivel']);
  if (situacao === 'CONFIRMADA') return { selo: 'Confirmada', tom: 'ok', mensagem } as const;
  // Uma leitura que falhou não diz nada sobre um envio anterior.
  if (situacao === 'BLOQUEADA') return { selo: 'Não executada', tom: 'alerta', mensagem: envia ? `Nada foi enviado. ${mensagem}` : mensagem } as const;
  return { selo: situacao === 'RECUSADA' ? 'Recusada' : 'Sem confirmação', tom: 'alerta', mensagem } as const;
}

function Recibo({ linha }: { linha: OperacaoRegistradaReview }) {
  const { selo, tom, mensagem } = resumoDaOperacao(linha);
  return <li className="space-y-1 py-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="font-semibold">{operacoes[linha.operacao].rotulo}{linha.revisao !== null && ` · versão ${linha.revisao}`}</span>
      <Selo tom={tom}>{selo}</Selo>
    </div>
    <p>{mensagem}</p>
    <p className="text-[13px] tabular-nums text-suave">Solicitada em {horario.format(linha.solicitadoEm)}
      {linha.concluidoEm && <> · Concluída em {horario.format(linha.concluidoEm)}</>}</p>
    {!!linha.chamadas.length && <ol className="text-[13px] tabular-nums text-suave">
      {linha.chamadas.map((c, i) => <li key={i}>{etapas[c.etapa]} · {c.metodo} · {c.http === null ? 'sem resposta' : `HTTP ${c.http}`} · {horario.format(new Date(c.inicio))} · {c.ms.toLocaleString('pt-BR')} ms</li>)}
    </ol>}
  </li>;
}

export function OperacoesNoIfood({ painel, slug, alvo, loja, podeEditar }: {
  painel: PainelOperacoesReview; slug: string; alvo: AlvoCasoReview; loja: string; podeEditar: boolean;
}) {
  const { historico, revisao, textoAprovado, emCurso, retomarEm, aviso, leituraAvulsa } = painel;
  const [ultima, ...anteriores] = historico;
  const final = painel.merchantId.slice(-4);
  const formulario = (operacao: TipoOperacaoReview) => {
    const valor = leituraAvulsa ? `LEITURA_AVULSA/${operacao}` : operacao;
    // Mudar de loja, recibo ou avaliação também limpa uma confirmação ainda marcada.
    const chave = JSON.stringify([slug, alvo, valor, ultima?.id, revisao]);
    const confirmar = <FormularioConfirmado key={chave} valor={valor}
      rotulo={operacoes[operacao].rotulo} aviso={operacoes[operacao].aviso(final, revisao)} perigo={operacao === 'CONFLITO'}
      solicitar={solicitarOperacao.bind(null, slug, alvo, operacao, revisao, ultima?.id ?? null)} />;
    if (!enviaRespostaReview(operacao)) return confirmar;
    if (!textoAprovado?.trim()) return <p key={chave} role="status">Texto aprovado indisponível. Atualize a página antes de enviar.</p>;
    return <fieldset key={chave} className="min-w-0 space-y-3">
      <legend className="font-semibold">Resposta aprovada · versão {revisao}</legend>
      <p className="whitespace-pre-wrap rounded-campo bg-preenchimento px-3 py-2 [overflow-wrap:anywhere]">{textoAprovado}</p>
      {confirmar}
    </fieldset>;
  };
  const erros = painel.operacoes.filter(o => o === 'AUSENTE' || o === 'LIMITE');
  return <Painel id="operacoes-ifood" titulo={leituraAvulsa ? 'Leituras avulsas no iFood TEST' : 'Resposta no iFood TEST'} subtitulo={`${loja} · Loja TEST final ${final}`}>
    <div className="space-y-4 break-words text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-campo bg-preenchimento px-3 py-2">
        <div className="min-w-0"><p className="text-[12px] text-suave">Aplicativo TEST · client_id</p>
          <p className="break-all font-mono">{painel.clientId}</p></div>
        <div><p className="text-[12px] text-suave">Horário do computador</p><RelogioLocal /></div>
      </div>
      {leituraAvulsa && <p>Somente consultas. Cada confirmação vale para um teste nesta loja por até 90 segundos. O envio de respostas continua desativado.</p>}
      {aviso && <p role="status">{aviso}</p>}
      {retomarEm && <p role="status">O iFood limitou as chamadas. Aguarde até {horario.format(retomarEm)}.</p>}
      {/* 70 releituras locais a cada 3 s cobrem pedido (90 s), envio (90 s) e fechamento do recibo (25 s). */}
      {emCurso ? <AcompanharFila releituras={70} /> : podeEditar && <>
        {!!painel.operacoes.length && <p className="text-suave">Antes de cada operação, o ERP confirma a loja no iFood e, se preciso, renova o acesso.</p>}
        {!leituraAvulsa && painel.operacoes.filter(o => o !== 'AUSENTE' && o !== 'LIMITE').map(formulario)}
        {!!erros.length && <details open={leituraAvulsa}>
          <summary className="cursor-pointer py-2 font-medium">Conferir o tratamento de erros</summary>
          <div className="space-y-4 pt-2">{erros.map(formulario)}</div>
        </details>}
      </>}
      {ultima && <section className="border-t border-linha pt-3">
        <h3 className="font-semibold">Último recibo · horário de Brasília</h3>
        <ol aria-live="polite"><Recibo linha={ultima} /></ol>
        {!!anteriores.length && <details>
          <summary className="cursor-pointer py-2 font-medium">Recibos anteriores ({anteriores.length})</summary>
          <ol className="divide-y divide-linha">{anteriores.map(l => <Recibo key={l.id} linha={l} />)}</ol>
        </details>}
      </section>}
    </div>
  </Painel>;
}
