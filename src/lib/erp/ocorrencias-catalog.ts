import { isDeepStrictEqual } from 'node:util';
import { camposDaRevisao as campos, revisaoDasOfertas } from './ocorrencia-grade';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { comInventarioParaVinculo, consultarComInventario, type CapturaCatalog } from '@/lib/integracoes/core/inventario-salvo';
import { lerProjecaoCardapio } from '@/lib/integracoes/ifood/catalog-projecao-cardapio';
import { ErroContratoCatalog } from '@/lib/integracoes/ifood/catalog-listagem';
import { fotoComercial, type CopiaComercial } from './foto-comercial';
import type { ContextoDoParceiro } from './contexto-base';
import { pode } from './permissoes';
import { checkVioladoDe, ehDeadlock, ehErroDeUnicidade, ErroDeTenant, type ClienteDoParceiro } from './tenant';

/** Entrada interna, nunca serializada para o cliente. A origem esperada vem do banco. */
type Fonte = { autorizacaoId: string; envelope: unknown; foto?: CopiaComercial; hostDeFotos?: string };
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const texto = z.string().trim().min(1).max(250).regex(/^[^\p{Cc}]+$/u);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const pedido = { revisao: digest, chave: digest, versao: z.int().min(0).max(2147483646) };
const consumo = { ...pedido, porcaoMg: z.int().min(1).max(2147483647), composicao: texto, equivalenciaConferida: z.literal(true) };
const escolha = z.discriminatedUnion('acao', [
  z.strictObject({ ...consumo, acao: z.literal('CRIAR'), nomeInterno: texto.optional(), motivo: texto.optional() }),
  z.strictObject({ ...consumo, acao: z.literal('VINCULAR'), fichaId: texto, fichaRevisao: digest, motivo: texto.optional() }),
  z.strictObject({ ...pedido, acao: z.literal('MONTAGEM'), motivo: texto }),
  z.strictObject({ ...pedido, acao: z.literal('REMOVER'), motivo: texto }),
]);
class Revisar extends Error {}
function exigir(condicao: unknown): asserts condicao {
  if (!condicao) throw new Revisar();
}
function escopo(ctx: ContextoDoParceiro, salvo: CapturaCatalog) {
  return ctx.alcance.nivel === 'FLOWFOODS' && ctx.podeEscrever && !ctx.cliente.somenteLeitura && ctx.bloqueio === null &&
    ctx.sessao.userId.trim() && ctx.sessao.autorNome.trim() && pode(ctx.alcance, 'fichas.editar', { lojaId: salvo.lojaId })
    && pode(ctx.alcance, 'precos.ver', { lojaId: salvo.lojaId });
}

function projetar(ctx: ContextoDoParceiro, salvo: CapturaCatalog, moduloId: string, fonte: Fonte) {
  exigir(escopo(ctx, salvo) && fonte.autorizacaoId === salvo.autorizacaoId);
  const { dados, lojaId, marcaId, merchantId, autorizacaoId } = salvo;
  const parceiroId = ctx.parceiro.id;
  const origem = { parceiroId, lojaId, marcaId, moduloId, merchantId, catalogId: dados.catalogoId, groupId: dados.grupoId };
  const leitura = lerProjecaoCardapio(origem, fonte.envelope);
  exigir(leitura.versao === 2);
  if (salvo.envelope) exigir(isDeepStrictEqual(salvo.envelope, fonte.envelope));
  const versaoDe = (autor: string, fotoHash?: string) =>
    revisaoDasOfertas(autor, salvo.origemSha256, autorizacaoId, origem, leitura.ofertas, fotoHash);
  const revisao = versaoDe(ctx.sessao.userId, fonte.foto?.sha256);
  const salvos = new Map(dados.categorias.flatMap(c => c.itens.map(i => [i.id, { categoria: c.id, item: i }] as const)));
  // A V1 só comprova o contexto padrão. Os demais continuam na revisão
  // completa, sem chave de decisão, inclusive quando têm opções próprias.
  const pendencias = leitura.ofertas.filter(i => i.contexto !== 'DEFAULT').map(i => ({
    categoriaId: i.categoriaId, itemId: i.itemId.toLowerCase(), nome: i.nome, contexto: i.contexto,
    itemContextoId: i.itemContextId.toLowerCase(), complementos: i.opcoes.length,
    motivo: 'Contexto sem confirmação na captura.',
  }));
  const linhas = leitura.ofertas.flatMap(i => {
    const itemId = i.itemId.toLowerCase(), itemContextoId = i.itemContextId.toLowerCase();
    const produtoItemId = i.produtoId.toLowerCase();
    const s = salvos.get(itemId);
    exigir(s && !s.item.pendencia && s.categoria === i.categoriaId && s.item.produtoId === produtoItemId);
    if (i.contexto !== 'DEFAULT') return [];
    exigir(s.item.itemContextoId === itemContextoId);
    return [null, ...i.opcoes].map(o => {
      const venda = o ?? i;
      for (const valor of [venda.preco, venda.original]) {
        exigir(valor === null || (Number.isSafeInteger(Math.round(valor * 100)) && Math.round(valor * 100) / 100 === valor));
      }
      const identidade = {
        parceiroId, moduloId, lojaId, marcaId, merchantId, catalogoId: dados.catalogoId, grupoCatalogoId: dados.grupoId,
        categoriaId: i.categoriaId, itemId, itemContextoId, contexto: i.contexto, grupoId: o?.grupoId.toLowerCase() ?? null,
        opcaoId: o?.opcaoId.toLowerCase() ?? null, opcaoContextoId: o?.opcaoContextoId?.toLowerCase() ?? null,
      };
      return {
        ...identidade, chave: hash(identidade), principal: o ? i.nome : null, grupo: o?.grupo ?? null,
        produtoItemId, produtoId: venda.produtoId.toLowerCase(),
        nome: venda.nome, codigoExterno: venda.codigoExterno, descricao: venda.descricao, imagem: venda.imagem,
        estado: venda.status, preco: venda.preco, precoOriginal: venda.original, autorizacaoId,
      };
    });
  });
  return { revisao, linhas, pendencias, versaoDe };
}


const elegivel = { ativa: true, tipo: 'PRATO' as const };

function conflito(e: unknown) {
  return e instanceof Revisar || e instanceof ErroContratoCatalog || e instanceof ErroDeTenant ||
    ehErroDeUnicidade(e) || ehDeadlock(e) || !!checkVioladoDe(e);
}

export async function revisarOcorrencias(ctx: ContextoDoParceiro, moduloId: string, fonte: Fonte) {
  try {
    return await consultarComInventario(ctx, moduloId, async (tx, salvo) => {
      const { revisao, linhas, pendencias } = projetar(ctx, salvo, moduloId, fonte);
      const decisoes = await tx.ocorrenciaCatalogFicha.findMany({
        where: { moduloId }, distinct: ['chave'], orderBy: [{ chave: 'asc' }, { versao: 'desc' }],
        select: { chave: true, versao: true, fichaId: true, fichaRevisao: true, acao: true,
          produtoItemId: true, produtoId: true, autorizacaoId: true, nome: true },
      });
      const anteriores = new Map(decisoes.map(d => [d.chave, d]));
      const fichas = await tx.fichaTecnica.findMany({ where: elegivel, select: campos, orderBy: { nome: 'asc' } });
      const porcoes = await tx.ocorrenciaCatalogFicha.findMany({
        where: { fichaId: { not: null } }, distinct: ['fichaId'],
        select: { fichaId: true, porcaoMg: true, composicao: true },
      });
      const medidas = new Map(porcoes.map(p => [p.fichaId, p]));
      const candidatas = fichas.map(f => ({
        id: f.id, nome: f.nome, fichaRevisao: hash(f), incompleta: !f.itens.length,
        porcaoMg: medidas.get(f.id)?.porcaoMg ?? null, composicao: medidas.get(f.id)?.composicao ?? null,
      }));
      const porId = new Map(candidatas.map(f => [f.id, f]));
      return { revisao, candidatas, pendencias, linhas: linhas.map(l => {
        const d = anteriores.get(l.chave);
        const f = d?.fichaId ? porId.get(d.fichaId) : null;
        const vigente = d && d.autorizacaoId === l.autorizacaoId && d.produtoItemId === l.produtoItemId &&
          d.produtoId === l.produtoId && d.nome === l.nome && (!d.fichaId || (f && f.fichaRevisao === d.fichaRevisao));
        return {
          categoriaId: l.categoriaId, itemId: l.itemId, contexto: l.contexto, itemContextoId: l.itemContextoId,
          principal: l.principal, grupo: l.grupo, grupoId: l.grupoId, opcaoId: l.opcaoId, opcaoContextoId: l.opcaoContextoId,
          chave: l.chave, nome: l.nome, preco: l.preco, complemento: !!l.opcaoId, versao: d?.versao ?? 0,
          montagem: !!vigente && d.acao === 'MONTAGEM', fichaId: vigente && f ? f.id : null,
          incompleta: !!vigente && !!f?.incompleta, revisar: !!d && d.acao !== 'REMOVER' && !vigente,
        };
      }) };
    });
  } catch (e) {
    if (!conflito(e)) throw e;
    return null;
  }
}

async function conferirFicha(tx: ClienteDoParceiro, p: Extract<z.infer<typeof escolha>, { acao: 'CRIAR' | 'VINCULAR' }>,
  nome: string, descricao: string | null) {
  const parceiroId = tx.parceiroId;
  if (p.acao === 'CRIAR') {
    const interno = p.nomeInterno ?? nome;
    exigir(interno.length <= 120 && interno.trim() === interno && (interno === nome || p.motivo));
    exigir(!await tx.fichaTecnica.findFirst({ where: { nome: { equals: interno, mode: 'insensitive' } }, select: { id: true } }));
    // Rascunho sem linhas de receita. Nenhum preço, insumo ou custo é inferido.
    return tx.fichaTecnica.create({ data: {
      parceiroId, nome: interno, descricao: descricao && descricao.length <= 280 ? descricao : null, tipo: 'PRATO',
      rendimentoMilesimos: 1000, unidadeRendimento: 'UN',
    }, select: campos });
  }
  const { fichaId } = p;
  await tx.sql`SELECT id FROM "FichaTecnica" WHERE "parceiroId" = ${parceiroId} AND id = ${fichaId} FOR UPDATE`;
  const ficha = await tx.fichaTecnica.findFirst({ where: { ...elegivel, id: fichaId }, select: campos });
  exigir(ficha && hash(ficha) === p.fichaRevisao && (ficha.nome === nome || p.motivo));
  const anterior = await tx.ocorrenciaCatalogFicha.findFirst({ where: { fichaId }, select: { porcaoMg: true, composicao: true } });
  exigir(!anterior || (anterior.porcaoMg === p.porcaoMg && anterior.composicao === p.composicao));
  return ficha;
}

export async function registrarOcorrencia(ctx: ContextoDoParceiro, moduloId: string, fonte: Fonte, entrada: unknown) {
  const recusar = { ok: false, mensagem: 'Confira a origem, a porção, a composição e a versão da ficha.' };
  const parsed = escolha.safeParse(entrada);
  if (!parsed.success) return recusar;
  const p = parsed.data;
  try {
    // Decodificar e redimensionar fora da trava de escrita. A autorização,
    // a revisão da oferta e a origem da imagem são reconferidas ao gravar.
    let copia: Awaited<ReturnType<typeof fotoComercial>> | undefined;
    let origemFoto: { caminho: string; merchantId: string } | null = null;
    if (fonte.foto && p.acao !== 'REMOVER') {
      origemFoto = await consultarComInventario(ctx, moduloId, async (_, salvo) => {
        const { revisao, linhas } = projetar(ctx, salvo, moduloId, fonte);
        exigir(revisao === p.revisao);
        const caminho = linhas.find(l => l.chave === p.chave)?.imagem;
        return caminho ? { caminho, merchantId: salvo.merchantId } : null;
      });
      exigir(origemFoto);
      copia = await fotoComercial(origemFoto.caminho, fonte.hostDeFotos, fonte.foto, origemFoto.merchantId);
      exigir(copia);
    }
    return await comInventarioParaVinculo(ctx, moduloId, async (tx, salvo) => {
      const { revisao, linhas, versaoDe } = projetar(ctx, salvo, moduloId, fonte);
      const alvo = linhas.find(l => l.chave === p.chave);
      exigir(alvo && revisao === p.revisao);
      const { imagem, grupo, principal, ...registro } = alvo;
      exigir(!alvo.opcaoId || (grupo && principal));
      if (!alvo.opcaoId) {
        const legado = await tx.vinculoInventarioCatalog.findFirst({
          where: { moduloId, itemId: alvo.itemId }, orderBy: { versao: 'desc' }, select: { fichaId: true },
        });
        exigir(!legado?.fichaId);
      }
      const anterior = await tx.ocorrenciaCatalogFicha.findFirst({
        where: { moduloId, chave: p.chave }, orderBy: { versao: 'desc' },
        select: { envio: true, versao: true, acao: true, fotoHash: true },
      });
      const consumo = p.acao === 'VINCULAR' || p.acao === 'CRIAR' ? p : null;
      const sucesso = (mensagem: string, fotoHash?: string | null) => ({
        ok: true, mensagem: consumo && imagem && !fotoHash
          ? mensagem + ' Foto comercial pendente. A imagem do iFood não foi copiada.'
          : mensagem,
      });
      const envio = hash([ctx.sessao.userId, p]);
      if (anterior?.envio === envio && anterior.versao === p.versao + 1) {
        return sucesso('Decisão já registrada.', anterior.fotoHash);
      }
      exigir((anterior?.versao ?? 0) === p.versao);
      if (p.acao === 'CRIAR') exigir(!anterior || anterior.acao === 'REMOVER');
      if (p.acao === 'REMOVER') exigir(anterior && anterior.acao !== 'REMOVER');
      if (p.acao === 'MONTAGEM') exigir(alvo.opcaoId);
      if (copia) exigir(origemFoto && origemFoto.merchantId === salvo.merchantId
        && imagem === origemFoto.caminho && copia.fotoHash === fonte.foto?.sha256);
      // No revínculo, uma cópia validada só serve à mesma oferta e à mesma
      // captura imutável. A referência comercial nunca substitui a foto da receita.
      if (consumo && !copia && imagem && salvo.envelope && p.versao > 0) {
        const guardada = await tx.ocorrenciaCatalogFicha.findFirst({
          where: { moduloId, autorizacaoId: salvo.autorizacaoId, chave: p.chave,
            produtoId: alvo.produtoId, produtoItemId: alvo.produtoItemId, fotoHash: { not: null } },
          orderBy: { versao: 'desc' },
          select: { autorId: true, revisao: true, foto: true, miniatura: true, fotoHash: true, fotoMime: true },
        });
        if (guardada) {
          const { fotoHash, foto, fotoMime, miniatura } = guardada;
          // Uma cópia antiga pode ter perdido metadados no tratamento. Sem
          // igualdade verificável dos bytes, manter a foto pendente e o vínculo.
          if (fotoHash && foto && fotoMime && miniatura && guardada.revisao === versaoDe(guardada.autorId, fotoHash)
            && createHash('sha256').update(foto).digest('hex') === fotoHash
            && (fotoMime === 'image/png' || fotoMime === 'image/jpeg' || fotoMime === 'image/webp')) {
            copia = { fotoHash, fotoMime, foto: new Uint8Array(foto), miniatura: new Uint8Array(miniatura) };
          }
        }
      }
      const ficha = consumo && await conferirFicha(tx, consumo, alvo.nome, alvo.descricao);
      await tx.ocorrenciaCatalogFicha.create({ data: {
        ...registro, acao: p.acao, ...copia, versao: p.versao + 1, envio,
        revisao: copia ? versaoDe(ctx.sessao.userId, copia.fotoHash) : revisao, autorId: ctx.sessao.userId,
        autorNome: ctx.sessao.autorNome, motivo: p.motivo ?? null,
        fichaId: ficha?.id ?? null, fichaNome: ficha?.nome ?? null, fichaRevisao: ficha ? hash(ficha) : null,
        porcaoMg: consumo?.porcaoMg ?? null, composicao: consumo?.composicao ?? null,
      } });
      return sucesso('Decisão registrada no ERP.', copia?.fotoHash);
    }) ?? recusar;
  } catch (e) {
    if (!conflito(e)) throw e;
    return recusar;
  }
}
