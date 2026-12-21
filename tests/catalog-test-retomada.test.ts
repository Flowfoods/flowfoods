import { randomUUID } from 'node:crypto';
import type { GestaoCatalogTest } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { dadosParaRetomada, etapasVigentesCatalogTeste } from '@/lib/integracoes/core/retomada-catalog-test';

const inicio = '2026-01-02T03:04:05.123Z';
const chamadas = ['lojas','catálogos','categorias','itens da categoria'].map((etapa,i) => ({
  etapa, metodo:'GET', http:200, tentativa:1, inicio, ms:i, requestId:i ? randomUUID() : null,
}));
const recibo = { chamadas, mensagem:'Nenhuma alteração enviada. Confira a autorização, o catálogo e os dados da etapa.' };
const falha = {
  id:randomUUID(), parceiroId:randomUUID(), ofertaId:randomUUID(), conexaoId:randomUUID(),
  usuarioId:randomUUID(), consultaSha256:'a'.repeat(64), operacao:'CRIAR_CATEGORIA', etapa:1,
  tentativa:1, estado:'FALHA', dados:{lote:randomUUID()}, recibo,
  solicitadoEm:new Date(inicio), iniciadoEm:new Date(inicio), concluidoEm:new Date(inicio),
} satisfies GestaoCatalogTest;
const segunda = { ...falha, id:randomUUID(), tentativa:2, estado:'PENDENTE', iniciadoEm:null, concluidoEm:null, recibo:null };

describe('retomada manual de uma falha de categoria sem envio', () => {
  it('recupera o lote original uma só vez e preserva as duas linhas no histórico', () => {
    expect(dadosParaRetomada([])).toBeUndefined();
    expect(dadosParaRetomada([falha])).toEqual(falha.dados);
    const historico = [falha,segunda];
    expect(dadosParaRetomada(historico)).toBeUndefined();
    expect(etapasVigentesCatalogTeste(historico)).toEqual([segunda]);
    expect(historico).toEqual([falha,segunda]);
    expect(etapasVigentesCatalogTeste([segunda])).toBeNull();
    expect(etapasVigentesCatalogTeste([falha,segunda,segunda])).toBeNull();
  });

  it.each([
    {estado:'INCERTO'}, {estado:'PENDENTE'}, {estado:'CONFIRMADO'}, {estado:'EM_EXECUCAO'}, {tentativa:2},
    {iniciadoEm:null}, {concluidoEm:null}, {etapa:2}, {operacao:'CRIAR_SIMPLES'}, {dados:{lote:'inválido'}},
    {recibo:null}, {recibo:{...recibo,imagem:'foto'}}, {recibo:{...recibo,categoriaId:randomUUID()}},
    {recibo:{...recibo,mensagem:'Outro motivo'}}, {recibo:{...recibo,chamadas:chamadas.slice(1)}},
    {recibo:{...recibo,chamadas:[...chamadas,chamadas[0]]}}, {recibo:{...recibo,chamadas:[...chamadas].reverse()}},
  ])('não considera a falha como prova suficiente no caso %#', alteracao => {
    const invalida = { ...falha, ...alteracao };
    expect(dadosParaRetomada([invalida])).toBeUndefined();
    expect(etapasVigentesCatalogTeste([invalida,segunda])).toBeNull();
  });

  it.each([
    {metodo:'POST'}, {metodo:'PUT'}, {metodo:'PATCH'}, {etapa:'criar categoria'}, {http:201}, {http:null},
    {tentativa:2}, {inicio:'sem data'}, {requestId:'inválido'}, {ms:-1}, {erro:true},
  ])('confere cada registro do transporte no caso %#', alteracao => {
    chamadas.forEach((_, indice) => {
      const adulterado = { ...recibo, chamadas:chamadas.map((c,i)=>i === indice ? {...c,...alteracao} : c) };
      expect(dadosParaRetomada([{...falha,recibo:adulterado}])).toBeUndefined();
    });
  });

  it.each([
    {usuarioId:randomUUID()}, {ofertaId:randomUUID()}, {parceiroId:randomUUID()}, {conexaoId:randomUUID()},
    {consultaSha256:'b'.repeat(64)}, {dados:{lote:randomUUID()}}, {operacao:'CRIAR_SIMPLES'}, {etapa:2}, {tentativa:3},
  ])('recusa mudança na segunda linha no caso %#', alteracao => {
    expect(etapasVigentesCatalogTeste([falha,{...segunda,...alteracao}])).toBeNull();
  });
});
