import type { FonteDiaria } from './cardapio-diario';

type Loja = FonteDiaria['lojas'][number];
type Pausa = Loja['pausas'][number];

const problemas = { PARCIAL: 'Leitura parcial', AUSENTE: 'Sem leitura', ERRO: 'Falha na consulta', TIMEOUT: 'Consulta sem resposta' };
const horario = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short',
});

function escapar(t: string) {
  return t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function duracao(inicio: string | null | undefined, leitura: string | null | undefined) {
  if (!inicio || !leitura) return 'Duração não confirmada';
  const minutos = Math.floor((Date.parse(leitura) - Date.parse(inicio)) / 60_000);
  if (minutos < 0) return 'Duração não confirmada';
  if (minutos === 0) return 'Pausado há menos de 1 min';
  const horas = Math.floor(minutos / 60);
  const tempo = [horas && horas + ' h', minutos % 60 && minutos % 60 + ' min'].filter(Boolean);
  return 'Pausado há ' + tempo.join(' ');
}

function retornoFuturo(p: Pausa, referencia: number) {
  return !!p.retorno && Date.parse(p.retorno) > referencia;
}

function linha(p: Pausa, leitura: Loja['observadoEm'], referencia: number) {
  const tipo = p.tipo === 'COMPLEMENTO' ? 'Complemento' : p.tipo === 'ITEM' ? 'Produto' : 'Oferta';
  const futuro = retornoFuturo(p, referencia);
  const previsao = p.retorno
    ? (futuro ? 'Retorno previsto em ' : 'Previsão vencida em ') + horario.format(new Date(p.retorno)) + ' (Brasília)'
    : 'Sem previsão';
  return `<li style="border-top:1px solid #e9e5dd;padding:15px 0;list-style:none">
<div style="font-size:13px;color:#66675f">${tipo}</div>
<strong style="display:block;font-size:18px;margin:2px 0">${escapar(p.nome)}</strong>
<div style="color:#56574f">${escapar(p.motivo ?? 'Motivo não informado')} · ${duracao(p.inicio, leitura)}</div>
<span style="display:inline-block;margin-top:6px;font-size:14px;font-weight:bold;color:${futuro ? '#326247' : '#984100'};background:${futuro ? '#edf6ef' : '#fff0de'};border-radius:6px;padding:4px 8px">${previsao}</span>
</li>`;
}

function ranking(h: Loja['historico']) {
  const titulo = '<h3 style="font-size:16px;margin:14px 0 6px">Pausas nos últimos 7 dias</h3>';
  if (!h || h.cobertura !== 'COMPLETA') {
    return titulo + '<p style="font-size:14px;margin:0;color:#66675f">Histórico incompleto. Frequência pendente.</p>';
  }
  const frequencias = new Map<string, { nome: string; quantidade: number; ultimo: number }>();
  for (const evento of h.entradas) {
    const anterior = frequencias.get(evento.ocorrenciaId);
    const em = Date.parse(evento.em);
    frequencias.set(evento.ocorrenciaId, {
      nome: anterior && anterior.ultimo > em ? anterior.nome : evento.nome,
      quantidade: (anterior?.quantidade ?? 0) + 1,
      ultimo: Math.max(anterior?.ultimo ?? em, em),
    });
  }
  const itens = [...frequencias.values()].sort((a, b) => b.quantidade - a.quantidade || b.ultimo - a.ultimo);
  if (!itens.length) return titulo + '<p>Nenhuma entrada em pausa nesses sete dias.</p>';
  return titulo + '<ol style="margin:0;padding-left:22px;font-size:15px">' + itens.map(i =>
    '<li style="padding:3px 0">' + escapar(i.nome) + ' · <strong>' + i.quantidade +
    (i.quantidade === 1 ? ' vez' : ' vezes') + '</strong></li>').join('') + '</ol>';
}

function secao(l: Loja, referencia: number) {
  const lista = [...l.pausas].sort((a, b) => (b.transicoes ?? -1) - (a.transicoes ?? -1));
  const numero = lista.length === 1 ? '1 pausa' : lista.length + ' pausas';
  const resumo = l.cobertura !== 'COMPLETA' ? problemas[l.cobertura] + ' · Conferência pendente'
    : lista.length ? numero + ' no momento' : 'Nenhuma pausa ativa';
  const quando = l.observadoEm ? ' · Leitura de ' + horario.format(new Date(l.observadoEm)) + ' (Brasília)' : '';
  return `<h2 style="font-size:20px;line-height:1.25;margin:24px 0 4px">${escapar(l.nome)}</h2>
<p style="margin:0 0 12px;color:#66675f;font-size:14px">${resumo}${quando}</p>
${lista.length ? '<ul style="list-style:none;margin:0;padding:0">' + lista.map(p => linha(p, l.observadoEm, referencia)).join('') + '</ul>' : ''}
${ranking(l.historico)}`;
}

function indicador(rotulo: string, valor: number | null, cor: string, fundo: string) {
  return `<td valign="top" style="width:33.33%;padding:3px"><div style="padding:14px 4px;border-radius:12px;text-align:center;background:${fundo};color:${cor}">
<strong style="font-size:28px;line-height:1.15">${valor ?? '—'}</strong>
<div style="font-size:13px;line-height:16px;min-height:32px;margin:5px auto 0;max-width:92px;font-weight:bold">${rotulo}</div>
</div></td>`;
}

/** Exclusivamente para a prévia em memória. O chamador já validou lojas, pessoa e permissão. */
export function htmlDiario(dados: FonteDiaria, autorizadas: readonly string[], admin: boolean, referencia: number) {
  const fontes = new Map(dados.lojas.map(l => [l.lojaId, l]));
  const pendentes = autorizadas.filter(id => fontes.get(id)?.cobertura !== 'COMPLETA').length;
  const pausas = dados.lojas.flatMap(l => l.pausas);
  const n = pausas.length;
  const semPrazo = pausas.filter(p => !retornoFuturo(p, referencia)).length;
  const vencida = pausas.some(p => p.retorno && !retornoFuturo(p, referencia));
  const dia = dados.dia.split('-').reverse().join('/');
  const cobertura = (autorizadas.length - pendentes) + ' de ' + autorizadas.length;
  const escopo = admin ? 'Rede · ' + (autorizadas.length === 1 ? '1 loja' : autorizadas.length + ' lojas')
    : escapar(fontes.get(autorizadas[0])?.nome ?? 'Sua loja');
  const titulo = pendentes ? 'Conferência pendente' : n ? 'Pausas no cardápio' : 'Parabéns! Nenhum item pausado na última leitura.';
  const nota = pendentes ? 'Os números incluem apenas o que foi observado. O total ainda não está confirmado.'
    : n ? 'Confira os motivos e as previsões de retorno antes de decidir no ERP.' : 'Todas as lojas deste resumo têm leitura completa.';
  const visivel = (valor: number) => !valor && pendentes ? null : valor;
  const leitura = admin ? '<p style="font-size:14px;margin:12px 0">Lojas com leitura completa · <strong>' + cobertura + '</strong></p>' : '';
  const cards = indicador('Itens pausados', visivel(n), '#912d25', '#fcece9')
    + indicador(vencida ? 'Sem previsão válida' : 'Sem previsão', visivel(semPrazo), '#984100', '#fff0de')
    + (pendentes ? indicador('Lojas pendentes', pendentes, '#55564e', '#f2f0ea')
      : indicador('Retornos previstos', n - semPrazo, '#326247', '#edf6ef'));
  const secoes = autorizadas.map(id => {
    const l = fontes.get(id);
    return l ? secao(l, referencia) : '<p>Uma loja está sem leitura. Conferência pendente.</p>';
  }).join('');
  // O Barney ainda não dispõe da consulta filtrada do parceiro. Não trocar de perfil pelo link.
  const caminho = admin ? '/rodolfo/erp' : '/erp/integracoes/itens-pausados?loja=' + encodeURIComponent(autorizadas[0]);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Disponibilidade · ${dia}</title><style>@media(max-width:440px){.corpo{padding:20px 14px!important}.chamada{font-size:25px!important}}</style></head>
<body style="margin:0;background:#f5f2eb;color:#292b27;font:16px/1.45 Arial,sans-serif">
<main class="corpo" style="max-width:564px;margin:auto;background:#fff;padding:28px;border-top:4px solid #bc382e;overflow-wrap:anywhere">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
<td><strong style="font:700 24px Georgia,serif;letter-spacing:-1px">Flow<span style="color:#bc382e">Foods</span></strong></td>
<td align="right" style="font-size:13px;color:#66675f">Simulação · ${dia}</td></tr></table>
<p style="color:#8a581a;font-size:13px;font-weight:bold;margin:26px 0 4px">Disponibilidade · ${escopo}</p>
<h1 class="chamada" style="margin:0;font-size:30px;line-height:1.15;letter-spacing:-.6px">${titulo}</h1>
<p style="margin:8px 0 18px;color:#56574f">${nota}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="table-layout:fixed"><tr>${cards}</tr></table>
${leitura}${secoes}
<div style="margin-top:18px;text-align:center">
<a style="display:block;padding:14px 12px;background:#bc382e;color:#fff;font-weight:bold;border-radius:10px;text-decoration:none" href="https://erp.invalid${caminho}">${admin ? 'Abrir rede no Barney' : 'Revisar e desbloquear no FlowFoods'}</a>
<p style="font-size:14px;color:#56574f;margin:12px 0 0">${admin ? 'A revisão por loja é feita no ERP do parceiro. ' : ''}Acesso somente para consulta. Por enquanto, o desbloqueio ainda é feito no iFood.</p>
</div></main></body></html>`;
}
