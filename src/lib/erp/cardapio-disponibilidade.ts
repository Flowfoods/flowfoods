/**
 * Laboratório determinístico de disponibilidade. Sem cliente HTTP, fila ativa,
 * inscrições ou assinaturas. A aplicação usa somente a leitura da grade.
 */
import type { AvisoPush, PublicoPush } from '@/lib/pwa/envio';
import type { Notificacao } from '@/components/erp/shell/tipos';
import type { LinhaGrade } from './grade-cardapio-campos';
import { pode, type Alcance } from './permissoes';

export const avisoAntes = 10 * 60_000;
type Escopo = { parceiro: string; loja: string; vitrine: string };
export type Operador = Escopo & { usuario: string; alcance: Alcance };
type OptIn = { consentiu: true; retorno: number; fuso: 'America/Sao_Paulo' };
type Recebimento = 'ACEITO' | 'SEM_PERMISSAO' | 'FALHA' | 'EXPIRADO' | 'ENTREGUE';
type Prova = { avisoId: string; chave: string; ciclo: number; em: number; continuaPausado: boolean; livre: boolean };
type Lote = { pedido: string; motivo: string; chaves: string[] };
type Operacao = 'PAUSAR' | 'REATIVAR';
type Resultado = { chave: string; destino: string; estado: 'APLICADO' | 'INALTERADO' | 'FALHA'; pausado: boolean };
type Pedido = {
  id: string; conteudo: string; em: number; usuario: string; motivo: string;
  operacao: Operacao; retorno: number | null; resultados: Resultado[];
};
export type Acao =
  | ({ tipo: 'LOTE'; operacao: Operacao; agendar: OptIn | null; falhas: string[] } & Lote)
  | ({ tipo: 'PAUSAR'; agendar: OptIn | null } & Lote)
  | ({ tipo: 'REATIVAR' } & Lote)
  | { tipo: 'OBSERVAR'; origem: Escopo; capturadaEm: number; linhas: LinhaGrade[] }
  | { tipo: 'RELOGIO'; provas?: Prova[] }
  | { tipo: 'RECIBO'; id: string; resultado: Recebimento }
  | { tipo: 'MANTER' | 'CONFIRMAR'; id: string }
  | { tipo: 'PRORROGAR'; id: string; agendar: OptIn };

type Item = {
  chave: string; nome: string; destino: string; opcao: boolean; impedimentos: string[]; pausado: boolean;
  desde: number | null; parcial: boolean; frequencia: number; acumulado: number;
  ciclo: number; retorno: number | null; revisar: boolean; destinatario: string | null;
};
type Aviso = {
  id: string; chave: string; ciclo: number; destinatario: string; criadoEm: number;
  push: AvisoPush; publico: PublicoPush; caixa: true; notificacao: Notificacao;
  recibo?: Recebimento; recebidoEm?: number; resposta?: 'MANTER' | 'PRORROGAR' | 'CONFIRMAR'; respondidoEm?: number;
};
type Evento = { chave: string; em: number; usuario: string; ciclo: number; tipo: 'PAUSAR' | 'REATIVAR' | 'REPROGRAMAR';
  motivo: string; destino: string; origem: 'OBSERVACAO' | 'SIMULACAO' | 'RETORNO'; retorno: number | null };
export type Agenda = Escopo & { remoto: false; relogio: number;
  pedidos: Pedido[]; itens: Item[]; avisos: Aviso[]; eventos: Evento[] };

function exigir(valor: unknown): asserts valor {
  if (!valor) throw new Error('Revise o acesso, o horário e a seleção da simulação.');
}
function instante(n: number) {
  return Number.isSafeInteger(n) && n > 0 && Number.isFinite(new Date(n).getTime());
}
export function validarAcesso(a: Escopo, op: Operador) {
  exigir(op.usuario.trim() && op.parceiro.trim() && op.loja.trim() && op.vitrine.trim()
    && a.parceiro === op.parceiro && a.loja === op.loja && a.vitrine === op.vitrine
    && pode(op.alcance, 'fichas.ver') && pode(op.alcance, 'integracao.ver', { lojaId: a.loja }));
}

const IDENTIFICACAO_INSUFICIENTE = 'identificação insuficiente';

// A agenda de laboratório usa a vitrine sintética do operador. A chave da
// ocorrência é opaca e não resolve um empate entre dois nomes visíveis.
function identificar(linhas: LinhaGrade[], vitrine: string) {
  const nomes = new Map<string, number>();
  const dados = linhas.map(l => {
    const partes = [l.nome, l.principal, l.grupo, l.contexto, l.categoria, 'Vitrine ' + vitrine];
    const destino = partes.map(p => p?.trim()).filter(Boolean).join(' · ').replace(/\s+/g, ' ');
    const normalizado = destino.normalize('NFKC').replace(/\p{Cf}/gu, '').toLocaleLowerCase('pt-BR');
    nomes.set(normalizado, (nomes.get(normalizado) ?? 0) + 1);
    const incompleto = !l.nome.trim() || !l.contexto.trim() || !l.categoria.trim()
      || ((l.grupo !== null || l.principal !== null) && (!l.grupo?.trim() || !l.principal?.trim()));
    return { l, destino, normalizado, incompleto };
  });
  return dados.map(({ l, destino, normalizado, incompleto }) => {
    const s = ler(l);
    if (incompleto || nomes.get(normalizado) !== 1) s.impedimentos.push(IDENTIFICACAO_INSUFICIENTE);
    return { ...s, destino, chave: l.chave, nome: l.nome, opcao: !!l.grupo };
  });
}

function ler(l: LinhaGrade) {
  const alvo = l.grupo ? 'opção' : 'item';
  return { pausado: l.pausas.includes(alvo),
    impedimentos: [...l.pausas.filter(p => p !== alvo), ...(l.pendente ? ['identidade pendente'] : [])] };
}

export function iniciarAgenda(op: Operador, linhas: LinhaGrade[], agora: number): Agenda {
  validarAcesso(op, op);
  exigir(instante(agora) && new Set(linhas.map(l => l.chave)).size === linhas.length);
  return { parceiro: op.parceiro, loja: op.loja, vitrine: op.vitrine, relogio: agora, remoto: false,
    pedidos: [], avisos: [], eventos: [], itens: identificar(linhas, op.vitrine).map(s => {
      exigir(s.chave.trim() && s.nome.trim());
      return { ...s, desde: s.pausado ? agora : null,
        parcial: s.pausado, frequencia: 0, acumulado: 0, ciclo: 0, retorno: null, revisar: false, destinatario: null };
    }) };
}

function prazo(p: OptIn, agora: number) {
  exigir(p.consentiu === true && p.fuso === 'America/Sao_Paulo' && instante(p.retorno) && p.retorno >= agora + avisoAntes);
  return p.retorno;
}

/** O campo datetime-local não inclui fuso. Valida o calendário em Brasília, inclusive datas inexistentes. */
export function instanteBrasilia(data: string) {
  exigir(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(data));
  const em = Date.parse(data + ':00-03:00');
  exigir(instante(em));
  const partes = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric',
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  exigir(partes.format(em).replace(' ', 'T') === data);
  return em;
}

function entregaPontual(v: Aviso, retorno: number) {
  return v.recibo === 'ENTREGUE' && v.criadoEm === retorno - avisoAntes && v.recebidoEm === v.criadoEm;
}

function transicao(a: Agenda, i: Item, usuario: string, pausa: boolean, motivo: string, retorno: number | null,
  origem: Evento['origem']) {
  const em = a.relogio;
  const mudou = i.pausado !== pausa;
  if (mudou && pausa) {
    i.frequencia++;
    i.desde = em;
    i.parcial ||= origem === 'OBSERVACAO';
  } else if (mudou && i.desde !== null) {
    i.acumulado += em - i.desde;
    i.desde = null;
  }
  i.pausado = pausa;
  i.ciclo++;
  i.retorno = retorno;
  i.destinatario = retorno === null ? null : usuario;
  i.revisar = false;
  a.eventos.push({ tipo: !mudou ? 'REPROGRAMAR' : pausa ? 'PAUSAR' : 'REATIVAR', em, ciclo: i.ciclo,
    usuario, origem, motivo, chave: i.chave, destino: i.destino, retorno });
}

function relogio(a: Agenda, op: Operador, provas: Prova[]) {
  const agora = a.relogio;
  for (const i of a.itens) {
    if (!i.pausado || i.retorno === null || i.revisar || i.destinatario !== op.usuario) continue;
    const id = JSON.stringify([a.parceiro, a.loja, a.vitrine, i.destinatario, i.chave, i.ciclo, i.retorno]);
    const aviso = a.avisos.find(v => v.id === id);
    if (agora >= i.retorno) {
      // Nenhuma abertura do ERP, caixa preenchida ou aceite do provedor é prova de entrega.
      const respostas = provas.filter(p => p.chave === i.chave || p.avisoId === id);
      const p = respostas[0];
      if (agora !== i.retorno || !aviso || aviso.resposta !== 'CONFIRMAR' || !entregaPontual(aviso, i.retorno)
        || aviso.respondidoEm === undefined || aviso.respondidoEm < aviso.criadoEm || aviso.respondidoEm >= i.retorno
        || i.impedimentos.length || respostas.length !== 1 || p.chave !== i.chave || p.avisoId !== id || p.ciclo !== i.ciclo || p.em !== agora
        || p.continuaPausado !== true || p.livre !== true) {
        i.revisar = true;
      } else {
        transicao(a, i, op.usuario, false, 'Retorno programado', null, 'RETORNO');
      }
    } else if (agora >= i.retorno - avisoAntes && !aviso) {
      const referencia = 'Retorno programado · aviso ' + (a.avisos.length + 1);
      const titulo = referencia + ' · ' + i.destino;
      const detalhe = 'Retorno previsto para ' + new Date(i.retorno).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) + ' (Brasília).';
      const url = '/erp/fichas/disponibilidade';
      a.avisos.push({ id, ciclo: i.ciclo, chave: i.chave, destinatario: op.usuario, criadoEm: agora, caixa: true,
        notificacao: { titulo, detalhe, href: url + '?vitrine=' + encodeURIComponent(a.vitrine) },
        push: { title: referencia, body: detalhe + ' Confira a oferta no ERP.', url },
        publico: { area: 'ERP', parceiroId: a.parceiro, lojaId: a.loja, permissao: 'integracao.ver', modulo: 'integracao' } });
    }
  }
}

/** Um lote inválido não altera o retrato do chamador. O relógio é explícito para o ensaio. */
export function simular(anterior: Agenda, op: Operador, agora: number, acao: Acao): Agenda {
  validarAcesso(anterior, op);
  exigir(anterior.itens.every(i => i.destino?.trim()));
  exigir(anterior.remoto === false && instante(agora) && agora >= anterior.relogio);
  const a = structuredClone(anterior);
  a.relogio = agora;
  switch (acao.tipo) {
    case 'OBSERVAR': {
      validarAcesso(acao.origem, op);
      exigir(acao.capturadaEm === agora && agora > anterior.relogio);
      const dados = identificar(acao.linhas, op.vitrine);
      const mapa = new Map(dados.map((s, k) => [s.chave, { s, l: acao.linhas[k] }]));
      exigir(mapa.size === a.itens.length && mapa.size === acao.linhas.length);
      for (const i of a.itens) {
        const atual = mapa.get(i.chave);
        exigir(atual && i.opcao === atual.s.opcao);
        const { l, s } = atual;
        i.impedimentos = s.impedimentos;
        if (s.destino !== i.destino) {
          i.impedimentos.push('identificação alterada');
          i.revisar = true;
          continue;
        }
        if (l.pendente || s.impedimentos.includes(IDENTIFICACAO_INSUFICIENTE)) {
          i.revisar = true;
          continue;
        }
        if (s.pausado !== i.pausado) transicao(a, i, op.usuario, s.pausado, 'Mudança observada', null, 'OBSERVACAO');
        else if (i.retorno !== null && i.impedimentos.length) i.revisar = true;
      }
      break;
    }
    case 'LOTE':
    case 'PAUSAR':
    case 'REATIVAR': {
      const motivo = acao.motivo.trim();
      exigir(motivo.replace(/[\p{C}\s]/gu, '') && motivo.length <= 200 && Array.isArray(acao.chaves)
        && acao.chaves.length && new Set(acao.chaves).size === acao.chaves.length);
      exigir(acao.pedido.trim() && acao.pedido.length <= 128);
      const id = JSON.stringify([op.usuario, acao.pedido]);
      const opt = acao.tipo === 'REATIVAR' ? null : acao.agendar;
      const operacao = acao.tipo === 'LOTE' ? acao.operacao : acao.tipo;
      const falhas = acao.tipo === 'LOTE' ? acao.falhas : [];
      exigir(operacao === 'PAUSAR' || (operacao === 'REATIVAR' && opt === null));
      exigir(Array.isArray(falhas) && new Set(falhas).size === falhas.length
        && falhas.every(chave => acao.chaves.includes(chave)));
      const conteudo = JSON.stringify([acao.tipo, operacao, [...acao.chaves].sort(), [...falhas].sort(), motivo,
        opt === null ? null : [opt.retorno, opt.fuso, opt.consentiu]]);
      const anteriorComMesmoId = a.pedidos.find(p => p.id === id);
      if (anteriorComMesmoId) {
        exigir(anteriorComMesmoId.conteudo === conteudo);
        break;
      }
      // Identidade, escopo e restrições invalidam o lote inteiro antes de qualquer
      // transição. Só falhas explicitamente injetadas no ensaio podem ser parciais.
      const retorno = opt === null ? null : prazo(opt, agora);
      const pausar = operacao === 'PAUSAR';
      const alvos = acao.chaves.map(chave => {
        const i = a.itens.find(x => x.chave === chave);
        exigir(i && !i.impedimentos.length && (acao.tipo !== 'REATIVAR' || i.pausado));
        return i;
      });
      const resultados = alvos.map((i): Resultado => {
        // Em lote, preservar um prazo já escolhido. Reprogramar é uma decisão separada.
        const estado = acao.tipo === 'LOTE' && i.pausado === pausar ? 'INALTERADO'
          : falhas.includes(i.chave) ? 'FALHA' : 'APLICADO';
        if (estado === 'APLICADO') transicao(a, i, op.usuario, pausar, motivo, retorno, 'SIMULACAO');
        return { chave: i.chave, destino: i.destino, estado, pausado: i.pausado };
      });
      a.pedidos.push({ id, conteudo, em: agora, usuario: op.usuario, motivo, operacao, retorno, resultados });
      break;
    }
    case 'RELOGIO':
      relogio(a, op, acao.provas ?? []);
      break;
    case 'RECIBO':
    case 'CONFIRMAR':
    case 'MANTER':
    case 'PRORROGAR': {
      const v = a.avisos.find(e => e.id === acao.id);
      exigir(v && v.destinatario === op.usuario);
      const i = a.itens.find(x => x.chave === v.chave);
      exigir(i?.pausado && !i.revisar && i.ciclo === v.ciclo && i.retorno !== null && agora < i.retorno);
      if (acao.tipo === 'RECIBO') {
        exigir(['ACEITO', 'ENTREGUE', 'FALHA', 'EXPIRADO', 'SEM_PERMISSAO'].includes(acao.resultado));
        if (v.recibo === acao.resultado) break;
        exigir(!v.resposta && (!v.recibo || v.recibo === 'ACEITO'));
        v.recibo = acao.resultado;
        v.recebidoEm = agora;
      } else {
        exigir(!v.resposta && (acao.tipo !== 'CONFIRMAR' || entregaPontual(v, i.retorno)));
        v.resposta = acao.tipo;
        v.respondidoEm = agora;
        if (acao.tipo === 'CONFIRMAR') break;
        const novo = acao.tipo === 'PRORROGAR' ? prazo(acao.agendar, agora) : null;
        exigir(novo === null || novo > i.retorno);
        transicao(a, i, op.usuario, true, novo ? 'Prorrogar' : 'Manter pausado', novo, 'SIMULACAO');
      }
      break;
    }
    default:
      throw new Error('Comando de simulação inválido.');
  }
  return a;
}

export function ranking(a: Agenda, agora: number) {
  exigir(instante(agora) && agora >= a.relogio);
  return a.itens.filter(i => i.frequencia || i.pausado || i.acumulado).map(i => ({
    chave: i.chave, nome: i.nome, destino: i.destino, frequencia: i.frequencia, parcial: i.parcial,
    minutos: Math.floor((i.acumulado + (i.desde === null ? 0 : agora - i.desde)) / 60_000),
  })).sort((x, y) => y.frequencia - x.frequencia || y.minutos - x.minutos || x.chave.localeCompare(y.chave));
}
