import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { integracaoIfoodAtiva } from '../core/cofre';
import { segmentoCatalog } from './catalog-listagem';
import { executarConferenciaCatalogItemTest, type ObservacaoOfertaCatalogTest } from './conferencia-catalog-item-test';
import { comOrigemMerchantTest } from './origem-merchant-test';
import { mesmaOrigemOferta, type OrigemDaOferta } from './oferta-ficha';

const interno = z.string().regex(/^[A-Za-z0-9_-]{1,60}$/);
const argumentos = z.strictObject({
  '--parceiro': interno, '--conexao': interno, '--app': interno,
  '--item': z.guid().transform(id => id.toLowerCase()), '--catalogo': segmentoCatalog.optional(),
});

export type DependenciasLeituraOferta = Omit<Parameters<typeof executarConferenciaCatalogItemTest>[1], 'aoConferirOferta'>;
const recusar = (motivo: string) => ({ codigo: 2 as const, motivo });

/** Executa a mesma conferência oficial para a prévia e para a captura explícita no worker TEST. */
export async function consultarOfertaFichaTest(args: readonly string[], d: DependenciasLeituraOferta, banco?: PrismaClient,
  origemEsperada?: Pick<OrigemDaOferta, 'lojaId' | 'marcaId' | 'conexaoId' | 'merchantId' | 'appId'>) {
  const pares: Array<[string, string]> = [];
  for (let i = 0; i + 1 < args.length; i += 2) pares.push([args[i], args[i + 1]]);
  const entrada = argumentos.safeParse(Object.fromEntries(pares));
  if (!entrada.success || pares.length * 2 !== args.length || new Set(pares.map(([chave]) => chave)).size !== pares.length) {
    return recusar('argumentos-invalidos');
  }
  if (d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env)) return recusar('worker-inativo');
  const { '--parceiro': parceiroId, '--conexao': conexaoId, '--app': appId, '--item': item, '--catalogo': catalogo } = entrada.data;
  const origem = await comOrigemMerchantTest(parceiroId, conexaoId, appId, (_tx, atual) => atual, banco);
  if (!origem?.marcaAtiva || (origemEsperada && !mesmaOrigemOferta(origem, origemEsperada))) return recusar('origem-indisponivel');

  const captura: { oferta?: ObservacaoOfertaCatalogTest } = {};
  const consulta = ['--app-id', appId, '--loja', origem.merchantId, '--item', item];
  if (catalogo !== undefined) consulta.push('--catalogo', catalogo);
  const leitura = await executarConferenciaCatalogItemTest(consulta, {
    ...d, aoConferirOferta: async oferta => { captura.oferta = oferta; },
  });
  if (leitura.codigo === 2) return recusar(leitura.motivo);
  const oferta = captura.oferta;
  if (!oferta) {
    const falha = Object.values(leitura.evidencia.passos).find(p => p.estado !== 'nao-consultado' && p.estado !== 'conferido');
    // Não envia corpos, caminhos nem IDs ao operador. Um 404 do recurso não prova indisponibilidade comercial.
    const tecnica = !falha || falha.estado === 'acesso-negado' || falha.http === null ||
      (falha.http !== 200 && falha.http !== 404);
    return { codigo: 1 as const, motivo: 'leitura-inconclusiva', tecnica };
  }
  if (origem.merchantId !== oferta.merchantId || origem.appId !== oferta.appId || origem.ambiente !== oferta.ambiente ||
      oferta.itemId !== item || (catalogo !== undefined && oferta.catalogoId !== catalogo)) return recusar('origem-indisponivel');
  return { codigo: 0 as const, parceiroId, origem, oferta, vendavelConfirmada: leitura.codigo === 0 };
}
