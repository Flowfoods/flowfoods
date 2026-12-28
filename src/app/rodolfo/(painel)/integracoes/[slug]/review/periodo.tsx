import { Campo, CAMPO } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { Painel, Selo } from '@/components/erp/ui/superficies';
import { diaDaIntegracao, InstanteDaIntegracao } from '@/components/erp/telas/integracoes/data-da-situacao';
import type { CaixaDoPeriodoReviewTest, lerConsultaPeriodoReviewTest, ReciboPeriodoReviewTest } from '@/lib/integracoes/core/consulta-periodo-review-test';
import { FormPeriodoReviewTest } from './form-periodo';
import { FormPoliticaReviewTest } from './form-politica';
import { ListaDoPeriodo } from './lista-periodo';

type Loja = { id: string; nome: string };
const estados = {
  PENDENTE: 'Aguardando consulta', EM_EXECUCAO: 'Consulta em andamento', CONCLUIDA: 'Consulta concluída',
  INCONCLUSIVA: 'Consulta inconclusiva', INDISPONIVEL: 'Consulta indisponível', FALHA: 'Falha na consulta',
} satisfies Record<ReciboPeriodoReviewTest['estado'], string>;
const nota = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const horarioDeRetomada = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Sao_Paulo' });

function PrazoDoIfood({ instante }: { instante: Date }) {
  return <p className="text-sm">Prazo do iFood para nova consulta · <time dateTime={instante.toISOString()}>
    {horarioDeRetomada.format(instante)}</time> (Brasília)</p>;
}

function retornoHttp(codigo: number | null) {
  return codigo == null ? 'Sem resposta HTTP registrada' : `HTTP ${codigo}`;
}

function resumoIndisponivel(recibo: ReciboPeriodoReviewTest) {
  const dispensado = 'O iFood desativou o resumo no ambiente de teste.';
  if (recibo.httpResumo === 404) return 'Resumo oficial indisponível nesta consulta. ' + dispensado;
  if (recibo.httpResumo != null) return 'Resumo oficial indisponível nesta consulta.';
  if (recibo.estado === 'CONCLUIDA' && recibo.cobertura === 'COMPLETA') return dispensado;
  if (recibo.cobertura === 'PARCIAL') return 'Resumo não consultado. A listagem do período ficou incompleta.';
  return 'Sem resposta HTTP registrada para o resumo.';
}

function ResultadoDoPeriodo({ recibo: r, caixa, base, lojaId, vozDoCliente }: {
  recibo: ReciboPeriodoReviewTest; caixa: CaixaDoPeriodoReviewTest | null; base: string; lojaId: string; vozDoCliente: string;
}) {
  const completo = r.cobertura === 'COMPLETA' && r.total !== null;
  const distribuicao = completo ? r.distribuicao : null;
  const comNota = distribuicao?.reduce((soma, n) => soma + n, 0) ?? 0;
  const temResumo = r.httpResumo === 200 && [r.totalResumo, r.validasResumo, r.notaResumo].some(valor => valor !== null);
  let media: number | null = null;
  if (distribuicao && comNota > 0) media = distribuicao.reduce((soma, n, i) => soma + (i + 1) * n, 0) / comNota;
  return <div className="space-y-4">
    <div>
      <h3 className="text-sm font-semibold">Avaliações de {diaDaIntegracao(r.de)} a {diaDaIntegracao(r.ate)}</h3>
      <p className="mt-1 text-sm text-suave">Intervalo até <InstanteDaIntegracao valor={r.fimApi} /> (Brasília)</p>
      <p className="mt-1 text-sm text-suave">Solicitada em <InstanteDaIntegracao valor={r.solicitadoEm.toISOString()} />
        {r.concluidoEm && <> · Finalizada em <InstanteDaIntegracao valor={r.concluidoEm.toISOString()} /></>}</p>
      <div className="mt-2"><Selo tom={r.estado === 'CONCLUIDA' ? 'ok' : 'neutro'}>{estados[r.estado]}</Selo></div>
      {r.cobertura && <p className="mt-2 text-sm">Cobertura {completo ? 'completa' : 'parcial'} · {r.paginas} {r.paginas === 1 ? 'página validada' : 'páginas validadas'}</p>}
      {r.concluidoEm && !completo && <div className="mt-2 space-y-1 text-sm">
        <p>Confirmação da loja no iFood · {retornoHttp(r.httpMerchant)}</p>
        <p>Listagem de avaliações · {retornoHttp(r.httpLista)}</p>
      </div>}
      {r.motivo && <p className="mt-1 text-sm text-suave">{r.motivo}</p>}
    </div>
    {completo ? r.total === 0 ? <div className="space-y-1 text-sm">
      <p>A consulta ao iFood não retornou avaliações para este período.</p>
      <p className="text-suave">Avaliações recentes podem aparecer mais tarde. Consulte novamente incluindo a data da avaliação.</p>
    </div> : <>
      <dl className="grid gap-2 text-sm sm:grid-cols-3">
        <div><dt className="text-suave">Avaliações no período</dt><dd>{r.total}</dd></div>
        <div><dt className="text-suave">Média das avaliações com nota</dt>
          <dd>{media === null ? 'Sem nota disponível' : nota.format(media)}</dd>
          {distribuicao && <dd className="text-xs text-suave">{comNota} {comNota === 1 ? 'avaliação com nota' : 'avaliações com nota'}</dd>}
        </div>
        <div><dt className="text-suave">Avaliações sem nota</dt><dd>{r.semNota ?? 'Sem dado'}</dd></div>
      </dl>
      {distribuicao && <div><h4 className="text-sm font-semibold">Distribuição das notas</h4>
        <dl className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">{distribuicao.map((quantidade, i) =>
          <div key={i}><dt className="text-suave">{i + 1} {i === 0 ? 'estrela' : 'estrelas'}</dt><dd>{quantidade}</dd></div>)}</dl>
      </div>}
    </> : <p className="text-sm text-suave">{r.concluidoEm
      ? 'A contagem e a média do período dependem da validação de todas as páginas da lista.'
      : 'A contagem e a média do período aguardam uma leitura completa.'}</p>}
    {completo && r.total !== 0 &&
      <ListaDoPeriodo caixa={caixa?.reciboId === r.id ? caixa : null} base={base} lojaId={lojaId} vozDoCliente={vozDoCliente} />}
    {r.concluidoEm && <section aria-label="Resumo oficial dos últimos três meses" className="border-t border-linha pt-3">
      <h3 className="text-sm font-semibold">Resumo oficial dos últimos três meses</h3>
      {r.httpResumo != null && (!temResumo || !completo) && <p className="mt-1 text-sm">Consulta do resumo · {retornoHttp(r.httpResumo)}</p>}
      {temResumo ? <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
        <div><dt className="text-suave">Avaliações no resumo</dt><dd>{r.totalResumo ?? 'Sem dado'}</dd></div>
        <div><dt className="text-suave">Avaliações válidas</dt><dd>{r.validasResumo ?? 'Sem dado'}</dd></div>
        <div><dt className="text-suave">Nota oficial</dt><dd>{r.notaResumo === null ? 'Sem dado' : nota.format(r.notaResumo)}</dd></div>
      </dl> : <p className="mt-1 text-sm text-suave">{resumoIndisponivel(r)}</p>}
    </section>}
  </div>;
}

export function PeriodoReviewTest({ base, slug, lojas, loja, leitura, podeSolicitar, vozDoCliente }: {
  base: string; slug: string; lojas: readonly Loja[]; loja?: Loja; vozDoCliente: string;
  leitura: Awaited<ReturnType<typeof lerConsultaPeriodoReviewTest>>; podeSolicitar: boolean;
}) {
  if (!lojas.length) return null;
  const r = leitura?.recibo;
  const politica = leitura?.politicaOficial;
  const prazo = leitura?.prazoAtivo ?? r?.retomarEm;
  const aguardando = r?.estado === 'PENDENTE' || r?.estado === 'EM_EXECUCAO';
  return <Painel id="avaliacoes-periodo" titulo="Avaliações por período" subtitulo="Consulta à API do iFood em ambiente de teste · horário de Brasília">
    <div className="space-y-4">
      <form method="get" action={base} aria-label="Selecionar loja para consultar avaliações" className="flex flex-wrap items-end gap-3">
        <Campo id="review-periodo-loja" rotulo="Loja das avaliações">
          <select id="review-periodo-loja" name="loja" defaultValue={loja?.id ?? ''} required className={CAMPO}>
            <option value="" disabled>Selecione uma loja</option>
            {lojas.map(l => <option value={l.id} key={l.id}>{l.nome}</option>)}
          </select>
        </Campo>
        <button type="submit" className={classeDeBotao('secundario')}>Ver consulta da loja</button>
      </form>
      {loja && (!leitura?.origemDisponivel ? <p className="text-sm text-suave">Consulta oficial indisponível para esta loja.</p> : <>
        {politica && politica.estado !== 'ORIGEM_INDISPONIVEL' && <section aria-labelledby="politica-rascunhos-oficiais" className="space-y-1 text-sm">
          <h3 id="politica-rascunhos-oficiais" className="font-semibold">Política para rascunhos oficiais</h3>
          {politica.estado === 'AUSENTE' ? <>
            <Selo>Aguardando cadastro</Selo>
            <p className="text-suave">A preparação do rascunho requer uma política editorial da loja ou do parceiro.</p>
            {podeSolicitar && <FormPoliticaReviewTest key={slug + '/' + loja.id} slug={slug} loja={loja} />}
          </> : <>
            <p>{politica.origem === 'LOJA' ? 'Política desta loja' : 'Política do parceiro'} · Versão {politica.numero}</p>
            <p className="text-suave">Limite para aprovação interna · {politica.limiteEditorial} caracteres</p>
          </>}
        </section>}
        {r ? <ResultadoDoPeriodo recibo={r} caixa={leitura.caixa} base={base} lojaId={loja.id} vozDoCliente={vozDoCliente} />
          : <p className="text-sm text-suave">Nenhuma consulta de avaliações registrada para esta loja.</p>}
        {prazo && <PrazoDoIfood instante={prazo} />}
        {aguardando || leitura.prazoAtivo ? <form method="get" action={base}>
          <input type="hidden" name="loja" value={loja.id} />
          <button type="submit" className={classeDeBotao('secundario')}>Atualizar andamento</button>
        </form> : podeSolicitar && <FormPeriodoReviewTest key={loja.id + '/' + (r?.id ?? '')} slug={slug} lojaId={loja.id}
          anterior={r?.id ?? null} de={r?.de} ate={r?.ate} />}
      </>)}
    </div>
  </Painel>;
}
