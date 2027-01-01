import { createHash } from 'node:crypto';
import type { LinhaGrade } from './grade-cardapio-campos';
import type { ClienteDoParceiro } from './tenant';
import { chaveDaGrade } from '@/lib/integracoes/core/linhas-cardapio';
import { idComparavel } from '@/lib/integracoes/ifood/catalog-comparacao';
import type { CapturaCatalog } from '@/lib/integracoes/core/inventario-salvo';
import type { lerProjecaoCardapio } from '@/lib/integracoes/ifood/catalog-projecao-cardapio';
import { prepararFoto } from './foto';

type Ofertas = Extract<ReturnType<typeof lerProjecaoCardapio>, { versao: 2 }>['ofertas'];

// A chave visual identifica a posição no cardápio. A ficha também depende
// do produto dessa posição e, em um complemento, do produto do item pai.
function identidade(...ids: (string | null)[]) {
  return JSON.stringify(ids.map(id => id === null ? null : idComparavel(id)));
}

function identidadesAtuais(ofertas: Ofertas) {
  const vigentes = new Set<string>();
  for (const i of ofertas) {
    if (i.contexto !== 'DEFAULT') continue;
    const pai = [i.categoriaId, i.itemId, i.itemContextId, i.produtoId];
    vigentes.add(identidade(...pai, null, null, null, i.produtoId));
    for (const o of i.opcoes) {
      vigentes.add(identidade(...pai, o.grupoId, o.opcaoId, o.opcaoContextoId, o.produtoId));
    }
  }
  return vigentes;
}

// Mesmo JSON das decisões já gravadas. Reaproveitar o prefixo por autor
// evita serializar e resumir o catálogo inteiro para cada foto.
function iniciarRevisao(autorId: string, origemSha256: string, autorizacaoId: string, origem: unknown, ofertas: unknown) {
  const base = JSON.stringify([autorId, origemSha256, autorizacaoId, origem, ofertas]);
  const prefixo = createHash('sha256').update(base.slice(0, -1) + ',');
  return (fotoHash?: string | null) => prefixo.copy().update(JSON.stringify(fotoHash ?? null) + ']').digest('hex');
}

export function revisaoDasOfertas(autorId: string, origemSha256: string, autorizacaoId: string,
  origem: unknown, ofertas: unknown, fotoHash?: string | null) {
  return iniciarRevisao(autorId, origemSha256, autorizacaoId, origem, ofertas)(fotoHash);
}

// WebP de até 168 px, produzido por fotoComercial. O limite do conjunto já
// inclui o acréscimo de base64. A ausência de cópia mantém o aviso da grade.
const limiteDaGrade = 2 * 1024 * 1024;
const limiteIndividual = 64 * 1024;
function miniatura(bytes: Uint8Array | null) {
  if (!bytes || bytes.length > limiteIndividual) return null;
  const limpa = prepararFoto(bytes);
  if (!limpa.ok || limpa.extensao !== 'webp' || limpa.bytes.length !== bytes.length) return null;
  return 'data:image/webp;base64,' + Buffer.from(limpa.bytes).toString('base64');
}

export const camposDaRevisao = {
  id: true, nome: true, atualizadoEm: true, rendimentoMilesimos: true, unidadeRendimento: true,
  itens: { orderBy: { id: 'asc' as const }, select: {
    insumoId: true, subfichaId: true, quantidadeMilesimos: true, fatorCorrecaoMilesimos: true,
  } },
} as const;

// Compartilha apenas o resultado do vínculo e a miniatura. A composição,
// as decisões e a autorização não são enviadas a uma sessão de consulta.
export async function aplicarOcorrenciasNaGrade(tx: ClienteDoParceiro, salvo: CapturaCatalog,
  moduloId: string, vitrine: string, linhas: LinhaGrade[], ofertas: Ofertas) {
  const { lojaId, marcaId, merchantId, autorizacaoId, dados } = salvo;
  const escopo = { moduloId, lojaId, marcaId, merchantId, catalogoId: dados.catalogoId,
    grupoCatalogoId: dados.grupoId, contexto: 'DEFAULT' };
  const decisoes = await tx.ocorrenciaCatalogFicha.findMany({
    where: escopo,
    orderBy: [{ chave: 'asc' }, { versao: 'desc' }], distinct: ['chave'],
    select: { chave: true, versao: true, acao: true, autorId: true, revisao: true, fotoHash: true,
      autorizacaoId: true, fichaId: true, fichaRevisao: true, nome: true, produtoItemId: true, produtoId: true,
      categoriaId: true, itemId: true, itemContextoId: true, grupoId: true, opcaoId: true, opcaoContextoId: true },
  });
  // Filtrar só depois de obter a última versão, inclusive as remoções sem foto.
  if (!decisoes.length) return;
  const vigentes = identidadesAtuais(ofertas);
  const atuais = decisoes.filter(d => d.autorizacaoId === autorizacaoId &&
    (d.acao === 'CRIAR' || d.acao === 'VINCULAR' || (d.acao === 'MONTAGEM' && d.opcaoId && d.fotoHash)) &&
    vigentes.has(identidade(d.categoriaId, d.itemId, d.itemContextoId, d.produtoItemId,
      d.grupoId, d.opcaoId, d.opcaoContextoId, d.produtoId)));
  if (!atuais.length) return;
  const fichas = await tx.fichaTecnica.findMany({
    where: { ativa: true, tipo: 'PRATO', id: { in: atuais.flatMap(d => d.fichaId ? [d.fichaId] : []) } },
    select: { ...camposDaRevisao, fotoArquivo: true },
  });
  const porId = new Map(fichas.map(({ fotoArquivo, ...f }) => [f.id, {
    id: f.id, nome: f.nome, foto: fotoArquivo?.slice(0, 12) ?? null,
    revisao: createHash('sha256').update(JSON.stringify(f)).digest('hex'),
  }]));
  const porChave = new Map(linhas.map(l => [l.chave, l]));
  const origem = { parceiroId: tx.parceiroId, lojaId, marcaId, moduloId, merchantId,
    catalogId: dados.catalogoId, groupId: dados.grupoId };
  const revisoes = new Map<string, ReturnType<typeof iniciarRevisao>>();
  const candidatas = new Map<string, { linha: LinhaGrade; versao: number }>();
  for (const d of atuais) {
    const ids = [idComparavel(d.categoriaId), d.itemId, d.itemContextoId, ...(d.opcaoId ? [d.grupoId, d.opcaoId, d.opcaoContextoId] : [])];
    const chave = chaveDaGrade(vitrine, [salvo.dados.catalogoId, salvo.dados.grupoId], ids);
    const l = porChave.get(chave);
    if (!l || l.pendente || l.ficha || l.nome !== d.nome) continue;
    if (d.acao !== 'MONTAGEM') {
      const ficha = d.fichaId && porId.get(d.fichaId);
      if (!ficha || ficha.revisao !== d.fichaRevisao) continue;
      l.ficha = { id: ficha.id, nome: ficha.nome, foto: ficha.foto };
      l.vinculoDaOferta = true;
    }
    if (!l.fotoComercialPendente || !d.fotoHash) continue;
    const revisar = revisoes.get(d.autorId) ?? iniciarRevisao(d.autorId, salvo.origemSha256, autorizacaoId, origem, ofertas);
    revisoes.set(d.autorId, revisar);
    if (revisar(d.fotoHash) === d.revisao) candidatas.set(d.chave, { linha: l, versao: d.versao });
  }

  // O distinct do Prisma pode ler o histórico inteiro. Buscar os bytes em
  // lotes pequenos só depois de validar versão, autorização, oferta e ficha.
  const chaves = Array.from(candidatas, ([chave, { versao }]) => ({ chave, versao }));
  let saldo = limiteDaGrade;
  for (let i = 0; i < chaves.length && saldo > 0; i += 24) {
    const fotos = await tx.ocorrenciaCatalogFicha.findMany({
      where: { ...escopo, autorizacaoId, OR: chaves.slice(i, i + 24) },
      select: { chave: true, versao: true, miniatura: true }, orderBy: { chave: 'asc' },
    });
    for (const foto of fotos) {
      const alvo = candidatas.get(foto.chave);
      if (!alvo || alvo.versao !== foto.versao) continue;
      const url = miniatura(foto.miniatura);
      if (!url || url.length > saldo) continue;
      saldo -= url.length;
      alvo.linha.miniaturaComercial = url;
      alvo.linha.fotoComercialPendente = false;
    }
  }
}
