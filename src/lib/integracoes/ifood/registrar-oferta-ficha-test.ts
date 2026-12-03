import type { PrismaClient } from '@prisma/client';
import { doParceiro } from '@/lib/erp/tenant';
import { consultarOfertaFichaTest, type DependenciasLeituraOferta } from './consultar-oferta-ficha-test';
import { registrarObservacaoOfertaFicha } from './oferta-ficha';

/** Só a captura explícita grava a observação. A escolha do produto é feita depois, na tela de Fichas. */
export async function executarRegistroOfertaFichaTest(args: readonly string[], d: DependenciasLeituraOferta, banco?: PrismaClient) {
  const leitura = await consultarOfertaFichaTest(args, d, banco);
  if (leitura.codigo !== 0) return { codigo: leitura.codigo, motivo: leitura.motivo };
  const { parceiroId, origem, oferta, vendavelConfirmada } = leitura;
  const registro = await registrarObservacaoOfertaFicha(doParceiro(parceiroId, banco), origem, oferta);
  if (registro.situacao === 'origem-indisponivel' || registro.situacao === 'invalida') {
    return { codigo: 2, motivo: registro.situacao };
  }
  return {
    codigo: registro.situacao === 'anterior' ? 1 : 0,
    situacao: registro.situacao, observadoEm: oferta.observadoEm, consultaSha256: oferta.consultaSha256,
    vendabilidade: vendavelConfirmada ? 'confirmada' : 'nao-confirmada',
  };
}
