import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { destinoCatalogTeste } from '@/lib/integracoes/core/gestao-catalog-test';

const origem = {
  atual: true, appId: 'aplicativo', merchantId: 'merchant', marcaId: null,
  itemId: 'item', itemContextoId: 'contexto', lojaId: 'unidade',
  consultaSha256: 'consulta', conexaoId: 'conexao', catalogoId: 'catalogo',
};
const alvo = ['rede', 'oferta', origem.appId, origem.merchantId, 'operador'];
const json = JSON.stringify(alvo);
const resumo = (texto: string) => 'sha256:' + createHash('sha256').update(texto, 'utf8').digest('hex');
const hash = resumo(json);
const aceita = (valor?: string, atual = true, autor = 'operador') =>
  destinoCatalogTeste({ IFOOD_CATALOG_TEST_ALVO: valor }, 'rede', 'oferta', { ...origem, atual }, autor);

describe('Destino da gestão de catálogo TEST', () => {
  it('aceita a configuração legada ou o resumo completo da mesma identidade', () => {
    expect(aceita(json)).toBe(true);
    expect(aceita(hash)).toBe(true);
  });
  it.each([0,1,2,3,4])('recusa divergência no campo %i', i => {
    const outro = JSON.stringify(alvo.map((v,n) => n === i ? 'outro' : v));
    expect(aceita(outro)).toBe(false);
    expect(aceita(resumo(outro))).toBe(false);
  });
  it('não aceita ausência, listas, resumos parciais ou uma representação alternativa', () => {
    for (const valor of [undefined, '', 'sha256:', hash.slice(7), hash.slice(0,-1), hash.toUpperCase(),
      hash + '\n', ' ' + hash, hash + hash, json + hash, JSON.stringify([alvo]),
      resumo(JSON.stringify(alvo, null, 2)), resumo(JSON.stringify(alvo.slice(0,4)))]) {
      expect(aceita(valor)).toBe(false);
    }
  });
  it('exige oferta atual e autor presente em ambos os formatos', () => {
    const semAutor = JSON.stringify([...alvo.slice(0,4), '']);
    for (const tipo of [(texto: string) => texto, resumo]) {
      expect(aceita(tipo(json), false)).toBe(false);
      expect(aceita(tipo(semAutor), true, '')).toBe(false);
    }
  });
});
