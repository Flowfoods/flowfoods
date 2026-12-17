import Link from 'next/link';
import { Voltar } from '@/components/erp/telas/cadastro/partes';
import { PageHeader } from '@/components/erp/ui/cabecalho';
import { Campo, CAMPO } from '@/components/erp/ui/campos';
import { classeDeBotao, LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { Aviso, Painel, Selo } from '@/components/erp/ui/superficies';
import { COR } from '@/lib/erp/modulos';
import { LIMITE_DA_FILA, type FilaDaCozinha } from '@/lib/erp/cozinha-pedidos';
import type { ReactNode } from 'react';

const data = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' });
const estados: Record<string, string> = {
  PLACED: 'Recebido', CONFIRMED: 'Confirmado', PREPARATION_STARTED: 'Preparo iniciado', READY_TO_PICKUP: 'Pronto para retirada',
  DISPATCHED: 'Despachado', CONCLUDED: 'Concluído', CANCELLED: 'Cancelado',
};
const rotulo = (codigo: string) => Object.hasOwn(estados, codigo) ? estados[codigo] : codigo;
const q = (valor: string | number) => String(valor).replace('.', ',');

type Fila = Extract<FilaDaCozinha, { ok: true }>;

function Itens({ pedido }: { pedido: NonNullable<Fila['detalhe']> }) {
  return <Painel titulo="Itens do pedido">
    {pedido.itens.length ? <ol className="divide-y divide-linha">
      {pedido.itens.map(i => <li key={i.chave} className="space-y-1 py-3">
        <p className="break-words font-semibold">{q(i.quantidade)}{i.unidade ? ` ${i.unidade}` : ''} × {i.nome}</p>
        {i.complementos === null ? <p className="text-sm text-suave">Complementos a conferir.</p> :
          i.complementos.length > 0 && <ul className="space-y-2 border-l border-linha pl-4 text-sm">{i.complementos.map((c, indice) => <li key={indice}>
            {c.grupo && <span className="text-suave">{c.grupo} · </span>}{q(c.quantidade)} × {c.nome}
            {c.personalizacoes.length > 0 && <ul className="ml-3 border-l border-linha pl-3 text-suave">{c.personalizacoes.map((p, j) => <li key={j}>{q(p.quantidade)} × {p.nome}</li>)}</ul>}
          </li>)}</ul>}
      </li>)}
    </ol> : <p>O detalhe recebido contém zero itens.</p>}
  </Painel>;
}

function FilaDaLoja({ fila, base, controlesTest }: { fila: Fila; base: string; controlesTest?: ReactNode }) {
  if (!fila.loja) return null;
  const urlDaLoja = `${base}?${new URLSearchParams({ loja: fila.loja.id })}`;
  const p = fila.detalhe;
  return <>
    <p className="text-sm text-suave">{fila.loja.nome} · iFood · {fila.ambiente === 'TEST' ? 'Ambiente TEST' : 'Produção'} · Horários de São Paulo</p>
    {p ? <>
      <Link href={urlDaLoja} className={LINK_DE_TEXTO}>Voltar à fila da loja</Link>
      <Painel titulo={`Pedido ${p.numero}`} acessorio={<Selo>{rotulo(p.estado)}</Selo>}>
        {controlesTest}
        <div className="space-y-2 text-sm">
          <p>Origem · {p.origem}{p.canal ? ` · ${p.canal}` : ''} · {p.modalidade}</p>
          <p>Criado em {data.format(p.criadoEm)} · Estado observado em {data.format(p.estadoEm)}</p>
          <p>Revisão do detalhe · {p.revisao}</p>
          {p.conflito && <p className="text-erro">Eventos divergentes. Confira o estado com a operação da loja.</p>}
        </div>
      </Painel>
      <Itens pedido={p} />
      <Painel titulo="Eventos do iFood">
        <ul className="divide-y divide-linha text-sm">{p.eventos.map((e, i) => <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
          <span>{rotulo(e.codigo)}</span><time>{data.format(e.ocorridoEm)}</time>
        </li>)}</ul>
        {p.haMaisEventos && <p className="text-sm text-suave">Mostrando os {p.eventos.length} eventos mais recentes.</p>}
      </Painel>
    </> : <>
      <Painel titulo="Fila da cozinha" acessorio={controlesTest ?? <form action={base} method="get">
        <input type="hidden" name="loja" value={fila.loja.id} />
        <button type="submit" className={classeDeBotao('secundario')}>Atualizar</button>
      </form>}>
        {fila.pedidos.length ? <ul className="divide-y divide-linha">{fila.pedidos.map(pedido => <li key={pedido.id}>
          <Link className="block space-y-1 py-3" href={`${urlDaLoja}&pedido=${encodeURIComponent(pedido.id)}`}>
            <span className="font-semibold text-texto">Pedido {pedido.numero}</span> · {rotulo(pedido.estado)}{pedido.conflito && ' · Estado a conferir'}
            {controlesTest && pedido.conferirAceite && <span className="ml-2"><Selo tom="alerta" cheio>Conferir aceite</Selo></span>}
            <span className="block text-sm text-suave">{pedido.origem} · {data.format(pedido.estadoEm)} · Revisão {pedido.revisao}</span>
          </Link>
        </li>)}</ul> : <p>Nenhum pedido com detalhe recebido para esta loja.</p>}
        {fila.maisPedidos && <p className="text-sm text-suave">Mostrando os {LIMITE_DA_FILA} pedidos mais recentes por data de criação.</p>}
      </Painel>
      {fila.pendentes.length > 0 && <Painel titulo="Aguardando detalhe" subtitulo="O iFood enviou eventos destes pedidos. Os itens estarão disponíveis após a leitura do detalhe.">
        <ul className="divide-y divide-linha text-sm">{fila.pendentes.map((p, i) => <li className="py-2" key={i}>
          <p>Pedido · final {p.numero} · {p.origem}</p><p className="text-suave">Último evento · {rotulo(p.codigo)} · {data.format(p.ocorridoEm)}</p>
        </li>)}</ul>
        {fila.maisPendentes && <p className="text-sm text-suave">Mostrando os {LIMITE_DA_FILA} pedidos pendentes com evento mais recente.</p>}
      </Painel>}
    </>}
  </>;
}

export function TelaPedidosNaCozinha({ fila, base, inicio, administracao, controlesTest }: {
  fila: FilaDaCozinha; base: string; inicio: string; administracao?: ReactNode; controlesTest?: ReactNode;
}) {
  return <div className="space-y-5">
    <Voltar href={inicio}>Voltar para Áreas da Rede</Voltar>
    <PageHeader icone="cozinha" cor={COR.cozinha} titulo="Pedidos na Cozinha (KDS)"
      subtitulo={controlesTest ? 'iFood TEST · Sem preparo ou entrega real' : 'Consulta de pedidos por loja'} />
    {!controlesTest && administracao}
    {!fila.ok ? <Aviso titulo="Fila indisponível">{fila.mensagem} {fila.motivo === 'consulta' && <Link href={base} className={LINK_DE_TEXTO}>Voltar à seleção de loja</Link>}</Aviso> : <>
      {fila.lojas.length > 1 && <form action={base} method="get" key={fila.loja?.id} className="flex flex-wrap items-end gap-3">
        <Campo rotulo="Loja" id="kds-loja"><select required name="loja" id="kds-loja" className={CAMPO} defaultValue={fila.loja?.id ?? ''}>
          <option value="">Escolha a loja</option>{fila.lojas.map(l => <option key={l.id} value={l.id}>{l.nome}</option>)}
        </select></Campo>
        <button type="submit" className={classeDeBotao('secundario')}>Consultar fila</button>
      </form>}
      {!fila.lojas.length && <Aviso titulo="Nenhuma loja disponível">Seu acesso precisa incluir uma loja ativa.</Aviso>}
      <FilaDaLoja fila={fila} base={base} controlesTest={controlesTest} />
    </>}
    {controlesTest && administracao}
  </div>;
}
