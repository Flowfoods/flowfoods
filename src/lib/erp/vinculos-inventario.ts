import { ofertaDoInventario as oferta } from './oferta-inventario';
import { createHash } from 'node:crypto';
import type { VinculoInventarioCatalog } from '@prisma/client';
import { z } from 'zod';
import { comInventarioParaVinculo, consultarComInventario, type CapturaCatalog } from '@/lib/integracoes/core/inventario-salvo';
import type { ContextoDoParceiro } from './contexto-base';
import { criterioProdutoFichaIfood } from './ofertas-catalog-fichas';
import { pode } from './permissoes';
import { previaInventario } from './previa-inventario';
import { checkVioladoDe, ehDeadlock, ehErroDeUnicidade, ErroDeTenant, type ClienteDoParceiro } from './tenant';

export type EstadoDaOferta = {
  versao: number;
  vinculado: number | null;
  desatualizado: boolean;
  geridoNaOferta?: boolean;
  historico: { autor: string; quando: string; produto: string | null; ficha: string | null }[];
};

const escolha = z.strictObject({
  revisao: z.string().regex(/^[a-f0-9]{64}$/), chave: z.string().regex(/^(0|[1-9]\d{0,8})-(0|[1-9]\d{0,8})$/),
  versao: z.int().min(0).max(2147483646), produto: z.int().nonnegative().nullable(), confirmado: z.literal(true),
});
export type EscolhaDeVinculo = z.infer<typeof escolha>;
const hash = (dados: unknown) => createHash('sha256').update(JSON.stringify(dados)).digest('hex');

function editavel(ctx: ContextoDoParceiro, lojaId: string) {
  return ctx.alcance.nivel === 'FLOWFOODS' && ctx.podeEscrever && !ctx.cliente.somenteLeitura && ctx.bloqueio === null
    && !!ctx.sessao.userId.trim() && !!ctx.sessao.autorNome.trim() && pode(ctx.alcance, 'fichas.editar', { lojaId });
}

async function candidatos(tx: ClienteDoParceiro, salvo: CapturaCatalog, modulo: string, autor: string) {
  const elegiveis = await tx.produtoVenda.findMany({
    where: criterioProdutoFichaIfood(salvo.marcaId),
    select: { id: true, nome: true, marcaId: true, codigoExterno: true, fichaId: true,
      ficha: { select: { nome: true, atualizadoEm: true } } },
    orderBy: [{ nome: 'asc' }, { id: 'asc' }],
  });
  // A posição só vale dentro desta projeção exata. Cada oferta tem sua própria
  // versão para que uma confirmação não descarte os rascunhos das demais.
  const revisao = hash([autor, tx.parceiroId, modulo, salvo.origemSha256, salvo.autorizacaoId, salvo.dados, elegiveis]);
  return { elegiveis, revisao };
}

// Decisões do item principal são exclusivas entre a Central e a grade.
// A versão mais recente é por ocorrência. Uma opção tem identidade própria.
async function geridosNaGrade(tx: ClienteDoParceiro, moduloId: string, itemId?: string) {
  const atuais = await tx.ocorrenciaCatalogFicha.findMany({
    where: { moduloId, contexto: 'DEFAULT', opcaoId: null, ...(itemId && { itemId }) },
    distinct: ['chave'], orderBy: [{ chave: 'asc' }, { versao: 'desc' }],
    select: { itemId: true, fichaId: true },
  });
  return new Set(atuais.filter(d => d.fichaId).map(d => d.itemId));
}

export async function carregarRevisao(ctx: ContextoDoParceiro, modulo: string) {
  return consultarComInventario(ctx, modulo, async (tx, salvo) => {
    const { elegiveis, revisao } = await candidatos(tx, salvo, modulo, ctx.sessao.userId);
    const produtos = elegiveis.map(p => ({
      nome: p.nome, codigo: p.codigoExterno, ficha: p.ficha.nome, daMarca: p.marcaId !== null,
    }));
    const previa = previaInventario(salvo.dados);
    const eventos = await tx.vinculoInventarioCatalog.findMany({
      where: { moduloId: modulo }, orderBy: [{ itemId: 'asc' }, { versao: 'desc' }],
    });
    const porItem = new Map<string, VinculoInventarioCatalog[]>();
    for (const evento of eventos) {
      const lista = porItem.get(evento.itemId) ?? [];
      lista.push(evento);
      porItem.set(evento.itemId, lista);
    }
    const geridos = await geridosNaGrade(tx, modulo);
    const estados: Record<string, EstadoDaOferta> = {};
    for (const { chave } of previa.itens) {
      const atual = oferta(salvo, chave)!;
      const lista = porItem.get(atual.itemId) ?? [];
      const ultimo = lista[0];
      const indice = !atual.bloqueada && ultimo?.produtoId && ultimo.assinatura === atual.assinatura
        ? elegiveis.findIndex(p => p.id === ultimo.produtoId && p.fichaId === ultimo.fichaId) : -1;
      estados[chave] = {
        ...(geridos.has(atual.itemId) && { geridoNaOferta: true }),
        versao: ultimo?.versao ?? 0, vinculado: indice < 0 ? null : indice,
        desatualizado: !!ultimo?.produtoId && indice < 0,
        historico: lista.map(e => ({
          autor: e.autorNome, quando: e.criadoEm.toISOString(), produto: e.produtoNome, ficha: e.fichaNome,
        })),
      };
    }
    return { salvo, previa, produtos, revisao, estados, editavel: editavel(ctx, salvo.lojaId) };
  });
}

const recusar = () => ({ ok: false, mensagem: 'Confira o acesso, a oferta e a ficha. Atualize a página antes de confirmar novamente.' });
class RevisaoAlterada extends Error {}

export async function confirmarVinculo(ctx: ContextoDoParceiro, moduloId: string, entrada: unknown) {
  const pedido = escolha.safeParse(entrada);
  if (!pedido.success) return recusar();
  const { revisao, chave, versao, produto } = pedido.data;
  const { userId, autorNome } = ctx.sessao;
  try {
    return await comInventarioParaVinculo(ctx, moduloId, async (tx, salvo) => {
      if (!editavel(ctx, salvo.lojaId)) return recusar();
      const alvo = oferta(salvo, chave);
      if (!alvo || (alvo.bloqueada && produto !== null)) return recusar();
      const opcoes = await candidatos(tx, salvo, moduloId, userId);
      if (opcoes.revisao !== revisao) return recusar();
      const selecionado = produto === null ? null : opcoes.elegiveis[produto];
      if (selecionado === undefined) return recusar();
      const { itemId, assinatura } = alvo;
      if (selecionado && (await geridosNaGrade(tx, moduloId, itemId)).has(itemId)) {
        return { ok: false, mensagem: 'A oferta já tem uma ficha no Cardápio integrado. Revise o vínculo lá.' };
      }
      const ultimo = await tx.vinculoInventarioCatalog.findFirst({
        where: { moduloId, itemId }, orderBy: { versao: 'desc' },
      });
      const produtoId = selecionado?.id ?? null;
      const fichaId = selecionado?.fichaId ?? null;
      const atual = ultimo?.versao ?? 0;
      const mesmo = ultimo && ultimo.produtoId === produtoId && ultimo.fichaId === fichaId && ultimo.assinatura === assinatura;
      if (versao !== atual && !(mesmo && atual === versao + 1 && ultimo.autorId === userId
          && ultimo.autorizacaoId === salvo.autorizacaoId)) return recusar();
      if (mesmo) return { ok: true, mensagem: produtoId ? 'Vínculo já confirmado.' : 'Vínculo já removido.' };
      if (!selecionado && !ultimo?.produtoId) return recusar();

      await tx.vinculoInventarioCatalog.create({
        data: {
          parceiroId: tx.parceiroId, moduloId, autorizacaoId: salvo.autorizacaoId, itemId, versao: atual + 1,
          assinatura, produtoId, fichaId, produtoNome: selecionado?.nome ?? null, fichaNome: selecionado?.ficha.nome ?? null,
          autorId: userId, autorNome,
        },
      });
      // O gatilho já travou produto, ficha e canal. Se outra transação mudou
      // a seleção enquanto aguardávamos a trava, desfaça também o evento.
      if (selecionado && (await candidatos(tx, salvo, moduloId, userId)).revisao !== revisao) {
        throw new RevisaoAlterada();
      }
      return { ok: true, mensagem: produtoId ? 'Vínculo confirmado no ERP.' : 'Vínculo removido. Oferta devolvida à revisão.' };
    }) ?? recusar();
  } catch (erro) {
    if (erro instanceof RevisaoAlterada || erro instanceof ErroDeTenant || ehErroDeUnicidade(erro)
        || ehDeadlock(erro) || checkVioladoDe(erro)) return recusar();
    throw erro;
  }
}
