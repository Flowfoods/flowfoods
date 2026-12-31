import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { doParceiro } from '@/lib/erp/tenant';
import { REFERENCIA_CATALOG } from '../core/campos';
import { exigirConfiguracao, integracaoIfoodAtiva } from '../core/cofre';
import { registrarRecusaCatalog, resolverAlvoCatalogProducao } from '../core/emissao-catalog-producao';
import { gravarDetalheCatalog, inventarioAnterior } from '../core/detalhe-catalog';
import { gravarInventario } from '../core/inventario-salvo';
import { comPosseCatalogProducao, type PosseAnalytics } from '../core/posse-analytics';
import { armazemEmMemoria } from './auth';
import { consumirLeituraCatalog } from './autorizacao-catalog-producao';
import { conferirCatalogProducao, importarCatalogDetalhado, importarCatalogProducao, type DependenciasCatalogProducao } from './leitura-catalog-producao';
import { Limitador, LIMITES_POR_MINUTO } from './limitador';
import { buscarOrigemCatalogProducao, type OrigemCatalog } from './origem-catalog-producao';
import type { Transporte } from './transporte';

const id = z.string().regex(/^(?!--)[A-Za-z0-9_-]{1,128}$/);
const opcoes = z.strictObject({ '--parceiro': id, '--autorizacao': id });
type Argumentos = z.infer<typeof opcoes>;
interface Dependencias {
  importarInventario?: boolean;
  detalhado?: boolean;
  env: Readonly<Record<string, string | undefined>>;
  transporte: Transporte;
  signal?: AbortSignal;
  relogio?: () => number;
}

const recusa = (motivo: string, codigo = 2) => ({
  codigo, recibo: {
    estado: codigo === 2 ? 'RECUSADA' : 'INCONCLUSIVA', motivo,
    inicioGet: null, duracaoMs: null, http: null, catalogos: null,
  },
});

function ligado({ env, signal }: Dependencias) {
  return !signal?.aborted && env.SERVICO_DA_INTEGRACAO === '1' && integracaoIfoodAtiva(env);
}

async function executarComPosse(args: Argumentos, d: Dependencias, posse: PosseAnalytics, banco: PrismaClient) {
  const { '--parceiro': parceiroId, '--autorizacao': autorizacaoId } = args;
  const relogio = d.relogio ?? Date.now;
  const vigente = async () => await posse.confirmar() && ligado(d);
  if (!await vigente()) return recusa('servico-indisponivel');
  // Os dois IDs localizam a decisão de nível 1. Nenhum detalhe da loja ou do app vem da linha de comando.
  const decisao = await doParceiro(parceiroId, banco, { somenteLeitura: true }).autorizacaoLeituraCatalog.findFirst({
    where: {
      id: autorizacaoId, consumidaEm: null, revogadaEm: null, expiraEm: { gt: new Date(relogio()) },
      modulo: { modulo: 'CATALOG', estado: 'AUTORIZADO' },
    },
    select: { moduloId: true },
  });
  if (!decisao) return recusa('autorizacao-indisponivel');
  const destino = await resolverAlvoCatalogProducao(parceiroId, decisao.moduloId, banco);
  if (!destino || destino.parceiroId !== parceiroId) return recusa('origem-indisponivel');
  let consumida: { expiraEm: number; origem: OrigemCatalog } | undefined;
  const dependencias: DependenciasCatalogProducao = {
    env: d.env, relogio, armazem: armazemEmMemoria(),
    limitador: new Limitador(relogio, undefined, { ...LIMITES_POR_MINUTO, catalog: 90 }),
    async origem(alvo) {
      const atual = await buscarOrigemCatalogProducao(alvo, banco);
      return atual?.moduloId === decisao.moduloId && await vigente() ? atual : null;
    },
    async consumirUmaVez(solicitacao) {
      if (!await vigente()) return null;
      // O consumo compara o hash e a revisão no banco antes do primeiro OAuth.
      const aceite = await consumirLeituraCatalog(solicitacao, banco);
      if (aceite) consumida = aceite;
      return aceite;
    },
    transporte(p) {
      const restante = (consumida?.expiraEm ?? 0) - relogio();
      if (!ligado(d) || !Number.isSafeInteger(restante) || restante <= 0) throw new Error('Saída interrompida.');
      return d.transporte({ ...p, tempoMaximoMs: Math.min(p.tempoMaximoMs, restante) });
    },
  };
  const entrada = { ...destino, autorizacaoId };
  if (d.detalhado) {
    dependencias.anterior = origem => inventarioAnterior(doParceiro(parceiroId, banco, { somenteLeitura: true }), origem);
    // Este ciclo não muda o grant interno, inclusive na recusa do provedor.
    return importarCatalogDetalhado(entrada, dependencias, async (origem, id, dados, recibos) =>
      await vigente() && await gravarDetalheCatalog(origem, id, dados, recibos, banco));
  }
  const resultado = d.importarInventario
    ? await importarCatalogProducao(entrada, dependencias, async (origem, idAutorizacao, dados) =>
        await vigente() && await gravarInventario(origem, idAutorizacao, dados, banco))
    : await conferirCatalogProducao(entrada, dependencias);
  // O recibo registra somente o HTTP do GET. Uma falha de OAuth não retira a aprovação da loja.
  if (resultado.recibo.http === 403 && consumida) {
    const registrada = await registrarRecusaCatalog(consumida.origem, banco).catch(() => false);
    if (!registrada) return { ...resultado, recibo: { ...resultado.recibo, motivo: 'recusa-nao-registrada' } };
  }
  return resultado;
}

/** Uma execução avulsa no worker. Nunca emite, procura a próxima ou reabre uma autorização. */
export async function executarComandoCatalogProducao(args: readonly string[], d: Dependencias) {
  if ((d.detalhado && !d.importarInventario) || args.length !== 4) return recusa('parametros-invalidos');
  const lidos = opcoes.safeParse({ [args[0]]: args[1], [args[2]]: args[3] });
  if (!lidos.success) return recusa('parametros-invalidos');
  const url = d.env.DATABASE_URL;
  if (!ligado(d) || !url) return recusa('servico-indisponivel');
  try {
    if (!exigirConfiguracao([REFERENCIA_CATALOG], d.env)) return recusa('configuracao');
  } catch {
    return recusa('configuracao');
  }
  try {
    const resultado = await comPosseCatalogProducao(url, async posse => {
      // Mesma base da trava. O cliente não emite logs de consultas nem mensagens com os parâmetros.
      const banco = new PrismaClient({ datasources: { db: { url } }, log: [], errorFormat: 'minimal' });
      try {
        return await executarComPosse(lidos.data, d, posse, banco);
      } finally {
        await banco.$disconnect();
      }
    });
    return resultado ?? recusa('em-execucao');
  } catch {
    // Uma perda de sessão pode ocorrer depois do consumo. Não recomendar nova tentativa.
    return recusa('execucao-interrompida', 1);
  }
}
