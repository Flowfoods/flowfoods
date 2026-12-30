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
