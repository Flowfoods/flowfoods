import { notFound } from 'next/navigation';
import { TrilhaDaPagina } from '@/components/erp/shell/trilha';
import { Voltar } from '@/components/erp/telas/cadastro/partes';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { CAMPO, Campo } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { Aviso, Painel, Selo, Vazio } from '@/components/erp/ui/superficies';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { COR } from '@/lib/erp/modulos';
import { filtroDeLojas } from '@/lib/erp/permissoes';
import { lerCotacaoShippingTest, PONTO_SHIPPING_TEST } from '@/lib/integracoes/core/cotacao-shipping-test';
import { FormCotacaoShippingTest } from './form-cotacao';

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

function explicarBloqueio({ motivo, http }: Recibo) {
  if (http === 401 || http === 403 || motivo === 'sem-permissao') return 'Confira a autorização do aplicativo para Shipping nesta loja de teste.';
  if (http === 429 || motivo === 'limite-ifood') return 'O iFood limitou as consultas. A cotação não será repetida automaticamente.';
  if (motivo === 'cotacao-fora-da-validade') return 'A validade da cotação não corresponde ao horário da consulta.';
  if (motivo === 'cotacao-invalida') return 'Os dados recebidos não permitem confirmar o valor ou o prazo da cotação.';
  if (motivo === 'prazo-vencido') return 'A autorização expirou sem um resultado confirmado.';
  if (motivo === 'merchant-nao-confirmado' || motivo === 'consulta-merchant') return 'O ERP não conseguiu confirmar a loja no iFood.';
  return 'Confira a conexão da loja e os registros de chamadas no iFood Developer.';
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
      <dl className="grid gap-3 tabular-nums sm:grid-cols-3">
        <div><dt className="text-suave">Frete líquido</dt><dd className="font-semibold">
          {r.liquidoCentavos === null ? 'Sem dado' : moeda.format(r.liquidoCentavos / 100)}</dd></div>
        <div><dt className="text-suave">Distância</dt><dd>
          {r.distanciaMetros === null ? 'Sem dado' : `${r.distanciaMetros.toLocaleString('pt-BR')} m`}</dd></div>
        <div><dt className="text-suave">Tempo estimado pelo iFood</dt><dd>
          {r.minSegundos === null || r.maxSegundos === null ? 'Sem dado' : `${duracao(r.minSegundos)} a ${duracao(r.maxSegundos)}`}</dd></div>
      </dl>
      {r.criadaEm && r.expiraEm && <p>Validade da cotação de <Instante data={r.criadaEm} /> até <Instante data={r.expiraEm} />.</p>}
    </> : <p>{explicarBloqueio(r)}</p>}
  </section>;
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
  const central = `/rodolfo/integracoes/${encodeURIComponent(parceiro.slug)}`;
  const base = `${central}/shipping`;
  const ponto = PONTO_SHIPPING_TEST;
  const titulo = 'Cotação de entrega do iFood TEST';
  return <div className="space-y-5">
    <TrilhaDaPagina itens={[{ rotulo: parceiro.nome, href: central }, { rotulo: titulo }]} />
    <Voltar href={loja ? `${central}?loja=${encodeURIComponent(loja.id)}` : central}>Voltar para Integrações</Voltar>
    <PageHeader icone="canais" cor={COR.parceiros} titulo={titulo} subtitulo={parceiro.nome} />
    <Painel titulo="Shipping Outside · Sob Demanda" subtitulo="Somente leitura no ambiente de testes · Horários de Brasília">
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
  </div>;
}
