/** Mesa de fechamento · do pedido ao dinheiro: contrato puro e tela. Dados sintéticos; sem banco nem rede. */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MesaDeFechamentoDoDia } from '@/components/erp/telas/consultoria-mesa';
import { DoPedidoAoDinheiroDaMesa } from '@/components/erp/telas/consultoria-mesa-financeiro';
import { competenciaDoDia, financeiroIndisponivel, montarDoPedidoAoDinheiro, type EvidenciaDaColeta } from '@/lib/integracoes/core/consultoria-financeiro';
import { montarMesaDeFechamento, type VitrineDaMesa } from '@/lib/integracoes/core/consultoria-mesa';

const evidencia = (conexaoId: string, o: Partial<EvidenciaDaColeta> = {}): EvidenciaDaColeta => ({
  conexaoId, observadoEm: new Date('2026-12-02T11:05:00.000Z'), paginas: 2, eventos: 150, pendencias: [], ...o,
});
type Entrada = Parameters<typeof montarDoPedidoAoDinheiro>[0];
const entrada: Entrada = { lojaId: 'loja-1', dia: '2026-12-01', ambiente: 'PRODUCAO', acesso: true, incluidas: ['a'], origens: ['a', 'b'], evidencias: [] };
const montar = (o: Partial<Entrada> = {}) => montarDoPedidoAoDinheiro({ ...entrada, ...o });

describe('contrato do pedido ao dinheiro', () => {
  it('competência é o mês do dia da mesa; repasse e crédito nunca são calculados', () => {
    expect(competenciaDoDia('2026-10-31')).toBe('2026-10');
    expect(montar()).toMatchObject({ competencia: '2026-12', repasse: 'nao-verificado', credito: 'sem-extrato' });
    expect(montar({ evidencias: [evidencia('a')] })).toMatchObject({ repasse: 'nao-verificado', credito: 'sem-extrato' });
  });

  it('sem leitura: a vitrine incluída aparece sem coleta, sem zero', () => {
    expect(montar().coleta).toEqual({ estado: 'leitura', vitrines: [{ chave: 'a', estado: 'sem-leitura' }] });
  });

  it('sem Financeiro autorizado na vitrine: estado próprio, distinto de sem leitura', () => {
    expect(montar({ incluidas: ['a', 'c'], origens: ['a'] }).coleta).toEqual({ estado: 'leitura', vitrines: [
      { chave: 'a', estado: 'sem-leitura' }, { chave: 'c', estado: 'sem-origem' },
    ] });
  });

  it('coleta feita até o próprio dia (São Paulo) não alcança o fim do dia', () => {
    const coleta = (instante: string) => {
      const r = montar({ evidencias: [evidencia('a', { observadoEm: new Date(instante) })] });
      return r.coleta.estado === 'leitura' && r.coleta.vitrines[0].estado === 'observada' && r.coleta.vitrines[0].antesDoFimDoDia;
    };
    expect(coleta('2026-11-30T12:00:00.000Z')).toBe(true);
    expect(coleta('2026-12-02T02:59:59.000Z')).toBe(true); // 01/12, 23:59:59 em São Paulo
    expect(coleta('2026-12-02T03:00:00.000Z')).toBe(false); // 02/12, 00:00 em São Paulo
  });

  it('observada: instante, páginas, eventos e pendências ordenadas; sem valor somado', () => {
    const r = montar({ evidencias: [evidencia('a', { pendencias: ['VALOR_EVENTO_DESCONHECIDO', 'MOEDA_NAO_COMPROVADA'] })] });
    expect(r.coleta).toEqual({ estado: 'leitura', vitrines: [{
      chave: 'a', estado: 'observada', observadoEm: '2026-12-02T11:05:00.000Z', antesDoFimDoDia: false, paginas: 2, eventos: 150,
      pendencias: ['MOEDA_NAO_COMPROVADA', 'VALOR_EVENTO_DESCONHECIDO'],
    }] });
    // Mesmo que a origem traga o impacto somado, ele não entra no contrato da mesa.
    const comImpacto = { ...evidencia('a'), impactoCentavos: '-305' } as EvidenciaDaColeta;
    expect(JSON.stringify(montar({ evidencias: [comImpacto] }))).not.toMatch(/impacto|-305/i);
  });

  it('sem acesso: não revela coleta nem oferece a conferência', () => {
    expect(montar({ acesso: false, evidencias: [evidencia('a')] })).toEqual({
      competencia: '2026-12', coleta: { estado: 'sem-acesso' }, repasse: 'nao-verificado', credito: 'sem-extrato', conferencia: null,
    });
  });

  it('TEST: não se aplica, mesmo com evidência informada; a conferência continua disponível', () => {
    expect(montar({ ambiente: 'TEST', evidencias: [evidencia('a')] })).toMatchObject({
      coleta: { estado: 'homologacao' }, conferencia: { loja: 'loja-1', competencia: '2026-12', conexao: 'a' },
    });
  });

  it('várias vitrines: ordem da seleção, última coleta de cada uma e conferência sem conexão fixa', () => {
    const r = montar({ incluidas: ['b', 'a'], evidencias: [
      evidencia('a', { observadoEm: new Date('2026-12-02T10:00:00.000Z'), eventos: 1 }),
      evidencia('a', { observadoEm: new Date('2026-12-03T10:00:00.000Z'), eventos: 3, paginas: 1 }),
    ] });
    expect(r.coleta).toEqual({ estado: 'leitura', vitrines: [
      { chave: 'b', estado: 'sem-leitura' },
      { chave: 'a', estado: 'observada', observadoEm: '2026-12-03T10:00:00.000Z', antesDoFimDoDia: false, paginas: 1, eventos: 3, pendencias: [] },
    ] });
    expect(r.conferencia).toEqual({ loja: 'loja-1', competencia: '2026-12', conexao: null });
    expect(montar().conferencia).toEqual({ loja: 'loja-1', competencia: '2026-12', conexao: 'a' });
  });

  it('vitrine fora da seleção não entra, ainda que tenha coleta', () => {
    const r = montar({ incluidas: ['a'], evidencias: [evidencia('fora'), evidencia('a')] });
    expect(r.coleta.estado === 'leitura' && r.coleta.vitrines.map(v => v.chave)).toEqual(['a']);
    expect(JSON.stringify(r)).not.toContain('fora');
  });
});

describe('tela do pedido ao dinheiro', () => {
  const rotulos = new Map([['a', 'Marca A · Vitrine a'], ['b', 'Marca B · Vitrine b']]);
  const bloco = (dinheiro: ReturnType<typeof montar>, base = '/erp/integracoes/financial') =>
    renderToStaticMarkup(DoPedidoAoDinheiroDaMesa({ dinheiro, rotulos, baseFinanceiro: base }));

  it('três etapas separadas com texto e selo; nenhum valor em reais', () => {
    const html = bloco(montar({ incluidas: ['a', 'b'], evidencias: [evidencia('a', { pendencias: ['MOEDA_NAO_COMPROVADA'] })] }));
    expect(html).toContain('Do pedido ao dinheiro');
    expect(html).toContain('competência dezembro de 2026');
    expect(html).toMatch(/<ol[^>]*>.*Coleta do Financeiro iFood.*Repasse previsto.*Crédito confirmado.*<\/ol>/);
    expect(html).toContain('A cobertura do mês continua pendente de conferência.');
    expect(html).not.toContain('Financial Events');
    expect(html).toContain('1 de 2 vitrines com coleta');
    expect(html).toContain('Marca A · Vitrine a</span>: Coleta observada em <time dateTime="2026-12-02T11:05:00.000Z">02/12/2026, 08:05</time> (São Paulo) · 2 páginas · 150 eventos');
    expect(html).toContain('A fonte não confirmou a moeda dos valores.');
    expect(html).toContain('Marca B · Vitrine b</span>: Sem leitura da competência.');
    expect(html).toContain('Não verificado');
    expect(html).toContain('Depende da conciliação de eventos e liquidações da mesma competência.');
    expect(html).toContain('Sem extrato conferido');
    expect(html).toContain('Só com extrato bancário autorizado.');
    expect(html).not.toMatch(/R\$|0,00/);
    expect(html).toContain('href="/erp/integracoes/financial?loja=loja-1&amp;competencia=2026-12"');
  });

  it('estados da coleta: observada, anterior ao fim do dia, sem origem, sem leitura, sem acesso e homologação', () => {
    expect(bloco(montar({ evidencias: [evidencia('a', { paginas: 1, eventos: 1 })] }))).toMatch(/>Coleta observada<.*1 página · 1 evento/);
    expect(bloco(montar({ evidencias: [evidencia('a', { pendencias: ['PRODUTO_INCOMPATIVEL'] })] }))).toContain('Coleta com pendência no valor');
    const cedo = bloco(montar({ evidencias: [evidencia('a', { observadoEm: new Date('2026-12-01T15:00:00.000Z') })] }));
    expect(cedo).toContain('Coleta anterior ao fim do dia');
    expect(cedo).toContain('Feita antes do fim do dia: não inclui eventos posteriores à coleta.');
    // Vitrine sem Financeiro autorizado não conta como coleta faltante.
    const umaSemOrigem = bloco(montar({ incluidas: ['a', 'b'], origens: ['a'], evidencias: [evidencia('a')] }));
    expect(umaSemOrigem).toContain('>Coleta observada<');
    expect(umaSemOrigem).not.toContain('de 2 vitrines com coleta');
    const semOrigem = bloco(montar({ origens: [] }));
    expect(semOrigem).toContain('>Financeiro não ativo<');
    expect(semOrigem).toContain('Marca A · Vitrine a</span>: Financeiro não ativo nesta vitrine; sem autorização da origem, não há coleta.');
    expect(bloco(montar())).toContain('>Sem leitura da competência<');
    const semAcesso = bloco(montar({ acesso: false }));
    expect(semAcesso).toContain('Sem acesso ao Financeiro');
    expect(semAcesso).not.toContain('Abrir conferência financeira');
    expect(semAcesso).not.toContain('Marca A');
    const teste = bloco(montar({ ambiente: 'TEST' }));
    expect(teste).toContain('Não se aplica em homologação');
    expect(teste).not.toContain('Sem leitura da competência');
  });

  it('com uma só vitrine incluída, a conferência abre na mesma conexão e na base de cada superfície', () => {
    expect(bloco(montar(), '/rodolfo/integracoes/casa%20de%20teste/financial'))
      .toContain('href="/rodolfo/integracoes/casa%20de%20teste/financial?loja=loja-1&amp;competencia=2026-12&amp;conexao=a"');
  });

  const vitrine = (chave: string, incluida = true): VitrineDaMesa => ({
    chave, nome: `Vitrine ${chave}`, marca: `Marca ${chave.toUpperCase()}`, incluida, leitura: 'publicado', explicacao: null,
    publicadaEm: '2026-12-02T12:30:00.000Z', revisaoPendente: false, falhaDaTentativa: null,
    vendas: { concluidos: '10', gmvConcluido: '100000', cancelados: '1' }, releitura: null,
  });
  const mesa = (dinheiro?: ReturnType<typeof montar>) => renderToStaticMarkup(MesaDeFechamentoDoDia({
    base: '/erp/consultoria-delivery', baseFinanceiro: '/erp/integracoes/financial', parceiro: 'Parceiro Delivery',
    loja: { id: 'loja-1', nome: 'Loja Delivery' }, fonte: 'a', dia: '2026-12-01', ambiente: 'PRODUCAO',
    resultado: { ok: true, mesa: montarMesaDeFechamento([vitrine('a'), vitrine('b', false)]), ...(dinheiro && { dinheiro }) },
  }));

  it('preserva Vendas e distingue a falha financeira de ausência de coleta, acesso ou crédito', () => {
    const html = mesa(financeiroIndisponivel('2026-12-01'));
    const inicio = html.indexOf('id="mesa-dinheiro"');
    expect(inicio).toBeGreaterThan(0);
    expect(html.slice(0, inicio)).toContain('Total das vitrines incluídas');
    const financeiro = html.slice(inicio);
    expect(financeiro).toContain('Leitura indisponível');
    expect(financeiro).toContain('Não foi possível consultar o Financeiro agora.');
    expect(financeiro).toContain('Não verificado');
    expect(financeiro).toContain('Sem extrato conferido');
    expect(financeiro).not.toMatch(/Sem leitura da competência|Sem acesso|Coleta observada|Abrir conferência|R\$/);
  });

  it('na mesa: parceiro na faixa de contexto e o bloco no lugar da frase antiga, sem reais no bloco', () => {
    const html = mesa(montar({ evidencias: [evidencia('a'), evidencia('b')] }));
    expect(html).toContain('Parceiro Delivery › Loja Delivery › 1 de 2 vitrines liberadas');
    expect(html).not.toContain('entram depois do recibo');
    const inicio = html.indexOf('id="mesa-dinheiro"');
    expect(inicio).toBeGreaterThan(html.indexOf('Total das vitrines incluídas'));
    const trecho = html.slice(inicio);
    expect(trecho).toContain('Marca A · Vitrine a</span>: Coleta observada em');
    expect(trecho).not.toContain('Vitrine b');
    expect(trecho).not.toContain('R$');
    expect(trecho).toContain('href="/erp/integracoes/financial?loja=loja-1&amp;competencia=2026-12&amp;conexao=a"');
    expect(mesa()).not.toContain('Do pedido ao dinheiro');
  });
});
