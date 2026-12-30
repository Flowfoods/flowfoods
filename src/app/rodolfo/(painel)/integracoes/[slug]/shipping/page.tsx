import { notFound } from 'next/navigation';
import { TrilhaDaPagina } from '@/components/erp/shell/trilha';
import { Voltar } from '@/components/erp/telas/cadastro/partes';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { CAMPO, Campo } from '@/components/erp/ui/campos';
import { classeDeBotao, LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { Aviso, Painel, Selo, Vazio } from '@/components/erp/ui/superficies';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { COR } from '@/lib/erp/modulos';
import { filtroDeLojas } from '@/lib/erp/permissoes';
import { lerCotacaoShippingTest, PONTO_SHIPPING_TEST } from '@/lib/integracoes/core/cotacao-shipping-test';
import { lerPedidosOutsideTest } from '@/lib/integracoes/core/pedido-outside-test';
import { FormCotacaoShippingTest } from './form-cotacao';
import { EtapasOutside } from './form-outside';
import { acaoVisivel, freteConferido, RESERVA_COTACAO_MS, type CenarioOutside, type PainelOutside } from './regras-outside';

export const dynamic = 'force-dynamic';

type Recibo = NonNullable<NonNullable<Awaited<ReturnType<typeof lerCotacaoShippingTest>>>['recibo']>;
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const relogio = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Sao_Paulo' });

function Instante({ data }: { data: Date }) {
  return <time dateTime={data.toISOString()} className="tabular-nums">{relogio.format(data)}</time>;
}

function duracao(segundos: number) {
  if (segundos < 60) return `${segundos} s`;
  return `${Math.floor(segundos / 60)} min` + (segundos % 60 ? ` ${segundos % 60} s` : '');
}

function explicarBloqueio({ motivo, http }: Pick<Recibo, 'motivo' | 'http'>) {
  if (motivo === 'distancia-invalida') return 'O iFood retornou uma distância inválida. O pedido está bloqueado.';
  if (motivo === 'loja-nao-test') return 'O iFood não confirmou que esta loja é de teste. A operação foi bloqueada.';
  if (motivo === 'origem-indisponivel') return 'O vínculo da loja com o aplicativo TEST está indisponível.';
  if (motivo === 'janela-indisponivel') return 'A recepção de pedidos TEST estava indisponível no momento da operação.';
  if (motivo === 'pedido-recusado') return 'O iFood recusou o pedido. Confira o motivo no histórico de chamadas antes de avançar.';
  if (http === 401 || http === 403 || motivo === 'sem-permissao') return 'Confira a autorização do aplicativo para Shipping nesta loja de teste.';
  if (http === 429 || motivo === 'limite-ifood') return 'O iFood limitou as consultas. A cotação não será repetida automaticamente.';
  if (motivo === 'cotacao-fora-da-validade') return 'A validade da cotação não corresponde ao horário da consulta.';
  if (motivo === 'cotacao-invalida') return 'Os dados recebidos não permitem confirmar o valor ou o prazo da cotação.';
  if (motivo === 'prazo-vencido') return 'A autorização expirou sem um resultado confirmado.';
  if (motivo === 'merchant-nao-confirmado' || motivo === 'consulta-merchant') return 'O ERP não conseguiu confirmar a loja no iFood.';
  return 'Confira a conexão da loja e os registros de chamadas no iFood Developer.';
}

function Frete({ dados: r }: {
  dados: Pick<Recibo, 'liquidoCentavos' | 'distanciaMetros' | 'minSegundos' | 'maxSegundos'>;
}) {
  return <dl className="grid gap-3 tabular-nums sm:grid-cols-3">
    <div><dt className="text-suave">Frete líquido</dt><dd className="font-semibold">
      {r.liquidoCentavos === null ? 'Sem dado' : moeda.format(r.liquidoCentavos / 100)}</dd></div>
    <div><dt className="text-suave">Distância</dt><dd>
      {r.distanciaMetros === null ? 'Sem dado' : `${r.distanciaMetros.toLocaleString('pt-BR')} m`}</dd></div>
    <div><dt className="text-suave">Tempo estimado pelo iFood</dt><dd>
      {r.minSegundos === null || r.maxSegundos === null ? 'Sem dado' : `${duracao(r.minSegundos)} a ${duracao(r.maxSegundos)}`}</dd></div>
  </dl>;
}

function ReciboCotacao({ recibo: r, base, lojaId }: { recibo: Recibo; base: string; lojaId: string }) {
  const pendente = r.situacao === 'PENDENTE' && !r.prazoEsgotado;
  const cotada = r.situacao === 'COTADA' && r.http === 200;
  return <section aria-label="Recibo da cotação TEST" className="space-y-3 border-t border-linha pt-4 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <Selo tom={pendente ? 'neutro' : cotada ? 'ok' : 'alerta'}>
        {pendente ? 'Aguardando resultado' : cotada ? 'Cotação recebida' : 'Cotação não confirmada'}
      </Selo>
      {!pendente && <span>{r.http === null ? 'Sem retorno HTTP da cotação' : `HTTP ${r.http}`}</span>}
    </div>
    <p className="text-suave">Solicitada em <Instante data={r.solicitadoEm} />
      {r.concluidoEm && <> · Finalizada em <Instante data={r.concluidoEm} /></>}</p>
    {r.prazoEsgotado ? <p>A autorização expirou sem um resultado confirmado. A consulta não será repetida.</p> : pendente ? <>
      <p>Autorização para iniciar a consulta até <Instante data={r.limiteEm} />. Atualizar o andamento apenas lê o recibo do ERP.</p>
      <form method="get" action={base}>
        <input type="hidden" name="loja" value={lojaId} />
        <button type="submit" className={classeDeBotao('secundario')}>Atualizar andamento</button>
      </form>
    </> : cotada ? <>
      <Frete dados={r} />
      {r.distanciaMetros === 0 && <Aviso tom="alerta" titulo="O iFood informou 0 m.">
        Esta cotação fica apenas como comprovante e não pode ser usada para criar um pedido.
      </Aviso>}
      {r.criadaEm && r.expiraEm && <p>Validade da cotação de <Instante data={r.criadaEm} /> até <Instante data={r.expiraEm} />.</p>}
    </> : <p>{explicarBloqueio(r)}</p>}
  </section>;
}

const nomes: Record<string, string> = {
  A: 'Ciclo de entrega', B: 'Recusa de endereço e cancelamento', C: 'Aceite de endereço e coleta',
};
const etapas: Record<string, string> = {
  NOVO: 'Sem cotação', COTANDO: 'Aguardando cotação', COTADO: 'Cotação recebida',
  SOLICITADO: 'Criação solicitada', ENVIANDO: 'Enviando ao iFood', RECEBIDO: 'Retorno do iFood recebido',
  BLOQUEADO: 'Operação bloqueada', INCERTO: 'Resultado incerto',
};

function ReciboCenario({ dados: c, agora, janelaAberta }: {
  dados: CenarioOutside; agora: number; janelaAberta: boolean;
}) {
  const alerta = ['BLOQUEADO', 'INCERTO'].includes(c.situacao);
  return <>
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="font-semibold">{c.cenario} · {nomes[c.cenario]}</h3>
      <Selo tom={alerta ? 'alerta' : 'neutro'}>{etapas[c.situacao] ?? 'Confira o recibo'}</Selo>
      {c.http !== null && <span className="tabular-nums">HTTP {c.http}</span>}
    </div>
    {c.referencia && <p className="break-all text-suave">Referência do cenário · {c.referencia}</p>}
    {c.liquidoCentavos !== null && <Frete dados={c} />}
    {c.expiraEm && <p>Fim da validade da cotação · <Instante data={c.expiraEm} /></p>}
    {c.situacao === 'NOVO' && c.acao === null && c.cenario !== 'A' &&
      <p>{c.cenario === 'B' ? 'Aguarde a conclusão do pedido A.' : 'Aguarde o cancelamento do pedido B.'}</p>}
    {c.situacao === 'COTADO' && (!freteConferido(c)
      ? <p>Confira o frete. A criação exige valor, prazo e distância maior que 0 m.</p>
      : !c.expiraEm || c.expiraEm.getTime() <= agora + RESERVA_COTACAO_MS
        ? <p>Validade insuficiente. É preciso ter mais de 15 segundos de cotação válida para criar o pedido.</p>
        : !janelaAberta && <p>Abra a recepção TEST na oferta e atualize os recibos antes de criar o pedido.</p>)}
    {c.situacao === 'BLOQUEADO' && <p>{explicarBloqueio(c)}</p>}
    {c.situacao === 'INCERTO' && <p>Não repita o envio. Confira os eventos e o histórico do iFood antes de prosseguir.</p>}
    {c.pedidoFinal && <p>Pedido iFood final {c.pedidoFinal}</p>}
    {c.evento ? <p>Evento registrado pelo ERP · <strong>{c.evento}</strong></p>
      : ['SOLICITADO', 'ENVIANDO', 'RECEBIDO'].includes(c.situacao) &&
        <p>Aguardando o evento oficial do iFood. O retorno HTTP sozinho não confirma o pedido.</p>}
  </>;
}

function PedidosOutside({ pedidos, loja, slug, base, habilitado }: {
  pedidos: PainelOutside; loja: { id: string; nome: string }; slug: string; base: string; habilitado: boolean;
}) {
  const origem = { slug, lojaId: loja.id, merchantFinal: pedidos.merchantFinal };
  const erp = `/rodolfo/erp/${encodeURIComponent(slug)}`;
  const filtro = `?loja=${encodeURIComponent(loja.id)}`;
  const linhas = pedidos.cenarios.map(c => {
    const acao = habilitado ? acaoVisivel(pedidos, c) : null;
    return {
      cenario: c.cenario, recibo: <ReciboCenario dados={c} agora={pedidos.agora.getTime()} janelaAberta={pedidos.janelaAberta} />,
      etapa: acao ? { acao, cenario: c.cenario, anterior: c.anterior } : null,
    };
  });
  return <Painel titulo="Pedidos externos fictícios · Shipping Outside TEST" subtitulo="Um pedido por cenário · Horários de Brasília">
    <div className="space-y-3 text-sm">
      <p className="break-words font-semibold">{loja.nome} · ID iFood final {pedidos.merchantFinal}</p>
      <p>Destino dos pedidos TEST · {pedidos.destino}</p>
      <p>Solicite a cotação do cenário. Confira o frete e o destino antes de autorizar a criação separadamente.
        Inicie a gravação com data e hora antes de operar.</p>
      {pedidos.cenarios.some(c => c.situacao === 'COTADO') && !pedidos.janelaAberta &&
        <p>Com a cozinha pronta e o Barney como único receptor, selecione a oferta vinculada em{' '}
          <a className={LINK_DE_TEXTO} href={`${erp}/fichas/ofertas-ifood${filtro}`}>Ofertas do iFood</a> e abra a janela
          manual de recepção TEST. Volte aqui e atualize os recibos.</p>}
      {pedidos.janelaAberta && <p>Confira se a recepção e a cozinha continuam prontas. A janela pode encerrar ao receber um evento.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Selo tom={pedidos.janelaAberta ? 'ok' : 'neutro'}>{pedidos.janelaAberta ? 'Recepção TEST aberta' : 'Recepção TEST fechada'}</Selo>
        <form method="get" action={base}>
          <input type="hidden" name="loja" value={loja.id} />
          <button type="submit" className={classeDeBotao('secundario')}>Atualizar recibos</button>
        </form>
        <a className={LINK_DE_TEXTO} href={`${erp}/pedidos-na-cozinha${filtro}`}>Pedidos na Cozinha</a>
      </div>
      <p className="text-suave">Atualizar lê somente o ERP. Aguarde o evento do iFood antes de avançar. Não repita o envio.</p>
      <EtapasOutside key={JSON.stringify([origem, pedidos.destino, pedidos.janelaAberta, linhas.map(l => l.etapa)])}
        origem={origem} linhas={linhas} />
    </div>
  </Painel>;
}

export default async function ShippingNoNivel1(props: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ loja?: string | string[] }>;
}) {
  const { slug } = await props.params;
  const ctx = await exigirParceiro(slug);
  const { parceiro, cliente } = ctx;
  exigirPermissao(ctx, 'integracao.ver');
  const { loja: lojaId } = await props.searchParams;
  if (Array.isArray(lojaId) || ctx.alcance.nivel !== 'FLOWFOODS' || parceiro.status !== 'ATIVO' ||
      !parceiro.homologacaoDeIntegracao || !await moduloLiberado(cliente, 'integracao')) notFound();
  const lojas = await cliente.loja.findMany({
    where: { ativa: true, id: filtroDeLojas(ctx.alcance) }, select: { id: true, nome: true }, orderBy: [{ nome: 'asc' }, { id: 'asc' }],
  });
  const loja = lojas.find(l => l.id === lojaId);
  if (lojaId !== undefined && !loja) notFound();
  if (loja) exigirPermissao(ctx, 'integracao.ver', { lojaId: loja.id });
  const leitura = loja ? await lerCotacaoShippingTest(ctx, loja.id) : null;
  const pedidos = loja && leitura ? await lerPedidosOutsideTest(ctx, loja.id) : null;
  const central = `/rodolfo/integracoes/${encodeURIComponent(parceiro.slug)}`;
  const base = `${central}/shipping`;
  const ponto = PONTO_SHIPPING_TEST;
  const titulo = 'Cotação de entrega do iFood TEST';
  return <div className="space-y-5">
    <TrilhaDaPagina itens={[{ rotulo: parceiro.nome, href: central }, { rotulo: titulo }]} />
    <Voltar href={loja ? `${central}?loja=${encodeURIComponent(loja.id)}` : central}>Voltar para Integrações</Voltar>
    <PageHeader icone="canais" cor={COR.parceiros} titulo={titulo} subtitulo={parceiro.nome} />
    <Painel titulo="Cotação inicial · Shipping Outside" subtitulo="Somente leitura no ambiente de testes · Horários de Brasília">
      <div className="space-y-4">
        <p className="text-sm">A cotação não cria pedido, não chama entregador e não gera cobrança. O resultado vale apenas para o teste, sem liberar a operação em produção.</p>
        {lojas.length ? <form method="get" action={base} aria-label="Selecionar loja de teste" className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 max-w-full">
            <Campo id="shipping-loja" rotulo="Loja de teste">
              <select id="shipping-loja" name="loja" defaultValue={lojaId ?? ''} className={CAMPO} required>
                <option value="" disabled>Selecione uma loja</option>
                {lojas.map(l => <option key={l.id} value={l.id}>{l.nome}</option>)}
              </select>
            </Campo>
          </div>
          <button type="submit" className={classeDeBotao('secundario')}>Ver consulta da loja</button>
        </form> : <Vazio titulo="Nenhuma loja de teste disponível." />}
        {loja && (!leitura ? <Aviso tom="alerta" titulo="Cotação indisponível.">Confira o acesso à loja e o vínculo do aplicativo TEST.</Aviso> : <>
          <div className="space-y-1 text-sm">
            <h3 className="break-words font-semibold">{loja.nome} · ID iFood final {leitura.merchantFinal}</h3>
            <p>Destino fixo de teste · {ponto.nome}</p>
          </div>
          {leitura.recibo ? <ReciboCotacao recibo={leitura.recibo} base={base} lojaId={loja.id} />
            : ctx.podeEscrever && !ctx.bloqueio && <FormCotacaoShippingTest key={`${loja.id}/${leitura.anterior}/${ponto.id}`}
              slug={parceiro.slug} lojaId={loja.id} merchantFinal={leitura.merchantFinal} anterior={leitura.anterior} ponto={ponto.id} />}
        </>)}
      </div>
    </Painel>
    {loja && pedidos && pedidos.merchantFinal === leitura?.merchantFinal &&
      <PedidosOutside pedidos={pedidos} loja={loja} slug={parceiro.slug} base={base}
        habilitado={ctx.podeEscrever && !ctx.bloqueio && !ctx.cliente.somenteLeitura} />}
  </div>;
}
