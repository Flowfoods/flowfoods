import type { FonteDiaria, RotasDoResumo } from './cardapio-diario';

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
  const previsao = p.semInformacao ? 'Retorno a confirmar' : p.retorno
    ? (futuro ? 'Retorno previsto em ' : 'Previsão vencida em ') + horario.format(new Date(p.retorno)) + ' (Brasília)'
    : 'Sem previsão';
  return `<li style="padding:14px;list-style:none">
<strong style="display:block;font-size:16px;margin-bottom:3px">${escapar(p.nome)}</strong>
<div style="color:#56574f;font-size:13px">${tipo} · ${duracao(p.inicio, leitura)} · ${escapar(p.motivo ?? 'Motivo não informado')}</div>
<span style="display:inline-block;margin-top:6px;font-size:12px;font-weight:bold;color:${futuro ? '#235338' : '#984100'};background:${futuro ? '#e3f2e6' : '#fff0de'};border-radius:12px;padding:3px 10px">${previsao}</span>
</li>`;
}

const listaEstilo = 'list-style:none;padding:0;margin:0;border:1px solid #e3dacd;border-radius:11px';
const separador = '<li role="presentation" style="list-style:none;height:0;border-top:1px solid #e3dacd"></li>';
const cabecalho = 'font-size:17px;line-height:1.3;margin:23px 0 11px';
const observacao = 'font-size:13px;color:#61594e;margin:0';

function ranking(h: Loja['historico']) {
  const titulo = `<h3 style="${cabecalho}">Pausas nos últimos 7 dias</h3>`;
  if (!h || h.cobertura !== 'COMPLETA') {
    return titulo + `<p style="${observacao}">Histórico incompleto. Frequência pendente.</p>`;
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
  return titulo + `<ol style="${listaEstilo}">` + itens.map(i =>
    `<li style="padding:14px;list-style:none">
<span class="vezes" style="float:right;color:#61594e;font-size:13px">${i.quantidade}${i.quantidade === 1 ? ' vez' : ' vezes'}</span>
<strong style="display:block;font-size:15px">${escapar(i.nome)}</strong>
<div style="${observacao}">Últimos 7 dias</div></li>`).join(separador) + '</ol>';
}

function secao(l: Loja, referencia: number, admin: boolean, zero: boolean, recorte = false) {
  const lista = [...l.pausas].sort((a, b) => (b.transicoes ?? -1) - (a.transicoes ?? -1));
  const numero = lista.length === 1 ? '1 pausa' : lista.length + ' pausas';
  const titulo = admin ? escapar(l.nome) : recorte ? 'Pausas e restrições na captura' : 'Itens pausados agora';
  const parcial = l.cobertura !== 'COMPLETA';
  const aviso = l.cobertura !== 'COMPLETA' ? problemas[l.cobertura] + ' · Conferência pendente'
    : lista.length ? numero + ' no momento' : 'Nenhuma pausa ativa';
  const quando = admin && l.observadoEm ? ' · ' + horario.format(new Date(l.observadoEm)) + ' (Brasília)' : '';
  const atual = zero && !admin ? '' : `<h2 style="${cabecalho}">${titulo}</h2>
<div style="${listaEstilo}">
<p style="${observacao};padding:10px 14px">${aviso}${quando}</p>
${lista.length ? '<ul style="list-style:none;margin:0;padding:0;border-top:1px solid #e3dacd">' +
  lista.map(p => linha(p, l.observadoEm, referencia)).join(separador) + '</ul>' : ''}
</div>`;
  return atual + (l.historico || recorte || (!parcial && !zero) ? ranking(l.historico) : '');
}

const tons = {
  vermelho: ['#ac2d24', '#fbe9e7', '#ffd0cc'], laranja: ['#984100', '#fff1df', '#ffd297'],
  verde: ['#217246', '#ecf6ee', '#d5ead9'], neutro: ['#292b27', '#fbf9f5', '#e6dccc'],
};

function indicador(rotulo: string, valor: number | string | null, tom: keyof typeof tons) {
  const [cor, fundo, borda] = tons[tom];
  return `<td valign="top" style="width:33.33%;padding:3px">
<div class="cartao" style="padding:12px 9px;border-radius:11px;text-align:left;border:1px solid ${borda};background:${fundo}">
<strong style="font-size:${typeof valor === 'string' ? 23 : 28}px;line-height:32px;color:${cor}">${valor ?? '—'}</strong>
<div class="rotulo" style="font-size:13px;line-height:16px;min-height:16px;margin-top:6px;font-weight:bold">${rotulo}</div>
</div></td>`;
}

/** Projeção da prévia. O chamador já validou lojas, pessoa e permissão. */
export function htmlDiario(dados: FonteDiaria, autorizadas: readonly string[], admin: boolean, referencia: number,
  recorte?: { vitrine: string; slug: string | null }, rotas?: RotasDoResumo) {
  if (recorte && (!/^[a-f0-9]{64}$/.test(recorte.vitrine) || (recorte.slug !== null && !/^[a-z0-9_-]+$/i.test(recorte.slug))))
    throw new Error('Confira a origem da prévia.');
  const fontes = new Map(dados.lojas.map(l => [l.lojaId, l]));
  const pendentes = autorizadas.filter(id => fontes.get(id)?.cobertura !== 'COMPLETA').length;
  const pausas = dados.lojas.flatMap(l => l.pausas);
  const n = pausas.length;
  const semPrazo = pausas.filter(p => !retornoFuturo(p, referencia)).length;
  const vencida = pausas.some(p => p.retorno && !retornoFuturo(p, referencia));
  const dia = dados.dia.split('-').reverse().join('/');
  const cobertura = (autorizadas.length - pendentes) + ' de ' + autorizadas.length;
  const zero = !pendentes && !n;
  const unica = fontes.get(autorizadas[0]);
  const rede = dados.nomeRede ? escapar(dados.nomeRede) : 'Rede · ' + (autorizadas.length === 1 ? '1 loja' : autorizadas.length + ' lojas');
  const escopo = admin ? rede + ' · Visão consolidada' : escapar(unica?.nome ?? 'Sua loja');
  const data = !admin && unica?.observadoEm ? horario.format(new Date(unica.observadoEm)).replace(', ', ' · Atualizado às ') + ' (Brasília)' : dia;
  const visivel = (valor: number) => !valor && pendentes ? null : valor;
  const retornos = n - semPrazo;
  const cards = indicador(recorte ? 'Com restrição' : pendentes ? 'Pausados observados' : 'Itens pausados', visivel(n), zero ? 'verde' : 'vermelho')
    + indicador(recorte ? 'Retorno a confirmar' : vencida ? 'Sem previsão válida' : 'Sem previsão', visivel(semPrazo), zero ? 'verde' : 'laranja')
    + (recorte ? indicador('Cobertura', 'Parcial', 'neutro') : pendentes ? indicador('Lojas conferidas', cobertura, 'neutro')
      : indicador(retornos === 1 ? 'Retorno previsto' : 'Retornos previstos', retornos, 'verde'));
  const atencao = semPrazo === 1 ? '1 item precisa de atenção.' : semPrazo + ' itens precisam de atenção.';
  const mensagem = recorte ? 'Esta prévia considera uma vitrine. A captura não confirma o estoque, os horários ou a duração das pausas.' : pendentes ? '<strong>Leitura pendente.</strong> ' + (pendentes === 1 ? 'Uma loja aguarda dados.' : pendentes + ' lojas aguardam dados.') +
    ' Os totais representam apenas o que foi observado.' : semPrazo ? '<strong>' + atencao + '</strong> Confira a reposição e as previsões de retorno.'
      : 'Confira a reposição e acompanhe os retornos programados.';
  const destaque = zero
    ? '<div style="border:1px solid #d6ebd9;background:#edf6ec;padding:16px;color:#235c37;border-radius:11px"><strong style="font-size:17px">Parabéns! Nenhum item pausado.</strong><br>Leitura completa. Todos os itens consultados estão sem pausa.</div>'
    : `<div style="border-left:3px solid #9f6409;background:#f8f2e5;padding:13px 14px;color:#704813;border-radius:6px">${mensagem}</div>`;
  const acaoLoja = zero ? 'Acompanhar no FlowFoods' : 'Revisar e desbloquear no FlowFoods';
  const botao = (href: string, acao: string) =>
    `<a style="display:block;padding:15px 12px;background:#bc382e;color:#fff;font-size:15px;font-weight:bold;border-radius:10px;text-decoration:none;text-align:center" href="${href}"${recorte ? ' target="_top"' : ''}>${acao} →</a>`;
  function disponibilidade(vitrine: string, slug: string | null) {
    if (!/^[a-f0-9]{64}$/.test(vitrine) || (slug !== null && !/^[a-z0-9_-]+$/i.test(slug))) throw new Error('Recorte inválido.');
    return (slug ? '/rodolfo/erp/' + slug : '/erp') + '/fichas/disponibilidade?vitrine=' + vitrine + '&amp;estado=pausado';
  }
  const secoes = autorizadas.map(id => {
    const l = fontes.get(id);
    if (!l) return '<p>Uma loja está sem leitura. Conferência pendente.</p>';
    const conteudo = secao(l, referencia, admin, zero, !!recorte);
    const vitrine = rotas?.vitrines.find(v => v.lojaId === id);
    if (!vitrine || !rotas || !['COMPLETA', 'PARCIAL'].includes(l.cobertura)) return conteudo;
    return conteudo + '<div style="margin-top:14px">' +
      botao('https://erp.invalid' + disponibilidade(vitrine.chave, rotas.slug), acaoLoja) + '</div>';
  }).join('');
  // Sem chave resolvida, preservar o destino histórico de cada perfil. Nunca trocar de perfil pelo link.
  const caminho = admin ? '/rodolfo/erp' : '/erp/integracoes/itens-pausados?loja=' + encodeURIComponent(autorizadas[0]);
  const href = recorte
    ? disponibilidade(recorte.vitrine, recorte.slug)
    : 'https://erp.invalid' + caminho;
  const acao = admin ? 'Abrir rede no Barney' : acaoLoja;
  const aviso = 'Por enquanto, o desbloqueio ainda é feito no iFood.';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Disponibilidade · ${dia}</title><style>
@media(max-width:560px){
  .resumo{margin:0 auto!important;border-radius:0!important;border-inline:0!important}
  .corpo{padding:18px 16px!important}.chamada{font-size:26px!important}
  .cartao{padding:8px 6px!important}.cartao strong{font-size:22px!important}
  .rotulo{font-size:12px!important;min-height:32px!important}
  .vezes{float:none!important;display:block;margin-bottom:4px}
}
@media(max-width:340px){
  .cartao strong{font-size:16px!important;line-height:24px!important}
}
@media(max-width:280px){
  .indicadores td{display:block!important;width:auto!important}
  .cartao{display:flex;align-items:center;gap:10px}
  .rotulo{min-height:0!important;margin-top:0!important}
}</style></head>
<body style="margin:0;background:#f0ede6;color:#252627;font:14px/1.45 Arial,sans-serif">
<main class="resumo" style="max-width:678px;margin:24px auto;background:#fffcf9;border:1px solid #e3dacd;border-top:5px solid #bc382e;border-radius:14px;overflow:hidden;overflow-wrap:anywhere">
<div class="corpo" style="padding:20px 28px;border-bottom:1px solid #e3dacd">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
<td><strong style="font:700 28px/1 Georgia,serif;letter-spacing:-1px">Flow<span style="color:#bc382e">Foods</span></strong>
<div style="font-size:12px;color:#61594e">Inteligência de cardápio</div></td>
<td align="right"><span style="font-size:11px;color:#65594c;background:#f2eee6;padding:6px 10px;border-radius:20px;text-transform:uppercase">${recorte ? 'Prévia' : 'Simulação'}</span></td></tr></table></div>
<div class="corpo" style="padding:24px 28px">
<strong style="color:#915707;font-size:11px;letter-spacing:1.2px;text-transform:uppercase">Disponibilidade · Resumo diário</strong>
<h1 class="chamada" style="margin:6px 0;font:normal 31px/1.2 Georgia,serif;letter-spacing:-.6px">${escopo}</h1>
<p style="margin:0 0 13px;color:#61594e">${data}</p>
<table class="indicadores" role="presentation" width="100%" cellspacing="0" cellpadding="0" style="table-layout:fixed;margin-bottom:13px"><tr>${cards}</tr></table>
${destaque}${secoes}
<div style="margin-top:20px;text-align:center">
${rotas ? '' : botao(href, acao)}
<p style="font-size:12px;color:#61594e;margin:10px 0 0">Acesso somente para consulta. ${aviso}</p></div></div>
<footer class="corpo" style="border-top:1px solid #e3dacd;background:#f8f4eb;font-size:12px;color:#61594e;padding:16px 28px">
FlowFoods · Resumo da última leitura do cardápio. ${recorte ? 'Dados da captura selecionada.' : 'Dados ilustrativos.'} Nenhum envio ou desbloqueio real. O acesso depende das permissões do usuário.</footer>
</main></body></html>`;
}
