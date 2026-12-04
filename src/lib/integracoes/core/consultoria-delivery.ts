import { recorteDaConsultoria } from '@/lib/erp/liberacao';
import type { EstadoDoModuloDeIntegracao } from '@prisma/client';
import { pode, type Alcance } from '@/lib/erp/permissoes';
import { ErroDeRelatorio, type ClienteDoParceiro } from '@/lib/erp/tenant';
import type { ConferenciaCanalSituacaoAnalytics, IndicadoresAnalytics } from '../ifood/painel-campos';
import { lerPainelAnalytics } from './painel-analytics';
import { MAX_DIAS_COMPARACAO, periodosDaConsultoria, resumirPeriodoDaConsultoria, type PeriodoDaConsultoria } from './consultoria-periodos';
import { lerSituacaoAnalyticsDaLoja } from './situacao-analytics';
import { mensagemDaTentativaAnalytics, type ContextoServidorAnalytics, type FonteDaSituacaoAnalytics } from './situacao-analytics-campos';

type FonteDaConsultoria = Pick<FonteDaSituacaoAnalytics, 'chave' | 'nome' | 'marca'>;
type LojaDaConsultoria = { id: string; nome: string };
type VersaoPublicada = { geracao: number; publicadaEm: string; concluidos: string | null; gmvConcluido: string | null };
type HistoricoPublicacoes = { versoes: VersaoPublicada[]; temMais: boolean };
type EstadoVozDoCliente = 'origem-indisponivel' | 'sem-vinculo' | 'aguardando-publicacao' | 'homologacao';

function estadoVozDoCliente(origemDisponivel: boolean, ambiente: 'TEST' | 'PRODUCAO', estado?: EstadoDoModuloDeIntegracao): EstadoVozDoCliente {
  if (!origemDisponivel) return 'origem-indisponivel';
  if (ambiente === 'TEST') return 'homologacao';
  return estado === 'AUTORIZADO' || estado === 'ATIVO' ? 'aguardando-publicacao' : 'sem-vinculo';
}

const LIMITE_VERSOES = 10;

/** A mesma transação de leitura já verificou o vínculo, a identidade e a cobertura do módulo/dia. */
async function lerHistoricoPublicacoes(tx: ClienteDoParceiro, moduloId: string, dia: string): Promise<HistoricoPublicacoes> {
  const candidatas = await tx.integracaoSnapshot.findMany({
    where: { situacao: 'PUBLICADO', execucao: { parceiroId: tx.parceiroId, moduloId, perfil: 'diario', dia: new Date(dia) } },
    orderBy: { geracao: 'desc' }, take: LIMITE_VERSOES + 1,
    select: { id: true, geracao: true, criadoEm: true, vazioOficial: true, numeroGrupos: true, pedidos: true },
  });
  const visiveis = candidatas.slice(0, LIMITE_VERSOES);
  const ids = visiveis.map(v => v.id);
  // Cada linha do snapshot é uma partição disjunta do dia. SUM(bigint) fica em numeric até a saída em texto.
  const somas = ids.length ? await tx.sql<{
    snapshotId: string; grupos: bigint; pedidos: string; concluidos: string; gmvConcluido: string | null;
  }>`SELECT k."snapshotId", COUNT(*) AS grupos, SUM(k.pedidos)::text AS pedidos,
      COALESCE(SUM(k.pedidos) FILTER (WHERE k."orderStatus" = 'CONCLUDED'), 0)::text AS concluidos,
      CASE WHEN COUNT(*) FILTER (WHERE k."orderStatus" = 'CONCLUDED' AND k.gmv IS NULL) = 0
        THEN COALESCE(SUM(k.gmv) FILTER (WHERE k."orderStatus" = 'CONCLUDED'), 0)::text END AS "gmvConcluido"
    FROM "KpiIfoodDia" k WHERE k."parceiroId" = ${tx.parceiroId} AND k."snapshotId" = ANY(${ids}::text[])
    GROUP BY k."snapshotId"` : [];
  const porVersao = new Map(somas.map(s => [s.snapshotId, s]));
  return {
    temMais: candidatas.length > LIMITE_VERSOES,
    versoes: visiveis.map(v => {
      const soma = porVersao.get(v.id);
      const completa = !v.vazioOficial && soma && soma.grupos === BigInt(v.numeroGrupos) && soma.pedidos === v.pedidos.toString();
      const vazio = v.vazioOficial && !soma && v.numeroGrupos === 0 && v.pedidos === 0n;
      return {
        geracao: v.geracao, publicadaEm: v.criadoEm.toISOString(),
        concluidos: completa ? soma.concluidos : vazio ? '0' : null,
        gmvConcluido: completa ? soma.gmvConcluido : vazio ? '0' : null,
      };
    }),
  };
}

export interface VisaoGeralConsultoria {
  estado: 'disponivel' | 'demonstracao' | 'parcial' | 'sem-dados' | 'atraso' | 'falha' | 'pausado';
  mensagem: string;
  publicadaEm: string | null;
  revisaoPendente: boolean;
  ultimaLeituraAnterior: FonteDaSituacaoAnalytics['ultimaLeituraAnterior'];
  cobertura: { fontesCobertas: number; fontesEsperadas: number } | null;
  indicadores: IndicadoresAnalytics | null;
  canalSituacao: ConferenciaCanalSituacaoAnalytics | null;
  historicoPublicacoes: HistoricoPublicacoes | null;
}

export type ResultadoConsultoriaDelivery =
  | { ok: false; motivo: 'bloqueada' | 'consulta'; mensagem: string }
  | ({
      ok: true;
      dia: string;
      ambiente: 'TEST' | 'PRODUCAO';
      loja: LojaDaConsultoria;
      fonte: FonteDaConsultoria;
      vozDoCliente: EstadoVozDoCliente;
      fontesLiberadas: FonteDaConsultoria[];
    } & (
      | { visaoGeral: VisaoGeralConsultoria; comparacao?: never }
      | { visaoGeral?: never; comparacao: { selecionado: PeriodoDaConsultoria; anterior: PeriodoDaConsultoria } }
    ));

const consultaRecusada = (mensagem: string): ResultadoConsultoriaDelivery => ({ ok: false, motivo: 'consulta', mensagem });
const resumirFonte = ({ chave, nome, marca }: FonteDaSituacaoAnalytics): FonteDaConsultoria => ({ chave, nome, marca });

export async function lerConsultoriaDelivery(
  cliente: ClienteDoParceiro,
  alcance: Alcance,
  contexto: ContextoServidorAnalytics,
  filtros: { lojaId?: unknown; fonteId?: unknown; dia?: unknown; inicio?: unknown; fim?: unknown },
): Promise<ResultadoConsultoriaDelivery> {
  if (cliente.parceiroId !== contexto.parceiroId || typeof contexto.homologacaoDeIntegracao !== 'boolean' ||
      !pode(alcance, 'consultoria.ver')) return consultaRecusada('Esta consulta não está incluída no seu acesso.');
  try {
    return await cliente.transacao(async (tx): Promise<ResultadoConsultoriaDelivery> => {
      const recorte = await recorteDaConsultoria(tx);
      if (!recorte?.liberado || !recorte.consultoriaLojaId || !recorte.consultoriaConexaoId) {
        return { ok: false, motivo: 'bloqueada', mensagem: 'A prévia da Consultoria está bloqueada neste parceiro.' };
      }
      const lojaId = recorte.consultoriaLojaId;
      const fonteId = filtros.fonteId === undefined ? recorte.consultoriaConexaoId : filtros.fonteId;
      const liberadas = new Set([recorte.consultoriaConexaoId, ...recorte.conexoesAdicionais]);
      if ((filtros.lojaId !== undefined && filtros.lojaId !== lojaId) ||
          typeof fonteId !== 'string' || !liberadas.has(fonteId) ||
          !pode(alcance, 'consultoria.ver', { lojaId })) {
        return consultaRecusada('Esta loja ou marca não está incluída no recorte liberado para o seu acesso.');
      }
      if (!pode(alcance, 'integracao.ver', { lojaId }) || !pode(alcance, 'faturamento.ver', { lojaId })) {
        return consultaRecusada('A Visão geral usa as permissões de leitura de Integração e Faturamento.');
      }
      const comparar = filtros.inicio !== undefined || filtros.fim !== undefined;
      const periodos = comparar ? periodosDaConsultoria(filtros.inicio, filtros.fim) : null;
      if (comparar && (!periodos || filtros.dia !== undefined)) {
        return consultaRecusada(`Escolha um intervalo de até ${MAX_DIAS_COMPARACAO} dias concluídos com um período anterior válido.`);
      }
      const leitura = await lerSituacaoAnalyticsDaLoja(tx, alcance, contexto, { lojaId, dia: periodos?.selecionado.fim ?? filtros.dia });
      if (!leitura.ok) return consultaRecusada(leitura.mensagem);
      const { situacao, ambiente, dia } = leitura;
      const fonte = situacao?.fontes.find(f => f.chave === fonteId);
      if (!situacao || situacao.loja.id !== lojaId || !fonte) {
        return consultaRecusada('A origem liberada está indisponível. Confira o vínculo desta loja.');
      }
      const { loja } = situacao;
      // As permissões de Analytics e Review pertencem a módulos independentes da mesma marca.
      const conexao = loja.ativa && fonte.vinculada ? await tx.integracaoConexao.findFirst({
        where: { id: fonte.chave, lojaId: loja.id, provedor: 'IFOOD', ambiente },
        select: { idExterno: true, modulos: { where: { modulo: { in: ['ANALYTICS', 'REVIEW'] } }, select: { id: true, modulo: true, estado: true } } },
      }) : null;
      const review = conexao?.modulos.find(m => m.modulo === 'REVIEW');
      // Uma ambiguidade em outra marca da loja não muda o vínculo de Avaliações desta fonte.
      const origemRepetida = conexao && situacao.cobertura === 'vinculo-ambiguo' && await tx.integracaoConexao.findFirst({
        where: { provedor: 'IFOOD', ambiente, idExterno: conexao.idExterno, id: { not: fonte.chave } }, select: { id: true },
      });
      const base = {
        ok: true, dia, ambiente, loja: { id: loja.id, nome: loja.nome }, fonte: resumirFonte(fonte),
        vozDoCliente: estadoVozDoCliente(!!conexao && !origemRepetida, ambiente, review?.estado),
        fontesLiberadas: situacao.fontes.filter(f => liberadas.has(f.chave)).map(resumirFonte),
      } as const;

      const estadoSemValores: VisaoGeralConsultoria = {
        estado: 'pausado', mensagem: fonte.acesso.explicacao, publicadaEm: fonte.versaoDisponivel?.publicadaEm ?? null,
        revisaoPendente: fonte.revisaoPendente,
        ultimaLeituraAnterior: fonte.ultimaLeituraAnterior, cobertura: null, indicadores: null, canalSituacao: null, historicoPublicacoes: null,
      };
      const indisponivel = (visaoGeral: VisaoGeralConsultoria): ResultadoConsultoriaDelivery =>
        periodos ? consultaRecusada(visaoGeral.mensagem) : { ...base, visaoGeral };
      if (!loja.ativa) return indisponivel({ ...estadoSemValores, mensagem: 'A loja deste recorte está inativa.' });
      if (!fonte.vinculada) return indisponivel(estadoSemValores);

      if (!conexao) {
        return indisponivel({ ...estadoSemValores, estado: 'parcial', mensagem: 'A identificação desta fonte precisa ser conferida.' });
      }
      const modulo = conexao.modulos.find(m => m.modulo === 'ANALYTICS');
      if (modulo?.estado !== 'ATIVO') {
        const estado = modulo?.estado === 'PAUSADO' || modulo?.estado === 'ERRO_PERMISSAO' ? 'pausado' : 'sem-dados';
        return indisponivel({ ...estadoSemValores, estado });
      }
      if (periodos) {
        const lerPeriodo = (periodo: { inicio: string; fim: string }) => lerPainelAnalytics(tx, alcance, contexto, {
          lojaId, merchants: conexao.idExterno, ...periodo,
        });
        const selecionado = await lerPeriodo(periodos.selecionado);
        if (!selecionado.ok) return consultaRecusada(selecionado.mensagem);
        const anterior = await lerPeriodo(periodos.anterior);
        if (!anterior.ok) return consultaRecusada(anterior.mensagem);
        if (!selecionado.painel || !anterior.painel) return consultaRecusada('Não foi possível conferir os dois períodos.');
        // Uma execução vigente por parceiro, módulo, dia e perfil. O snapshot pode sobreviver à falha.
        const falhas = await tx.integracaoExecucao.findMany({
          where: { moduloId: modulo.id, perfil: 'diario', estado: 'FALHA', dia: {
            gte: new Date(periodos.anterior.inicio), lte: new Date(periodos.selecionado.fim),
          } },
          select: { dia: true, ultimoErro: true },
        });
        const nivel1 = alcance.nivel === 'FLOWFOODS' && ambiente === 'PRODUCAO';
        const falhasPorDia = new Map(falhas.map(f => [
          f.dia.toISOString().slice(0, 10), mensagemDaTentativaAnalytics('FALHA', f.ultimoErro, nivel1).explicacao,
        ]));
        return { ...base, comparacao: {
          selecionado: resumirPeriodoDaConsultoria(selecionado.painel, falhasPorDia),
          anterior: resumirPeriodoDaConsultoria(anterior.painel, falhasPorDia),
        } };
      }
      const resultado = await lerPainelAnalytics(tx, alcance, contexto, {
        lojaId: loja.id, inicio: dia, fim: dia, merchants: conexao.idExterno,
      }, 'canal-situacao');
      if (!resultado.ok || !resultado.painel) {
        return { ...base, visaoGeral: {
          ...estadoSemValores, estado: 'falha',
          mensagem: resultado.ok ? 'Não foi possível conferir a cobertura desta fonte.' : resultado.mensagem,
        } };
      }
      const { cobertura, resumo } = resultado.painel;
      const fonteDoDia = cobertura.dias[0]?.fontes[0];
      // Uma tentativa posterior pode falhar ou aguardar revisão; só as versões já publicadas compõem o histórico.
      const historicoPublicacoes = cobertura.completa ? await lerHistoricoPublicacoes(tx, modulo.id, dia)
        : fonteDoDia?.estado === 'ausente' || fonteDoDia?.estado === 'versao-pendente' ? { versoes: [], temMais: false } : null;
      const baseDaLeitura = {
        ...estadoSemValores,
        publicadaEm: fonteDoDia?.publicadaEm ?? null,
        revisaoPendente: fonte.revisaoPendente || fonteDoDia?.revisaoPendente === true,
        cobertura: { fontesCobertas: cobertura.paresCobertos, fontesEsperadas: cobertura.paresEsperados },
        indicadores: cobertura.completa ? resumo.indicadores : null,
        historicoPublicacoes,
      };

      let visaoGeral: VisaoGeralConsultoria;
      if (fonte.tentativa?.estado === 'FALHA') {
        visaoGeral = { ...baseDaLeitura, estado: 'falha', mensagem: fonte.tentativa.mensagem.explicacao };
      } else if (baseDaLeitura.revisaoPendente) {
        visaoGeral = { ...baseDaLeitura, estado: 'parcial', mensagem: 'A revisão deste dia está pendente.' };
      } else if (cobertura.completa) {
        visaoGeral = {
          ...baseDaLeitura,
          estado: ambiente === 'TEST' ? 'demonstracao' : 'disponivel',
          canalSituacao: resultado.painel.canalSituacao ?? null,
          mensagem: fonteDoDia?.estado === 'vazio-oficial'
            ? 'A fonte confirmou que não houve movimento no dia.'
            : 'Leitura disponível para a marca e o dia consultados.',
        };
      } else if (fonteDoDia?.estado !== 'ausente') {
        visaoGeral = { ...baseDaLeitura, estado: 'parcial', mensagem: 'A fonte ainda não tem cobertura confirmada para o dia.' };
      } else if (fonte.tentativa?.estado === 'AGUARDANDO' || fonte.ultimaLeituraAnterior) {
        visaoGeral = { ...baseDaLeitura, estado: 'atraso', mensagem: 'A leitura deste dia continua pendente.' };
      } else {
        visaoGeral = { ...baseDaLeitura, estado: 'sem-dados', mensagem: 'Nenhuma leitura foi publicada para a marca nesse dia.' };
      }
      return { ...base, visaoGeral };
    }, { repetivel: true, relatorio: {} });
  } catch (erro) {
    if (erro instanceof ErroDeRelatorio) return consultaRecusada('A consulta está indisponível no momento. Tente novamente mais tarde.');
    throw erro;
  }
}
