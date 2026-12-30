import { describe, expect, it } from 'vitest';
import { prepararGradeMerchantTest, resumirGradeMerchantTest } from '@/lib/integracoes/ifood/merchant-grade-test';

const merchantId = 'aabbccdd-0000-4000-8000-000000000001';
const outra = 'aabbccdd-0000-4000-8000-000000000002';
const alvo = { ambiente: 'TEST', http: 200, appId: 'app-teste', lojaId: 'loja-local', conexaoId: 'vinculo-local',
  parceiroId: 'parceiro-teste', marcaId: null, marcaAtiva: true, merchantId };
const dia = { dayOfWeek: 'MONDAY', start: '09:00:00', duration: 180 };
const noite = { dayOfWeek: 'SUNDAY', start: '23:30:00', duration: 90 };
const original = { storeId: merchantId, shifts: [dia, noite] };
const prevista = { storeId: merchantId, shifts: [
  { ...dia, enabled: true },
  { ...dia, start: '12:00:00', enabled: true },
  { ...noite, enabled: true },
] };
const plano = () => prepararGradeMerchantTest(alvo, original, prevista);

describe('Merchant TEST · leitura da grade', () => {
  it('preserva hora local e duração, sem expor metadados ou campos livres', () => {
    const turno = { ...dia, enabled: true, id: 'turno-1', createdAt: '2026-01-01T00:00:00Z' };
    expect(resumirGradeMerchantTest(merchantId, [{ storeId: merchantId.toUpperCase(), shifts: [turno] }])).toEqual({
      restauravel: true, turnos: [{ diaDaSemana: 'MONDAY', inicioLocal: '09:00:00', duracaoEmMinutos: 180, habilitado: true }],
    });
    const resumo = resumirGradeMerchantTest(merchantId, { ...original, shifts: [{ ...turno, nota: 'valor-externo', enabled: false }] });
    expect(resumo).toMatchObject({ restauravel: false, turnos: [{ habilitado: false }] });
    expect(JSON.stringify(resumo)).not.toContain('valor-externo');
  });

  it.each([
    { ...original, storeId: outra }, { ...original, storeId: 'valor-externo' }, { ...original, error: 'valor-externo' },
    { ...original, shifts: [{ ...dia, duration: 0 }] }, { ...original, shifts: [{ ...dia, start: '25:00:00' }] },
    { ...original, shifts: [{ ...dia, dayOfWeek: 'valor-externo' }] }, { error: 'valor-externo' },
  ])('rejeita identidade divergente ou esquema inválido sem incluir a resposta no erro', resposta => {
    expect(() => resumirGradeMerchantTest(merchantId, resposta)).toThrow(/^(?!.*valor-externo).*horários/i);
  });

  it.each([
    { success: false }, { ok: false }, { error: 'valor-externo' }, { errors: ['valor-externo'] },
    { errorType: 'valor-externo' }, { errorCode: 'valor-externo' }, { errorMessage: 'valor-externo' },
    { failure: true }, { status: 'failed' }, { hasError: true },
    { merchantId: outra }, { storeId: outra }, { merchantId: null },
  ])('recusa falha de negócio ou identidade conflitante no grupo e nos turnos', marcador => {
    const esperado = 'storeId' in marcador || 'merchantId' in marcador ? 'IDENTIDADE' : 'ESQUEMA';
    const grupo = { ...original, ...marcador };
    const interno = { ...original, shifts: [dia, { ...noite, ...marcador }] };
    for (const corpo of [grupo, interno, [original, grupo], [original, interno]]) {
      expect(() => resumirGradeMerchantTest(merchantId, corpo)).toThrow(expect.objectContaining({ codigo: esperado }));
      expect(() => plano().conferirLeitura(alvo, corpo)).toThrow(expect.objectContaining({ codigo: esperado }));
    }
  });

  it('confere identidades equivalentes sem promover os metadados para o corpo de restauração', () => {
    const resposta = { ...original, merchantId: merchantId.toUpperCase(), success: true, shifts: [{ ...dia, storeId: merchantId }] };
    expect(resumirGradeMerchantTest(merchantId, resposta)).toMatchObject({ restauravel: false, turnos: [{ inicioLocal: dia.start }] });
  });

  it.each([
    { corpo: [] }, { corpo: { ...original, shifts: [] } }, { corpo: [{ shifts: [dia] }] },
    { corpo: [original, { ...original, shifts: [] }] }, { corpo: { ...original, canal: 'extra' } },
    ...[{ enabled: false }, { enabled: null }, { campo: 'extra' }].map(extra =>
      ({ corpo: { ...original, shifts: [{ ...dia, ...extra }] } })),
  ])('permite consultar sem autorizar restauração de estrutura ambígua ou incompleta', ({ corpo }) => {
    expect(resumirGradeMerchantTest(merchantId, corpo).restauravel).toBe(false);
    expect(() => prepararGradeMerchantTest(alvo, corpo, prevista)).toThrow(/restauração/);
    expect(() => prepararGradeMerchantTest(alvo, original, corpo)).toThrow(/restauração/);
  });

  it.each([
    [dia, dia], [dia, { ...dia, start: '11:59:59' }],
    [noite, { ...dia, start: '00:59:59' }], [{ ...dia, duration: 7 * 1440 + 1 }],
  ])('impede sobreposição, inclusive no retorno ao início da semana', (...shifts) => {
    expect(resumirGradeMerchantTest(merchantId, { ...original, shifts }).restauravel).toBe(false);
  });

  it('aceita turnos contíguos no limite da semana sem presumir o fuso do servidor', () => {
    const shifts = [noite, { ...dia, start: '01:00:00' }];
    expect(resumirGradeMerchantTest(merchantId, { ...original, shifts }).restauravel).toBe(true);
  });
});

describe('Merchant TEST · preparação e conferência da restauração', () => {
  it('mantém a grade integral e reconhece a releitura sem depender de ordem ou identificadores', () => {
    const p = plano();
    const leitura = { ...prevista, shifts: [...prevista.shifts].reverse().map((t, i) => ({ ...t, id: 'novo-' + i })) };
    expect(p.prepararAlteracao(alvo, original)).toEqual({ storeId: merchantId, shifts: [dia, { ...dia, start: '12:00:00' }, noite] });
    expect(p.conferirLeitura(alvo, leitura)).toBe('PROPOSTA');
    expect(p.prepararRestauracao(alvo, leitura)).toEqual(original);
    expect(p.conferirLeitura(alvo, [{ storeId: merchantId, shifts: [noite, { ...dia, id: 'novo' }] }])).toBe('ORIGINAL');
  });

  it('isola a cópia original e os corpos preparados de alterações do chamador', () => {
    const inicio = structuredClone(original);
    const p = prepararGradeMerchantTest(alvo, inicio, prevista);
    inicio.shifts.pop();
    p.prepararRestauracao(alvo, prevista).shifts[0].duration = 1;
    expect(p.prepararRestauracao(alvo, prevista)).toEqual(original);
  });

  it.each([{ ambiente: 'PRODUCAO' }, { http: 403 }, { appId: 'outro' }, { conexaoId: 'outra' }, { lojaId: 'outra' }, { merchantId: outra }])(
    'protege ambas as etapas quando a origem muda', mudanca => {
      const atual = { ...alvo, ...mudanca };
      expect(() => plano().prepararAlteracao(atual, original)).toThrow(/origem/);
      expect(() => plano().prepararRestauracao(atual, prevista)).toThrow(/origem/);
    });

  it('recusa produção, outra loja ou alteração sem efeito', () => {
    expect(() => prepararGradeMerchantTest({ ...alvo, ambiente: 'PRODUCAO' }, original, prevista)).toThrow(/TEST/);
    expect(() => prepararGradeMerchantTest(alvo, original, { ...prevista, storeId: outra })).toThrow(/loja diferente/);
    expect(() => prepararGradeMerchantTest(alvo, original, { ...original, shifts: [noite, dia] })).toThrow(/igual/);
    expect(() => prepararGradeMerchantTest(alvo, original, { ...original, shifts: [{ ...dia, enabled: true }, noite] })).toThrow(/igual/);
  });

  it('recusa sobrescrita após mudança, perda de turno ou de confirmação do estado', () => {
    const p = plano();
    for (const shifts of [[dia], [dia, { ...noite, duration: 91 }], [dia, { ...noite, enabled: true }]]) {
      const atual = { ...original, shifts };
      expect(p.conferirLeitura(alvo, atual)).toBe('DIVERGENTE');
      expect(() => p.prepararAlteracao(alvo, atual)).toThrow(/original/);
      expect(() => p.prepararRestauracao(alvo, atual)).toThrow(/teste/);
    }
    expect(() => p.prepararAlteracao(alvo, prevista)).toThrow(/original/);
    expect(() => p.prepararRestauracao(alvo, original)).toThrow(/teste/);
    expect(() => p.prepararRestauracao(alvo, { ...prevista, shifts: [...prevista.shifts, dia] })).toThrow(/restauração/);
  });
});
