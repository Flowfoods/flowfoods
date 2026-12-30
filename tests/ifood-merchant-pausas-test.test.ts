import { describe, expect, it } from 'vitest';
import {
  conferirPausaMerchantTest, ErroPausasMerchantTest, resumirPausasMerchantTest,
} from '@/lib/integracoes/ifood/merchant-pausas-test';

const merchantId = 'd05ecab0-7bb7-4a5e-badf-0c6111111111';
const outra = 'd05ecab0-7bb7-4a5e-badf-0c6222222222';
const proposta = {
  description: 'Pausa sintética', start: '2026-03-01T09:00:00-03:00', end: '2026-03-01T09:05:00-03:00',
};
const nova = { ...proposta, id: 'teste', start: '2026-03-01T12:00:00Z', end: '2026-03-01T12:05:00Z' };
const existente = { ...nova, id: 'anterior', start: nova.end, end: '2026-03-01T13:00:00Z' };
const outraPausa = { ...existente, id: 'outra', start: '2026-03-01T11:00:00Z', end: nova.start };
const origem = {
  ambiente: 'TEST', parceiroId: 'parceiro', appId: 'app', conexaoId: 'conexao', lojaId: 'loja',
  marcaId: null, marcaAtiva: true, merchantId,
};
const leitura = (...corpo: unknown[]) => ({
  ...origem, http: 200, corpo, requisicaoId: 'antes', em: '2026-03-01T11:59:30Z',
});
const durante = (...corpo: unknown[]) => ({ ...leitura(...corpo), requisicaoId: 'durante', em: '2026-03-01T12:01:00Z' });
const final = (...corpo: unknown[]) => ({ ...leitura(...corpo), requisicaoId: 'final', em: '2026-03-01T12:03:00Z' });
const plano = {
  etapa: 'planejar', ...origem, instanteDaCriacao: nova.start, proposta,
  anterior: leitura(existente, outraPausa),
};
const criada = {
  ...plano, etapa: 'criada', criacao: { ...origem, http: 201, corpo: nova, requisicaoId: 'criar', em: nova.start },
  durante: durante(outraPausa, nova, existente),
};
const removida = {
  ...criada, etapa: 'removida',
  remocao: { ...origem, id: nova.id, http: 204, requisicaoId: 'remover', em: '2026-03-01T12:02:00Z' },
  final: final(outraPausa, existente),
};

describe('Merchant TEST · resumo das pausas', () => {
  it('preserva intervalo e fuso na tela sem expor descrição ou identificador', () => {
    expect(resumirPausasMerchantTest(merchantId, [{ ...proposta, id: 'teste', storeId: merchantId.toUpperCase() }]))
      .toEqual({ pausas: [{ inicio: proposta.start, fim: proposta.end }] });
    expect(resumirPausasMerchantTest(merchantId, [])).toEqual({ pausas: [] });
  });

  it('não revela detalhes da resposta em erros', () => {
    expect.assertions(2);
    try {
      resumirPausasMerchantTest(merchantId, [{ ...nova, error: 'texto interno' }]);
    } catch (erro) {
      expect(erro).toBeInstanceOf(ErroPausasMerchantTest);
      expect(String(erro) + JSON.stringify(erro)).not.toMatch(/texto interno|Pausa sintética/);
    }
  });

  it('recusa alvo inválido mesmo sem pausas', () => {
    expect(() => resumirPausasMerchantTest('loja', [])).toThrow(ErroPausasMerchantTest);
  });

  it.each([
    [null], [{ error: 'erro' }], [{ interruptions: [] }], [[proposta]], [[nova, nova]],
    [[{ ...nova, id: ' ' }]], [[{ ...nova, merchantId: outra }]], [[{ ...nova, storeId: outra }]],
    [[{ ...nova, end: nova.start }]], [[{ ...nova, start: '2026-03-01T09:00:00' }]],
    [[{ ...nova, start: '2026-03-01T09:00:00-00:00' }]], [[{ ...nova, start: '2026-02-29T10:00:00Z' }]],
    [[{ ...nova, end: '2026-03-01T12:05:00.0001Z' }]],
  ])('não apresenta retorno inválido como lista válida (%#)', corpo => {
    expect(() => resumirPausasMerchantTest(merchantId, corpo)).toThrow(ErroPausasMerchantTest);
  });
});

describe('Merchant TEST · conferência das leituras antes, durante e após a pausa', () => {
  it('aceita intervalos contíguos, instantes equivalentes e listas em outra ordem', () => {
    expect(conferirPausaMerchantTest(plano)).toBe('planejar');
    expect(conferirPausaMerchantTest(criada)).toBe('criada');
    expect(conferirPausaMerchantTest(removida)).toBe('removida');
  });

  it.each(['2026-03-01T12:01:00Z', '2026-03-08T12:00:00Z'])('inclui os limites do contrato (%s)', end => {
    expect(conferirPausaMerchantTest({
      ...plano, anterior: leitura(), proposta: { ...proposta, description: 'p'.repeat(255), end },
    })).toBe('planejar');
  });

  it.each([
    { end: '2026-03-01T12:00:59.999Z' }, { end: '2026-03-08T12:00:00.001Z' },
    { start: '2026-03-01T12:01:00Z' }, { start: '2026-03-01T12:00:00' },
    { end: '2026-03-01T09:05:00' }, { description: ' ' }, { description: 'p'.repeat(256) },
  ])('recusa proposta inválida (%#)', alteracao => {
    expect(() => conferirPausaMerchantTest({
      ...plano, anterior: leitura(), proposta: { ...proposta, ...alteracao },
    })).toThrow(ErroPausasMerchantTest);
  });

  it('detecta sobreposição parcial de um milissegundo em fusos diferentes', () => {
    expect(() => conferirPausaMerchantTest({
      ...plano, anterior: leitura({ ...existente, start: '2026-03-01T12:04:59.999Z' }),
    })).toThrow(expect.objectContaining({ codigo: 'SOBREPOSICAO' }));
  });

  it.each(['anterior', 'criacao', 'durante', 'remocao', 'final'] as const)(
    'confere toda a origem de cada recibo (%s) mesmo se o UUID da loja coincidir', etapa => {
      for (const alteracao of [
        { parceiroId: 'outro' }, { appId: 'outro' }, { lojaId: 'outra' }, { conexaoId: 'outra' },
        { marcaId: 'outra' }, { marcaAtiva: false }, { ambiente: 'PRODUCAO' }, { appId: undefined },
        { requisicaoId: ' ' }, { em: undefined },
      ]) {
        expect(() => conferirPausaMerchantTest({
          ...removida, [etapa]: { ...removida[etapa], ...alteracao },
        })).toThrow(ErroPausasMerchantTest);
      }
    },
  );

  it.each([
    { final: plano.anterior },
    { final: { ...removida.final, requisicaoId: 'ANTES' } },
    { final: { ...removida.final, em: removida.remocao.em } },
    { final: { ...removida.final, em: '2026-03-01T09:01:59-03:00' } },
    { criacao: { ...criada.criacao, em: '2026-03-01T12:00:01Z' } },
    { durante: { ...criada.durante, requisicaoId: criada.criacao.requisicaoId } },
    { durante: { ...criada.durante, em: nova.start } },
    { remocao: { ...removida.remocao, requisicaoId: criada.durante.requisicaoId } },
    { anterior: { ...plano.anterior, em: nova.start } },
  ])('rejeita reuso e inversões na sequência dos recibos (%#)', alteracao => {
    expect(() => conferirPausaMerchantTest({ ...removida, ...alteracao }))
      .toThrow(expect.objectContaining({ codigo: 'SEQUENCIA' }));
  });

  it('não aceita expiração natural como evidência de remoção de uma pausa ativa', () => {
    expect(() => conferirPausaMerchantTest({
      ...removida, remocao: { ...removida.remocao, em: nova.end },
      final: { ...removida.final, em: '2026-03-01T12:06:00Z' },
    })).toThrow(expect.objectContaining({ codigo: 'INTERVALO' }));
  });

  it.each([
    { ambiente: 'PRODUCAO' }, { instanteDaCriacao: nova.end }, { anterior: { ...plano.anterior, merchantId: outra } },
    { anterior: { ...plano.anterior, http: 403 } }, { criacao: { ...criada.criacao, http: 202 } },
    { criacao: { ...criada.criacao, merchantId: outra } }, { criacao: { ...criada.criacao, corpo: proposta } },
    { criacao: { ...criada.criacao, corpo: { ...nova, id: existente.id } } },
    { criacao: { ...criada.criacao, corpo: { ...nova, merchantId: outra } } },
    { criacao: { ...criada.criacao, corpo: { ...nova, description: 'Pausa diferente' } } },
    { criacao: { ...criada.criacao, corpo: { ...nova, end: '2026-03-01T12:04:59Z' } } },
    { durante: { ...criada.durante, merchantId: outra } }, { durante: { ...criada.durante, http: 202 } },
    { durante: durante(existente, outraPausa) }, { durante: durante(nova) },
    { durante: durante(existente, outraPausa, { ...nova, id: 'não é a criada' }) },
    { durante: durante(existente, outraPausa, { ...nova, description: 'outra' }) },
    { remocao: { ...removida.remocao, id: existente.id } }, { remocao: { ...removida.remocao, http: 200 } },
    { remocao: { ...removida.remocao, corpo: { erro: true } } }, { remocao: { ...removida.remocao, merchantId: outra } },
    { final: { ...removida.final, http: 500 } }, { final: { ...removida.final, merchantId: outra } },
    { final: undefined }, { final: criada.durante }, { final: final() }, { final: final(outraPausa, outraPausa) },
    { final: final(outraPausa, { ...existente, end: '2026-03-01T13:01:00Z' }) },
  ])('recusa operação ou prova inconsistente (%#)', alteracao => {
    expect(() => conferirPausaMerchantTest({ ...removida, ...alteracao })).toThrow(ErroPausasMerchantTest);
  });
});
