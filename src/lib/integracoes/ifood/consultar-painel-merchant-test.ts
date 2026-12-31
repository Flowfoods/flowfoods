import { randomUUID } from 'node:crypto';
import { setTimeout as aguardar } from 'node:timers/promises';
import { CABECALHO_DE_HOMOLOGACAO } from '../core/ambiente';
import { API_IFOOD_PADRAO, integracaoIfoodAtiva } from '../core/cofre';
import { CAMINHO_DAS_LOJAS } from './leitura-test';
import { conferirCanaisPainelMerchantTest, conferirDetalhePainelMerchantTest, conferirPainelMerchantTest,
  paginaMerchantTestValida } from './merchant-painel-test';
import { resumirPausasMerchantTest } from './merchant-pausas-test';
import { alvoCiclo } from './ciclo-merchant-tipos';
import { compararPausaSemFuso, diagnosticarPausaRecusada, pausaUtcDaProposta,
  type LeitorPausaPendente } from './diagnostico-pausas-test';
import { origemMerchantTest, type OrigemDaLeitura } from './merchant-recibo-test';
import { confirmarMerchantTest, type DependenciasMerchantTest } from './merchant-worker-test';
import type { Transporte } from './transporte';

const invalidos = {
  LISTA: 'lista-invalida', DETALHE: 'detalhe-invalido', STATUS: 'status-invalido',
  PAUSAS: 'pausas-invalidas', HORARIOS: 'horarios-invalidos',
} as const;
type Etapa = keyof typeof invalidos;
type Chamada = { etapa: Etapa; em: string; http: number | null };
type Painel = Extract<ReturnType<typeof conferirPainelMerchantTest>, { estado: 'CONFERIDA' }>;
export type ResultadoPainelMerchantTest =
  | { situacao: 'BLOQUEADA'; motivo: string; resultado: null }
  | { situacao: 'INCONCLUSIVA'; motivo: string; resultado: { chamadas: Chamada[]; painel: null } }
  | { situacao: 'CONFERIDA'; motivo: null; resultado: { chamadas: Chamada[]; painel: Painel } };

function ativo(d: DependenciasMerchantTest) {
  return d.env.SERVICO_DA_INTEGRACAO === '1' && integracaoIfoodAtiva(d.env);
}

/** Uma consulta manual. O worker confere o vínculo antes de cada acesso e antes da publicação.
 * Os cinco corpos ficam apenas em memória durante a validação. Só a projeção segue para o ERP. */
export async function consultarPainelMerchantTest(origem: OrigemDaLeitura,
  d: DependenciasMerchantTest & { lerPausaPendente?: LeitorPausaPendente }):
Promise<ResultadoPainelMerchantTest> {
  const leitura = origemMerchantTest.safeParse(origem);
  if (!leitura.success || !ativo(d)) return { situacao: 'BLOQUEADA', motivo: 'origem-invalida', resultado: null };
  const alvo = leitura.data;
  const id = alvo.merchantId;
  const base = CAMINHO_DAS_LOJAS + '/' + id;
  const caminhos = { LISTA: CAMINHO_DAS_LOJAS, DETALHE: base, STATUS: base + '/status',
    PAUSAS: base + '/interruptions', HORARIOS: base + '/opening-hours' };
  const chamadas: Chamada[] = [];
  const recibos: Partial<Record<Etapa, unknown>> = {};
  let etapa: Etapa = 'LISTA';
  let iniciou = false;
  let causaPausas: string | undefined;

  function falha(motivo?: string): ResultadoPainelMerchantTest {
    const ultima = chamadas.at(-1);
    if (!ultima) return { situacao: 'BLOQUEADA', motivo: 'origem-invalida', resultado: null };
    const http = ultima.http;
    const causa = http === 401 || http === 403 ? 'acesso-negado' : http === null ? 'sem-resposta'
      : http !== 200 ? 'consulta-recusada' : ultima.etapa === etapa ? invalidos[etapa] : 'origem-invalida';
    return { situacao: 'INCONCLUSIVA', motivo: motivo ?? causaPausas ?? causa, resultado: { chamadas, painel: null } };
  }

  const transporte: Transporte = async p => {
    if (!ativo(d)) throw new Error('Leitura desativada.');
    const tokenInicial = !iniciou && p.metodo === 'POST' && p.url === API_IFOOD_PADRAO + '/authentication/v1.0/oauth/token';
    iniciou = true;
    if (tokenInicial) return d.transporte(p);
    // Uma troca de token após a lista quebraria a prova de autorização. Nenhuma repetição de GET.
    const pagina = etapa === 'LISTA' ? '?page=' + (chamadas.length + 1) + '&size=100' : '';
    const anterior = chamadas.at(-1);
    if (p.metodo !== 'GET' || p.corpo !== undefined || p.cabecalhos[CABECALHO_DE_HOMOLOGACAO] !== 'true' ||
        p.url !== API_IFOOD_PADRAO + caminhos[etapa] + pagina || !p.cabecalhos.Authorization ||
        (anterior && anterior.http !== 200) || (etapa !== 'LISTA' && recibos[etapa])) {
      throw new Error('Fora da sequência Merchant TEST.');
    }
    // Não inventar horários para duas requisições no mesmo milissegundo.
    if (anterior && Date.now() === Date.parse(anterior.em)) await aguardar(2);
    const em = new Date().toISOString();
    if (anterior && em <= anterior.em) throw new Error('Relógio inconsistente.');
    const registro: Chamada = { etapa, http: null, em };
    chamadas.push(registro);
    const r = await d.transporte(p);
    registro.http = r.status;
    if (r.status === 200) {
      let corpo: unknown = JSON.parse(r.corpo);
      if (etapa === 'LISTA' && !paginaMerchantTestValida(corpo)) throw new Error('Página inválida.');
      if (etapa === 'DETALHE') conferirDetalhePainelMerchantTest(id, corpo);
      if (etapa === 'STATUS') conferirCanaisPainelMerchantTest(id, corpo);
      if (etapa === 'PAUSAS') {
        try { resumirPausasMerchantTest(id, corpo); }
        catch (erro) {
          if (!alvoCiclo(alvo.lojaId, id)) throw erro;
          causaPausas = diagnosticarPausaRecusada(id, corpo);
          if (causaPausas !== 'pausas-local' || !d.lerPausaPendente) throw erro;
          const proposta = await d.lerPausaPendente();
          const utc = pausaUtcDaProposta(alvo, corpo, proposta);
          if (!utc) {
            causaPausas = compararPausaSemFuso(id, corpo, proposta);
            throw erro;
          }
          resumirPausasMerchantTest(id, utc);
          corpo = utc;
          causaPausas = undefined;
        }
      }
      // confirmarMerchantTest só prossegue com a última página se contiver a loja pedida.
      const requisicaoId = r.cabecalhos['x-request-id'] ?? r.cabecalhos['x-trace-id'] ?? randomUUID();
      recibos[etapa] = { ...alvo, em, requisicaoId, metodo: 'GET', caminho: caminhos[etapa], http: 200, corpo };
    }
    return r;
  };

  try {
    const acesso = await confirmarMerchantTest(alvo, { ...d, transporte, repetirTokenAposLimite: false }, 'ate-encontrar');
    if (acesso.falha) return falha();
    for (const proxima of ['DETALHE', 'STATUS', 'PAUSAS', 'HORARIOS'] as const) {
      etapa = proxima;
      const r = await acesso.cliente.chamar({ metodo: 'GET', caminho: caminhos[etapa], familia: 'merchant' });
      if (!r.ok || r.status !== 200) return falha();
    }
    const painel = conferirPainelMerchantTest({ ...alvo, lista: recibos.LISTA, detalhe: recibos.DETALHE,
      status: recibos.STATUS, pausas: recibos.PAUSAS, horarios: recibos.HORARIOS });
    if (painel.estado !== 'CONFERIDA') {
      return falha(painel.etapa === 'SEQUENCIA' || painel.etapa === 'ORIGEM' ? 'sequencia-invalida' : invalidos[painel.etapa]);
    }
    return { situacao: 'CONFERIDA', motivo: null, resultado: { chamadas, painel } };
  } catch {
    return falha();
  }
}
