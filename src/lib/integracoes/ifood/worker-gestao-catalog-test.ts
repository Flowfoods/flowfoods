import type { PrismaClient } from '@prisma/client';
import { prisma } from '@/lib/db';
import { doParceiro } from '@/lib/erp/tenant';
import { integracaoIfoodAtiva } from '../core/cofre';
import { destinoCatalogTeste } from '../core/gestao-catalog-test';
import { etapasVigentesCatalogTeste, ordemCatalogTeste } from '../core/retomada-catalog-test';
import { ofertaDaReleitura } from '../core/releitura-oferta-catalog-test';
import { executarEtapaCatalogTeste } from './catalog-test-execucao';
import { comOrigemMerchantTest } from './origem-merchant-test';
import { mesmaOrigemOferta } from './oferta-ficha';
import type { DependenciasLeituraOferta } from './consultar-oferta-ficha-test';

/** Sem retomar uma escrita interrompida. O recibo de incerteza exige reconciliação pelo operador. */
export async function processarGestaoCatalogTeste(parceiroId:string,d:DependenciasLeituraOferta,banco?:PrismaClient) {
  if (!d.env.IFOOD_CATALOG_TEST_ALVO || d.env.SERVICO_DA_INTEGRACAO !== '1' || !integracaoIfoodAtiva(d.env)) return;
  const cliente = doParceiro(parceiroId,banco);
  const tarefa = await cliente.transacao(async tx=>{
    await tx.sql`UPDATE "GestaoCatalogTest" SET estado='INCERTO',"concluidoEm"=clock_timestamp(),
      recibo=jsonb_build_object('mensagem','Execução interrompida. Confira o catálogo antes de qualquer ação.','chamadas','[]'::jsonb)
      WHERE "parceiroId"=${tx.parceiroId} AND estado='EM_EXECUCAO' AND "iniciadoEm"<clock_timestamp()-interval '6 minutes' RETURNING id`;
    const [reservada] = await tx.sql<{id:string}>`SELECT id FROM "GestaoCatalogTest" WHERE "parceiroId"=${tx.parceiroId}
      AND estado='PENDENTE' ORDER BY "solicitadoEm",id LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!reservada) return null;
    return tx.gestaoCatalogTest.update({where:{id:reservada.id},data:{estado:'EM_EXECUCAO',iniciadoEm:new Date()}});
  });
  if (!tarefa) return;
  const { usuarioId,ofertaId,consultaSha256,conexaoId } = tarefa;
  const concluir = async (estado:string,recibo:Record<string,unknown>) => {
    await cliente.gestaoCatalogTest.updateMany({where:{id:tarefa.id,estado:'EM_EXECUCAO'},
      data:{estado,recibo:JSON.parse(JSON.stringify(recibo)),concluidoEm:new Date()}});
  };
  const origem = await cliente.transacao(tx=>ofertaDaReleitura(tx,ofertaId),{repetivel:true});
  if (!origem || !destinoCatalogTeste(d.env,parceiroId,ofertaId,origem,usuarioId) ||
      origem.consultaSha256 !== consultaSha256 || origem.conexaoId !== conexaoId) {
    return concluir('FALHA',{mensagem:'A autorização ou a origem da oferta mudou.',chamadas:[]});
  }
  const historico = await cliente.gestaoCatalogTest.findMany({where:{ofertaId},orderBy:ordemCatalogTeste});
  const oficiais = historico.filter(l=>l.etapa>8);
  const linhas = etapasVigentesCatalogTeste(historico.filter(l=>l.etapa<=8), origem.merchantId);
  if (!linhas || (oficiais.length && (linhas.length!==8 || linhas.some(l=>l.estado!=='CONFIRMADO'))) ||
      historico.some(l => l.usuarioId !== usuarioId || l.consultaSha256 !== consultaSha256 ||
      l.conexaoId !== conexaoId)) {
    return concluir('FALHA',{mensagem:'O histórico da oferta não pôde ser confirmado.',chamadas:[]});
  }
  const confirmar = async ()=>{
    const ultima = oficiais.at(-1) ?? linhas.at(-1);
    if (ultima?.etapa !== tarefa.etapa || ultima.id !== tarefa.id || ultima.operacao !== tarefa.operacao ||
        ultima.tentativa !== tarefa.tentativa ||
        !destinoCatalogTeste(d.env,parceiroId,ofertaId,origem,usuarioId) || !integracaoIfoodAtiva(d.env) ||
        d.env.SERVICO_DA_INTEGRACAO !== '1') return false;
    const usuario = await (banco ?? prisma).user.findFirst({where:{id:usuarioId,role:'ADMIN'},select:{id:true}});
    if (!usuario) return false;
    return await comOrigemMerchantTest(parceiroId,conexaoId,origem.appId,async (tx,atual)=>{
      if (!atual.marcaAtiva || !mesmaOrigemOferta(atual,origem)) return false;
      const vigente = await ofertaDaReleitura(tx,ofertaId);
      if (!vigente?.atual || vigente.consultaSha256 !== consultaSha256 || !mesmaOrigemOferta(vigente,origem) ||
          vigente.catalogoId !== origem.catalogoId || vigente.itemId !== origem.itemId ||
          vigente.itemContextoId !== origem.itemContextoId || vigente.conteudoSha256 !== origem.conteudoSha256) return false;
      const [valida] = await tx.sql`SELECT id FROM "GestaoCatalogTest" WHERE "parceiroId"=${parceiroId}
        AND id=${tarefa.id} AND estado='EM_EXECUCAO' AND "solicitadoEm">clock_timestamp()-interval '5 minutes'`;
      return !!valida;
    },banco) === true;
  };
  const resultado = await executarEtapaCatalogTeste(origem,linhas,d,confirmar,oficiais);
  await concluir(resultado.estado,resultado.recibo);
}
