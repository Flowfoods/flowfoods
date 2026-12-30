/** Simulação local do contrato ERP. Sem agendador, transporte, endereço ou credenciais. */
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { pode, type Alcance } from './permissoes';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const texto = z.string().trim().min(1).max(300);
const instante = z.iso.datetime({ offset: true });
const pausa = z.strictObject({
  ocorrenciaId: id, nome: texto, motivo: texto.nullable(), retorno: instante.nullable(),
  transicoes: z.int().positive().nullable(),
});
const loja = z.strictObject({
  parceiroId: id, lojaId: id, nome: texto,
  cobertura: z.enum(['COMPLETA', 'PARCIAL', 'AUSENTE', 'TIMEOUT', 'ERRO']),
  pausas: z.array(pausa),
});
const resumo = z.strictObject({ parceiroId: id, dia: z.iso.date(), lojas: z.array(loja) });
const destino = z.object({
  parceiroId: id, pessoaId: id, papel: z.enum(['ADMIN', 'DONO', 'GERENTE']),
  ativo: z.literal(true), habilitado: z.literal(true), lojas: z.array(id).min(1),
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
};

function exigir(ok: unknown): asserts ok {
  if (!ok) throw new Error('Confira o acesso, a cobertura e o histórico do resumo diário.');
}

function autorizar(d: DestinoDiario) {
  const r = destino.parse(d);
  exigir(new Set(r.lojas).size === r.lojas.length);
  if (r.papel === 'ADMIN') exigir(d.alcance.nivel === 'FLOWFOODS');
  else exigir(d.alcance.nivel !== 'FLOWFOODS' && r.lojas.length === 1);
  exigir(r.lojas.every(lojaId => pode(d.alcance, 'integracao.ver', { lojaId }) && pode(d.alcance, 'fichas.ver')));
  return { ...r, lojas: [...r.lojas].sort() };
}

function escapar(t: string) {
  return t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

const prazo = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
});
const problemas = { PARCIAL: 'leitura parcial', AUSENTE: 'sem leitura', ERRO: 'falha na consulta', TIMEOUT: 'consulta sem resposta' };

function renderizar(d: ReturnType<typeof autorizar>, dados: z.infer<typeof resumo>) {
  const fontes = new Map(dados.lojas.map(l => [l.lojaId, l]));
  exigir(dados.parceiroId === d.parceiroId && fontes.size === dados.lojas.length);
  for (const l of dados.lojas) {
    exigir(l.parceiroId === d.parceiroId && d.lojas.includes(l.lojaId));
    exigir(new Set(l.pausas.map(p => p.ocorrenciaId)).size === l.pausas.length);
    exigir(['COMPLETA', 'PARCIAL'].includes(l.cobertura) || !l.pausas.length);
  }
  const completa = d.lojas.every(id => fontes.get(id)?.cobertura === 'COMPLETA');
  const n = dados.lojas.reduce((soma, l) => soma + l.pausas.length, 0);
  const total = n === 1 ? '1 pausa' : n + ' pausas';
  const titulo = completa ? (n ? total : 'Parabéns, nenhuma pausa registrada.') :
    'Conferência pendente' + (n ? ' · ' + total + ' na parte observada' : '');
  const secoes = d.lojas.map(id => {
    const l = fontes.get(id);
    if (!l) return '<p>Uma loja está sem leitura. Conferência pendente.</p>';
    const lista = [...l.pausas].sort((a, b) => (b.transicoes ?? -1) - (a.transicoes ?? -1));
    const quantidade = lista.length === 1 ? '1 pausa' : lista.length + ' pausas';
    const cobertura = l.cobertura === 'COMPLETA' ?
      (lista.length ? quantidade + ' · por frequência' : 'Nenhuma pausa registrada.') :
      'Conferência pendente · ' + problemas[l.cobertura] + (lista.length ? ' · ' + quantidade : '');
    const itens = lista.map(p => {
      const quando = p.retorno ? prazo.format(new Date(p.retorno)) + ' (Brasília)' : 'Sem previsão';
      const vezes = p.transicoes === null ? 'Frequência pendente' : p.transicoes + '×';
      return `<li style="padding:8px 0"><strong>${escapar(p.nome)}</strong> · ${vezes}<br>${escapar(p.motivo ?? 'Motivo não informado')} · ${quando}</li>`;
    }).join('');
    return `<h2 style="font-size:18px">${escapar(l.nome)}</h2><p>${cobertura}</p>${itens ? '<ol>' + itens + '</ol>' : ''}`;
  }).join('');
  // Destino reservado à simulação. A rota exige autenticação e não leva autorização no link.
  const caminho = d.papel === 'ADMIN' ? '/rodolfo/erp' : '/erp/integracoes/itens-pausados?loja=' + d.lojas[0];
  const data = dados.dia.split('-').reverse().join('/');
  return {
    assunto: '[Simulação] Disponibilidade · ' + data,
    html: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f5f4f0;color:#292824;font:16px/1.5 Arial,sans-serif">
<main style="max-width:580px;margin:auto;background:#fff;padding:20px;overflow-wrap:anywhere">
<strong style="color:#a62d27">FlowFoods</strong> · Simulação · ${data}
<h1 style="font-size:23px">${titulo}</h1>${secoes}
<a style="display:inline-block;padding:12px 16px;background:#a62d27;color:#fff;border-radius:8px" href="https://erp.invalid${caminho}">Conferir no ERP</a>
</main></body></html>`,
  };
}

const evento = z.strictObject({
  estado: z.enum(['ACEITO', 'ENTREGUE', 'FALHA', 'DEVOLVIDO', 'TIMEOUT']),
  tentativa: z.int().positive(), em: instante, recibo: id.optional(),
});
type Evento = z.infer<typeof evento>;
type Registro = Evento | { estado: 'NA_FILA'; tentativa: 0; em: string };
type Entrada = {
  destino: ReturnType<typeof autorizar>;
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
    const d = autorizar(destinatario);
    const entrada = this.entradas.get(chave);
    exigir(entrada && isDeepStrictEqual(entrada.destino, d));
    return entrada;
  }

  preparar(destinatario: DestinoDiario, fonte: unknown, em: string) {
    const d = autorizar(destinatario);
    const dados = resumo.parse(fonte);
    // Ordenar a cópia validada. O ID também desempata pausas com a mesma frequência.
    dados.lojas.sort((a, b) => porId(a.lojaId, b.lojaId));
    for (const l of dados.lojas) l.pausas.sort((a, b) => porId(a.ocorrenciaId, b.ocorrenciaId));
    const conteudo = renderizar(d, dados);
    const chave = JSON.stringify([d.parceiroId, d.pessoaId, dados.dia, d.papel === 'ADMIN' ? null : d.lojas[0]]);
    if (!this.entradas.has(chave)) {
      this.entradas.set(chave, {
        destino: d, fonte: dados, previa: { chave, ...conteudo },
        historico: [{ estado: 'NA_FILA', tentativa: 0, em: instante.parse(em) }],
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
      exigir(repetido.recibo === novo.recibo);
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
