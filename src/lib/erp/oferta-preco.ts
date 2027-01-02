import { createHash } from 'node:crypto';
import { z } from 'zod';
import { lerGradeCardapio } from '@/lib/integracoes/core/grade-cardapio';
import { custoDaVitrine } from './cardapio-preco';
import type { ContextoDoParceiro } from './contexto-base';
import { obterFichaComCanais } from './fichas';
import { prepararVinculos } from './oferta-ficha-integrada';
import { precoEmCentavos, transicaoRascunho, type BaseOfertaPreco, type EventoRascunho } from './oferta-preco-campos';
import { pode } from './permissoes';
import { entradaParaTela } from './preco-campos';
import { ehDeadlock, ehErroDeUnicidade, ErroDeTenant, type ClienteDoParceiro } from './tenant';

const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const chave = z.string().regex(/^[a-f0-9]{64}$/);
const contrato = z.strictObject({
  oferta: chave, vitrine: chave, revisao: chave, anterior: z.string().min(1).max(64).nullable(),
  acao: z.enum(['SALVAR', 'APROVAR', 'REVERTER']), preco: z.string().min(1).max(20),
});

// Uma base local de testes e um tenant sintético são obrigatórios para o
// ensaio. A aplicação publicada recebe apenas o simulador sem persistência.
function laboratorio(ctx: ContextoDoParceiro) {
  const url = process.env.ERP_DB_TESTE;
  if (!url || url !== process.env.DATABASE_URL || !ctx.parceiro.slug.startsWith('teste-')) return false;
  try {
    const banco = new URL(url);
    return ['postgresql:', 'postgres:'].includes(banco.protocol) && ['localhost', '127.0.0.1'].includes(banco.hostname)
      && ctx.podeEscrever && !ctx.cliente.somenteLeitura && !ctx.bloqueio && !!ctx.sessao.autorNome.trim()
      && pode(ctx.alcance, 'precos.editar');
  } catch { return false; }
}

async function historico(tx: ClienteDoParceiro, revisao: string) {
  const eventos = await tx.historicoAlteracao.findMany({
    where: { entidade: 'RascunhoPrecoOferta', entidadeId: revisao },
    orderBy: [{ ocorridoEm: 'desc' }, { id: 'desc' }], take: 20,
    select: { id: true, acao: true, depois: true, ocorridoEm: true },
  });
  return eventos.map(({ id, acao, depois, ocorridoEm }): EventoRascunho => {
    const preco = z.object({ precoIfood: z.number().int().positive() }).parse(depois).precoIfood;
    return { id, acao: contrato.shape.acao.parse(acao), preco, quando: ocorridoEm.toISOString() };
  });
}

type Simulacao = { base: BaseOfertaPreco; revisao: string; laboratorio: boolean; historico: EventoRascunho[] };
type Filtros = { vitrine?: string | string[]; oferta?: string | string[] };

export async function precificarOferta(ctx: ContextoDoParceiro, loja: string | null | undefined, filtros: Filtros) {
  if (ctx.parceiro.id !== ctx.cliente.parceiroId || !ctx.sessao.userId.trim() || ctx.parceiro.status !== 'ATIVO' ||
      !pode(ctx.alcance, 'precos.ver') || !pode(ctx.alcance, 'integracao.ver') || !pode(ctx.alcance, 'fichas.ver')) return null;
  const grade = await lerGradeCardapio(ctx, filtros.vitrine, loja);
  if (!grade.vitrines.length) return null;
  if (grade.capturaRejeitada) return { grade, linha: null, pendencia: null, simulacao: null };
  const revisaoVinculos = await prepararVinculos(ctx, loja, grade);
  const oferta = filtros.oferta === undefined
    ? grade.linhas.find(l => l.ficha && !l.pendente && l.contexto === 'Padrão')?.chave ?? grade.linhas[0]?.chave
    : filtros.oferta;
  const candidatas = grade.linhas.filter(l => l.chave === oferta);
  const linha = candidatas.length === 1 ? candidatas[0] : null;
  const saida = (pendencia: string | null, simulacao: Simulacao | null = null) => ({ grade, linha, pendencia, simulacao });
  if (!grade.selecionada) return saida('Escolha uma vitrine.');
  if (!grade.observadoEm) return saida('Ainda não há captura disponível para esta vitrine.');
  if (!linha || !linha.financeiro || linha.pendente) return saida('Confira a identificação da oferta no Cardápio integrado.');
  if (linha.contexto !== 'Padrão') return saida('Somente o contexto padrão tem custo iFood conferido.');
  if (!linha.ficha) return saida('Vincule a oferta a uma ficha para calcular o custo e simular o preço.');
  const decisao = revisaoVinculos?.decisoes.find(d => d.oferta === linha.chave);
  if (decisao?.incompleta || decisao?.revisar) return saida('Revise a ficha e a composição desta oferta.');
  // A grade também valida o vínculo da oferta para quem só pode consultar.
  // O vínculo legado exige um produto geral, já a ficha vinculada diretamente
  // pode não ter preço interno cadastrado ainda.
  const direto = !!(linha.vinculoDaOferta || decisao);
  const ambiguo = 'O produto vinculado não tem um custo inequívoco por canal.';
  if (!direto && !Object.hasOwn(linha.financeiro, 'interno')) return saida(ambiguo);
  const fichaId = linha.ficha.id;
  const leitura = await ctx.cliente.transacao(async tx => {
    // A unicidade e a leitura do custo precisam compartilhar a mesma visão.
    // Contar também os inativos, pois o motor da ficha considera a linha geral.
    const produtos = await tx.produtoVenda.findMany({
      where: { fichaId, marcaId: null }, select: { id: true, ativo: true }, take: 2,
    });
    if (produtos.length > 1 || produtos[0]?.ativo === false || (!direto && !produtos.length)) return null;
    return { produtoId: produtos[0]?.id ?? null, detalhe: await obterFichaComCanais(tx, fichaId, { verPrecos: true }) };
  }, { repetivel: true });
  if (!leitura) return saida(ambiguo);
  const { detalhe } = leitura;
  if (!detalhe?.ficha.itens.length || !detalhe.canais) return saida('Complete a receita da ficha para simular.');
  const custo = custoDaVitrine(ctx.parceiro.id, detalhe.ficha.versao, detalhe);
  if (!custo?.ofertado) return saida('Verifique o custo e a oferta do canal iFood na ficha.');
  const interno = detalhe.canais.cmv.find(c => c.canal === 'IFOOD')?.precoCentavos ?? null;
  const base: BaseOfertaPreco = { entrada: entradaParaTela(custo.entrada), cortes: custo.cortes, metaBp: custo.metaBp,
    atual: precoEmCentavos(linha.financeiro.preco), interno };
  const revisao = hash([ctx.parceiro.id, ctx.sessao.userId, grade.selecionada, grade.observadoEm, linha.chave, linha.ficha.id,
    decisao?.versao, leitura.produtoId, custo.fichaRevisao, custo.impressaoDosCustos, custo.impressaoDosPrecos,
    base.atual, interno, custo.metaBp, custo.cortes, custo.entrada.taxa]);
  const lab = laboratorio(ctx);
  return saida(null, { base, revisao, laboratorio: lab, historico: lab ? await historico(ctx.cliente, revisao) : [] });
}
export type DadosPrecoOferta = NonNullable<Awaited<ReturnType<typeof precificarOferta>>>;

export async function decidirRascunho(ctx: ContextoDoParceiro, loja: string | null | undefined, pedido: unknown) {
  const falha = { ok: false as const, mensagem: 'Acesso, oferta ou rascunho mudou. Recarregue e confira o preço.' };
  const entrada = contrato.safeParse(pedido);
  if (!entrada.success || !laboratorio(ctx)) return falha;
  const p = entrada.data;
  const oferta = await precificarOferta(ctx, loja, p);
  const s = oferta?.simulacao;
  if (!s?.laboratorio || s.revisao !== p.revisao || oferta?.grade.selecionada !== p.vitrine || oferta.linha?.chave !== p.oferta) return falha;
  try {
    return await ctx.cliente.transacao(async tx => {
      await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${'erp:preco:' + s.revisao}, 0))::text AS trava`;
      const anterior = (await historico(tx, s.revisao))[0];
      const evento = transicaoRascunho(s.base, p, anterior);
      if (!evento) return falha;
      await tx.historicoAlteracao.create({ data: {
        parceiroId: tx.parceiroId, entidade: 'RascunhoPrecoOferta', entidadeId: s.revisao,
        autorNome: ctx.sessao.autorNome, acao: evento.acao, depois: { precoIfood: evento.preco },
        ocorridoEm: new Date(Math.max(Date.now(), anterior ? Date.parse(anterior.quando) + 1 : 0)),
      } });
      return { ok: true as const, historico: await historico(tx, s.revisao) };
    });
  } catch (e) {
    if (e instanceof ErroDeTenant || ehDeadlock(e) || ehErroDeUnicidade(e)) return falha;
    throw e;
  }
}
