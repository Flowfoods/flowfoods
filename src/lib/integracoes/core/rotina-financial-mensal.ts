/**
 * Coleta Financial mensal pelo worker (decisão de Rodolfo, 10/12/2026: "Worker coleta todo mês").
 *
 * Uma vez por mês, a partir do dia 8 (decisão de Rodolfo, 10/12/2026: lançamentos dos últimos dias chegam ao iFood
 * com atraso), o worker confere a competência anterior (mês civil em São Paulo) de cada conexão FINANCIAL já
 * autorizada em produção, com a mesma leitura que antes era rodada à mão no terminal do worker
 * (`conferirFinancialProducao`): só leitura no iFood, recibo gravado no histórico da competência, sem lançamento.
 *
 * - Nenhuma conexão é criada, autorizada ou ativada aqui. A lista é só de candidatas: a leitura reconfere parceiro,
 *   módulo liberado, vínculo, app homologado e segredo antes de qualquer chamada.
 * - Competência com recibo confirmado não é lida de novo. Sem recibo, cada conexão tem no máximo uma tentativa por dia
 *   neste processo.
 * - Cada tentativa (coletada, recusada ou inconclusiva) fica registrada para a mesa de fechamento, sem valores
 *   (`tentativas-financial.ts`). Se o registro falhar, a coleta segue e o resultado continua no log.
 * - Um processo por vez (trava de sessão no banco), inclusive na troca de containers do deploy. O comando manual não
 *   pega essa trava: rodado junto, pode deixar duas observações da mesma competência (sem lançamento).
 * - Erro de banco num parceiro não impede os demais: fica no log com o parceiro, e a volta segue.
 * - O log leva estado, motivo e contagem de eventos; nunca valores.
 */
import type { PrismaClient } from '@prisma/client';
import { prisma, travarTenant } from '@/lib/db';
import { moduloLiberado } from '@/lib/erp/liberacao';
import { doParceiro } from '@/lib/erp/tenant';
import { conferirFinancialProducao } from '../ifood/leitura-financial-producao';
import { integracaoIfoodAtiva } from './cofre';
import { comPosseFinancialMensal } from './posse-analytics';
import { FALHA_INTERNA, registrarTentativaFinancial, resumirTentativaFinancial, type ResumoTentativaFinancial } from './tentativas-financial';

type Log = (estado: string, detalhe?: Record<string, string | number>) => void;

export const FUSO_DA_COMPETENCIA = 'America/Sao_Paulo';
/** Dia do mês (em São Paulo) a partir do qual o mês anterior é coletado. */
export const DIA_DA_COLETA = 8;
/** De quanto em quanto tempo a rotina olha se há competência a coletar. */
export const INTERVALO_DA_ROTINA_MS = 6 * 60 * 60 * 1000;
/** Primeira olhada depois que o worker sobe: dá tempo ao resto do worker iniciar. */
export const ESPERA_INICIAL_MS = 60 * 1000;
/** Sem recibo confirmado, a mesma conexão e competência só é tentada de novo depois disto. */
export const ESPERA_ENTRE_TENTATIVAS_MS = 24 * 60 * 60 * 1000;

function hojeNoFuso(agora: Date): { ano: number; mes: number; dia: number } {
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO_DA_COMPETENCIA, year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(agora);
  const valor = (tipo: Intl.DateTimeFormatPartTypes) => Number(partes.find(p => p.type === tipo)?.value);
  return { ano: valor('year'), mes: valor('month'), dia: valor('day') };
}

/** O mês anterior ao de `agora`, no fuso da operação ("YYYY-MM"). */
export function competenciaAnterior(agora: Date): string {
  const { ano, mes } = hojeNoFuso(agora);
  return mes === 1 ? `${ano - 1}-12` : `${ano}-${String(mes - 1).padStart(2, '0')}`;
}

/** A competência a coletar agora: o mês anterior, só a partir do `DIA_DA_COLETA`; antes disso, nenhuma. */
export function competenciaDaColeta(agora: Date): string | null {
  return hojeNoFuso(agora).dia >= DIA_DA_COLETA ? competenciaAnterior(agora) : null;
}

export interface FontesFinancialMensal {
  /** Parceiros ativos fora da homologação de integração. */
  parceiros(): Promise<string[]>;
  /** Conexões candidatas do parceiro: FINANCIAL autorizado ou ativo, iFood, produção, conexão e loja ativas, módulo liberado. */
  conexoes(parceiroId: string): Promise<string[]>;
  /** Já há recibo confirmado desta conexão na competência? */
  confirmada(parceiroId: string, conexaoId: string, competencia: string): Promise<boolean>;
  /** Registra o resultado da tentativa para a mesa de fechamento. */
  registrar(entrada: { parceiroId: string; conexaoId: string; competencia: string }, resumo: ResumoTentativaFinancial): Promise<boolean>;
}

export function fontesDoBanco(banco?: PrismaClient): FontesFinancialMensal {
  const cadastro = banco ? travarTenant(banco) : prisma;
  return {
    async parceiros() {
      const lista = await cadastro.parceiroFlow.findMany({
        where: { status: 'ATIVO', homologacaoDeIntegracao: false },
        orderBy: { id: 'asc' }, select: { id: true },
      });
      return lista.map(p => p.id);
    },
    async conexoes(parceiroId) {
      const modulos = await doParceiro(parceiroId, banco, { somenteLeitura: true }).transacao(async tx => {
        if (!await moduloLiberado(tx, 'integracao')) return [];
        return tx.integracaoConexaoModulo.findMany({
          where: { parceiroId, modulo: 'FINANCIAL', estado: { in: ['AUTORIZADO', 'ATIVO'] },
            conexao: { provedor: 'IFOOD', ambiente: 'PRODUCAO', estado: 'ATIVA', loja: { ativa: true },
              OR: [{ marcaId: null }, { marca: { ativa: true } }] } },
          orderBy: { conexaoId: 'asc' }, select: { conexaoId: true },
        });
      });
      return [...new Set(modulos.map(m => m.conexaoId))];
    },
    async confirmada(parceiroId, conexaoId, competencia) {
      const recibo = await doParceiro(parceiroId, banco, { somenteLeitura: true }).integracaoEvidenciaEventosFinancial
        .findFirst({ where: { parceiroId, conexaoId, competencia }, select: { id: true } });
      return recibo !== null;
    },
    registrar: (entrada, resumo) => registrarTentativaFinancial(entrada, resumo, banco),
  };
}

export interface DependenciasFinancialMensal {
  fontes: FontesFinancialMensal;
  conferir: (entrada: { parceiroId: string; conexaoId: string; competencia: string }) =>
    ReturnType<typeof conferirFinancialProducao>;
  ativa: () => boolean;
  agora: () => Date;
  /** Roda `executar` só se obtiver a posse exclusiva; `null` quando outro processo a tem. */
  posse: <T>(executar: (ainda: () => Promise<boolean>) => Promise<T>) => Promise<T | null>;
}

function dependenciasPadrao(): DependenciasFinancialMensal {
  return {
    fontes: fontesDoBanco(),
    conferir: entrada => conferirFinancialProducao(entrada),
    ativa: () => integracaoIfoodAtiva(),
    agora: () => new Date(),
    posse: async executar => {
      const url = process.env.DATABASE_URL;
      if (!url) return null;
      return comPosseFinancialMensal(url, p => executar(() => p.confirmar()));
    },
  };
}

export function criarRotinaFinancialMensal(log: Log, d: DependenciasFinancialMensal = dependenciasPadrao(), signal?: AbortSignal) {
  const tentativas = new Map<string, number>();
  return async function volta(): Promise<void> {
    if (signal?.aborted || !d.ativa()) return;
    const competencia = competenciaDaColeta(d.agora());
    if (competencia === null) return;
    // Tentativas de competências passadas não servem mais.
    for (const chave of tentativas.keys()) if (!chave.endsWith(':' + competencia)) tentativas.delete(chave);
    const obtida = await d.posse(async ainda => {
      for (const parceiroId of await d.fontes.parceiros()) {
        try {
          for (const conexaoId of await d.fontes.conexoes(parceiroId)) {
            if (signal?.aborted || !d.ativa() || !await ainda()) return;
            const chave = `${parceiroId}:${conexaoId}:${competencia}`;
            const ultima = tentativas.get(chave);
            if (ultima !== undefined && d.agora().getTime() - ultima < ESPERA_ENTRE_TENTATIVAS_MS) continue;
            if (await d.fontes.confirmada(parceiroId, conexaoId, competencia)) continue;
            tentativas.set(chave, d.agora().getTime());
            const entrada = { parceiroId, conexaoId, competencia };
            const registrar = async (resumo: () => ResumoTentativaFinancial) => {
              try {
                if (!await d.fontes.registrar(entrada, resumo())) log('tentativa-nao-registrada', { ...entrada, erro: 'conexao-ausente' });
              } catch (e) {
                // O registro é acessório: a coleta segue e o resultado já está no log.
                log('tentativa-nao-registrada', { ...entrada, erro: e instanceof Error ? e.name : 'desconhecido' });
              }
            };
            let resultado: Awaited<ReturnType<DependenciasFinancialMensal['conferir']>>;
            try {
              resultado = await d.conferir(entrada);
            } catch (e) {
              await registrar(() => FALHA_INTERNA);
              throw e;
            }
            const { codigo, recibo } = resultado;
            const motivo = 'motivo' in recibo ? recibo.motivo : 'pendencias' in recibo ? recibo.pendencias.join(',') : '';
            const eventos = 'eventos' in recibo ? recibo.eventos : 0;
            log(codigo === 0 ? 'coletada' : recibo.estado === 'RECUSADA' ? 'recusada' : 'inconclusiva',
              { parceiroId, conexaoId, competencia, codigo, motivo, eventos });
            await registrar(() => resumirTentativaFinancial(resultado));
          }
        } catch (e) {
          // Um parceiro com erro de banco não tira a coleta dos seguintes; o texto do erro não vai ao log.
          if (signal?.aborted) return;
          log('falha-parceiro', { parceiroId, competencia, erro: e instanceof Error ? e.name : 'desconhecido' });
        }
      }
    });
    if (obtida === null) log('sem-posse', { competencia });
  };
}

/** Laço do worker: primeira volta pouco depois de subir, depois a cada `INTERVALO_DA_ROTINA_MS` (do dia 1 ao 7, a volta não faz nada). */
export async function executarRotinaFinancialMensal(signal: AbortSignal, log: Log,
  d?: DependenciasFinancialMensal, tempos = { inicial: ESPERA_INICIAL_MS, intervalo: INTERVALO_DA_ROTINA_MS }): Promise<void> {
  const volta = criarRotinaFinancialMensal(log, d, signal);
  const esperar = (ms: number) => new Promise<void>(resolve => {
    if (signal.aborted) return resolve();
    const acabar = () => { clearTimeout(timer); signal.removeEventListener('abort', acabar); resolve(); };
    const timer = setTimeout(acabar, ms);
    signal.addEventListener('abort', acabar, { once: true });
  });
  await esperar(tempos.inicial);
  while (!signal.aborted) {
    try { await volta(); }
    catch { log('falha', { motivo: 'Coleta Financial mensal interrompida; nova volta no próximo intervalo.' }); }
    await esperar(tempos.intervalo);
  }
}
