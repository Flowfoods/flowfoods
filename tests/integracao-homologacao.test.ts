import { describe, expect, it } from 'vitest';
import { appAceitaParecer, lerParecer } from '@/lib/integracoes/core/homologacao-campos';

const base = { estado: 'HOMOLOGADO', validacaoEm: '2026-11-07', liberacaoEm: '2026-11-08', referencia: 'https://developer.ifood.com.br/pt-BR/developer/applications/app-bi/details', conferido: 'sim' };
const hoje = '2026-11-08';

describe('escopo do parecer externo', () => {
  it.each([
    { categoria: 'BI', modulos: ['ANALYTICS'] },
    { categoria: 'CATALOG', modulos: ['CATALOG'] },
    { categoria: 'FINANCAS', modulos: ['FINANCIAL'] },
    { categoria: 'FINANCAS', modulos: ['FINANCIAL', 'MERCHANT'] },
    { categoria: 'FINANCAS', modulos: ['MERCHANT', 'FINANCIAL'] },
  ])('aceita produção $categoria com $modulos sem alterar a ordem', app => {
    const antes = [...app.modulos];
    expect(appAceitaParecer({ ...app, ambiente: 'PRODUCAO' })).toBe(true);
    expect(app.modulos).toEqual(antes);
    expect(appAceitaParecer({ ...app, ambiente: 'TEST' })).toBe(false);
  });
  it.each([
    { categoria: 'FINANCAS', modulos: [] },
    { categoria: 'CATALOG', modulos: ['CATALOG', 'MERCHANT'] },
    { categoria: 'CATALOG', modulos: ['MERCHANT'] },
    { categoria: 'CATALOG', modulos: ['CATALOG', 'CATALOG'] },
    { categoria: 'FINANCAS', modulos: ['MERCHANT'] },
    { categoria: 'FINANCAS', modulos: ['FINANCIAL', 'FINANCIAL'] },
    { categoria: 'FINANCAS', modulos: ['FINANCIAL', 'MERCHANT', 'MERCHANT'] },
    { categoria: 'FINANCAS', modulos: ['FINANCIAL', 'ANALYTICS'] },
    { categoria: 'FINANCAS', modulos: ['FINANCIAL', 'REVIEW'] },
    { categoria: 'BI', modulos: ['ANALYTICS', 'MERCHANT'] },
    { categoria: 'BI', modulos: ['FINANCIAL'] },
    { categoria: 'TEST', modulos: ['FINANCIAL'] },
    { categoria: 'AVALIACOES', modulos: ['MERCHANT', 'REVIEW'] },
    { categoria: 'DESCONHECIDA', modulos: ['FINANCIAL'] },
  ])('recusa produção $categoria com $modulos fora do recorte', app => {
    expect(appAceitaParecer({ ...app, ambiente: 'PRODUCAO' })).toBe(false);
  });
});

describe('parecer externo Analytics e Financial', () => {
  it('registra a conclusão única documentada pelo suporte sem atribuir data técnica ao módulo', () => {
    const entrada = { ...base, dataUnica: 'sim', validacaoEm: '', referencia: 'https://developer.ifood.com.br/pt-BR/developer/tickets/00000000-0000-4000-8000-000000000001' };
    expect(lerParecer(entrada, hoje, 'FINANCAS')).toMatchObject({ ok: true, dados: { dataUnica: true, validacaoEm: null, liberacaoEm: base.liberacaoEm } });
    expect(lerParecer(entrada, hoje, 'BI').ok).toBe(false);
    expect(lerParecer(entrada, hoje, 'CATALOG').ok).toBe(false);
    for (const delta of [{ validacaoEm: base.validacaoEm }, { estado: 'EM_ANDAMENTO' }, { dataUnica: 'outro' },
      { referencia: base.referencia }, { referencia: entrada.referencia + '?q=1' }, { liberacaoEm: '' }, { conferido: '' }]) {
      expect(lerParecer({ ...entrada, ...delta }, hoje, 'FINANCAS').ok).toBe(false);
    }
  });
  it('mantém datas distintas e não transforma aprovação técnica em liberação', () => {
    expect(lerParecer(base, hoje)).toMatchObject({ ok: true, dados: { validacaoEm: '2026-11-07', liberacaoEm: '2026-11-08' } });
    expect(lerParecer({ ...base, estado: 'EM_ANDAMENTO', liberacaoEm: '' }, hoje)).toMatchObject({ ok: true, dados: { estado: 'EM_ANDAMENTO', liberacaoEm: null } });
    expect(lerParecer({ ...base, liberacaoEm: '' }, hoje)).toMatchObject({ ok: false, erros: { liberacaoEm: expect.any(String) } });
  });
  it.each(['2026-02-30', '2026-11-09', '2026-11-07T12:00:00Z', '07/11/2026', '1999-01-01'])('recusa data %s', data => {
    expect(lerParecer({ ...base, validacaoEm: data }, hoje).ok).toBe(false);
  });
  it('exige ordem de datas, estado conhecido e conferência explícita', () => {
    for (const delta of [{ liberacaoEm: '2026-11-06' }, { validacaoEm: '' }, { estado: 'NAO_SE_APLICA' }, { estado: 'ATIVO' }, { conferido: '' }, { estado: 'RECUSADO' }]) expect(lerParecer({ ...base, ...delta }, hoje).ok).toBe(false);
  });
  it.each([
    'http://developer.ifood.com.br/pt-BR/developer/applications',
    'https://developer.ifood.com.br.evil.test/pt-BR/developer/applications',
    'https://user:secret@developer.ifood.com.br/pt-BR/developer/applications',
    'https://developer.ifood.com.br/pt-BR/developer/applications?token=segredo',
    'https://developer.ifood.com.br/pt-BR/developer/applications#segredo',
    'https://storage.example/report.pdf?signature=segredo',
    'Bearer segredo', '',
  ])('não guarda referência imprópria %s', referencia => expect(lerParecer({ ...base, referencia }, hoje).ok).toBe(false));
  it('permite registrar pendência ou recusa sem inventar datas', () => {
    for (const estado of ['PENDENTE', 'RECUSADO']) expect(lerParecer({ ...base, estado, validacaoEm: '', liberacaoEm: '' }, hoje)).toMatchObject({ ok: true, dados: { validacaoEm: null, liberacaoEm: null } });
  });
});
