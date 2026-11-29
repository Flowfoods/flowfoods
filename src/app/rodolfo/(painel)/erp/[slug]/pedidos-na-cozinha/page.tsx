import { TelaPedidosNaCozinha } from '@/components/erp/telas/pedidos-na-cozinha';
import { Painel } from '@/components/erp/ui/superficies';
import { exigirParceiro } from '@/lib/erp/contexto';
import { lerFilaDaCozinha } from '@/lib/erp/cozinha-pedidos';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { mudarAcessoDaCozinha } from './actions';
import { ConfirmacaoDeAcesso } from './confirmacao-de-acesso';

export const dynamic = 'force-dynamic';

export default async function CozinhaNoBarney(props: {
  params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await props.params;
  const ctx = await exigirParceiro(slug);
  const filtros = await props.searchParams;
  const [liberado, fila] = await Promise.all([
    moduloLiberado(ctx.cliente, 'pedidos-na-cozinha'),
    lerFilaDaCozinha(ctx.cliente, ctx.alcance, {
      parceiroId: ctx.parceiro.id, homologacaoDeIntegracao: ctx.parceiro.homologacaoDeIntegracao,
    }, { loja: filtros.loja, pedido: filtros.pedido }),
  ]);
  const inicio = `/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}`;
  return <TelaPedidosNaCozinha fila={fila} base={`${inicio}/pedidos-na-cozinha`} inicio={inicio}
    administracao={<Painel titulo="Acesso à fila" subtitulo={ctx.parceiro.nome}>
      <p className="mb-3 text-sm">{liberado ? 'Consulta liberada para pessoas com acesso à cozinha nas suas lojas.' : 'Consulta bloqueada para este parceiro.'}</p>
      {ctx.podeEscrever && <ConfirmacaoDeAcesso key={ctx.parceiro.id} parceiro={ctx.parceiro.nome} liberar={!liberado}
        acao={mudarAcessoDaCozinha.bind(null, slug, !liberado)} />}
    </Painel>}
  />;
}
