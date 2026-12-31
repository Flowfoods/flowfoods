'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { guardarRascunho, lerRascunho } from '@/components/erp/telas/cadastro/rascunho';
import { Campo, CAMPO, MARCAR } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { Painel, Selo } from '@/components/erp/ui/superficies';
import {
  ofertasDaRevisao, pedidoConfirmado, podeAlterar, restaurarTela, vinculoAtual,
  type DadosRevisao, type Filtros, type PreviaInventario, type ProdutoParaRevisao, type Tela,
} from '@/lib/erp/previa-inventario';
import type { salvarVinculo } from './acoes';

const POR_PAGINA = 20;
const data = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
const motivos: Record<NonNullable<PreviaInventario['itens'][number]['pendencia']>, string> = {
  PRODUTO_DIVERGENTE: 'Os dados do produto divergem no catálogo do iFood.',
  CONTEXTO_AMBIGUO: 'O identificador do canal de entrega é ambíguo.',
  PRODUTO_AUSENTE: 'Não foi possível confirmar o produto principal deste item.',
};
const grupos = [['todos', 'Todos'], ['revisar', 'Para revisar'], ['vinculados', 'Vinculados']] as const;

type Oferta = PreviaInventario['itens'][number];
type Resposta = Awaited<ReturnType<typeof salvarVinculo>>;
type Props = DadosRevisao & {
  salvarAction: (escolha: Parameters<typeof salvarVinculo>[2]) => Promise<Resposta>;
};

function rotulo(p: ProdutoParaRevisao) {
  return [p.nome, p.codigo, `Ficha de ${p.ficha}`, p.daMarca ? 'Da marca' : 'Todas as marcas'].filter(Boolean).join(' · ');
}

function nomeDaOferta(item: Oferta) {
  return item.nome || item.produto || 'Item sem nome';
}

function Confirmacao({ descricao, retirar, enviando, confirmar }: {
  descricao: string; retirar: boolean; enviando: boolean; confirmar: (marcado: boolean) => void;
}) {
  const [marcado, marcar] = useState(false);
  return <div className="space-y-2">
    <label className="flex min-h-11 cursor-pointer items-center gap-2 break-words">
      <input type="checkbox" className={MARCAR} disabled={enviando} checked={marcado}
        onChange={e => marcar(e.target.checked)} />
      {descricao}
    </label>
    <button type="button" className={classeDeBotao(retirar ? 'perigo' : 'primario')} disabled={enviando || !marcado}
      onClick={() => { if (marcado && !enviando) { marcar(false); confirmar(marcado); } }}>
      {enviando ? 'Salvando…' : retirar ? 'Confirmar remoção' : 'Salvar vínculo'}
    </button>
  </div>;
}

export function RevisaoCatalogo(dados: Props) {
  const { previa, produtos, estados, revisao, editavel, salvarAction } = dados;
  const chaveDaTela = 'catalogo:' + revisao;
  const [local, setLocal] = useState<Partial<Tela> | null>(null);
  const [aberto, abrir] = useState<{ chave: string; retirar: boolean; versao: number } | null>(null);
  const [aviso, avisar] = useState<Resposta | null>(null);
  const [enviando, iniciar] = useTransition();
  const emCurso = useRef(false);

  // A revisão identifica a pessoa, a leitura e os candidatos. Cada oferta tem
  // versão própria, para não invalidar os outros rascunhos ao salvar uma ficha.
  useEffect(() => {
    const quadro = requestAnimationFrame(() => {
      const anterior = lerRascunho<Partial<Tela>>(chaveDaTela).valores;
      if (anterior) setLocal(atual => atual ?? anterior);
    });
    return () => cancelAnimationFrame(quadro);
  }, [chaveDaTela]);
  const tela = restaurarTela(dados, local);
  const listas = ofertasDaRevisao(dados, tela);
  const filtrados = listas[tela.situacao];
  const paginas = Math.ceil(filtrados.length / POR_PAGINA);
  const pagina = Math.min(tela.pagina, Math.max(0, paginas - 1));
  const inicio = pagina * POR_PAGINA;
  const totalRascunhos = Object.keys(tela.escolhas).length;
  function atualizar(alteracao: Partial<Tela>) {
    const proxima = { ...tela, pagina, ...alteracao };
    setLocal(proxima);
    guardarRascunho(chaveDaTela, proxima);
  }
  function filtrar(filtros: Partial<Filtros>) {
    atualizar({ pagina: 0, ...filtros });
    abrir(null);
  }
  function escolher(item: Oferta, produto: number | null) {
    const escolhas = { ...tela.escolhas };
    if (produto === null) delete escolhas[item.chave];
    else escolhas[item.chave] = { versao: estados[item.chave].versao, produto };
    atualizar({ escolhas });
    avisar(null);
  }
  function enviar(item: Oferta, versao: number, produto: number | null, confirmado: boolean) {
    const pedido = pedidoConfirmado(dados, item, versao, produto, confirmado);
    if (emCurso.current || !pedido) return;
    emCurso.current = true;
    avisar(null);
    iniciar(async () => {
      try {
        const resultado = await salvarAction(pedido);
        if (resultado.ok) {
          escolher(item, null);
          abrir(null);
        }
        avisar({ ok: resultado.ok, mensagem: `${nomeDaOferta(item)} · ${resultado.mensagem}` });
      } catch {
        avisar({ ok: false, mensagem: 'Não foi possível confirmar a alteração. Recarregue e consulte o histórico antes de tentar novamente.' });
      } finally {
        emCurso.current = false;
      }
    });
  }

  return <Painel titulo="Revisão por oferta" subtitulo="O status reflete o cadastro na hora da leitura. A disponibilidade para compra depende também de horários e regras da loja.">
    <fieldset disabled={enviando} className="min-w-0 space-y-3">
      <legend className="sr-only">Filtrar ofertas</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo id="categoria-ifood" rotulo="Categoria do iFood">
          <select id="categoria-ifood" className={CAMPO} value={tela.categoria}
            onChange={e => filtrar({ categoria: e.target.value })}>
            <option value="">Todas as categorias</option>
            {previa.categorias.map((c, i) => <option key={i} value={i}>
              {c.nome} ({c.total}){c.disponivel ? '' : ' · Indisponível'}
            </option>)}
          </select>
        </Campo>
        <Campo id="busca-ifood" rotulo="Buscar no iFood">
          <input type="search" id="busca-ifood" className={CAMPO} placeholder="Item, produto ou código" value={tela.busca}
            onChange={e => filtrar({ busca: e.target.value })} />
        </Campo>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {grupos.map(([situacao, titulo]) => <button key={situacao} type="button"
          className={classeDeBotao(tela.situacao === situacao ? 'primario' : 'secundario')}
          aria-pressed={tela.situacao === situacao} onClick={() => filtrar({ situacao })}>
          {titulo} ({listas[situacao].length})
        </button>)}
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
          <input type="checkbox" className={MARCAR} checked={tela.bloqueados}
            onChange={e => filtrar({ bloqueados: e.target.checked })} />
          Somente bloqueados
        </label>
        {(tela.categoria || tela.busca || tela.bloqueados || tela.situacao !== 'todos') &&
          <button type="button" className={classeDeBotao('fantasma')}
            onClick={() => filtrar({ categoria: '', busca: '', bloqueados: false, situacao: 'todos' })}>Limpar filtros</button>}
      </div>
    </fieldset>
    <p aria-live="polite" className="mt-3 text-sm text-suave">
      {filtrados.length} de {previa.itens.length} itens{totalRascunhos > 0 && ` · Rascunhos sem confirmação (${totalRascunhos})`}
    </p>
    {aviso && <p role={aviso.ok ? 'status' : 'alert'} className={`mt-3 break-words text-sm ${aviso.ok ? 'text-ok' : 'text-erro'}`}>{aviso.mensagem}</p>}
    {!produtos.length && <p className="mt-3 text-sm">Nenhum produto elegível com ficha de prato ativa para esta loja.</p>}
    {!filtrados.length && <p className="py-5 text-sm">Nenhuma oferta corresponde aos filtros selecionados.</p>}
    <ul className="mt-3 divide-y divide-linha border-t border-linha text-sm">
      {filtrados.slice(inicio, inicio + POR_PAGINA).map(item => {
        const grupo = previa.categorias[item.categoria];
        const { chave } = item;
        const estado = estados[chave];
        const { versao, vinculado, desatualizado, historico } = estado;
        const vigente = vinculoAtual(item, estado);
        const podeEscolher = editavel && !estado.geridoNaOferta && item.pendencia === null && produtos.length > 0;
        const podeRetirar = podeAlterar(dados, item, versao, null);
        const ativo = aberto?.chave === chave && aberto.versao === versao;
        const editar = podeEscolher && ativo && !aberto.retirar;
        const retirar = podeRetirar && ativo && aberto.retirar;
        const rascunho = tela.escolhas[chave];
        const campo = `ficha-${chave}`;
        const nome = nomeDaOferta(item);
        const candidato = rascunho && produtos[rascunho.produto];
        return <li key={chave} className="space-y-3 py-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1 break-words">
              <p className="text-[13px] text-suave">{grupo.nome}{!grupo.disponivel && ' · Categoria indisponível'}</p>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="min-w-0 font-semibold">{nome}</h3>
                <Selo tom={item.disponivel ? 'neutro' : 'alerta'}>{item.disponivel ? 'Ativo no cadastro' : 'Item pausado'}</Selo>
                <Selo tom={vigente ? 'ok' : 'alerta'}>{estado.geridoNaOferta ? 'Revisar no Cardápio integrado' : vigente ? 'Vinculado' : item.pendencia ? 'Bloqueado' : 'Para revisar'}</Selo>
              </div>
              <p className="text-suave">
                {item.produto && item.produto !== nome && `Produto iFood · ${item.produto} · `}
                {item.codigo ? `Código ${item.codigo}` : 'Sem código'}
              </p>
              {item.pendencia && <p>{motivos[item.pendencia]}</p>}
              {desatualizado && <p className="text-atencao">Vínculo anterior desatualizado. Confira o histórico.</p>}
              {vinculado !== null && <p><strong>{vigente ? 'Ficha vinculada' : 'Vínculo anterior'}</strong> · {rotulo(produtos[vinculado])}</p>}
              {candidato && <p className="text-atencao">Rascunho sem confirmação · {rotulo(candidato)}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {podeEscolher && <button type="button" className={classeDeBotao()} disabled={enviando} aria-expanded={editar}
                onClick={() => abrir(editar ? null : { chave, retirar: false, versao })}>
                {editar ? 'Fechar' : candidato ? 'Rever rascunho' : vigente ? 'Trocar ficha' : 'Escolher ficha'}
                <span className="sr-only"> de {nome} · {grupo.nome}</span>
              </button>}
              {podeRetirar && <button type="button" className={classeDeBotao('fantasma')} disabled={enviando} aria-expanded={retirar}
                onClick={() => abrir(retirar ? null : { chave, retirar: true, versao })}>
                {retirar ? 'Cancelar' : 'Desfazer vínculo'}<span className="sr-only"> de {nome} · {grupo.nome}</span>
              </button>}
            </div>
          </div>
          {editar && <Campo id={campo} rotulo="Produto e ficha do ERP" ajuda="A escolha só será salva após a confirmação desta oferta.">
            <select id={campo} className={CAMPO} disabled={enviando} value={rascunho?.produto ?? ''}
              onChange={e => escolher(item, e.target.value === '' ? null : Number(e.target.value))}>
              <option value="">{rascunho ? 'Descartar rascunho' : 'Escolha uma ficha'}</option>
              {produtos.map((p, i) => <option key={i} value={i} disabled={i === vinculado}>{rotulo(p)}</option>)}
            </select>
          </Campo>}
          {editar && candidato && <Confirmacao key={`${versao}-${rascunho.produto}`} enviando={enviando} retirar={false}
            descricao={`Confirmo o vínculo de ${nome} (${grupo.nome}) com ${rotulo(candidato)}.`}
            confirmar={marcado => enviar(item, rascunho.versao, rascunho.produto, marcado)} />}
          {retirar && <Confirmacao key={`${versao}-retirar`} enviando={enviando} retirar
            descricao={`Confirmo a remoção do vínculo de ${nome} (${grupo.nome}) no ERP. O histórico será mantido.`}
            confirmar={marcado => enviar(item, versao, null, marcado)} />}
          {historico.length > 0 && <details>
            <summary className="cursor-pointer py-2 font-medium">Histórico de vínculos ({historico.length})</summary>
            <ol className="space-y-2 break-words">
              {historico.map((h, i) => <li key={i}>
                <p>{h.ficha === null ? 'Vínculo removido' : `${h.produto || 'Produto'} · Ficha de ${h.ficha}`}</p>
                <p className="text-suave">{h.autor} · <time dateTime={h.quando}>{data.format(new Date(h.quando))}</time> (Brasília)</p>
              </li>)}
            </ol>
          </details>}
        </li>;
      })}
    </ul>
    {paginas > 1 && <nav aria-label="Páginas de itens" className="flex flex-wrap items-center justify-between gap-2 border-t border-linha pt-4">
      <button type="button" className={classeDeBotao()} disabled={enviando || !pagina} onClick={() => filtrar({ pagina: pagina - 1 })}>Anterior</button>
      <span className="text-sm" aria-live="polite">Página {pagina + 1} de {paginas}</span>
      <button type="button" className={classeDeBotao()} disabled={enviando || pagina + 1 >= paginas} onClick={() => filtrar({ pagina: pagina + 1 })}>Próxima</button>
    </nav>}
  </Painel>;
}
