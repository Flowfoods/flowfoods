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
import { lerConsultaMerchantTest } from '@/lib/integracoes/core/consulta-merchant-test';
import { lerCicloMerchantTest } from '@/lib/integracoes/core/ciclo-merchant-test';
import { EnsaiosMerchant } from './ensaios';
import { FormConsultaMerchantTest } from './form-consulta';
import { ReciboMerchant } from './recibo';

export const dynamic = 'force-dynamic';

export default async function MerchantNoNivel1(props: {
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
  const leitura = loja ? await lerConsultaMerchantTest(ctx, loja.id) : null;
  const ciclo = loja && leitura ? await lerCicloMerchantTest(ctx, loja.id) : null;
  const recibo = leitura?.recibo;
  // O worker encerra a reserva vencida antes de aceitar um novo pedido.
  const aguardando = recibo?.situacao === 'PENDENTE';
  const central = `/rodolfo/integracoes/${encodeURIComponent(parceiro.slug)}`;
  const base = `${central}/merchant`;
  const titulo = 'Merchant · Loja iFood TEST';
  return <div className="space-y-5">
    <TrilhaDaPagina itens={[{ rotulo: parceiro.nome, href: central }, { rotulo: titulo }]} />
    <Voltar href={loja ? `${central}?loja=${encodeURIComponent(loja.id)}` : central}>Voltar para Integrações</Voltar>
    <PageHeader icone="canais" cor={COR.parceiros} titulo={titulo} subtitulo={parceiro.nome} />
    <Painel titulo="Consulta da loja" subtitulo="Barney ERP · Aplicativo de teste do iFood" acessorio={<Selo>TEST</Selo>}>
      <div className="space-y-4 text-sm">
        {lojas.length ? <form method="get" action={base} aria-label="Selecionar loja de teste"
          className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 max-w-full">
            <Campo id="merchant-loja" rotulo="Loja de teste">
              <select id="merchant-loja" name="loja" defaultValue={lojaId ?? ''} className={CAMPO} required>
                <option value="" disabled>Selecione uma loja</option>
                {lojas.map(l => <option key={l.id} value={l.id}>{l.nome}</option>)}
              </select>
            </Campo>
          </div>
          <button type="submit" className={classeDeBotao('secundario')}>Ver recibo no ERP</button>
        </form> : <Vazio titulo="Nenhuma loja de teste disponível." />}
        {loja && (!leitura ? <Aviso tom="alerta" titulo="Consulta indisponível.">
          Confira a permissão da loja e o vínculo com o aplicativo TEST.
        </Aviso> : <div className="space-y-3 border-t border-linha pt-4">
          <h3 className="break-words font-semibold">{loja.nome} · ID iFood final {leitura.merchantFinal}</h3>
          <p className="text-suave">Somente leitura. A consulta preserva as pausas e os horários e mantém a recepção de pedidos como está.</p>
          {!recibo && <p>Nenhum recibo de Merchant disponível para este acesso.</p>}
          {!aguardando && ctx.podeEscrever && !ctx.bloqueio && !cliente.somenteLeitura &&
            <FormConsultaMerchantTest key={leitura.anterior} slug={parceiro.slug} lojaId={loja.id}
              merchantFinal={leitura.merchantFinal} anterior={leitura.anterior} />}
        </div>)}
      </div>
    </Painel>
    {loja && recibo && <ReciboMerchant recibo={recibo} base={base} lojaId={loja.id} />}
    {loja && leitura && ciclo && <EnsaiosMerchant ciclo={ciclo} base={base} slug={parceiro.slug}
      lojaId={loja.id} nomeLoja={loja.nome} merchantFinal={leitura.merchantFinal}
      habilitado={ctx.podeEscrever && !ctx.bloqueio && !cliente.somenteLeitura} />}
  </div>;
}
