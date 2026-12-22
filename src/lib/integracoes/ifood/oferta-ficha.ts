import { createHash } from 'node:crypto';
import { z } from 'zod';
import { checkVioladoDe, clienteComTransacaoPropria, type ClienteDoParceiro } from '@/lib/erp/tenant';
import { segmentoCatalog } from './catalog-listagem';
import type { ObservacaoOfertaCatalogTest } from './conferencia-catalog-item-test';
import type { OrigemMerchantTest } from './origem-merchant-test';

const estado = z.enum(['AVAILABLE', 'UNAVAILABLE']);
const id = z.guid().transform(v => v.toLowerCase());
const texto = z.string().min(1);
const projecao = z.object({
  ambiente: z.literal('TEST'), appId: texto, merchantId: id, itemId: id, itemContextoId: id,
  catalogoId: segmentoCatalog, grupoId: segmentoCatalog, contexto: z.literal('DEFAULT'), categoriaId: texto,
  produtoPrincipal: z.object({ id, nome: z.string().trim().min(1).max(200).nullable().catch(null) }).nullish(),
  codigoExterno: z.string().nullable(), nome: z.string().nullish(), preco: z.number().nonnegative().nullable(),
  statusCatalogo: estado, statusCategoria: estado, statusItem: estado, statusContexto: estado,
  listagem: z.enum(['presente','ausente']), observadoEm: z.iso.datetime(), consultaSha256: z.hash('sha256'),
});
const hash = (partes: readonly unknown[]) => createHash('sha256').update(JSON.stringify(partes)).digest('hex');

type ConteudoOferta = Pick<z.infer<typeof projecao>, 'grupoId' | 'categoriaId' | 'codigoExterno' | 'nome' |
  'statusCatalogo' | 'statusCategoria' | 'statusItem' | 'statusContexto' | 'listagem' | 'preco' | 'produtoPrincipal'>;

/** Mesma projeção para persistir a oferta e conferir seu conteúdo sem alterá-la. */
export function hashConteudoOferta(o: ConteudoOferta) {
  const nomeProdutoPrincipalIfood = o.nome?.trim() ? null : o.produtoPrincipal?.nome ?? null;
  const conteudo = [o.grupoId,o.categoriaId,o.codigoExterno,o.nome ?? null,o.statusCatalogo,o.statusCategoria,
    o.statusItem,o.statusContexto,o.listagem,o.preco];
  // Campos opcionais ausentes conservam o hash das capturas anteriores.
  if (o.produtoPrincipal?.id) conteudo.push(o.produtoPrincipal.id);
  if (nomeProdutoPrincipalIfood) conteudo.push(nomeProdutoPrincipalIfood);
  return hash(conteudo);
}

export type OrigemDaOferta = { lojaId: string; lojaNome: string; marcaId: string | null; conexaoId: string;
  merchantId: string; appId: string; origem: string };

/** A função do banco só expõe os identificadores e os rótulos permitidos para a rede da sessão. */
export function origensDeOfertasFicha(tx: ClienteDoParceiro, lojaId?: string) {
  return tx.sql<OrigemDaOferta>`SELECT * FROM erp_catalog_origens_test()
    WHERE (${lojaId ?? null}::text IS NULL OR "lojaId" = ${lojaId ?? null}::text) ORDER BY "lojaNome","lojaId","conexaoId","appId"`;
}

export function mesmaOrigemOferta(a: Pick<OrigemDaOferta,'lojaId'|'conexaoId'|'appId'|'merchantId'|'marcaId'>,
  b: Pick<OrigemDaOferta,'lojaId'|'conexaoId'|'appId'|'merchantId'|'marcaId'>) {
  return a.lojaId === b.lojaId && a.conexaoId === b.conexaoId && a.appId === b.appId && a.merchantId === b.merchantId && a.marcaId === b.marcaId;
}

type Resultado = { situacao: 'registrada'|'repetida'|'anterior'; ofertaId: string } | { situacao: 'invalida'|'origem-indisponivel' };

/** Atualiza a observação da oferta. A escolha humana é feita exclusivamente no ERP. */
export async function registrarObservacaoOfertaFicha(cliente: ClienteDoParceiro, origem: OrigemMerchantTest,
  leitura: ObservacaoOfertaCatalogTest, solicitacao?: {
    confirmar: (tx: ClienteDoParceiro) => Promise<boolean>;
    concluir: (tx: ClienteDoParceiro) => Promise<void>;
  }): Promise<Resultado> {
  const entrada = projecao.safeParse(leitura);
  if (!entrada.success || cliente.somenteLeitura || !clienteComTransacaoPropria(cliente)) return { situacao: 'invalida' };
  const o = entrada.data;
  if (o.ambiente !== origem.ambiente || o.merchantId !== origem.merchantId || o.appId !== origem.appId || !origem.marcaAtiva ||
    o.consultaSha256 !== hash([o.appId,o.merchantId,o.catalogoId,o.itemId,o.contexto]) || (o.listagem === 'ausente' && o.preco !== null)) {
    return { situacao: 'invalida' };
  }
  const familia = { parceiroId: cliente.parceiroId, lojaId: origem.lojaId, marcaId: origem.marcaId, ambiente: o.ambiente,
    merchantId: o.merchantId, catalogoId: o.catalogoId, contexto: o.contexto, itemId: o.itemId };
  const chave = [familia.parceiroId,familia.lojaId,familia.marcaId,familia.ambiente,familia.merchantId,familia.catalogoId,familia.contexto,familia.itemId];
  const identidade = hash([...chave,o.itemContextoId]);
  const produtoPrincipalIfoodId = o.produtoPrincipal?.id ?? null;
  const nomeProdutoPrincipalIfood = o.nome?.trim() ? null : o.produtoPrincipal?.nome ?? null;
  const conteudoSha256 = hashConteudoOferta(o);
  const observadoEm = new Date(o.observadoEm);
  const vendavel = o.listagem === 'presente' && [o.statusCatalogo,o.statusCategoria,o.statusItem,o.statusContexto].every(s => s === 'AVAILABLE');
  try {
    return await cliente.transacao(async tx => {
      await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${'catalog-ficha:' + hash(chave)},0))::text AS trava`;
      if (solicitacao && !await solicitacao.confirmar(tx)) return { situacao: 'origem-indisponivel' } as const;
      const origens = await origensDeOfertasFicha(tx, origem.lojaId);
      if (!origens.some(ativa => mesmaOrigemOferta(ativa, origem))) return { situacao: 'origem-indisponivel' } as const;
      const atual = await tx.ofertaCatalogFicha.findFirst({ where: { ...familia, atual: true } });
      if (atual && observadoEm < atual.observadoEm) return { situacao: 'anterior', ofertaId: atual.id };
      const repetida = atual?.identidade === identidade && atual.conteudoSha256 === conteudoSha256 &&
        atual.conexaoId === origem.conexaoId && atual.appId === o.appId;
      if (atual && atual.observadoEm.getTime() === observadoEm.getTime()) {
        if (repetida) await solicitacao?.concluir(tx);
        return repetida ? { situacao: 'repetida', ofertaId: atual.id } : { situacao: 'invalida' };
      }
      if (atual && atual.identidade !== identidade) {
        await tx.ofertaCatalogFicha.update({ where: { id: atual.id },
          data: { atual: false, revisaoOferta: { increment: 1 } } });
      }
      const dados = { grupoId: o.grupoId, categoriaId: o.categoriaId, produtoPrincipalIfoodId, nomeProdutoPrincipalIfood,
        codigoExterno: o.codigoExterno, nome: o.nome ?? null,
        conteudoSha256, consultaSha256: o.consultaSha256, observadoEm, vendavel, conexaoId: origem.conexaoId, appId: o.appId, atual: true };
      const linha = await tx.ofertaCatalogFicha.upsert({
        where: { parceiroId_identidade: { parceiroId: cliente.parceiroId, identidade } },
        create: { ...familia, ...dados, identidade, itemContextoId: o.itemContextoId },
        update: { ...dados, revisaoOferta: { increment: repetida ? 0 : 1 } }, select: { id: true },
      });
      await solicitacao?.concluir(tx);
      return { situacao: repetida ? 'repetida' : 'registrada', ofertaId: linha.id };
    });
  } catch (e) {
    if (checkVioladoDe(e)) return { situacao: 'origem-indisponivel' };
    throw e;
  }
}
