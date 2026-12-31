import { CABECALHO_DE_HOMOLOGACAO } from '../core/ambiente';
import { API_IFOOD_PADRAO, integracaoIfoodAtiva } from '../core/cofre';
import { executarCicloGrade } from './ciclo-grade-test';
import { alvoCiclo, pedidoCiclo, type ContextoCiclo, type DesfechoCiclo, type PassoCiclo } from './ciclo-merchant-tipos';
import { executarCicloPausa } from './ciclo-pausa-test';
import { CAMINHO_DAS_LOJAS } from './leitura-test';
import { resumirGradeMerchantTest } from './merchant-grade-test';
import { conferirCanaisPainelMerchantTest, conferirDetalhePainelMerchantTest, paginaMerchantTestValida } from './merchant-painel-test';
import { origemMerchantTest, type OrigemDaLeitura } from './merchant-recibo-test';
import { confirmarMerchantTest, type DependenciasMerchantTest } from './merchant-worker-test';
import type { Transporte } from './transporte';

type Controle = {
  origem: OrigemDaLeitura;
  acao: string;
  dia: string | null;
  conflito: boolean;
  backup: unknown;
  historicoGrade?: unknown;
  salvar: ContextoCiclo['salvar'];
};

function sobreposicao(http: number, corpo: string) {
  if (http !== 400 && http !== 409) return false;
  let valor;
  try { valor = JSON.parse(corpo); } catch { return false; }
  const codigo = valor?.error?.code ?? valor?.errorCode ?? valor?.code ?? valor?.error;
  if (http === 409) return codigo === 'InterruptionOverlap';
  // Um 400 genérico não comprova a causa do erro. Não guardar a mensagem do provedor.
  if (['ShiftOverlap','OverlappingShifts','OpeningHoursOverlap'].includes(codigo)) return true;
  if (codigo != null && codigo !== 'BadRequest' && codigo !== 'Bad Request') return false;
  return [valor?.message, valor?.error?.message].some(t =>
    typeof t === 'string' && /^(overlapping shifts|shifts overlap|turnos sobrepostos|sobreposição de turnos)\.?$/i.test(t.trim()));
}

function etapa(rota: PassoCiclo['rota'], metodo: PassoCiclo['metodo']): PassoCiclo {
  return { rota, metodo, em: new Date().toISOString(), http: null };
}

function projetarGrade(p: PassoCiclo, id: string, dados: unknown) {
  const { turnos } = resumirGradeMerchantTest(id, dados);
  p.turnos = turnos.map(({ diaDaSemana, inicioLocal, duracaoEmMinutos }) =>
    ({ diaDaSemana, inicioLocal, duracaoEmMinutos }));
  p.quantidade = p.turnos.length;
}

/** A origem é resolvida no servidor. A fila verifica posse, acesso e prazo antes de cada pedido HTTP.
 * Só a projeção dos passos é publicada. Uma confirmação cobre um único ciclo, sem repetição automática. */
export async function executarCicloMerchantTest(c: Controle, d: DependenciasMerchantTest):
Promise<DesfechoCiclo & { passos: PassoCiclo[] }> {
  const passos: PassoCiclo[] = [];
  const recuperacao = c.backup != null;
  let protegido = recuperacao;
  function interromper(motivo: string): DesfechoCiclo & { passos: PassoCiclo[] } {
    return { situacao: protegido ? 'RECUPERAR' : 'FALHOU', motivo, passos };
  }
  const origem = origemMerchantTest.safeParse(c.origem);
  const pedido = pedidoCiclo.safeParse({ acao: c.acao, dia: c.dia, conflito: c.conflito });
  const ativo = () => d.env.SERVICO_DA_INTEGRACAO === '1' && integracaoIfoodAtiva(d.env);
  if (!origem.success || !ativo() || !pedido.success || c.acao === 'RECUPERAR' ||
      !alvoCiclo(origem.data.lojaId, origem.data.merchantId)) return interromper('origem-indisponivel');
  const id = origem.data.merchantId;
  const base = CAMINHO_DAS_LOJAS + '/' + id;
  const salvar = async (backup: unknown) => {
    await c.salvar(backup);
    protegido = true;
  };
  let alvo: { caminho: string; passo: PassoCiclo; sobreposicao: boolean } | null = null;
  let vinculado = false;
  let autorizado = false;
  let iniciou = false;
  let bloqueado = false;
  const transporte: Transporte = async p => {
    if (bloqueado || !ativo()) throw new Error('Ciclo bloqueado.');
    const token = !iniciou && p.metodo === 'POST' && p.url === API_IFOOD_PADRAO + '/authentication/v1.0/oauth/token';
    iniciou = true;
    if (token) return d.transporte(p);
    const passo = alvo?.passo ?? etapa('LISTA', 'GET');
    const caminho = alvo?.caminho ?? CAMINHO_DAS_LOJAS + '?page=' + (passos.length + 1) + '&size=100';
    if (!p.cabecalhos.Authorization || p.cabecalhos[CABECALHO_DE_HOMOLOGACAO] !== 'true' ||
        p.url !== API_IFOOD_PADRAO + caminho || p.metodo !== passo.metodo || passos.includes(passo) ||
        (!alvo && (vinculado || passos.length >= 10)) || passos.length >= 35 ||
        (p.metodo !== 'GET' && (!autorizado || !protegido))) {
      bloqueado = true;
      throw new Error('Comando fora do ciclo.');
    }
    passo.em = new Date().toISOString();
    passos.push(passo);
    const r = await d.transporte(p);
    passo.http = r.status;
    if (r.status === 401 || r.status === 403) bloqueado = true;
    if (!alvo && r.status === 200 && !paginaMerchantTestValida(JSON.parse(r.corpo))) throw new Error('Lista inválida.');
    if (alvo && passo.conflito) alvo.sobreposicao = sobreposicao(r.status, r.corpo);
    return r;
  };

  try {
    const acesso = await confirmarMerchantTest(origem.data, { ...d, transporte, repetirTokenAposLimite: false }, 'ate-encontrar');
    if (acesso.falha) return interromper('origem-indisponivel');
    vinculado = true;
    const detalhe = etapa('DETALHE', 'GET');
    alvo = { caminho: base, passo: detalhe, sobreposicao: false };
    const cadastro = await acesso.cliente.chamar({ metodo: 'GET', caminho: base, familia: 'merchant' });
    if (!cadastro.ok || cadastro.status !== 200) return interromper('origem-indisponivel');
    conferirDetalhePainelMerchantTest(id, cadastro.dados);
    autorizado = true;
    const chamar: ContextoCiclo['chamar'] = async (metodo, sufixo, corpo, conflito) => {
      const rota = sufixo === '/status' ? 'STATUS' : sufixo === '/opening-hours' ? 'HORARIOS' : 'PAUSAS';
      const pausa = sufixo === '/interruptions';
      const permitida = metodo === 'GET' ? !corpo && (pausa || rota !== 'PAUSAS') :
        metodo === 'PUT' ? c.acao === 'GRADE' && rota === 'HORARIOS' && !!corpo :
        metodo === 'POST' ? !recuperacao && c.acao === 'PAUSA' && pausa && !!corpo :
        c.acao === 'PAUSA' && !corpo && /^\/interruptions\/[a-zA-Z0-9_-]{1,128}$/.test(sufixo);
      if (!permitida || (conflito && (!c.conflito || recuperacao))) throw new Error('Etapa inválida.');
      const passo = etapa(rota, metodo);
      if (conflito) passo.conflito = true;
      if (metodo === 'PUT') projetarGrade(passo, id, corpo);
      const caminho = base + sufixo;
      const registro = { caminho, passo, sobreposicao: false };
      alvo = registro;
      const r = await acesso.cliente.chamar({ caminho, familia: 'merchant', metodo, corpo });
      if (metodo === 'GET' && r.ok && r.status === 200) {
        if (rota === 'STATUS') {
          const canais = conferirCanaisPainelMerchantTest(id, r.dados);
          const canal = canais.find(x => x.operacao === 'DELIVERY' && x.canal !== 'OUTRO')!;
          passo.disponivel = canal.disponivel;
          passo.estado = canal.estado;
          passo.validacoes = canal.validacoes;
        } else if (rota === 'HORARIOS') projetarGrade(passo, id, r.dados);
        else if (Array.isArray(r.dados)) passo.quantidade = r.dados.length;
      }
      return { http: passo.http, ok: r.ok, dados: r.ok ? r.dados : null, sobreposicao: registro.sobreposicao };
    };
    const contexto: ContextoCiclo = { origem: origem.data, dia: c.dia,
      conflito: c.conflito && !(recuperacao && c.acao === 'PAUSA'), backup: c.backup,
      historicoGrade: c.historicoGrade, chamar, salvar };
    const resultado = await (c.acao === 'GRADE' ? executarCicloGrade : executarCicloPausa)(contexto);
    return { ...resultado, passos };
  } catch {
    return interromper('ciclo-interrompido');
  }
}
