/** Simulação interna. Só as chaves selecionadas voltam da tela. O chamador
 * reconstrói o acesso, a leitura C4 e os custos antes de simular um aceite. */
import { createHash } from 'node:crypto';
import type { revisarOcorrencias } from './ocorrencias-catalog';
import type { CustoPorCanal } from './canais';
import type { obterFichaComCanais } from './fichas';
import { cmvDoCanal, porcentagemDoCmv, type CmvDoCanal } from './cmv-produto-campos';
import { formatarReaisComSinal, impressaoDosCustos, type EntradaDoCanal } from './preco-campos';
import { formatarFracao, formatarPontosBase } from './unidades';
import { pode, type Alcance } from './permissoes';

type Revisao = NonNullable<Awaited<ReturnType<typeof revisarOcorrencias>>>;
type Ocorrencia = Revisao['linhas'][number];
type Origem = {
  parceiroId: string; lojaId: string; marcaId: string | null; merchantId: string;
  moduloId: string; autorizacaoId: string; catalogoId: string; grupoCatalogoId: string | null;
};
export type AcessoDePreco = {
  parceiroId: string; pessoaId: string; alcance: Alcance; podeEscrever: boolean;
  // Autorizações vigentes da sessão, incluindo a revisão da captura do usuário.
  vitrines: readonly (Origem & { revisao: string })[];
};
type Custo = {
  parceiroId: string; fichaId: string; fichaRevisao: string;
  entrada: EntradaDoCanal; metaBp: number | null; ofertado: boolean;
  cortes: CustoPorCanal['faixas']['IFOOD']; impressaoDosCustos: string; impressaoDosPrecos: string;
};
export type FonteDePreco = {
  origem: Origem; loja: string; vitrine: string;
  leitura: Pick<Revisao, 'revisao' | 'linhas' | 'candidatas'>;
  custos: readonly Custo[];
};
type Indicadores = {
  cmv: string | null; faixa: CmvDoCanal['farol']['faixa'];
  taxa: string | null; resultado: string | null;
};
export type LinhaDePreco = {
  id: string; nome: string; loja: string; vitrine: string; complemento: boolean;
  atual: number | null; sugerido: number | null; diferenca: number | null;
  custo: string | null; meta: string | null; antes: Indicadores; depois: Indicadores | null;
  pendencia: string | null; podeSimular: boolean;
};

// Detalhe e revisão da ficha obtidos juntos no laboratório. O preço manual
// participa do controle de versão, nunca substitui o preço visto na vitrine.
export function custoDaVitrine(
  parceiroId: string, fichaRevisao: string, detalhe: Awaited<ReturnType<typeof obterFichaComCanais>>,
): Custo | null {
  const canais = detalhe?.canais;
  if (!detalhe?.ficha.ativa || !canais || !fichaRevisao || !parceiroId) return null;
  const entradas = canais.entradas.filter(e => e.canal === 'IFOOD');
  if (entradas.length !== 1 || canais.impressaoDosCustos !== impressaoDosCustos(canais.entradas)) return null;
  return {
    parceiroId, fichaId: detalhe.ficha.id, fichaRevisao, entrada: entradas[0],
    metaBp: canais.metasDeCmv.IFOOD, ofertado: canais.ofertados.IFOOD, cortes: canais.faixas.IFOOD,
    impressaoDosCustos: canais.impressaoDosCustos, impressaoDosPrecos: canais.impressaoDosPrecos,
  };
}

function origemValida(ctx: AcessoDePreco, { origem: o, leitura }: FonteDePreco) {
  const loja = { lojaId: o.lojaId };
  return !!ctx.pessoaId.trim() && ctx.parceiroId === o.parceiroId &&
    [o.parceiroId, o.lojaId, o.merchantId, o.moduloId, o.autorizacaoId, o.catalogoId, leitura.revisao].every(v => v?.trim()) &&
    pode(ctx.alcance, 'integracao.ver', loja) && pode(ctx.alcance, 'fichas.ver', loja) && pode(ctx.alcance, 'precos.ver', loja) &&
    ctx.vitrines.some(v => v.parceiroId === o.parceiroId && v.lojaId === o.lojaId && v.marcaId === o.marcaId &&
      v.merchantId === o.merchantId && v.moduloId === o.moduloId && v.autorizacaoId === o.autorizacaoId &&
      v.catalogoId === o.catalogoId && v.grupoCatalogoId === o.grupoCatalogoId && v.revisao === leitura.revisao);
}

function indicadores(c: CmvDoCanal): Indicadores {
  const r = c.resultado;
  return {
    cmv: c.cmvBp ? porcentagemDoCmv(c.cmvBp) : null, faixa: c.farol.faixa,
    taxa: r.tipo === 'ok' ? formatarFracao(r.taxa) : null,
    resultado: r.tipo === 'ok' ? formatarReaisComSinal(r.valor) : null,
  };
}

function centavos(valor: number | null) {
  if (valor === null || valor < 0) return null;
  const n = Math.round(valor * 100);
  return Number.isSafeInteger(n) && n / 100 === valor ? n : null;
}

function calcular(ctx: AcessoDePreco, fonte: FonteDePreco, l: Ocorrencia): LinhaDePreco {
  const { origem, loja, vitrine, leitura } = fonte;
  const candidatas = leitura.candidatas.filter(f => f.id === l.fichaId);
  const ficha = candidatas.length === 1 ? candidatas[0] : null;
  const custos = fonte.custos.filter(c => c.parceiroId === origem.parceiroId && c.fichaId === l.fichaId);
  const custo = custos.length === 1 ? custos[0] : null;
  const atual = centavos(l.preco);
  // A revisão C4 não cobre mudanças de custo, meta, taxa ou configuração de venda.
  // A chave de seleção expira inclusive para alterações sem impacto no arredondamento.
  const id = createHash('sha256').update(JSON.stringify([
    ctx.pessoaId, origem, leitura.revisao, l.chave, l.versao, l.fichaId, ficha?.fichaRevisao, atual,
    loja, vitrine, l.nome, l.principal, l.grupo, l.complemento,
    custo?.impressaoDosCustos, custo?.impressaoDosPrecos, custo?.metaBp, custo?.cortes, custo?.ofertado,
    custo && impressaoDosCustos([custo.entrada]), custo?.entrada.taxa,
  ])).digest('hex');
  const nome = l.complemento ? [l.nome, l.principal, l.grupo].filter(Boolean).join(' · ') : l.nome;
  const base = { id, nome, loja, vitrine, complemento: l.complemento, atual };
  function pendente(pendencia: string): LinhaDePreco {
    return {
      ...base, pendencia, sugerido: null, diferenca: null, meta: null, custo: null, podeSimular: false,
      antes: { cmv: null, faixa: 'semDados', taxa: null, resultado: null }, depois: null,
    };
  }
  if (!loja.trim() || !vitrine.trim() || !l.nome.trim() || (l.complemento && (!l.principal?.trim() || !l.grupo?.trim()))) {
    return pendente('Identificação da oferta incompleta.');
  }
  if (l.montagem) return pendente('Montagem sem consumo próprio.');
  if (l.revisar) return pendente('Revise o vínculo com a ficha.');
  if (!l.fichaId || !ficha || !Number.isSafeInteger(l.versao) || l.versao < 1) return pendente('Sem ficha vinculada.');
  if (l.incompleta || ficha.incompleta) return pendente('Ficha incompleta.');
  if (!custo || !ficha.fichaRevisao || custo.fichaRevisao !== ficha.fichaRevisao ||
    !custo.impressaoDosCustos || custo.entrada.canal !== 'IFOOD') return pendente('Custo da versão atual indisponível.');
  if (!custo.ofertado) return pendente('Canal desativado na ficha.');
  // A falta de taxa no iFood não pode assumir a regra de um canal sem taxa.
  const entrada: EntradaDoCanal = { ...custo.entrada, taxa: custo.entrada.taxa ?? 'naoConfigurada' };
  const porPreco = (precoCentavos: number | null) => cmvDoCanal(entrada, {
    precoCentavos, metaBp: custo.metaBp, cortesDoFarol: custo.cortes,
  });
  const antes = porPreco(atual || null);
  if (!antes.fisico.completo || antes.fisico.valor.num <= 0n) return pendente('Confira os custos da receita e da embalagem.');
  const sugerido = antes.sugerido.tipo === 'ok' ? antes.sugerido.cardapio : null;
  const depois = sugerido === null ? null : porPreco(sugerido);
  const diferenca = sugerido === null || atual === null ? null : sugerido - atual;
  const pendencia = atual === null ? 'Preço atual indisponível.'
    : !atual ? 'Confira a oferta sem cobrança.'
    : custo.metaBp === null ? 'Falta a meta de CMV.'
    : !depois ? 'Sugestão indisponível.'
    : depois.resultado.tipo !== 'ok' ? 'Taxa do iFood pendente.'
    : !diferenca ? 'O preço já corresponde à sugestão.'
    : !ctx.podeEscrever || !pode(ctx.alcance, 'precos.editar', { lojaId: origem.lojaId }) ? 'Somente consulta.' : null;
  return {
    ...base, sugerido, diferenca, pendencia, podeSimular: !pendencia,
    custo: formatarFracao(antes.fisico.valor), meta: custo.metaBp === null ? null : formatarPontosBase(custo.metaBp),
    antes: indicadores(antes), depois: depois && indicadores(depois),
  };
}

// Uma linha por ocorrência. Nunca somar a opção ao preço de tabela do item.
function calcularLote(ctx: AcessoDePreco, fontes: readonly FonteDePreco[]) {
  const validas = fontes.filter(f => origemValida(ctx, f));
  const contagem = new Map<string, number>();
  for (const f of validas) for (const l of f.leitura.linhas) {
    contagem.set(l.chave, (contagem.get(l.chave) ?? 0) + 1);
  }
  const lote = validas.flatMap(f => f.leitura.linhas.flatMap(l => {
    if (l.contexto !== 'DEFAULT' || !l.chave.trim() || contagem.get(l.chave) !== 1) return [];
    return [{ linha: calcular(ctx, f, l), chave: l.chave, versao: l.versao, origem: f.origem, revisao: f.leitura.revisao }];
  }));
  // O identificador técnico não ajuda a pessoa a distinguir duas ofertas
  // homônimas. Sem distinção visível, mantenha as duas apenas para consulta.
  const rotulo = (l: LinhaDePreco) => [l.loja, l.vitrine, l.nome, l.complemento ? 'Complemento' : '']
    .join(' · ').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
  const ocorrencias = new Map<string, number>();
  for (const { linha } of lote) {
    const nome = rotulo(linha);
    ocorrencias.set(nome, (ocorrencias.get(nome) ?? 0) + 1);
  }
  for (const { linha } of lote) {
    if (ocorrencias.get(rotulo(linha)) !== 1) {
      linha.podeSimular = false;
      linha.pendencia = 'Há mais de uma oferta com a mesma identificação.';
    }
  }
  return lote;
}

export function previaDePrecos(ctx: AcessoDePreco, fontes: readonly FonteDePreco[]) {
  return calcularLote(ctx, fontes).map(r => r.linha);
}

/** Registro efêmero para o histórico da simulação. Sem gravação, action ou transporte. */
export function simularAprovacao(ctx: AcessoDePreco, fontes: readonly FonteDePreco[], ids: unknown, agora: Date) {
  if (!Array.isArray(ids) || !ids.length || !Number.isFinite(agora.getTime()) || new Set(ids).size !== ids.length) return null;
  const permitidos = new Map(calcularLote(ctx, fontes).map(r => [r.linha.id, r]));
  const decisoes = [];
  for (const id of ids) {
    const r = typeof id === 'string' && permitidos.get(id);
    if (!r || !r.linha.podeSimular) return null;
    decisoes.push({ ...r, origem: { ...r.origem } });
  }
  return {
    tipo: 'SIMULACAO' as const, promocao: 'NAO_VERIFICADA' as const, publicacao: false as const,
    pessoaId: ctx.pessoaId, instante: agora.toISOString(), decisoes,
  };
}
