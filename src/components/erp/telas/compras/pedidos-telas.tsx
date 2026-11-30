import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Aviso, Painel, Selo, Vazio } from '@/components/erp/ui/superficies';
import { CAMPO, Campo } from '@/components/erp/ui/campos';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { classeDeBotao, LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { Voltar } from '@/components/erp/telas/cadastro/partes';
import { rotuloDaNota } from '@/lib/erp/compra-campos';
import { listarPedidosDeCompra, MAX_ITENS_DO_PEDIDO, obterPedidoDeCompra, opcoesDoPedido } from '@/lib/erp/compras-pedidos';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { COR } from '@/lib/erp/modulos';
import { pode } from '@/lib/erp/permissoes';
import { formatarQuantidade, UNIDADES, type Unidade } from '@/lib/erp/unidades';
import { FormDoPedido, FormNovoPedido } from './pedidos-form';
import type { AcaoDoPedido } from './pedidos-executar';

const DATA_HORA = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const PARA_CAMPO = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3, useGrouping: false });
type TelaBase = { ctx: ContextoDoParceiro; base: string };
type Pedido = NonNullable<Awaited<ReturnType<typeof obterPedidoDeCompra>>>;
type Item = Pedido['itens'][number];
type Nota = Pedido['notas'][number];

function identificarNota(nota: Pick<Nota, 'id' | 'numero' | 'serie'>) {
  const rotulo = rotuloDaNota(nota);
  return nota.numero ? rotulo : `${rotulo} · ${nota.id.slice(-8)}`;
}

export async function TelaPedidosDeCompra({ ctx, base, pagina: param, lojaId }: TelaBase & { pagina: unknown; lojaId?: string }) {
  const pagina = typeof param === 'string' && /^[1-9][0-9]{0,6}$/.test(param) ? Number(param) : 1;
  const { pedidos, temMais } = await listarPedidosDeCompra(ctx.cliente, ctx.alcance, pagina, lojaId);
  return <div className="space-y-5">
    <Voltar href={base}>Voltar para Compras</Voltar>
    <PageHeader icone="compras" cor={COR.compras} titulo="Pedidos de compra" acao={ctx.podeEscrever && pode(ctx.alcance, 'compras.lancar')
      ? <Link href={`${base}/pedidos/novo`} className={classeDeBotao('primario')}>Novo pedido</Link> : undefined} />
    <Painel titulo="Pedidos registrados">
      {pedidos.length === 0 ? <Vazio titulo="Nenhum pedido nesta página." /> : <ul className="divide-y divide-linha">
        {pedidos.map(p => <li key={p.id}>
          <Link href={`${base}/pedidos/${p.id}`} className="block rounded-campo px-2 py-3 hover:bg-forte">
            <span className="block font-medium">{p.fornecedorNomeSnapshot}</span>
            <span className="text-sm text-suave">{p.loja.nome} · {DATA_HORA.format(p.criadoEm)} · {p._count.itens} {p._count.itens === 1 ? 'item' : 'itens'} · Pedido {p.id.slice(-8)}</span>
          </Link>
        </li>)}
      </ul>}
      {(pagina > 1 || temMais) && <nav className="mt-4 flex flex-wrap gap-3" aria-label="Páginas de pedidos">
        {pagina > 1 && <Link href={`?pagina=${pagina - 1}`} className={classeDeBotao('secundario')}>Anterior</Link>}
        {temMais && <Link href={`?pagina=${pagina + 1}`} className={classeDeBotao('secundario')}>Próxima</Link>}
      </nav>}
    </Painel>
  </div>;
}

export async function TelaNovoPedido({ ctx, base, acao, lojaId }: TelaBase & { acao: AcaoDoPedido; lojaId?: string }) {
  const opcoes = await opcoesDoPedido(ctx.cliente, ctx.alcance);
  return <div className="mx-auto max-w-4xl space-y-5">
    <Voltar href={`${base}/pedidos`}>Voltar para os pedidos</Voltar>
    <PageHeader icone="compras" cor={COR.compras} titulo="Novo pedido de compra" />
    {ctx.bloqueio ? <Aviso titulo="Acesso de leitura">{ctx.bloqueio}</Aviso>
      : !opcoes.lojas.length || !opcoes.fornecedores.length || !opcoes.materiais.length
        ? <Aviso titulo="Cadastro necessário">Escolha uma loja com acesso de escrita e cadastre fornecedor e insumos ativos para comprar.</Aviso>
        : <Painel titulo="Fornecedor e itens">
          <FormNovoPedido acao={acao} chave={randomUUID()} limite={MAX_ITENS_DO_PEDIDO} {...opcoes}
            lojaInicial={opcoes.lojas.some(l => l.id === lojaId) ? lojaId : undefined} />
        </Painel>}
  </div>;
}

function Quantidades({ item }: { item: Item }) {
  const confirma = item.quantidadeConfirmadaMilesimos;
  const pendente = item.quantidadePedidaMilesimos - item.recebida;
  const quantidades: [string, number | null][] = [
    ['Pedida', item.quantidadePedidaMilesimos], ['Confirmada', confirma], ['Faturada', item.faturada], ['Recebida', item.recebida],
    ['Sem confirmação', item.quantidadePedidaMilesimos - (confirma ?? 0)],
    ['Confirmada por receber', confirma === null ? null : confirma - item.recebida],
    ['Total por receber', pendente],
  ];
  const unidade = item.unidadeSnapshot as Unidade;
  return <Painel titulo={item.insumoNomeSnapshot} acessorio={<Selo>{pendente === 0 ? 'Completo' : item.recebida > 0 ? 'Parcial' : 'A conferir'}</Selo>}>
    <dl className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
      {quantidades.map(([rotulo, valor]) => <div key={rotulo}>
        <dt className="text-suave">{rotulo}</dt>
        <dd className="font-semibold tabular-nums">{valor === null ? 'Pendente' : formatarQuantidade(valor, unidade)}</dd>
      </div>)}
    </dl>
    {item.faturada !== null && item.faturada !== item.recebida && <p className="mt-3 text-sm text-suave">
      {formatarQuantidade(Math.abs(item.faturada - item.recebida), unidade)} {item.faturada > item.recebida ? 'faturadas por receber' : 'recebidas acima do total faturado'}.
    </p>}
  </Painel>;
}

function EntradasDeQuantidade({ itens, recebimento = false }: { itens: Item[]; recebimento?: boolean }) {
  return <div className="grid gap-3 sm:grid-cols-2">
    {itens.map((item, i) => {
      const id = `${recebimento ? 'receber' : 'confirmar'}-${item.id}`;
      const unidade = UNIDADES[item.unidadeSnapshot as Unidade].sigla;
      return <Campo key={id} id={id} rotulo={`${recebimento ? 'Quantidade recebida' : 'Quantidade confirmada'} ${i + 1}`}
        ajuda={`${item.insumoNomeSnapshot} (${unidade})`}>
        <input type="hidden" name="item" value={item.id} />
        <input id={id} name="quantidade" inputMode="decimal" className={CAMPO} required={!recebimento} maxLength={18}
          defaultValue={!recebimento && item.quantidadeConfirmadaMilesimos !== null ? PARA_CAMPO.format(item.quantidadeConfirmadaMilesimos / 1000) : undefined} />
      </Campo>;
    })}
  </div>;
}

function NotasDoPedido({ notas, id, base, altera, temSaldoFiscal }: {
  notas: Nota[]; id: string; base: string; altera: boolean; temSaldoFiscal: boolean;
}) {
  return <Painel titulo="Notas da compra">
    {notas.length === 0 ? <p className="text-sm text-suave">Nenhuma nota vinculada.</p> : <ul className="divide-y divide-linha">
      {notas.map(nota => <li key={nota.id} className="space-y-2 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`${base}/${nota.id}`} className={LINK_DE_TEXTO}>{identificarNota(nota)}</Link>
          {nota.status === 'CANCELADA' && <Selo tom="alerta">Cancelada</Selo>}
        </div>
        <ul className="space-y-1 text-sm text-suave">
          {nota.itens.map(item => {
            const unidade = item.unidade as Unidade;
            return <li key={item.id}>{item.nome} · {formatarQuantidade(item.faturada, unidade)} faturadas
              {' · '}{formatarQuantidade(item.recebida, unidade)} recebidas nesta nota
              {nota.status === 'LANCADA' && item.recebida > item.faturada && <span className="text-atencao"> · Quantidade acima da nota</span>}
            </li>;
          })}
        </ul>
      </li>)}
    </ul>}
    {altera && <div className="mt-3 flex flex-wrap gap-3">
      {temSaldoFiscal && <Link href={`${base}/nova?pedido=${id}`} className={classeDeBotao('secundario')}>Lançar nota deste pedido</Link>}
      <Link href={`${base}/recebidas`} className={classeDeBotao('secundario')}>Abrir notas recebidas por XML</Link>
    </div>}
  </Painel>;
}

export async function TelaPedidoDeCompra({ ctx, base, id, confirmar, receber, estornar }: TelaBase & {
  id: string; confirmar: AcaoDoPedido; receber: AcaoDoPedido; estornar: AcaoDoPedido;
}) {
  const pedido = await obterPedidoDeCompra(ctx.cliente, ctx.alcance, id);
  if (!pedido) notFound();
  const altera = ctx.podeEscrever && pedido.podeAlterar;
  const notasAtivas = pedido.notas.filter(n => n.status === 'LANCADA');
  const temSaldoFiscal = pedido.itens.some(i => (i.faturada ?? 0) < i.quantidadePedidaMilesimos);
  return <div className="space-y-5">
    <Voltar href={`${base}/pedidos`}>Voltar para os pedidos</Voltar>
    <PageHeader icone="compras" cor={COR.compras} titulo="Pedido de compra"
      subtitulo={`${pedido.loja.nome} · ${pedido.fornecedorNomeSnapshot} · ${DATA_HORA.format(pedido.criadoEm)} · Pedido ${pedido.id.slice(-8)}`} />
    {ctx.bloqueio && <Aviso titulo="Acesso de leitura">{ctx.bloqueio}</Aviso>}
    {pedido.itens.map(item => <Quantidades key={item.id} item={item} />)}
    <NotasDoPedido notas={pedido.notas} id={pedido.id} base={base} altera={altera} temSaldoFiscal={temSaldoFiscal} />
    {altera && <div className="grid items-start gap-4 lg:grid-cols-2">
      <Painel titulo="Confirmação do fornecedor">
        <FormDoPedido acao={confirmar} botao="Salvar confirmação">
          <input type="hidden" name="versao" value={pedido.versao} />
          <EntradasDeQuantidade key={pedido.versao} itens={pedido.itens} />
        </FormDoPedido>
      </Painel>
      <Painel titulo="Conferir entrega">
        <FormDoPedido acao={receber} botao="Registrar recebimento">
          <Campo id="referencia-entrega" rotulo="Referência da entrega" ajuda="Use o protocolo desta entrega. Ao reenviar a conferência, use o mesmo protocolo.">
            <input id="referencia-entrega" name="referencia" className={CAMPO} maxLength={80} required />
          </Campo>
          {notasAtivas.length === 0 ? <input type="hidden" name="nota" value="sem-nota" />
            : <Campo id="nota-da-entrega" rotulo="Nota fiscal da entrega" ajuda="Use a nota que cobre os itens desta entrega.">
              <select id="nota-da-entrega" name="nota" className={CAMPO} required defaultValue={notasAtivas.length === 1 ? notasAtivas[0].id : ''}>
                <option value="" disabled>Escolha a nota</option>
                {notasAtivas.map(nota => <option key={nota.id} value={nota.id}>{identificarNota(nota)}</option>)}
                <option value="sem-nota">Sem nota fiscal nesta entrega</option>
              </select>
            </Campo>}
          <EntradasDeQuantidade itens={pedido.itens} recebimento />
        </FormDoPedido>
      </Painel>
    </div>}
    <Painel titulo="Entregas registradas">
      {!pedido.recebimentos.length ? <Vazio titulo="Aguardando a primeira entrega." /> : <ul className="divide-y divide-linha">
        {pedido.recebimentos.map(r => <li key={r.id} className="space-y-2 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{r.referencia}</span><span className="text-sm text-suave">{DATA_HORA.format(r.recebidoEm)}</span>
            {r.notaEntrada && <Link href={`${base}/${r.notaEntrada.id}`} className={LINK_DE_TEXTO}>{identificarNota(r.notaEntrada)}</Link>}
            {r.estornadoEm && <Selo tom="alerta">Estornada</Selo>}
          </div>
          <ul className="space-y-1 text-sm">
            {r.itens.map(ri => {
              const item = pedido.itens.find(i => i.id === ri.pedidoItemId)!;
              return <li key={ri.pedidoItemId}>{item.insumoNomeSnapshot} · {formatarQuantidade(ri.quantidadeMilesimos, item.unidadeSnapshot as Unidade)}
                {!r.notaEntrada && ri.custoNota && <> · <Link href={`${base}/${ri.custoNota.id}`} className={LINK_DE_TEXTO}>{identificarNota(ri.custoNota)}</Link></>}
                {ri.movimentos.some(m => m.valorMetodo === 'SEM_CUSTO') && <span className="text-suave"> · Custo pendente na entrada</span>}
              </li>;
            })}
          </ul>
          {r.estornadoEm ? <p className="text-sm text-suave">{r.motivoEstorno}</p> : altera && <details className="text-sm">
            <summary className="cursor-pointer py-2">Estornar entrega {r.referencia}</summary>
            <FormDoPedido acao={estornar} botao="Confirmar estorno">
              <input type="hidden" name="recebimento" value={r.id} />
              <Campo id={`motivo-${r.id}`} rotulo="Motivo do estorno">
                <input id={`motivo-${r.id}`} name="motivo" className={CAMPO} maxLength={200} required />
              </Campo>
            </FormDoPedido>
          </details>}
        </li>)}
      </ul>}
    </Painel>
  </div>;
}
