import { camadasDoCanal } from './canal-campos';
import type { CortesDoFarol } from './cmv-faixas-campos';
import { cmvDoCanal, porcentagemDoCmv } from './cmv-produto-campos';
import { entradaDaTela, formatarReaisComSinal, lerPrecos, taxaDaEntrada, type EntradaEmTexto } from './preco-campos';
import { formatarFracao, formatarPontosBase } from './unidades';

export type BaseOfertaPreco = {
  entrada: EntradaEmTexto; cortes: CortesDoFarol | null; metaBp: number | null;
  atual: number | null; interno: number | null;
};

export function precoEmCentavos(reais: number | null | undefined) {
  if (reais == null || !Number.isFinite(reais) || reais < 0) return null;
  const centavos = Math.round(reais * 100);
  return Number.isSafeInteger(centavos) && centavos / 100 === reais ? centavos : null;
}
export const reais = (n: number | null) => n === null ? '—' : formatarFracao({ num: BigInt(n), den: 1n });
export const paraCampo = (n: number) => (n / 100).toFixed(2).replace('.', ',');

// Reutiliza o motor da ficha e do C5. O preço só muda no cenário em memória.
export function simularPrecoOferta(base: BaseOfertaPreco, digitado: string) {
  const e = entradaDaTela(base.entrada);
  if (e.canal === 'IFOOD' && e.taxa === null) e.taxa = 'naoConfigurada';
  const camadas = camadasDoCanal(e);
  const taxa = taxaDaEntrada(e);
  const calcular = (preco: number | null) => cmvDoCanal(e, {
    precoCentavos: preco !== null && preco > 0 ? preco : null,
    metaBp: base.metaBp, cortesDoFarol: base.cortes,
  });
  const antes = calcular(base.atual);
  const completo = antes.fisico.completo && antes.fisico.valor.num > 0n && camadas.daFicha.num > 0n;
  const sugerido = completo && antes.sugerido.tipo === 'ok' ? antes.sugerido.cardapio : null;
  const ler = lerPrecos({ [e.canal]: digitado });
  const preco = ler.ok ? ler.dados[e.canal] : null;
  const erro = !ler.ok ? ler.erros['preco-' + e.canal] ?? 'Preço inválido.' : null;
  const indicadores = (valor: number | null) => {
    if (!completo || !valor) return null;
    const conta = calcular(valor);
    const r = conta.resultado;
    return {
      cmv: conta.cmvBp ? porcentagemDoCmv(conta.cmvBp) : null, faixa: conta.farol.faixa,
      taxa: r.tipo === 'ok' ? formatarFracao(r.taxa) : null,
      contribuicao: r.tipo === 'ok' ? formatarReaisComSinal(r.valor) : null,
      margem: r.tipo === 'ok' ? porcentagemDoCmv(r.bp) : null,
      negativa: r.tipo === 'ok' && r.negativo,
    };
  };
  const delta = preco && base.atual ? preco - base.atual : null;
  const variacao = delta === null || !base.atual ? null : {
    valor: formatarReaisComSinal({ num: BigInt(delta), den: 1n }),
    percentual: porcentagemDoCmv({ num: BigInt(delta) * 10000n, den: BigInt(base.atual) }),
    seta: delta < 0 ? '↓' : delta > 0 ? '↑' : '=',
  };
  return {
    sugerido, preco, erro, variacao, completo,
    receita: camadas.insumosSemPreco.length || camadas.daFicha.num <= 0n ? null : formatarFracao(camadas.daFicha),
    embalagem: camadas.embalagensSemPreco.length ? null : formatarFracao(camadas.embalagensTotal),
    custo: completo ? formatarFracao(antes.fisico.valor) : null,
    meta: base.metaBp === null ? null : formatarPontosBase(base.metaBp),
    taxa: taxa === null ? null : formatarPontosBase(taxa),
    atual: indicadores(base.atual), interno: indicadores(base.interno), simulado: indicadores(preco),
  };
}

export type EtapaRascunho = 'SALVAR' | 'APROVAR' | 'REVERTER';
export type EventoRascunho = { id: string; acao: EtapaRascunho; preco: number; quando: string };
export type PedidoRascunho = {
  vitrine: string; oferta: string; revisao: string; anterior: string | null; acao: EtapaRascunho; preco: string;
};
export type AcaoRascunho = (pedido: PedidoRascunho) => Promise<
  { ok: false; mensagem: string } | { ok: true; historico: EventoRascunho[] }
>;

export function transicaoRascunho(base: BaseOfertaPreco, pedido: PedidoRascunho, anterior?: EventoRascunho) {
  if ((anterior?.id ?? null) !== pedido.anterior) return null;
  const conta = simularPrecoOferta(base, pedido.preco);
  if (!conta.preco || !conta.simulado?.contribuicao || conta.erro || conta.preco === base.atual) return null;
  if (pedido.acao === 'SALVAR') {
    if (anterior && anterior.acao !== 'REVERTER' && anterior.preco === conta.preco) return null;
  } else {
    if (!anterior || conta.preco !== anterior.preco || anterior.acao === 'REVERTER') return null;
    if (pedido.acao === 'APROVAR' && anterior.acao !== 'SALVAR') return null;
    if (pedido.acao !== 'APROVAR' && pedido.acao !== 'REVERTER') return null;
  }
  return { acao: pedido.acao, preco: conta.preco };
}
