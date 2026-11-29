// Scanner avoid-ai-design, SD4d (P2) aceito: "Padrão · 2,27 kg" e "4,54 kg · R$ 65,54/kg" são a linha de apoio do item, no padrão "A · B" das telas da 1.1–1.4. (O ignore do scanner não aceita id com minúscula.)
'use client';

import { FormularioComAcao } from '@/components/erp/ui/formulario-com-acao';

/**
 * Formulário da nota de compra (lançar e editar), o MESMO no nível 1 e na
 * pessoa do parceiro: a action vem de quem usa a tela. Cabeçalho (loja,
 * fornecedor, número, série, data), itens adicionáveis (insumo, embalagem,
 * quantidade, valor total do item como está na nota), frete e total.
 *
 * A conta ao vivo aqui embaixo (quantidade, custo por unidade com o frete
 * rateado, soma conferida com o total) usa as MESMAS funções do servidor. O
 * "Conferir" pede ao servidor a prévia completa — o que muda no custo de cada
 * insumo e das fichas, em cascata — sem gravar. Quem decide é o servidor.
 */

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type ReactNode, useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { Trash2 } from 'lucide-react';
import type { FormularioDeNota } from '@/lib/erp/compras';
import {
  A_GRANEL,
  custoDaCompra,
  EMBALAGEM_PADRAO,
  embalagemDoItem,
  formatarData,
  LIMITES_DA_NOTA,
  lerData,
  mascararData,
  PREFIXO_DA_EMBALAGEM,
  quantidadeDoItem,
  ratearFrete,
} from '@/lib/erp/compra-campos';
import { formatarCusto, formatarDinheiro, formatarQuantidade, lerDinheiro, lerQuantidade, UNIDADES } from '@/lib/erp/unidades';
import { fechadoNaData, periodoDaFraseDeRecusa, type AvisoDePeriodos } from '@/lib/erp/periodo-fechado-campos';
import { AvisoDoPeriodoFechado } from '../../ui/aviso-periodo-fechado';
import { AJUDA, CAMPO, Erro, ROTULO, ROTULO_EM_LINHA } from '../../ui/campos';
import { classeDeBotao, LINK_DE_TEXTO } from '../../ui/estilos';
import { Painel } from '../../ui/superficies';
import { PontoDeAjuda, useTemPonto } from '../../ui/ponto-de-ajuda';
import { CampoData } from '../../ui/campo-data';
import { ResumoDeErros, useAvisoDeSaida } from '../cadastro/erros';
import { AvisoDeRascunho, AvisoDeRascunhoVelho, guardarRascunho, useRascunhoDaTela } from '../cadastro/rascunho';
import { usePathname, useSearchParams } from 'next/navigation';
import { PARAMETRO_FORNECEDOR_CRIADO, PARAMETRO_INSUMO_CRIADO } from '@/lib/erp/volta';
import { AtalhoNovoInsumo, AvisoInsumoCriado } from '../insumos/atalho-novo-insumo';
import { colocarInsumoCriado } from '@/lib/erp/ficha-campos';
import type { AcaoDeNota, EstadoNota } from './estado';
import { PreviaDoImpacto } from './previa';

export interface LinhaDaNota {
  insumoId: string;
  embalagem: string;
  quantidade: string;
  valor: string;
}

export interface ValoresDaNota {
  lojaId: string;
  fornecedorId: string;
  numero: string;
  serie: string;
  data: string;
  frete: string;
  total: string;
  itens: LinhaDaNota[];
}

const VAZIA: LinhaDaNota = { insumoId: '', embalagem: EMBALAGEM_PADRAO, quantidade: '', valor: '' };

const ROTULOS: Record<string, string> = {
  lojaId: 'Loja',
  fornecedorId: 'Fornecedor',
  numero: 'Número',
  serie: 'Série',
  data: 'Data',
  frete: 'Frete',
  total: 'Total da nota',
  itens: 'Itens',
};
const rotuloDoCampo = (c: string) => ROTULOS[c] ?? (c.startsWith('item-') ? `Item ${Number(c.slice(5)) + 1}` : c);

/** Botão de envio com a intenção ("conferir" só calcula; "lancar" grava). */
function Enviar({ intencao, variante, children, disabled }: { intencao: 'conferir' | 'lancar'; variante: 'primario' | 'secundario'; children: string; disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name="intencao" value={intencao} disabled={pending || disabled} aria-busy={pending} className={classeDeBotao(variante, 'sm:min-w-40')}>
      {pending ? (intencao === 'conferir' ? 'Conferindo…' : 'Gravando…') : children}
    </button>
  );
}

export function FormNota(props: PropsDoFormNota) {
  // I.1b: voltou de "Insumo que falta: cadastrar"? O que estava preenchido volta junto, e o insumo novo já está na lista.
  const r = useRascunhoDaTela<ValoresDaNota>(props.modo === 'editar' ? props.versao : undefined);
  const [descartou, setDescartou] = useState(false);
  const recuperado = !descartou && r.valores ? r.valores : null;
  const criado = !descartou && r.insumoCriado ? props.opcoes.insumos.find((i) => i.id === r.insumoCriado) : undefined;
  // F.1a: voltou de "Fornecedor novo: cadastrar"? O fornecedor novo já está na lista e vem escolhido.
  const fornecedorNovo = !descartou && r.fornecedorCriado ? props.opcoes.fornecedores.find((f) => f.id === r.fornecedorCriado) : undefined;
  let valores = recuperado ?? props.inicial;
  if (props.pedidoId) valores = { ...valores, lojaId: props.inicial.lojaId, fornecedorId: props.inicial.fornecedorId };
  else if (fornecedorNovo) valores = { ...valores, fornecedorId: fornecedorNovo.id };
  const raizDoNovo = fornecedorNovo?.raizCnpj ?? null;
  const outrosDaMesmaEmpresa = fornecedorNovo && raizDoNovo ? props.opcoes.fornecedores.filter((f) => f.id !== fornecedorNovo.id && f.raizCnpj === raizDoNovo) : [];
  let escolhido = false;
  if (criado) {
    const colocado = colocarInsumoCriado(valores.itens, 'insumoId', criado.id, { embalagem: EMBALAGEM_PADRAO }, VAZIA, LIMITES_DA_NOTA.itens);
    valores = { ...valores, itens: colocado.itens };
    escolhido = colocado.escolhido;
  }
  return (
    <>
      <FormNotaBase
        // O rascunho só é lido depois do primeiro desenho: quando chega (ou se descarta), o formulário nasce de novo com os valores certos.
        key={r.valores === undefined ? 'carregando' : descartou ? 'descartado' : 'pronto'}
        {...props}
        inicial={valores}
        chaveDoRascunho={r.chave}
        avisos={
          <>
            {criado && <AvisoInsumoCriado nome={criado.nome} escolhido={escolhido} />}
            {fornecedorNovo && (
              <div role="status" className="rounded-[10px] border border-linha-forte px-4 py-3 text-sm">
                <p className="font-semibold text-texto">Fornecedor salvo com sucesso: {fornecedorNovo.nome}</p>
                <p className="mt-0.5 text-suave">Ele já está na lista e foi escolhido nesta nota. Confira e siga.</p>
                {outrosDaMesmaEmpresa.length > 0 && (
                  <p className="mt-0.5 text-suave">
                    Mesma empresa, outro estabelecimento: já existe {outrosDaMesmaEmpresa.map((o) => `“${o.nome}”`).join(', ')} com a mesma raiz de CNPJ. São cadastros separados: nada é unido.
                  </p>
                )}
              </div>
            )}
            <AvisoDeRascunhoVelho quando={r.versaoMudou} oQue="A nota" />
            <AvisoDeRascunho
              quando={!!recuperado}
              cadastrou={fornecedorNovo ? 'fornecedor' : 'insumo'}
              aoDescartar={() => {
                r.descartar();
                setDescartou(true);
              }}
            />
          </>
        }
      />
    </>
  );
}

type PropsDoFormNota = {
  acao: AcaoDeNota;
  pedidoId?: string;
  avulsa?: boolean;
  modo: 'lancar' | 'editar';
  /** Lista de notas de quem usa a tela (link da nota repetida). */
  base: string;
  aqui: string;
  cancelar: string;
  opcoes: FormularioDeNota;
  inicial: ValoresDaNota;
  versao?: string;
  /** "2026-10-16" (no Rio): a data da nota não passa disso. */
  hoje: string;
  bloqueio?: string | null;
  /** Os períodos fechados e o de agora: a tela avisa antes de preencher quando a data já cai num fechado. */
  periodos: AvisoDePeriodos;
  novoFornecedor?: string;
  novoInsumo?: string;
};

function FormNotaBase({
  acao,
  modo,
  pedidoId,
  avulsa,
  base,
  aqui,
  cancelar,
  opcoes,
  inicial,
  versao,
  hoje,
  bloqueio = null,
  periodos,
  novoFornecedor,
  novoInsumo,
  chaveDoRascunho,
  avisos,
}: PropsDoFormNota & { chaveDoRascunho: string; avisos: ReactNode }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [estado, enviar] = useActionState<EstadoNota, FormData>(acao, null);
  const [confirmaAvulsa, setConfirmaAvulsa] = useState(false);
  // F.1a: esta mesma tela, sem os avisos de "criado" que a trouxeram, é para onde o cadastro do fornecedor volta.
  const pathname = usePathname() ?? '';
  const busca = useSearchParams();
  const caminhoDaVolta = (() => {
    const daqui = new URLSearchParams(busca?.toString() ?? '');
    daqui.delete(PARAMETRO_INSUMO_CRIADO);
    daqui.delete(PARAMETRO_FORNECEDOR_CRIADO);
    return daqui.toString() ? `${pathname}?${daqui}` : pathname;
  })();
  const saida = useAvisoDeSaida(estado);
  // A primeira chave livre: a nota nova já nasce com uma linha vazia (chave 0).
  const proxima = useRef(Math.max(1, inicial.itens.length));
  const [linhas, setLinhas] = useState(() => (inicial.itens.length ? inicial.itens : [VAZIA]).map((l, i) => ({ ...l, chave: i })));
  const [frete, setFrete] = useState(inicial.frete);
  const [total, setTotal] = useState(inicial.total);
  const erros = estado?.erros ?? {};
  const idBase = 'nota';
  const [dataDigitada, setDataDigitada] = useState(inicial.data);
  // Período fechado: o que a data digitada já diz, ou o que o servidor acabou de recusar (no campo ou, ao editar, na data antiga).
  const fechadoDaData = fechadoNaData(periodos.fechados, lerData(dataDigitada) ?? '')?.nome ?? periodoDaFraseDeRecusa(erros.data);
  const fechadoNoGeral = periodoDaFraseDeRecusa(erros.geral);
  // Editar uma nota que já é de período fechado: o aviso vai no TOPO (já está assim ao abrir a tela, não depende de digitar nada).
  const avisoNoTopo = modo === 'editar' && !!fechadoDaData && dataDigitada === inicial.data && !erros.data;
  const porId = useMemo(() => new Map(opcoes.insumos.map((i) => [i.id, i])), [opcoes.insumos]);
  // Decisão 522: o que a data, os itens e o frete mudam no custo mora nos pontos; sem o ponto para a pessoa, o texto de antes.
  const temData = useTemPonto('data');
  const temItens = useTemPonto('itens');
  const temFrete = useTemPonto('frete');

  function mudar(chave: number, m: Partial<LinhaDaNota>) {
    setLinhas((ls) =>
      ls.map((l) => {
        if (l.chave !== chave) return l;
        const nova = { ...l, ...m };
        // Trocou o insumo: a embalagem volta para a padrão dele.
        if (m.insumoId !== undefined && m.insumoId !== l.insumoId) nova.embalagem = EMBALAGEM_PADRAO;
        return nova;
      }),
    );
    saida.aoMudar();
  }

  // Conta ao vivo, com as funções do servidor: quantidade, frete rateado, custo por unidade, soma.
  const conta = useMemo(() => {
    const lidas = linhas.map((l) => {
      const ins = porId.get(l.insumoId);
      const emb = ins ? embalagemDoItem(ins, l.embalagem) : null;
      const embalagens = l.quantidade.trim() ? lerQuantidade(l.quantidade.trim()) : null;
      const valor = l.valor.trim() ? lerDinheiro(l.valor.trim()) : null;
      const quantidade = emb && embalagens ? quantidadeDoItem(embalagens, emb.conteudoMilesimos) : null;
      return { ins, emb, quantidade, valor };
    });
    const valores = lidas.map((x) => x.valor ?? 0);
    const freteC = frete.trim() ? lerDinheiro(frete.trim()) : 0;
    const partes = ratearFrete(valores, freteC ?? 0);
    const soma = valores.reduce((s, v) => s + v, 0);
    const totalC = total.trim() ? lerDinheiro(total.trim()) : null;
    return {
      linhas: lidas.map((x, i) => ({
        ...x,
        custo: x.ins && x.quantidade && x.valor ? custoDaCompra([{ valorCentavos: x.valor, freteRateadoCentavos: partes[i], quantidadeMilesimos: x.quantidade }]) : null,
      })),
      soma,
      frete: freteC,
      total: totalC,
    };
  }, [linhas, porId, frete, total]);

  /** I.1b: antes de ir cadastrar o insumo que falta, guarda o que está na tela (a nota inteira) para recuperar na volta. */
  function guardarOQueFoiPreenchido() {
    if (!formRef.current) return;
    const f = new FormData(formRef.current);
    const t = (k: string) => (typeof f.get(k) === 'string' ? (f.get(k) as string) : '');
    const valores: ValoresDaNota = {
      lojaId: t('lojaId'),
      fornecedorId: t('fornecedorId'),
      numero: t('numero'),
      serie: t('serie'),
      data: t('data'),
      frete,
      total,
      itens: linhas.map(({ chave: _c, ...l }) => l),
    };
    guardarRascunho(chaveDoRascunho, valores, modo === 'editar' ? versao : undefined);
  }

  const diferenca = conta.total !== null && conta.frete !== null ? conta.total - (conta.soma + conta.frete) : null;
  const previa = estado?.previa;
  // 2.5 (revisão de UX): depois de "Conferir o impacto", a prévia vem para a vista (sem animação para quem pediu menos movimento).
  const refDaPrevia = useRef<HTMLDivElement>(null);
  const vezDaPrevia = previa ? estado?.vez : undefined;
  useEffect(() => {
    if (vezDaPrevia === undefined || !refDaPrevia.current) return;
    const menosMovimento = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    refDaPrevia.current.scrollIntoView({ behavior: menosMovimento ? 'auto' : 'smooth', block: 'start' });
  }, [vezDaPrevia]);

  return (
    <FormularioComAcao ref={formRef} action={enviar} onChange={saida.aoMudar} onSubmit={saida.aoEnviar} noValidate className="space-y-4">
      {versao && <input type="hidden" name="versao" value={versao} />}
      {avulsa && <input type="hidden" name="pedidoCompraId" value="avulsa" />}
      {pedidoId && <>
        <input type="hidden" name="pedidoCompraId" value={pedidoId} />
        <input type="hidden" name="lojaId" value={inicial.lojaId} />
        <input type="hidden" name="fornecedorId" value={inicial.fornecedorId} />
      </>}
      {avisos}
      <ResumoDeErros erros={erros} idBase={idBase} rotulos={rotuloDoCampo} />
      {avisoNoTopo && <AvisoDoPeriodoFechado id={`${idBase}-periodo-fechado`} periodo={fechadoDaData!} href={periodos.href} frase="Esta nota é desse período: não dá para corrigir nem cancelar." />}
      {fechadoNoGeral && <AvisoDoPeriodoFechado periodo={fechadoNoGeral} href={periodos.href} frase="Esta nota é desse período: não dá para corrigir nem cancelar." />}
      {erros.geral && !fechadoNoGeral && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-erro/40 px-4 py-3 text-sm">
          <p className="text-erro">{erros.geral}</p>
          {estado?.conflito && (
            <a href={aqui} className={classeDeBotao('secundario')}>
              Recarregar
            </a>
          )}
        </div>
      )}
      {modo === 'lancar' && !pedidoId && !avulsa && (erros.pedidoCompraId || confirmaAvulsa) && <Painel titulo="Vínculo com pedido">
        <p id="nota-pedido-aviso" className="text-sm text-atencao">{erros.pedidoCompraId}</p>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="pedidoCompraId" value="avulsa" checked={confirmaAvulsa} disabled={!!bloqueio}
            aria-describedby={erros.pedidoCompraId ? 'nota-pedido-aviso' : undefined}
            onChange={e => setConfirmaAvulsa(e.target.checked)} />
          Confirmo que esta nota é avulsa
        </label>
        <Link href={`${base}/pedidos`} className={LINK_DE_TEXTO}>Abrir pedidos de compra</Link>
      </Painel>}

      <fieldset disabled={!!bloqueio} className="min-w-0 space-y-4">
        <Painel titulo="A nota">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              {/*
                Decisão 522: o botão fica fora do rótulo (dentro dele, o toque passaria ao campo). `-my-3` em todo tamanho: ao lado de
                "Fornecedor" (duas colunas a partir de 640 px), o botão de 44 px do toque não pode deixar esta linha mais alta.
              */}
              <div className="mb-1.5 flex items-center gap-1">
                <label htmlFor={`${idBase}-lojaId`} className={ROTULO_EM_LINHA}>
                  Loja que recebeu
                </label>
                <PontoDeAjuda ponto="loja" className="-my-3" />
              </div>
              <select
                id={`${idBase}-lojaId`}
                name={pedidoId ? undefined : 'lojaId'}
                disabled={!!pedidoId}
                defaultValue={inicial.lojaId}
                className={`${CAMPO} pr-8`}
                aria-invalid={!!erros.lojaId}
                aria-describedby={erros.lojaId ? `${idBase}-lojaId-erro` : undefined}
              >
                {opcoes.lojas.length !== 1 && <option value="">Escolha a loja</option>}
                {opcoes.lojas.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.nome}
                    {l.ativa ? '' : ' (desativada)'}
                  </option>
                ))}
              </select>
              <Erro id={`${idBase}-lojaId-erro`} texto={erros.lojaId} />
            </div>
            <div>
              <label htmlFor={`${idBase}-fornecedorId`} className={ROTULO}>
                Fornecedor
              </label>
              <select
                id={`${idBase}-fornecedorId`}
                name={pedidoId ? undefined : 'fornecedorId'}
                disabled={!!pedidoId}
                defaultValue={inicial.fornecedorId}
                className={`${CAMPO} pr-8`}
                aria-invalid={!!erros.fornecedorId}
                aria-describedby={erros.fornecedorId ? `${idBase}-fornecedorId-erro` : undefined}
              >
                <option value="">Escolha o fornecedor</option>
                {opcoes.fornecedores.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nome}
                    {f.ativo ? '' : ' (desativado)'}
                  </option>
                ))}
              </select>
              <Erro id={`${idBase}-fornecedorId-erro`} texto={erros.fornecedorId} />
              {novoFornecedor ? (
                <Link href={`${novoFornecedor}?volta=${encodeURIComponent(caminhoDaVolta)}`} onClick={guardarOQueFoiPreenchido} className={`${LINK_DE_TEXTO} mt-1.5 inline-flex min-h-0 items-center [@media(pointer:coarse)]:min-h-11`}>
                  Fornecedor novo: cadastrar
                </Link>
              ) : (
                <p className={AJUDA}>Fornecedor que não está na lista: peça a quem cuida das compras para cadastrar.</p>
              )}
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
              <div>
                <label htmlFor={`${idBase}-numero`} className={ROTULO}>
                  Número da nota
                </label>
                <input
                  id={`${idBase}-numero`}
                  name="numero"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={LIMITES_DA_NOTA.numero}
                  defaultValue={inicial.numero}
                  className={`${CAMPO} tabular-nums`}
                  aria-invalid={!!erros.numero}
                  aria-describedby={erros.numero ? `${idBase}-numero-erro` : undefined}
                />
              </div>
              <div>
                <label htmlFor={`${idBase}-serie`} className={ROTULO}>
                  Série <span className="font-normal text-suave">(se tiver)</span>
                </label>
                <input
                  id={`${idBase}-serie`}
                  name="serie"
                  autoComplete="off"
                  maxLength={LIMITES_DA_NOTA.serie}
                  defaultValue={inicial.serie}
                  className={`${CAMPO} tabular-nums`}
                  aria-invalid={!!erros.serie}
                />
              </div>
              <div className="col-span-2 -mt-2">
                <Erro id={`${idBase}-numero-erro`} texto={erros.numero ?? erros.serie} />
                {estado?.duplicadaId && (
                  <Link href={`${base}/${estado.duplicadaId}`} className={`${LINK_DE_TEXTO} mt-1.5 inline-block`}>
                    Abrir a nota já lançada
                  </Link>
                )}
              </div>
            </div>
            <div>
              {/* Decisão 522: ao lado de "Número da nota" (duas colunas a partir de 640 px), o mesmo `-my-3` da loja. */}
              <div className="mb-1.5 flex items-center gap-1">
                <label htmlFor={`${idBase}-data`} className={ROTULO_EM_LINHA}>
                  Data da nota
                </label>
                <PontoDeAjuda ponto="data" className="-my-3" />
              </div>
              <CampoData
                id={`${idBase}-data`}
                name="data"
                defaultValue={/^\d{4}-\d{2}-\d{2}$/.test(inicial.data) ? formatarData(inicial.data) : inicial.data}
                onChange={(e) => setDataDigitada(mascararData(e.target.value))}
                aria-invalid={!!erros.data}
                aria-describedby={`${idBase}-data-ajuda${erros.data && !fechadoDaData ? ` ${idBase}-data-erro` : ''}${fechadoDaData ? ` ${idBase}-periodo-fechado` : ''}`}
              />
              <p id={`${idBase}-data-ajuda`} className={AJUDA}>
                A data impressa na nota (dd/mm/aaaa, até {formatarData(hoje)}).{temData ? '' : ' É ela que diz qual compra é a mais nova.'}
              </p>
              <Erro id={`${idBase}-data-erro`} texto={fechadoDaData ? undefined : erros.data} />
            </div>
            {fechadoDaData && !avisoNoTopo && (
              <div className="sm:col-span-2">
                <AvisoDoPeriodoFechado
                  id={`${idBase}-periodo-fechado`}
                  rolar={dataDigitada !== inicial.data || !!erros.data}
                  periodo={fechadoDaData}
                  href={periodos.href}
                  frase="Uma nota com essa data não entra."
                  alternativa="Ou lance com a data de hoje, se a compra entrou agora."
                />
              </div>
            )}
          </div>
        </Painel>

        {/* Decisão 522: o que fica é o que se digita (o total da linha); a conta do preço por unidade mora no ponto "itens". */}
        <Painel titulo="Itens" semRespiro acessorio={<PontoDeAjuda ponto="itens" />}>
          <p className="border-b border-linha px-4 py-3 text-[12px] leading-relaxed text-suave sm:px-5">
            Valor do item = o <strong className="font-semibold text-texto">total da linha</strong> na nota.{temItens ? '' : ' O preço por kg, L ou un sai da conta, com o frete rateado.'}
          </p>
          {erros.itens && (
            <p id={`${idBase}-itens`} className="border-b border-linha px-4 py-3 text-[13px] text-erro sm:px-5">
              {erros.itens}
            </p>
          )}
          <div
            aria-hidden
            className="hidden grid-cols-[minmax(0,1fr)_11rem_5.5rem_7.5rem_2.75rem] gap-2 border-b border-linha bg-forte px-5 py-2 text-[12px] font-semibold text-suave md:grid"
          >
            <span>Insumo</span>
            <span>Embalagem</span>
            <span className="text-right">Quantidade</span>
            <span className="text-right">Valor do item</span>
            <span />
          </div>
          <ul className="divide-y divide-linha">
            {linhas.map((l, n) => {
              const c = conta.linhas[n];
              const ins = c?.ins;
              const erro = erros[`item-${n}`];
              const u = ins ? UNIDADES[ins.unidade] : null;
              return (
                <li key={l.chave} className="px-4 py-3 sm:px-5">
                  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.75rem] gap-2 md:grid-cols-[minmax(0,1fr)_11rem_5.5rem_7.5rem_2.75rem] md:items-center">
                    <div className="col-span-2 md:col-span-1">
                      <label htmlFor={`${idBase}-item-${n}`} className="sr-only">
                        Insumo do item {n + 1}
                      </label>
                      <select
                        id={`${idBase}-item-${n}`}
                        name="item_insumo"
                        value={l.insumoId}
                        onChange={(e) => mudar(l.chave, { insumoId: e.target.value })}
                        className={`${CAMPO} pr-8`}
                        aria-invalid={!!erro}
                        aria-describedby={erro ? `${idBase}-item-${n}-erro` : undefined}
                      >
                        <option value="">Escolha o insumo</option>
                        {opcoes.insumos.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.nome}
                            {i.ativo ? '' : ' (desativado)'}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setLinhas((ls) => (ls.length === 1 ? [{ ...VAZIA, chave: proxima.current++ }] : ls.filter((x) => x.chave !== l.chave)));
                        saida.aoMudar();
                      }}
                      aria-label={`Tirar ${ins?.nome ?? `o item ${n + 1}`} da nota`}
                      className={classeDeBotao('fantasma', 'px-3 md:order-last')}
                    >
                      <Trash2 size={16} aria-hidden />
                    </button>
                    <div className="col-span-3 md:col-span-1">
                      <label htmlFor={`${idBase}-item-${n}-emb`} className="sr-only">
                        Embalagem do item {n + 1}
                      </label>
                      <select
                        id={`${idBase}-item-${n}-emb`}
                        name="item_embalagem"
                        value={l.embalagem}
                        onChange={(e) => mudar(l.chave, { embalagem: e.target.value })}
                        className={`${CAMPO} pr-8`}
                      >
                        {ins ? (
                          <>
                            <option value={EMBALAGEM_PADRAO}>Padrão · {formatarQuantidade(ins.conteudoMilesimos, ins.unidade)}</option>
                            {ins.embalagens
                              .filter((e) => e.ativo || l.embalagem === `${PREFIXO_DA_EMBALAGEM}${e.id}`)
                              .map((e) => (
                                <option key={e.id} value={`${PREFIXO_DA_EMBALAGEM}${e.id}`}>
                                  {e.nome} · {formatarQuantidade(e.conteudoMilesimos, ins.unidade)}
                                </option>
                              ))}
                            <option value={A_GRANEL}>A granel (por {u!.sigla})</option>
                          </>
                        ) : (
                          <option value={EMBALAGEM_PADRAO}>Embalagem</option>
                        )}
                      </select>
                    </div>
                    <div className="col-span-1">
                      <label htmlFor={`${idBase}-item-${n}-qtd`} className="mb-1 block text-[12px] text-suave md:sr-only">
                        {l.embalagem === A_GRANEL && u ? `Quantos ${u.sigla}` : 'Quantas embalagens'}
                      </label>
                      <input
                        id={`${idBase}-item-${n}-qtd`}
                        name="item_quantidade"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder={l.embalagem === A_GRANEL && u ? u.sigla : 'Qtd.'}
                        value={l.quantidade}
                        onChange={(e) => mudar(l.chave, { quantidade: e.target.value })}
                        className={`${CAMPO} text-right tabular-nums`}
                      />
                    </div>
                    <div className="col-span-2 md:col-span-1">
                      <label htmlFor={`${idBase}-item-${n}-valor`} className="mb-1 block text-[12px] text-suave md:sr-only">
                        Valor do item (R$)
                      </label>
                      <input
                        id={`${idBase}-item-${n}-valor`}
                        name="item_valor"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="R$"
                        value={l.valor}
                        onChange={(e) => mudar(l.chave, { valor: e.target.value })}
                        className={`${CAMPO} text-right tabular-nums`}
                      />
                    </div>
                  </div>
                  {ins && (
                    <p className="mt-1.5 text-[12px] tabular-nums text-suave" aria-live="polite">
                      {c.quantidade ? `${formatarQuantidade(c.quantidade, ins.unidade)}` : `Medido em ${u!.nome.toLowerCase()}`}
                      {c.custo ? (
                        <>
                          {' · '}
                          <span className="font-semibold text-texto">{formatarCusto(c.custo, ins.unidade)}</span>
                          {conta.frete ? ' com frete' : ''}
                        </>
                      ) : null}
                      {/* Decisão 523: o custo de agora só chega a quem vê custo de compra; sem ele, a linha fica com a conta do que se digita. */}
                      {ins.custo !== undefined && (
                        <>
                          {' · hoje '}
                          {ins.custo ? formatarCusto(ins.custo, ins.unidade) : 'sem custo informado'}
                        </>
                      )}
                    </p>
                  )}
                  <Erro id={`${idBase}-item-${n}-erro`} texto={erro} />
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-linha px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setLinhas((ls) => [...ls, { ...VAZIA, chave: proxima.current++ }]);
                  saida.aoMudar();
                }}
                disabled={linhas.length >= LIMITES_DA_NOTA.itens}
                className={classeDeBotao('secundario')}
              >
                Adicionar item
              </button>
              {novoInsumo ? (
                <AtalhoNovoInsumo href={novoInsumo} aoSair={guardarOQueFoiPreenchido} />
              ) : (
                <span className="text-[12px] text-suave">Insumo que falta: peça a quem cuida dos insumos.</span>
              )}
            </div>
            <p className="text-sm tabular-nums">
              <span className="text-suave">Itens: </span>
              <span className="font-semibold">{formatarDinheiro(conta.soma)}</span>
            </p>
          </div>
        </Painel>

        {/* Decisão 522: o card fala do frete e do total juntos, então mora no cabeçalho do painel (a região são os dois campos e a conta). */}
        <Painel titulo="Frete e total" acessorio={<PontoDeAjuda ponto="frete" />}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`${idBase}-frete`} className={ROTULO}>
                Frete da nota <span className="font-normal text-suave">(se tiver)</span>
              </label>
              <input
                id={`${idBase}-frete`}
                name="frete"
                inputMode="decimal"
                autoComplete="off"
                placeholder="R$"
                value={frete}
                onChange={(e) => setFrete(e.target.value)}
                className={`${CAMPO} text-right tabular-nums`}
                aria-invalid={!!erros.frete}
                aria-describedby={[temFrete ? '' : `${idBase}-frete-ajuda`, erros.frete ? `${idBase}-frete-erro` : ''].filter(Boolean).join(' ') || undefined}
              />
              {!temFrete && (
                <p id={`${idBase}-frete-ajuda`} className={AJUDA}>
                  Dividido entre os itens pelo valor de cada um; entra no custo.
                </p>
              )}
              <Erro id={`${idBase}-frete-erro`} texto={erros.frete} />
            </div>
            <div>
              <label htmlFor={`${idBase}-total`} className={ROTULO}>
                Total da nota
              </label>
              <input
                id={`${idBase}-total`}
                name="total"
                inputMode="decimal"
                autoComplete="off"
                placeholder="R$"
                value={total}
                onChange={(e) => setTotal(e.target.value)}
                className={`${CAMPO} text-right tabular-nums`}
                aria-invalid={!!erros.total}
                aria-describedby={`${idBase}-total-conta${erros.total ? ` ${idBase}-total-erro` : ''}`}
              />
              <p id={`${idBase}-total-conta`} className="mt-1.5 text-[12px] tabular-nums text-suave" aria-live="polite">
                {formatarDinheiro(conta.soma)} + {formatarDinheiro(conta.frete ?? 0)} de frete = {formatarDinheiro(conta.soma + (conta.frete ?? 0))}
                {diferenca === null ? (
                  ''
                ) : diferenca === 0 ? (
                  <span className="font-semibold text-ok"> · confere com a nota</span>
                ) : (
                  <span className="font-semibold text-atencao"> · diferença de {formatarDinheiro(Math.abs(diferenca))}</span>
                )}
              </p>
              <Erro id={`${idBase}-total-erro`} texto={erros.total} />
            </div>
          </div>
        </Painel>

        {previa && (
          <div ref={refDaPrevia} className="scroll-mt-20">
            <PreviaDoImpacto previa={previa} />
          </div>
        )}
      </fieldset>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
        <Link href={cancelar} className={classeDeBotao('fantasma')}>
          Cancelar
        </Link>
        <Enviar intencao="conferir" variante="secundario" disabled={!!bloqueio}>
          {previa ? 'Conferir de novo' : 'Conferir o impacto'}
        </Enviar>
        <Enviar intencao="lancar" variante="primario" disabled={!!bloqueio}>
          {modo === 'editar' ? 'Salvar alterações' : avulsa ? 'Lançar nota avulsa' : 'Lançar nota'}
        </Enviar>
      </div>
      {bloqueio && <p className="text-right text-[13px] text-suave">{bloqueio}</p>}
    </FormularioComAcao>
  );
}
