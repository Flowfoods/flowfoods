import type { ConferenciaOfertaPedido } from '@/lib/erp/conferencia-oferta-pedido';
import { Campo, CAMPO } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { Painel } from '@/components/erp/ui/superficies';

const data = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short',
});

function opcoesDePedido(pedidos: ConferenciaOfertaPedido['pedidos']) {
  return pedidos.map(pedido => <option key={pedido.id} value={pedido.id}>
    Pedido {pedido.numero} · {data.format(pedido.criadoEm)}
  </option>);
}

export function ConferenciaComPedido({ leitura, rota, lojaId, ofertaId }: {
  leitura: ConferenciaOfertaPedido; rota: string; lojaId: string; ofertaId: string;
}) {
  const { pedidos, pedidosCorrespondentes, haMaisCorrespondentes, comparacao } = leitura;
  const idsCorrespondentes = new Set(pedidosCorrespondentes.map(pedido => pedido.id));
  const outrosPedidos = pedidos.filter(pedido => !idsCorrespondentes.has(pedido.id));
  return <Painel id="conferencia-pedido-cozinha" titulo="Conferência com pedido da cozinha" subtitulo={`${leitura.origem} · TEST`}>
    {pedidos.length > 0 && <p className="mb-3 text-sm">{pedidosCorrespondentes.length === 0
      ? 'Nenhum pedido importado desta origem tem uma linha com os identificadores observados da oferta.'
      : haMaisCorrespondentes
        ? `A lista mostra os ${pedidosCorrespondentes.length} pedidos com correspondência mais recentes do histórico importado desta origem.`
        : `${pedidosCorrespondentes.length} ${pedidosCorrespondentes.length === 1 ? 'pedido tem' : 'pedidos têm'} uma linha correspondente no histórico importado desta origem.`}</p>}
    {pedidos.length > 0 ? <form method="get" action={rota} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="loja" value={lojaId} />
      <input type="hidden" name="oferta" value={ofertaId} />
      <Campo rotulo="Pedido recebido" id="pedido-da-oferta">
        <select className={CAMPO} id="pedido-da-oferta" name="pedido" defaultValue={comparacao?.id ?? ''} required>
          <option value="" disabled>Escolha um pedido</option>
          {pedidosCorrespondentes.length > 0 && <optgroup label="Com linha correspondente à oferta">
            {opcoesDePedido(pedidosCorrespondentes)}
          </optgroup>}
          {outrosPedidos.length > 0 && <optgroup label="Outros pedidos para conferir">
            {opcoesDePedido(outrosPedidos)}
          </optgroup>}
        </select>
      </Campo>
      <button type="submit" className={classeDeBotao('secundario')}>Comparar pedido</button>
    </form> : <p className="text-sm">Nenhum pedido recebido para esta origem.</p>}
    {leitura.pedidoIndisponivel && <p className="mt-3 text-sm" role="status">Pedido indisponível para esta oferta.</p>}
    {comparacao && <section className="mt-4 space-y-2 text-sm" aria-label="Resultado da comparação">
      <h3 className="font-semibold">Pedido {comparacao.numero} · revisão {comparacao.revisaoPedido}</h3>
      <p className="text-suave">Oferta na revisão {leitura.revisaoOferta}, observada em {data.format(leitura.observadoEm)} (Brasília).</p>
      {comparacao.linhasDoPedido === 0 ? <p>O pedido foi recebido sem linhas para comparar.</p> : <>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div><dt className="text-suave">Linhas conferidas</dt><dd>{comparacao.linhasDoPedido}</dd></div>
          <div><dt className="text-suave">Com o ID do item</dt><dd>{comparacao.linhasComItem}</dd></div>
          <div><dt className="text-suave">Com o ID do contexto</dt><dd>{comparacao.linhasComContexto}</dd></div>
          <div><dt className="text-suave">Com o ID do produto principal</dt>
            <dd>{comparacao.linhasComProdutoPrincipal ?? 'ID ausente na leitura da oferta'}</dd></div>
        </dl>
      </>}
    </section>}
  </Painel>;
}
