import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { contextoElegivelParaReleituraTest, ofertaDaReleitura } from './releitura-oferta-catalog-test';
import { dadosParaConferencia, dadosParaConferenciaPausa, dadosParaConferenciaPausaSimples,
  dadosParaConferenciaPreco, dadosParaConferenciaSimples, dadosParaReconferenciaSimples, dadosParaRetomada,
  dadosParaReconferenciaPreco, etapasVigentesCatalogTeste, ordemCatalogTeste } from './retomada-catalog-test';
import { dadosCatalogTeste, etapasCatalog, planoCatalogTeste } from '../ifood/catalog-test-plano';
import { montarUploadTeste } from '../ifood/catalog-test-alteracao';
import { dadosOficiais, operacoesOficiais, planoOficial, sequenciaOficial } from '../ifood/catalog-oficial-plano';
import { appPorId, ehAppIfoodDeTeste } from './apps';

type Ambiente = Readonly<Record<string, string | undefined>>;
type Origem = Pick<NonNullable<Awaited<ReturnType<typeof ofertaDaReleitura>>>, 'atual' | 'appId' | 'merchantId'>;

// Habilitação exclusiva em ambos os serviços. O navegador nunca escolhe o app, a loja ou o autor.
export function destinoCatalogTeste(env: Ambiente, parceiro: string, oferta: string, origem: Origem, autor: string) {
  const alvo = env.IFOOD_CATALOG_TEST_ALVO;
  if (!origem.atual || !autor || !alvo) return false;
  const identidade = JSON.stringify([parceiro, oferta, origem.appId, origem.merchantId, autor]);
  // O resumo evita copiar os IDs para o painel de implantação. Compara sempre os cinco campos.
  if (alvo.startsWith('sha256:')) return alvo === 'sha256:' + createHash('sha256').update(identidade).digest('hex');
  return alvo === identidade;
}

const bloqueado = { ok: false, mensagem: 'Confira a autorização da loja TEST e a última etapa antes de continuar.' };
const resumoRecibo = z.object({
  mensagem: z.string().max(180),
  chamadas: z.array(z.object({ http: z.number().int().nullable() })).max(40),
  duracaoMs: z.number().nonnegative().optional(),
});
const dadosProduto = z.object({nome:z.string(),centavos:z.number()});
const dadosPreco = z.object({centavos:z.number()});
const pedidoConferencia = z.strictObject({ conferir: z.literal(true) });
const pedidoReconferencia = z.strictObject({ reconferir: z.literal(true) });
const pedidoRetomada = z.strictObject({ retomar: z.literal(true) });

export async function clienteOficial(appId:string) {
  const app = await appPorId(appId);
  if (!app || app.id!==appId || !ehAppIfoodDeTeste(app) || !z.guid().safeParse(app.clientId).success) return;
  return app.clientId;
}

export async function lerGestaoCatalogTeste(ctx: ContextoDoParceiro, ofertaId: string, env: Ambiente = process.env) {
  if (!env.IFOOD_CATALOG_TEST_ALVO || !contextoElegivelParaReleituraTest(ctx, ofertaId)) return null;
  return ctx.cliente.transacao(async tx => {
    const origem = await ofertaDaReleitura(tx, ofertaId);
    if (!origem || !destinoCatalogTeste(env, tx.parceiroId, ofertaId, origem, ctx.sessao.userId)) return null;
    const loja = await tx.loja.findFirst({ where: { id: origem.lojaId, ativa: true }, select: { nome: true } });
    if (!loja) return null;
    const todas = await tx.gestaoCatalogTest.findMany({ where: { ofertaId }, orderBy: ordemCatalogTeste });
    const historico = todas.filter(l=>l.etapa<=8);
    const linhas = etapasVigentesCatalogTeste(historico, origem.merchantId);
    if (!linhas || todas.some(l => l.conexaoId !== origem.conexaoId || l.consultaSha256 !== origem.consultaSha256 ||
      l.usuarioId !== ctx.sessao.userId)) return null;
    const oficiais = todas.filter(l=>l.etapa>8);
    const habilitado = linhas.length===8 && linhas.every(l=>l.estado==='CONFIRMADO');
    const clientId = habilitado ? await clienteOficial(origem.appId) : undefined;
    const painel = () => {
      if (!clientId) return;
      const {proxima,conferir,retomar} = sequenciaOficial(oficiais);
      return {clientId,proxima,conferir,...(retomar?{retomar:true}:{}),historico:oficiais.map(l=>{
        const recibo = resumoRecibo.safeParse(l.recibo).data;
        return {etapa:l.etapa,estado:l.estado,tentativa:l.tentativa,solicitadoEm:l.solicitadoEm,concluidoEm:l.concluidoEm,
          ...(l.tentativa===2 && l.operacao!=='OFICIAL_CONFERIR'?{retomada:true}:{}),
          mensagem:recibo?.mensagem ?? '',http:recibo?.chamadas.flatMap(c=>c.http===null?[]:[c.http]) ?? [],
          duracaoMs:recibo?.duracaoMs ?? null};
      })};
    };
    const obter = (n: number) => linhas[n-1]?.estado === 'CONFIRMADO' ? linhas[n-1].dados : null;
    const simples = dadosProduto.safeParse(obter(2)).data;
    const composto = dadosProduto.safeParse(obter(3)).data;
    const precoParaConferir = dadosParaConferenciaPreco(historico, origem.merchantId);
    const precoPorContexto = dadosParaReconferenciaPreco(historico, origem.merchantId);
    const lote = z.object({lote:z.uuidv4()}).safeParse(linhas[0]?.dados).data?.lote;
    return {
      ...(habilitado ? {oficial:painel()} : {}),
      loja: loja.nome, merchantFinal: origem.merchantId.slice(-4), categoria: lote ? 'FlowFoods TEST ' + lote.slice(0,12) : null,
      simples: simples?.nome ?? null, composto: composto?.nome ?? null, precoSimples: simples?.centavos ?? null,
      precoComposto: dadosPreco.safeParse(obter(4)).data?.centavos ?? composto?.centavos ?? null,
      ...(obter(4) && linhas[3].tentativa === 3 ? { precoBaseComposto: composto?.centavos } : {}),
      precoQueijo: dadosPreco.safeParse(obter(5)).data?.centavos ?? (composto ? 350 : null),
      ...(dadosParaRetomada(historico) ? { retomada: true } : {}),
      ...(dadosParaConferencia(historico) ? { conferencia: true } : {}),
      ...(dadosParaConferenciaSimples(historico, origem.merchantId) ? { conferenciaSimples: true } : {}),
      ...(dadosParaReconferenciaSimples(historico, origem.merchantId) ? { reconferenciaSimples: true } : {}),
      ...(precoParaConferir ? { conferenciaPreco: true, precoParaConferir: precoParaConferir.centavos } : {}),
      ...(precoPorContexto ? { reconferenciaPreco: true, precoParaConferir: precoPorContexto.centavos } : {}),
      ...(dadosParaConferenciaPausa(historico, origem.merchantId) ? { conferenciaPausa: true } : {}),
      ...(dadosParaConferenciaPausaSimples(historico, origem.merchantId) ? { conferenciaPausaSimples: true } : {}),
      historico: historico.map(l => {
        const recibo = resumoRecibo.safeParse(l.recibo).data;
        const conferencia = l.operacao === 'CONFERIR_CATEGORIA' || l.operacao === 'CONFERIR_SIMPLES' ||
          l.operacao === 'CONFERIR_PRECO_ITEM' || l.operacao === 'CONFERIR_PAUSA_OPCAO' ||
          l.operacao === 'CONFERIR_PAUSA_SIMPLES';
        return { ...(conferencia ? { conferencia: true } : {}),
          ...((l.operacao === 'CONFERIR_SIMPLES' || l.operacao === 'CONFERIR_PRECO_ITEM') &&
            l.tentativa === 3 ? { reconferencia: true } : {}),
          etapa:l.etapa, estado:l.estado, solicitadoEm:l.solicitadoEm, concluidoEm:l.concluidoEm,
          mensagem:recibo?.mensagem ?? '', http:recibo?.chamadas.flatMap(c => c.http === null ? [] : [c.http]) ?? [],
          duracaoMs:recibo?.duracaoMs ?? null };
      }),
    };
  }, { repetivel:true, relatorio:{} });
}

export async function solicitarGestaoCatalogTeste(ctx: ContextoDoParceiro, ofertaId: string, etapa: number,
  entrada: unknown, confirmado: boolean, env: Ambiente = process.env) {
  if (!env.IFOOD_CATALOG_TEST_ALVO || !contextoElegivelParaReleituraTest(ctx, ofertaId) ||
      confirmado !== true || !Number.isInteger(etapa) || etapa<1 || etapa>17) return bloqueado;
  try {
    const retomar = etapa === 1 && pedidoRetomada.safeParse(entrada).success;
    const conferir = etapa === 1 && pedidoConferencia.safeParse(entrada).success;
    const reconferir = etapa === 2 && pedidoReconferencia.safeParse(entrada).success;
    const conferirSimples = reconferir || (etapa === 2 && pedidoConferencia.safeParse(entrada).success);
    const reconferirPreco = etapa === 4 && pedidoReconferencia.safeParse(entrada).success;
    const conferirPreco = reconferirPreco || (etapa === 4 && pedidoConferencia.safeParse(entrada).success);
    const conferirPausa = (etapa === 6 || etapa === 7) && pedidoConferencia.safeParse(entrada).success;
    const novosDados = etapa>8 || retomar || conferir || conferirSimples || conferirPreco || conferirPausa ? null : dadosCatalogTeste(etapa, entrada);
    return await ctx.cliente.transacao(async tx => {
      await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${'gestao-catalog-test:' + tx.parceiroId + ':' + ofertaId},0))::text`;
      const origem = await ofertaDaReleitura(tx, ofertaId);
      const usuarioId = ctx.sessao.userId;
      if (!origem || !destinoCatalogTeste(env,tx.parceiroId,ofertaId,origem,usuarioId)) return bloqueado;
      const historico = await tx.gestaoCatalogTest.findMany({where:{ofertaId},orderBy:ordemCatalogTeste});
      if (historico.some(l => l.consultaSha256 !== origem.consultaSha256 ||
          l.conexaoId !== origem.conexaoId || l.usuarioId !== usuarioId)) return bloqueado;
      if (etapa>8) {
        const base = etapasVigentesCatalogTeste(historico.filter(l=>l.etapa<=8),origem.merchantId);
        if (base?.length!==8 || base.some(l=>l.estado!=='CONFIRMADO') || !await clienteOficial(origem.appId)) return bloqueado;
        const oficiais = historico.filter(l=>l.etapa>8);
        const passo = sequenciaOficial(oficiais);
        const leitura = pedidoConferencia.safeParse(entrada).success;
        const retomada = pedidoRetomada.safeParse(entrada).success;
        if (etapa!==passo.proxima || leitura!==passo.conferir || retomada!==passo.retomar) return bloqueado;
        const operacao = leitura ? 'OFICIAL_CONFERIR' : operacoesOficiais[etapa-9];
        const tentativa = leitura || retomada ? oficiais.at(-1)!.tentativa+1 : 1;
        const dados:Prisma.JsonObject = JSON.parse(JSON.stringify(leitura || retomada ? oficiais.at(-1)!.dados :
          dadosOficiais(etapa,entrada,origem.merchantId)));
        planoOficial([...oficiais,{etapa,operacao,tentativa,dados,estado:'EM_EXECUCAO',recibo:null}],origem.merchantId);
        await tx.gestaoCatalogTest.create({data:{parceiroId:tx.parceiroId,ofertaId,usuarioId,etapa,operacao,tentativa,
          dados,conexaoId:origem.conexaoId,consultaSha256:origem.consultaSha256}});
        return {ok:true,mensagem:leitura?'Conferência registrada, sem novo envio.':'Etapa oficial registrada. Aguarde a conferência.'};
      }
      if (historico.some(l=>l.etapa>8)) return bloqueado;
      // O envio original nunca reabre uma falha. A confirmação de retomada nunca inicia uma nova sequência.
      const preparar = reconferir ? dadosParaReconferenciaSimples : dadosParaConferenciaSimples;
      const simples = conferirSimples ? preparar(historico, origem.merchantId) : undefined;
      if (conferirSimples && !simples) return bloqueado;
      const prepararPreco = reconferirPreco ? dadosParaReconferenciaPreco : dadosParaConferenciaPreco;
      const preco = conferirPreco ? prepararPreco(historico, origem.merchantId) : undefined;
      if (conferirPreco && !preco) return bloqueado;
      const prepararPausa = etapa === 7 ? dadosParaConferenciaPausaSimples : dadosParaConferenciaPausa;
      const pausa = conferirPausa ? prepararPausa(historico, origem.merchantId) : undefined;
      if (conferirPausa && !pausa) return bloqueado;
      const dados = conferir ? dadosParaConferencia(historico) : retomar ? dadosParaRetomada(historico) :
        pausa ?? preco ?? simples?.dados ?? novosDados;
      // Só a projeção para o plano omite a pausa incerta. A fila mantém o recibo original.
      const anteriores = pausa ? historico.slice(0, -1) : simples ? historico.slice(0, 3) : preco ? historico.slice(0, 7) : historico;
      const linhas = retomar || conferir ? [] : etapasVigentesCatalogTeste(anteriores, origem.merchantId);
      if (!dados || !linhas || linhas.length !== etapa - 1 || linhas.some(l => l.estado !== 'CONFIRMADO')) return bloqueado;
      let dadosDaFila: unknown = dados;
      if (!simples && 'foto' in dados && dados.foto !== undefined) {
        const limpo = montarUploadTeste(origem.merchantId,dados.foto);
        const foto = z.object({image:z.string().max(350000)}).parse(limpo.corpo).image;
        dadosDaFila = { ...dados, foto };
      }
      const operacaoPausa = etapa === 7 ? 'CONFERIR_PAUSA_SIMPLES' : 'CONFERIR_PAUSA_OPCAO';
      const operacao = conferir ? 'CONFERIR_CATEGORIA' : simples ? 'CONFERIR_SIMPLES' :
        preco ? 'CONFERIR_PRECO_ITEM' : pausa ? operacaoPausa : etapasCatalog[etapa-1][0];
      const tentativa = conferir || reconferir || reconferirPreco ? 3 : retomar || simples || preco || pausa ? 2 : 1;
      const json: Prisma.JsonObject = JSON.parse(JSON.stringify(dadosDaFila));
      const recibo = simples ? { imagem: simples.imagem } : null;
      planoCatalogTeste([...linhas, {etapa,operacao,tentativa,estado:'EM_EXECUCAO',dados:json,recibo}]);
      await tx.gestaoCatalogTest.create({data:{parceiroId:tx.parceiroId,ofertaId,usuarioId,etapa,operacao,tentativa,
        dados:json,conexaoId:origem.conexaoId,consultaSha256:origem.consultaSha256}});
      return {ok:true,mensagem:'Etapa registrada. Confira o resultado antes de continuar.'};
    });
  } catch {
    return {ok:false,mensagem:'Etapa sem confirmação. Confira o histórico, os campos, o preço e a imagem antes de continuar.'};
  }
}
