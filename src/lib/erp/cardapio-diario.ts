/** Simulação local do contrato ERP. Sem agendador, transporte, endereço ou credenciais. */
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { htmlDiario } from './cardapio-diario-html';
import { pode, type Alcance } from './permissoes';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const texto = z.string().trim().min(1).max(300);
// Date.parse descarta dígitos após os milissegundos. Só zeros preservam o instante do corte.
const instante = z.iso.datetime({ offset: true }).refine(
  valor => !/\.\d{3}0*[1-9]/.test(valor) && Number.isFinite(Date.parse(valor)),
  'Informe um instante com precisão de milissegundos.',
);
const pausa = z.strictObject({
  ocorrenciaId: id, nome: texto, motivo: texto.nullable(), retorno: instante.nullable(),
  tipo: z.enum(['ITEM', 'COMPLEMENTO']).optional(), inicio: instante.nullable().optional(),
  semInformacao: z.literal(true).optional(), transicoes: z.int().positive().nullable(),
});
const entradaEmPausa = z.strictObject({
  eventoId: id, ocorrenciaId: id, nome: texto, em: instante,
});
const historico = z.strictObject({
  parceiroId: id, lojaId: id, de: z.iso.date(), ate: z.iso.date(),
  cobertura: z.enum(['COMPLETA', 'PARCIAL']), entradas: z.array(entradaEmPausa),
});

const loja = z.strictObject({
  parceiroId: id, lojaId: id, nome: texto,
  cobertura: z.enum(['COMPLETA', 'PARCIAL', 'AUSENTE', 'TIMEOUT', 'ERRO']),
  historico: historico.optional(), observadoEm: instante.nullable().optional(), pausas: z.array(pausa),
});
const resumo = z.strictObject({ parceiroId: id, nomeRede: texto.optional(), dia: z.iso.date(), lojas: z.array(loja) });
export type FonteDiaria = z.infer<typeof resumo>;
const rotas = z.strictObject({
  slug: id.nullable(),
  vitrines: z.array(z.strictObject({ lojaId: id, chave: z.string().regex(/^[a-f0-9]{64}$/) })).min(1),
});
export type RotasDoResumo = z.infer<typeof rotas>;
const destino = z.object({
  parceiroId: id, pessoaId: id, papel: z.enum(['ADMIN', 'DONO', 'GERENTE']),
  ativo: z.literal(true), habilitado: z.literal(true), lojas: z.array(id).min(1),
  rotas: rotas.optional(),
});
/** O servidor resolve vínculo e lojas autorizadas antes de cada operação. */
export type DestinoDiario = {
  parceiroId: string;
  pessoaId: string;
  papel: 'DONO' | 'GERENTE' | 'ADMIN';
  ativo: boolean;
  habilitado: boolean;
  alcance: Alcance;
  lojas: readonly string[];
  /** Apenas chaves resolvidas pelo servidor para o próprio recorte autorizado. */
  rotas?: RotasDoResumo;
};

function exigir(ok: unknown): asserts ok {
  if (!ok) throw new Error('Confira o acesso, a cobertura e o histórico do resumo diário.');
}

export function autorizarDestinoDiario(d: DestinoDiario) {
  const r = destino.parse(d);
  exigir(new Set(r.lojas).size === r.lojas.length);
  if (r.papel === 'ADMIN') exigir(d.alcance.nivel === 'FLOWFOODS');
  else exigir(d.alcance.nivel !== 'FLOWFOODS' && r.lojas.length === 1);
  exigir(r.lojas.every(lojaId => pode(d.alcance, 'integracao.ver', { lojaId }) && pode(d.alcance, 'fichas.ver')));
  if (r.rotas) {
    const { vitrines, slug } = r.rotas;
    exigir((r.papel === 'ADMIN') === (slug !== null));
    exigir(vitrines.every(v => r.lojas.includes(v.lojaId)));
    exigir(new Set(vitrines.map(v => v.chave)).size === vitrines.length);
    exigir(new Set(vitrines.map(v => v.lojaId)).size === vitrines.length);
    vitrines.sort((a, b) => porId(a.lojaId, b.lojaId) || porId(a.chave, b.chave));
  }
  return { ...r, lojas: [...r.lojas].sort() };
}

const brasilia = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** Sete dias civis incluindo a data do resumo. Não contar novamente uma reentrega. */
function validarHistorico(l: FonteDiaria['lojas'][number], dia: string, limite: number) {
  const h = l.historico;
  if (!h) return;
  const inicio = new Date(dia + 'T00:00:00Z');
  inicio.setUTCDate(inicio.getUTCDate() - 6);
  exigir(h.parceiroId === l.parceiroId && h.lojaId === l.lojaId);
  exigir(h.ate === dia && h.de === inicio.toISOString().slice(0, 10));
  const unicos = new Map<string, (typeof h.entradas)[number]>();
  for (const entrada of h.entradas) {
    const data = brasilia.format(new Date(entrada.em));
    exigir(data >= h.de && data <= h.ate);
    exigir(Date.parse(entrada.em) <= limite);
    const anterior = unicos.get(entrada.eventoId);
    exigir(!anterior || isDeepStrictEqual(anterior, entrada));
    unicos.set(entrada.eventoId, entrada);
  }
  h.entradas = [...unicos.values()].sort((a, b) => porId(a.eventoId, b.eventoId));
}

function renderizar(d: ReturnType<typeof autorizarDestinoDiario>, dados: FonteDiaria, referencia: number) {
  exigir(dados.dia <= brasilia.format(referencia));
  const fontes = new Map(dados.lojas.map(l => [l.lojaId, l]));
  exigir(dados.parceiroId === d.parceiroId && fontes.size === dados.lojas.length);
  for (const l of dados.lojas) {
    exigir(l.parceiroId === d.parceiroId && d.lojas.includes(l.lojaId));
    if (d.rotas && ['COMPLETA', 'PARCIAL'].includes(l.cobertura)) {
      exigir(d.rotas.vitrines.some(v => v.lojaId === l.lojaId));
    }
    const limite = l.observadoEm ? Date.parse(l.observadoEm) : referencia;
    if (l.observadoEm) exigir(limite <= referencia && brasilia.format(limite) === dados.dia);
    validarHistorico(l, dados.dia, limite);
    for (const p of l.pausas) {
      exigir(!p.semInformacao || !p.retorno);
      if (!p.inicio) continue;
      const inicio = Date.parse(p.inicio);
      exigir(inicio <= limite && brasilia.format(inicio) <= dados.dia);
      exigir(!p.retorno || Date.parse(p.retorno) > inicio);
    }
    exigir(new Set(l.pausas.map(p => p.ocorrenciaId)).size === l.pausas.length);
    exigir(['COMPLETA', 'PARCIAL'].includes(l.cobertura) || !l.pausas.length);
  }
  return {
    assunto: '[Simulação] Disponibilidade · ' + dados.dia.split('-').reverse().join('/'),
    html: htmlDiario(dados, d.lojas, d.papel === 'ADMIN', referencia, undefined, d.rotas),
  };
}

const evento = z.strictObject({
  estado: z.enum(['ACEITO', 'ENTREGUE', 'FALHA', 'DEVOLVIDO', 'TIMEOUT']),
  tentativa: z.int().positive(), em: instante, recibo: id.optional(),
});
type Evento = z.infer<typeof evento>;
type Registro = Evento | { estado: 'NA_FILA'; tentativa: 0; em: string };
type Entrada = {
  destino: ReturnType<typeof autorizarDestinoDiario>;
  fonte: z.infer<typeof resumo>;
  previa: { chave: string; html: string; assunto: string };
  historico: Registro[];
};

const porId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/**
 * Uma instância por ensaio. A chave separa loja e consolidado e não muda com
 * o conteúdo. Em produção seria necessária uma reserva transacional durável
 * antes do transporte. Esta classe nunca abre conexão e não agenda envios.
 */
export class CaixaDiariaSimulada {
  private readonly recibos = new Set<string>();
  private readonly entradas = new Map<string, Entrada>();

  private obter(destinatario: DestinoDiario, chave: string) {
    const d = autorizarDestinoDiario(destinatario);
    const entrada = this.entradas.get(chave);
    exigir(entrada && isDeepStrictEqual(entrada.destino, d));
    return entrada;
  }

  preparar(destinatario: DestinoDiario, fonte: unknown, em: string) {
    const d = autorizarDestinoDiario(destinatario);
    const dados = resumo.parse(fonte);
    // Ordenar a cópia validada. O ID também desempata pausas com a mesma frequência.
    dados.lojas.sort((a, b) => porId(a.lojaId, b.lojaId));
    for (const l of dados.lojas) l.pausas.sort((a, b) => porId(a.ocorrenciaId, b.ocorrenciaId));
    const agora = Date.parse(instante.parse(em));
    const chave = JSON.stringify([d.parceiroId, d.pessoaId, dados.dia, d.papel === 'ADMIN' ? null : d.lojas[0]]);
    // A prévia é um recibo do primeiro preparo. Uma repetição não recalcula prazos já vencidos.
    const primeira = this.entradas.get(chave)?.historico[0].em;
    const referencia = primeira ? Date.parse(primeira) : agora;
    exigir(agora >= referencia);
    const conteudo = renderizar(d, dados, referencia);
    if (!this.entradas.has(chave)) {
      this.entradas.set(chave, {
        destino: d, fonte: dados, previa: { chave, ...conteudo },
        historico: [{ estado: 'NA_FILA', tentativa: 0, em }],
      });
    }
    const { previa, fonte: anterior } = this.obter(destinatario, chave);
    // O HTML omite identificadores e parte do horário. Não reutilizar uma prévia de outra origem.
    exigir(isDeepStrictEqual(anterior, dados));
    exigir(previa.html === conteudo.html && previa.assunto === conteudo.assunto);
    return { ...previa };
  }

  registrar(destinatario: DestinoDiario, chave: string, resultado: Evento) {
    const entrada = this.obter(destinatario, chave);
    const novo = evento.parse(resultado);
    const log = entrada.historico;
    const repetido = log.find(e => e.tentativa === novo.tentativa && e.estado === novo.estado);
    if (repetido && repetido.estado !== 'NA_FILA') {
      // Uma reentrega pode chegar após outro estado, mas não antes do próprio registro.
      exigir(repetido.recibo === novo.recibo && Date.parse(novo.em) >= Date.parse(repetido.em));
      return;
    }
    const anterior = log[log.length - 1];
    exigir(Date.parse(novo.em) >= Date.parse(anterior.em));
    if (novo.estado === 'ENTREGUE' || novo.estado === 'DEVOLVIDO') {
      exigir(anterior.estado === 'ACEITO' && novo.tentativa === anterior.tentativa && novo.recibo === anterior.recibo);
    } else {
      exigir(anterior.estado === 'NA_FILA' || anterior.estado === 'FALHA');
      exigir(novo.tentativa === anterior.tentativa + 1);
      if (novo.estado === 'ACEITO') {
        exigir(novo.recibo && !this.recibos.has(novo.recibo));
        this.recibos.add(novo.recibo);
      } else exigir(novo.recibo === undefined);
    }
    log.push(novo);
  }

  historico(destinatario: DestinoDiario, chave: string) {
    const { destino: d, historico } = this.obter(destinatario, chave);
    return historico.map(e => ({
      ...e, parceiroId: d.parceiroId, pessoaId: d.pessoaId, lojas: [...d.lojas],
    }));
  }
}
