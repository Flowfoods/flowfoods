import { describe, expect, it } from 'vitest';
import { ALCANCE_FLOWFOODS, resolverAlcance } from '@/lib/erp/permissoes';
import { CaixaDiariaSimulada, type DestinoDiario } from '@/lib/erp/cardapio-diario';

// Somente identificadores sintéticos. Nenhum endereço ou serviço de envio.
const agora = '2026-12-29T23:00:00-03:00';
const alcance = resolverAlcance({
  perfilBase: 'GERENTE', perfilProprio: null, redeInteira: false, lojaIds: ['loja-a'],
  permissoesExtras: ['integracao.ver'], permissoesRemovidas: [],
});
const destino: DestinoDiario = {
  parceiroId: 'rede-a', pessoaId: 'pessoa-a', papel: 'GERENTE', alcance,
  ativo: true, habilitado: true, lojas: ['loja-a'],
};
const admin: DestinoDiario = {
  ...destino, pessoaId: 'adm', papel: 'ADMIN', alcance: ALCANCE_FLOWFOODS, lojas: ['loja-a', 'loja-b'],
};
const loja = { parceiroId: 'rede-a', lojaId: 'loja-a', nome: 'Loja A', cobertura: 'COMPLETA', pausas: [] };
const resumo = { parceiroId: 'rede-a', dia: '2026-12-29', lojas: [loja] };
const pausa = {
  ocorrenciaId: 'oferta-1', nome: 'Produto <A>', motivo: 'A & B',
  retorno: '2026-12-30T01:00:00-03:00', transicoes: 3,
};
const fila = () => new CaixaDiariaSimulada();
const completo = { ...resumo, lojas: [
  { ...loja, pausas: [{ ...pausa, ocorrenciaId: 'oferta-2', nome: 'Segundo', retorno: null, transicoes: 1 }, pausa] },
  { ...loja, lojaId: 'loja-b', nome: 'Loja B' },
] };

describe('Resumo diário de disponibilidade · simulação', () => {
  it('apresenta loja, datas de Brasília, duração observada e acesso de consulta sem comando', () => {
    const fonte = { ...resumo, lojas: [{ ...loja, observadoEm: agora, pausas: [{
      ...pausa, tipo: 'COMPLEMENTO', inicio: '2026-12-30T00:35:00Z', retorno: '2026-12-30T04:00:00Z',
    }] }] };
    const html = fila().preparar(destino, fonte, agora).html;
    for (const texto of ['Complemento', 'Pausado há 1 h 25 min', '30/12/2026, 01:00 (Brasília)',
      'Revisar e desbloquear no FlowFoods', 'Por enquanto, o desbloqueio ainda é feito no iFood',
      'Itens pausados', 'Sem previsão', 'Retorno previsto']) expect(html).toContain(texto);
    expect(html.match(/href="[^"]+"/g)).toEqual(['href="https://erp.invalid/erp/integracoes/itens-pausados?loja=loja-a"']);
    expect(html).not.toMatch(/<form|<script|<img|token=|pessoa-a|oferta-1/);
    expect(fila().preparar(admin, completo, agora).html).toContain('Duração não confirmada');
  });

  it('usa o destino autorizado de cada loja, sem alterar a identidade do perfil', () => {
    const a = { lojaId: 'loja-a', chave: 'a'.repeat(64) };
    const b = { lojaId: 'loja-b', chave: 'b'.repeat(64) };
    const rede = { ...admin, rotas: { slug: 'rede-a', vitrines: [a, b] } };
    const html = fila().preparar(rede, completo, agora).html;
    for (const vitrine of [a, b]) {
      expect(html).toContain('/rodolfo/erp/rede-a/fichas/disponibilidade?vitrine=' + vitrine.chave + '&amp;estado=pausado');
    }
    expect(html.match(/Revisar e desbloquear no FlowFoods/g)).toHaveLength(2);
    expect(html).toContain('Por enquanto, o desbloqueio ainda é feito no iFood.');
    const parcial = fila().preparar(rede, resumo, agora).html;
    expect(parcial).toContain('1 de 2');
    expect(parcial).not.toContain(b.chave);
    const individual = { ...destino, rotas: { slug: null, vitrines: [a] } };
    expect(fila().preparar(individual, resumo, agora).html).toContain('https://erp.invalid/erp/fichas/disponibilidade?vitrine=' + a.chave);
    for (const rotas of [
      { slug: 'outro', vitrines: [a] }, { slug: null, vitrines: [b] },
      { slug: null, vitrines: [a, a] }, { slug: null, vitrines: [{ ...a, chave: '../outra' }] },
    ]) expect(() => fila().preparar({ ...destino, rotas }, resumo, agora)).toThrow();
    expect(() => fila().preparar({ ...rede, rotas: { ...rede.rotas, vitrines: [a] } }, completo, agora)).toThrow();
    expect(() => fila().preparar(admin, { ...resumo, lojas: [{ ...loja, pausas: [{ ...pausa, semInformacao: true }] }] }, agora)).toThrow();
  });

  it('explicita a cobertura consolidada e não converte lacunas em zero', () => {
    const html = fila().preparar(admin, resumo, agora).html;
    expect(html).toContain('Rede · 2 lojas');
    expect(html).toContain('1 de 2');
    expect(html).toContain('Lojas conferidas');
    expect(html).toContain('Abrir rede no Barney');
    expect(html).not.toMatch(/Parabéns|>0<|Revisar e desbloquear|loja-a|loja-b/);
    expect(html.match(/href="[^"]+"/g)).toEqual(['href="https://erp.invalid/rodolfo/erp"']);
  });

  const evento = { eventoId: 'e1', ocorrenciaId: 'i1', nome: 'Molho <forte>', em: '2026-12-23T03:00:00Z' };
  const transicoes = { parceiroId: 'rede-a', lojaId: 'loja-a', de: '2026-12-23', ate: '2026-12-29',
    cobertura: 'COMPLETA', entradas: [evento, { ...evento, eventoId: 'e2', em: '2026-12-30T01:00:00Z' },
      { ...evento, ocorrenciaId: 'i2', eventoId: 'e3' }] };
  const comHistorico = (historico: typeof transicoes) => ({ ...resumo, lojas: [{ ...loja, historico }] });

  it('separa o ranking das pausas atuais, por identidade, com reentrega idempotente', () => {
    const caixa = fila();
    const r = caixa.preparar(destino, comHistorico(transicoes), agora);
    const html = r.html;
    expect(html).toContain('Parabéns');
    expect(html).toContain('Pausas nos últimos 7 dias');
    expect(html).toContain('2 vezes');
    expect(html).toContain('1 vez');
    expect(html.match(/Molho &lt;forte&gt;/g)).toHaveLength(2);
    expect(html).not.toContain('3 vezes');
    const entradas = [evento, ...transicoes.entradas].reverse();
    expect(caixa.preparar(destino, comHistorico({ ...transicoes, entradas }), agora)).toEqual(r);
    const parcial = fila().preparar(destino, comHistorico({ ...transicoes, cobertura: 'PARCIAL' }), agora);
    expect(parcial.html).toContain('Frequência pendente');
    expect(parcial.html).not.toContain('Molho');
  });

  it('rejeita histórico externo, janela errada ou reentrega divergente', () => {
    for (const troca of [{ lojaId: 'loja-b' }, { parceiroId: 'rede-b' }, { de: '2026-12-22' }, { ate: '2026-12-30' },
      { entradas: [evento, { ...evento, ocorrenciaId: 'outra' }] },
      { entradas: [{ ...evento, em: '2026-12-23T02:59:59Z' }] }, { entradas: [{ ...evento, em: '2026-12-30T03:00:00Z' }] },
    ]) expect(() => fila().preparar(destino, comHistorico({ ...transicoes, ...troca }), agora)).toThrow();
  });


  it('mostra o ano do retorno e exige nova revisão quando ele muda', () => {
    const caixa = fila();
    const fonte = { ...resumo, lojas: [{ ...loja, pausas: [{ ...pausa }] }] };
    const original = caixa.preparar(destino, fonte, agora);
    expect(original.html).toContain('30/12/2026, 01:00');
    fonte.lojas[0].pausas[0].retorno = '2027-12-30T01:00:00-03:00';
    expect(fila().preparar(destino, fonte, agora).html).toContain('30/12/2027, 01:00');
    expect(() => caixa.preparar(destino, fonte, agora)).toThrow();
  });

  it('não usa leitura de outro dia, início posterior ou histórico posterior à captura', () => {
    const capturada = { ...loja, observadoEm: agora };
    for (const troca of [
      { observadoEm: '2026-12-30T03:00:00Z' },
      { pausas: [{ ...pausa, inicio: '2026-12-30T02:30:00Z' }] },
      { historico: { ...transicoes, entradas: [{ ...evento, em: '2026-12-30T02:30:00Z' }] } },
    ]) expect(() => fila().preparar(destino, { ...resumo, lojas: [{ ...capturada, ...troca }] }, agora)).toThrow();
  });


  it('bloqueia fatos após o preparo mesmo sem horário de leitura e recusa prazos impossíveis', () => {
    const manha = '2026-12-29T08:00:00-03:00';
    const depois = '2026-12-29T22:00:00-03:00';
    for (const campos of [
      { observadoEm: agora },
      { pausas: [{ ...pausa, inicio: depois }] },
      { pausas: [{ ...pausa, inicio: manha, retorno: '2026-12-29T03:00:00-03:00' }] },
      { historico: { ...transicoes, entradas: [{ ...evento, em: depois }] } },
    ]) expect(() => fila().preparar(destino, { ...resumo, lojas: [{ ...loja, ...campos }] }, manha)).toThrow();
  });

  it('recusa uma entrada posterior à leitura mesmo quando ambas caem no mesmo milissegundo', () => {
    const observadoEm = '2026-12-30T00:00:00.123Z';
    const historico = { ...transicoes, entradas: [{ ...evento, em: '2026-12-30T00:00:00.123999Z' }] };
    const fonte = { ...resumo, lojas: [{ ...loja, observadoEm, historico }] };
    expect(() => fila().preparar(destino, fonte, agora)).toThrow();
  });

  it('recusa frações de milissegundo na origem, no preparo e nos recibos sem alterar a fila', () => {
    const impreciso = '2026-12-29T22:00:00.123000001-03:00';
    const caixa = fila();
    for (const campos of [
      { observadoEm: impreciso },
      { pausas: [{ ...pausa, inicio: impreciso }] },
      { pausas: [{ ...pausa, retorno: impreciso }] },
    ]) expect(() => caixa.preparar(destino, { ...resumo, lojas: [{ ...loja, ...campos }] }, agora)).toThrow();
    expect(() => caixa.preparar(destino, resumo, impreciso)).toThrow();
    const { chave } = caixa.preparar(destino, resumo, '2026-12-29T22:00:00.123-03:00');
    const aceite = { estado: 'ACEITO' as const, tentativa: 1, recibo: 'teste-1', em: impreciso };
    expect(() => caixa.registrar(destino, chave, aceite)).toThrow();
    expect(caixa.historico(destino, chave)).toHaveLength(1);
    caixa.registrar(destino, chave, { ...aceite, em: agora });
    expect(caixa.historico(destino, chave)).toHaveLength(2);
  });

  it('preserva instantes exatos com zeros após os milissegundos em UTC e com deslocamento', () => {
    const caixa = fila();
    const em = '2026-12-29T21:00:00.123000-03:00';
    const observadoEm = '2026-12-30T00:00:00.123000000Z';
    const historico = { ...transicoes, entradas: [{ ...evento, em }] };
    const fonte = { ...resumo, lojas: [{ ...loja, observadoEm, historico, pausas: [{
      ...pausa, inicio: '2026-12-30T00:00:00.12Z', retorno: '2026-12-30T00:00:00.124000Z',
    }] }] };
    const previa = caixa.preparar(destino, fonte, em);
    expect(previa.html).toContain('1 vez');
    expect(previa.html).toContain('Retorno previsto em');
    expect(caixa.preparar(destino, fonte, agora)).toEqual(previa);
    caixa.registrar(destino, previa.chave, { estado: 'ACEITO', tentativa: 1, recibo: 'teste-1', em: observadoEm });
    expect(caixa.historico(destino, previa.chave).map(e => e.em)).toEqual([em, observadoEm]);
  });

  it('marca previsão vencida sem contar retorno futuro e conserva a primeira prévia', () => {
    const fonte = { ...resumo, lojas: [{ ...loja, pausas: [{ ...pausa, retorno: agora }] }] };
    const caixa = fila();
    const inicial = caixa.preparar(destino, fonte, '2026-12-29T22:00:00-03:00');
    expect(inicial.html).toContain('Retorno previsto em');
    expect(caixa.preparar(destino, fonte, agora)).toEqual(inicial);
    expect(() => caixa.preparar(destino, fonte, 'inválido')).toThrow();
    const vencida = fila().preparar(destino, fonte, agora).html;
    expect(vencida).toContain('Previsão vencida em');
    expect(vencida).toContain('Sem previsão válida');
    expect(vencida).toMatch(/>0<\/strong>\s*<div[^>]*>Retornos previstos/);
  });

  it('ao gerar no dia seguinte aceita pausas antigas e recusa as iniciadas após o dia civil de Brasília', () => {
    const gerar = (inicio: string) => fila().preparar(destino, {
      ...resumo, lojas: [{ ...loja, pausas: [{ ...pausa, inicio, retorno: null }] }],
    }, '2026-12-30T08:00:00-03:00');
    expect(gerar('2026-12-28T20:00:00Z').html).toContain('Produto &lt;A&gt;');
    expect(gerar('2026-12-30T02:59:59Z').html).toContain('Produto &lt;A&gt;');
    expect(() => gerar('2026-12-30T03:00:00Z')).toThrow();
    expect(() => gerar('2026-12-30T06:00:00-03:00')).toThrow();
  });

  it('identifica o consolidado, escapa a rede e distingue o botão de acompanhamento sem pausas', () => {
    const rede = fila().preparar(admin, { ...completo, nomeRede: 'Rede <Alfa>' }, agora).html;
    expect(rede).toContain('Rede &lt;Alfa&gt; · Visão consolidada');
    expect(rede).not.toContain('<Alfa>');
    const sem = fila().preparar(destino, resumo, agora).html;
    expect(sem).toContain('Acompanhar no FlowFoods');
    expect(sem).not.toContain('Revisar e desbloquear');
    expect(sem).not.toContain('Itens pausados agora');
  });

  it('só parabeniza com todas as lojas confirmadas e sem pausas', () => {
    expect(fila().preparar(destino, resumo, agora).html).toContain('Parabéns');
    for (const fonte of ['PARCIAL', 'AUSENTE', 'ERRO', 'TIMEOUT']) {
      const r = fila().preparar(destino, { ...resumo, lojas: [{ ...loja, cobertura: fonte }] }, agora);
      expect(r.html).toContain('pendente');
      expect(r.html).not.toMatch(/Parabéns|0 pausas/);
    }
    expect(fila().preparar(admin, resumo, agora).html).toContain('pendente');
  });

  it('gera uma prévia por destinatário e dia, ordenada, escapada e com acesso autenticado', () => {
    const caixa = fila();
    const r = caixa.preparar(admin, completo, agora);
    expect(r.html).toContain('Loja A');
    expect(r.html).toContain('Loja B');
    expect(r.html).toContain('2 pausas');
    expect(r.html).toContain('Produto &lt;A&gt;');
    expect(r.html).toContain('A &amp; B');
    expect(r.html).toContain('Sem previsão');
    expect(r.html).toContain('01:00');
    expect(r.html.indexOf('Produto &lt;A&gt;')).toBeLessThan(r.html.indexOf('Segundo'));
    expect(r.html).toContain('https://erp.invalid/rodolfo/erp');
    expect(r.html).toContain('max-width');
    expect(caixa.preparar({ ...admin, lojas: [...admin.lojas].reverse() }, completo, agora)).toEqual(r);
    expect(caixa.historico(admin, r.chave)).toHaveLength(1);
    expect(caixa.preparar(destino, resumo, agora).html).toContain('/erp/integracoes/itens-pausados?loja=loja-a');
  });

  it('recusa lojas, pessoas, perfis e fontes fora do escopo, inclusive no consolidado', () => {
    for (const d of [
      { ...destino, parceiroId: 'rede-b' }, { ...destino, ativo: false },
      { ...destino, habilitado: false }, { ...destino, lojas: ['loja-b'] },
      { ...destino, lojas: ['loja-a', 'loja-b'] }, { ...admin, alcance },
      { ...destino, alcance: { ...alcance, permissoes: new Set<never>() } },
    ]) expect(() => fila().preparar(d, resumo, agora)).toThrow();
    expect(() => fila().preparar(destino, completo, agora)).toThrow();
    expect(() => fila().preparar(admin, { ...resumo, lojas: [{ ...loja, parceiroId: 'rede-b' }] }, agora)).toThrow();
    expect(() => fila().preparar(admin, { ...resumo, lojas: [loja, loja] }, agora)).toThrow();
    expect(() => fila().preparar(destino, { ...resumo, lojas: [{ ...loja, pausas: [pausa, pausa] }] }, agora)).toThrow();
  });

  it.each([
    { ocorrenciaId: 'oferta-9' },
    { retorno: '2026-12-30T01:00:50-03:00' },
  ])('exige revisão se a origem mudar sem alterar o texto da prévia %#', campos => {
    const caixa = fila();
    const fonte = { ...resumo, lojas: [{ ...loja, pausas: [{ ...pausa }] }] };
    const inicial = caixa.preparar(destino, fonte, agora);
    Object.assign(fonte.lojas[0].pausas[0], campos);
    expect(fila().preparar(destino, fonte, agora).html).toBe(inicial.html);
    expect(() => caixa.preparar(destino, fonte, agora)).toThrow();
    expect(caixa.historico(destino, inicial.chave)).toHaveLength(1);
    expect(caixa.preparar(destino, { ...resumo, lojas: [{ ...loja, pausas: [pausa] }] }, agora)).toEqual(inicial);
  });

  it('não troca ocorrências de mesmo nome entre lojas do consolidado', () => {
    const caixa = fila();
    const lojas = completo.lojas.map((l, i) => ({ ...l, pausas: [{ ...pausa, ocorrenciaId: 'oferta-' + i }] }));
    const inicial = caixa.preparar(admin, { ...resumo, lojas }, agora);
    const trocadas = lojas.map((l, i) => ({ ...l, pausas: lojas[1 - i].pausas }));
    expect(() => caixa.preparar(admin, { ...resumo, lojas: trocadas }, agora)).toThrow();
    expect(caixa.historico(admin, inicial.chave)).toHaveLength(1);
  });

  it('aceita a mesma fonte em outra ordem inclusive com empates, sem expor identificadores ou alterar a entrada', () => {
    const caixa = fila();
    const outra = { ...pausa, ocorrenciaId: 'oferta-2', nome: 'Outra' };
    const lojas = [{ ...loja, pausas: [outra, pausa] }, completo.lojas[1]];
    const original = structuredClone(lojas);
    const inicial = caixa.preparar(admin, { ...resumo, lojas }, agora);
    const reordenadas = [lojas[1], { ...loja, pausas: [pausa, outra] }];
    expect(caixa.preparar(admin, { ...resumo, lojas: reordenadas }, agora)).toEqual(inicial);
    expect(lojas).toEqual(original);
    expect(JSON.stringify(inicial)).not.toContain('oferta-');
    expect(caixa.historico(admin, inicial.chave)).toHaveLength(1);
  });

  it('separa aceite de entrega, exige recibo e ignora repetição da mesma tentativa', () => {
    const caixa = fila();
    const { chave } = caixa.preparar(destino, resumo, agora);
    const aceito = { estado: 'ACEITO' as const, tentativa: 1, recibo: 'teste-1', em: agora };
    caixa.registrar(destino, chave, aceito);
    caixa.registrar(destino, chave, aceito);
    expect(caixa.historico(destino, chave).map(e => e.estado)).toEqual(['NA_FILA', 'ACEITO']);
    expect(() => caixa.registrar(destino, chave, { ...aceito, tentativa: 2 })).toThrow();
    expect(() => caixa.registrar(destino, chave, { ...aceito, estado: 'ENTREGUE', recibo: 'outro' })).toThrow();
    caixa.registrar(destino, chave, { ...aceito, estado: 'ENTREGUE' });
    expect(caixa.historico(destino, chave).at(-1)).toMatchObject({ estado: 'ENTREGUE', em: agora, tentativa: 1 });
    expect(() => caixa.historico(admin, chave)).toThrow();
    expect(() => caixa.historico({ ...destino, ativo: false }, chave)).toThrow();
    expect(() => caixa.registrar({ ...destino, parceiroId: 'rede-b' }, chave, aceito)).toThrow();
  });

  it.each(['ACEITO', 'ENTREGUE', 'DEVOLVIDO', 'FALHA', 'TIMEOUT'] as const)(
    'recusa repetição de %s anterior ao primeiro registro sem alterar o histórico', estado => {
      const caixa = fila();
      const { chave } = caixa.preparar(destino, resumo, agora);
      const aceite = { estado: 'ACEITO' as const, tentativa: 1, recibo: 'ref-1', em: '2026-12-30T02:01:00Z' };
      if (estado === 'ENTREGUE' || estado === 'DEVOLVIDO') caixa.registrar(destino, chave, aceite);
      const evento = {
        estado, tentativa: 1, em: '2026-12-30T02:02:00Z',
        ...(['FALHA', 'TIMEOUT'].includes(estado) ? {} : { recibo: aceite.recibo }),
      };
      caixa.registrar(destino, chave, evento);
      const antes = caixa.historico(destino, chave);
      for (const em of ['2026-12-30T01:59:59.999Z', '2026-12-30T02:01:59.999Z']) {
        expect(() => caixa.registrar(destino, chave, { ...evento, em })).toThrow();
      }
      caixa.registrar(destino, chave, { ...evento, em: '2026-12-29T23:02:00.000000-03:00' });
      caixa.registrar(destino, chave, { ...evento, em: '2026-12-30T02:03:00Z' });
      if (estado === 'ENTREGUE' || estado === 'DEVOLVIDO') caixa.registrar(destino, chave, aceite);
      expect(caixa.historico(destino, chave)).toEqual(antes);
    },
  );

  it('só permite nova tentativa após falha definitiva, nunca após timeout ou devolução', () => {
    const caixa = fila();
    const { chave } = caixa.preparar(destino, resumo, agora);
    const falha = { estado: 'FALHA' as const, tentativa: 1, em: agora };
    caixa.registrar(destino, chave, falha);
    caixa.registrar(destino, chave, falha);
    caixa.registrar(destino, chave, { ...falha, estado: 'TIMEOUT', tentativa: 2 });
    expect(caixa.historico(destino, chave)).toHaveLength(3);
    expect(() => caixa.registrar(destino, chave, { ...falha, tentativa: 3 })).toThrow();
    const r = caixa.preparar(admin, completo, agora);
    const evento = { ...falha, recibo: 'teste-2', estado: 'ACEITO' as const };
    caixa.registrar(admin, r.chave, evento);
    caixa.registrar(admin, r.chave, { ...evento, estado: 'DEVOLVIDO' });
    expect(() => caixa.registrar(admin, r.chave, { ...evento, tentativa: 2 })).toThrow();
  });

  it('impede trocar a cobertura na mesma chave e reutilizar um recibo para outra pessoa', () => {
    const caixa = fila();
    const r = caixa.preparar(destino, resumo, agora);
    expect(() => caixa.preparar(destino, { ...resumo, lojas: [{ ...loja, cobertura: 'PARCIAL' }] }, agora)).toThrow();
    const outro = { ...destino, pessoaId: 'outra', papel: 'DONO' as const };
    const s = caixa.preparar(outro, resumo, agora);
    const evento = { estado: 'ACEITO' as const, tentativa: 1, em: agora, recibo: 'teste-1' };
    caixa.registrar(destino, r.chave, evento);
    expect(() => caixa.registrar(outro, s.chave, evento)).toThrow();
    expect(caixa.historico(outro, s.chave)).toHaveLength(1);
    expect(() => caixa.registrar(destino, r.chave, { ...evento, estado: 'ENTREGUE', em: '2026-12-29T22:00:00-03:00' })).toThrow();
  });
});
