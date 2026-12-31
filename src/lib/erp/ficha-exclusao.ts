import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { camposDoCmv } from './cmv-produto-campos';
import type { ContextoDoParceiro } from './contexto-base';
import { lerFotosDeApoio } from './ficha-fotos-campos';
import { compensarFotoUnificada, reciboExclusaoFicha, RecusaDaFicha, travarGrafoDeFichas, type ResultadoFicha } from './fichas';
import { recusaDaAcao } from './permissoes';
import { ehDeadlock, ErroDeTenant, type ClienteDoParceiro } from './tenant';

const CONFLITO = 'A ficha, o produto ou seus vínculos mudaram. Recarregue a página antes de confirmar.';
const NAO_ENCONTRADA = 'Ficha não encontrada. Talvez já tenha sido excluída.';
const ID = /^[a-z0-9]{1,64}$/i;
const digest = (valor: unknown) => createHash('sha256').update(JSON.stringify(valor)).digest('hex');

export type PreviaExclusaoFicha =
  | { permitida: false; motivo: string }
  | { permitida: true; revisao: string; produtoId: string | null; canais: number };

function bloqueio(ctx: ContextoDoParceiro) {
  if (!ctx.podeEscrever || ctx.cliente.somenteLeitura || ctx.parceiro.id !== ctx.cliente.parceiroId ||
      ctx.parceiro.status !== 'ATIVO' || !ctx.sessao.userId.trim() || !ctx.sessao.autorNome.trim()) {
    return 'Não há acesso para excluir esta ficha.';
  }
  return ctx.bloqueio ?? recusaDaAcao(ctx, 'fichas.ver') ?? recusaDaAcao(ctx, 'fichas.editar');
}

// A ficha é a raiz. Item de receita é parte dela. Já subfichas, produção,
// estoque e qualquer vínculo de catálogo, mesmo encerrado, impedem exclusão.
async function lerEstado(tx: ClienteDoParceiro, id: string) {
  return tx.fichaTecnica.findUnique({
    where: { id },
    select: {
      id: true, nome: true, tipo: true, ativa: true, origem: true, atualizadoEm: true, chaveEnvio: true,
      insumoProduzidoId: true, fotoArquivo: true, fotoMime: true, fotoBytes: true, fotosApoio: true,
      itens: { orderBy: { id: 'asc' }, select: { id: true, insumoId: true, subfichaId: true,
        quantidadeMilesimos: true, fatorCorrecaoMilesimos: true } },
      _count: { select: { usadaComoSub: true, ordensProducao: true, requisicoes: true, itensDeLista: true,
        vinculosInventarioCatalog: true, ocorrenciasCatalogFicha: true } },
      produtos: { take: 2, orderBy: { id: 'asc' }, select: {
        id: true, nome: true, marcaId: true, codigoExterno: true, origem: true, criadoEm: true, ativo: true,
        _count: { select: { embalagens: true, ofertasCatalog: true, vinculosInventarioCatalog: true } },
        canais: { orderBy: { id: 'asc' }, select: {
          id: true, canal: true, ativo: true, margemAlvoBp: true, atualizadoEm: true, precoManualCentavos: true,
        } },
      } },
    },
  });
}
type Estado = NonNullable<Awaited<ReturnType<typeof lerEstado>>>;

async function avaliar(ctx: ContextoDoParceiro, tx: ClienteDoParceiro, f: Estado): Promise<PreviaExclusaoFicha> {
  const impedir = (motivo: string) => ({ permitida: false as const, motivo });
  if (f.insumoProduzidoId || Object.values(f._count).some(n => n > 0)) {
    return impedir('Há vínculo de receita, estoque, produção ou catálogo. A exclusão apagaria uma referência necessária para o histórico.');
  }
  if (f.origem === 'INTEGRACAO') return impedir('O cadastro veio de uma integração e precisa ser preservado.');
  const p = f.produtos[0];
  if (p) {
    const acesso = recusaDaAcao(ctx, 'precos.ver') ?? recusaDaAcao(ctx, 'precos.editar');
    if (acesso) return impedir(acesso);
    if (f.produtos.length !== 1 || f.tipo !== 'PRATO' || p.nome !== f.nome || p.marcaId !== null ||
        p.codigoExterno !== null || p.origem !== 'MANUAL' || Object.values(p._count).some(n => n > 0) ||
        !p.canais.length || p.canais.some(c => c.margemAlvoBp !== null)) {
      return impedir('Esta ficha tem produto de venda com cadastro ou vínculos próprios. Preserve o produto e o histórico.');
    }
    // O Prisma gera horários distintos no mesmo salvarPrecos. Confirmar a
    // transação de origem e a primeira definição de preço. Se o produto
    // sofreu outra gravação ou a origem ficou ambígua, preservar o par.
    const eventos = await tx.sql<{ antes: Prisma.JsonObject; depois: Prisma.JsonObject }>`
      SELECT h.antes, h.depois FROM "ProdutoVenda" p
      JOIN "HistoricoAlteracao" h ON h."parceiroId" = p."parceiroId" AND h."entidadeId" = p."fichaId"
      WHERE p."parceiroId" = ${tx.parceiroId} AND p.id = ${p.id} AND p."fichaId" = ${f.id}
        AND h.entidade = 'FichaTecnica' AND h.acao = 'ALTEROU' AND p.xmin = h.xmin
        AND h."ocorridoEm" BETWEEN p."criadoEm" AND p."criadoEm" + interval '5 seconds'
        AND h.depois ?| ARRAY['fisicoLoja', 'fisicoDelivery', 'fisicoIfood']`;
    const [evento] = eventos;
    if (eventos.length !== 1 || !p.canais.some(c => {
      const { preco, custo } = camposDoCmv(c.canal);
      // Alterar só a disponibilidade também gera um produto. Isso não
      // comprova a criação por preço, mesmo com um custo no histórico.
      const definido = evento.depois?.[preco];
      return evento.antes?.[preco] === 'não definido' && typeof definido === 'string'
        && /^R\$\s(?:\d{1,3}(?:\.\d{3})*),\d{2}$/.test(definido) && /[1-9]/.test(definido)
        && typeof evento.depois?.[custo] === 'string';
    })) {
      return impedir('Não foi possível comprovar que o produto nasceu ao salvar o preço desta ficha.');
    }
  }
  const idsProduto = p ? [p.id, ...p.canais.map(c => c.id)] : [];
  const externo = await tx.pedidoVendaItem.findFirst({
    where: { produtoExternoId: { in: p ? [p.id, f.id] : [f.id] } }, select: { pedidoId: true },
  });
  const uso = await tx.historicoAlteracao.findFirst({
    where: { OR: [
      { entidadeId: f.id, NOT: { entidade: 'FichaTecnica', acao: { in: ['CRIOU', 'ALTEROU', 'DESATIVOU', 'REATIVOU'] } } },
      { entidadeId: { in: idsProduto } },
    ] }, select: { id: true },
  });
  if (externo || uso) return impedir('Há registro de uso ou histórico operacional. A exclusão foi bloqueada.');
  return { permitida: true, produtoId: p?.id ?? null, canais: p?.canais.length ?? 0,
    revisao: digest([tx.parceiroId, ctx.sessao.userId, f]) };
}

export async function previaExclusaoFicha(ctx: ContextoDoParceiro, id: string): Promise<PreviaExclusaoFicha> {
  const motivo = bloqueio(ctx);
  if (motivo || !ID.test(id)) return { permitida: false, motivo: motivo ?? NAO_ENCONTRADA };
  return ctx.cliente.transacao(async tx => {
    const f = await lerEstado(tx, id);
    return f ? avaliar(ctx, tx, f) : { permitida: false as const, motivo: NAO_ENCONTRADA };
  }, { repetivel: true });
}

const erro = (geral: string, conflito = false) => ({ ok: false as const, erros: { geral }, conflito });

export async function excluirFicha(ctx: ContextoDoParceiro, id: string, form: FormData): Promise<ResultadoFicha> {
  const negado = bloqueio(ctx);
  if (negado) return erro(negado);
  if (typeof id !== 'string' || !ID.test(id)) return erro(NAO_ENCONTRADA);
  for (const campo of ['fichaId', 'produtoId', 'revisao', 'nome', 'confirmo']) {
    if (form.getAll(campo).length !== 1 || typeof form.get(campo) !== 'string') return erro('Confirmação incompleta. Confira os dados.');
  }
  if (form.get('confirmo') !== 'sim' || form.get('fichaId') !== id) return erro('Confirme a exclusão definitiva desta ficha.');
  const motivo = form.get('motivo');
  if (form.getAll('motivo').length > 1 || (motivo !== null && (typeof motivo !== 'string' || motivo.length > 200))) {
    return erro('Informe um motivo de até 200 caracteres.');
  }
  try {
    const apagada = await ctx.cliente.transacao(async tx => {
      await travarGrafoDeFichas(tx);
      // A FK dos consumidores toma KEY SHARE. Contar apenas depois das
      // travas na ficha e nos produtos, inclusive no caminho sem produto.
      await tx.sql`SELECT id FROM "FichaTecnica" WHERE "parceiroId" = ${tx.parceiroId} AND id = ${id} FOR UPDATE`;
      await tx.sql`SELECT id FROM "ProdutoVenda" WHERE "parceiroId" = ${tx.parceiroId} AND "fichaId" = ${id} ORDER BY id FOR UPDATE`;
      // As linhas com ON DELETE CASCADE também entram na revisão.
      await tx.sql`SELECT id FROM "FichaItem" WHERE "parceiroId" = ${tx.parceiroId} AND "fichaId" = ${id} ORDER BY id FOR UPDATE`;
      await tx.sql`SELECT c.id FROM "ProdutoCanal" c
        JOIN "ProdutoVenda" p ON p."parceiroId" = c."parceiroId" AND p.id = c."produtoId"
        WHERE c."parceiroId" = ${tx.parceiroId} AND p."fichaId" = ${id} ORDER BY c.id FOR UPDATE OF c`;
      const f = await lerEstado(tx, id);
      if (!f) throw new RecusaDaFicha(erro(NAO_ENCONTRADA));
      const previa = await avaliar(ctx, tx, f);
      if (!previa.permitida) throw new RecusaDaFicha(erro(previa.motivo, true));
      if (form.get('revisao') !== previa.revisao || form.get('produtoId') !== (previa.produtoId ?? '')) {
        throw new RecusaDaFicha(erro(CONFLITO, true));
      }
      if (form.get('nome') !== f.nome) throw new RecusaDaFicha(erro('Digite o nome da ficha exatamente como aparece acima.'));
      const autorNome = ctx.sessao.autorNome;
      const auditoria = { parceiroId: tx.parceiroId, acao: 'EXCLUIU', autorNome, motivo: motivo?.trim() || null };
      const p = f.produtos[0];
      if (p) {
        const produto = await tx.produtoVenda.deleteMany({ where: { id: p.id, fichaId: id, marcaId: null, codigoExterno: null } });
        if (produto.count !== 1) throw new RecusaDaFicha(erro(CONFLITO, true));
        await tx.historicoAlteracao.create({ data: {
          ...auditoria, entidade: 'ProdutoVenda', entidadeId: p.id,
          antes: { nome: p.nome, fichaId: id, ativo: p.ativo, canais: p.canais.map(c => c.canal) },
        } });
      }
      const ficha = await tx.fichaTecnica.deleteMany({ where: { id, atualizadoEm: f.atualizadoEm } });
      if (ficha.count !== 1) throw new RecusaDaFicha(erro(CONFLITO, true));
      await tx.historicoAlteracao.create({ data: {
        ...auditoria, entidade: 'FichaTecnica', entidadeId: id,
        ...(f.chaveEnvio ? { id: reciboExclusaoFicha(tx.parceiroId, f.chaveEnvio) } : {}),
        antes: { nome: f.nome, ativo: f.ativa, tipo: f.tipo, produtoId: previa.produtoId, itens: f.itens.length },
      } });
      return f;
    });
    // Só após commit, com nova conferência de uso em qualquer foto do parceiro.
    const fotos = lerFotosDeApoio(apagada.fotosApoio);
    if (apagada.fotoArquivo) fotos.push({ arquivo: apagada.fotoArquivo, mime: apagada.fotoMime!, bytes: apagada.fotoBytes!, legenda: null });
    for (const foto of fotos) await compensarFotoUnificada(ctx.cliente, { tipo: 'remover' }, foto);
    return { ok: true, id, nome: apagada.nome, mudou: ['excluida'] };
  } catch (e) {
    if (e instanceof RecusaDaFicha) return e.resultado;
    if (e instanceof ErroDeTenant || ehDeadlock(e) || (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003')) {
      return erro(CONFLITO, true);
    }
    throw e;
  }
}
