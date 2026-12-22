import { randomUUID } from 'node:crypto';
import type { GestaoCatalogTest } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { dadosParaConferencia, dadosParaRetomada, etapasVigentesCatalogTeste } from '@/lib/integracoes/core/retomada-catalog-test';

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

describe('conferência de categoria por leitura após o HTTP 201', () => {
  const get = (etapa: string) => ({ ...chamadas[0], etapa });
  const escrita = { ...get('criar categoria'), metodo:'POST', http:201 };
  const seq = [...chamadas, get('conferir inventário'), get('revalidar catálogo'), escrita];
  const incerta = { ...falha, id:segunda.id, tentativa:2, estado:'INCERTO', recibo:{
    chamadas:seq, mensagem:'Resultado incerto. Confira o catálogo e os registros antes de qualquer nova ação.',
  } };
  const ler = ['categorias','itens da categoria','conferir inventário','vendáveis','itens da categoria'];
  const consultas = ['lojas','catálogos',...ler,...ler,'revalidar catálogo'].map(get);
  const prova = { categoriaId:randomUUID(), chamadas:consultas, mensagem:'Categoria de teste confirmada por leitura, sem novo envio.' };
  const linha = { ...falha, id:randomUUID(), tentativa:3, operacao:'CONFERIR_CATEGORIA', estado:'CONFIRMADO', recibo:prova };
  const anteriores = [falha,incerta];
  it('preserva os recibos e só usa a confirmação na primeira posição do plano', () => {
    expect(dadosParaConferencia(anteriores)).toEqual(falha.dados);
    expect(dadosParaRetomada(anteriores)).toBeUndefined();
    expect(dadosParaConferencia([...anteriores,linha])).toBeUndefined();
    const item = { ...segunda, etapa:2, tentativa:1, operacao:'CRIAR_SIMPLES' };
    expect(etapasVigentesCatalogTeste([...anteriores,linha,item])).toEqual([linha,item]);
    expect(etapasVigentesCatalogTeste([linha])).toBeNull();
    expect(etapasVigentesCatalogTeste([...anteriores,linha,linha])).toBeNull();
    for (const estado of ['PENDENTE','EM_EXECUCAO','INCERTO','FALHA']) {
      const incompleta = { ...linha, estado, recibo:null };
      expect(etapasVigentesCatalogTeste([...anteriores,incompleta])).toEqual([incompleta]);
      expect(etapasVigentesCatalogTeste([...anteriores,incompleta,item])).toBeNull();
    }
  });
  it.each([{estado:'FALHA'}, {usuarioId:randomUUID()}, {dados:{lote:randomUUID()}}, {iniciadoEm:null},
    {ofertaId:randomUUID()}, {conexaoId:randomUUID()}, {consultaSha256:'b'.repeat(64)}, {parceiroId:randomUUID()},
    {recibo:{...incerta.recibo,categoriaId:randomUUID()}}, {recibo:{...incerta.recibo,chamadas:seq.slice(1)}}])(
    'bloqueia recibo anterior incompatível %#', divergencia => {
      const original = [falha,{...incerta,...divergencia}];
      expect(dadosParaConferencia(original)).toBeUndefined();
      expect(etapasVigentesCatalogTeste([...original,linha])).toBeNull();
    });
  it.each([{operacao:'CRIAR_CATEGORIA'}, {usuarioId:randomUUID()}, {dados:{lote:randomUUID()}}, {iniciadoEm:null},
    {recibo:{...prova,chamadas:consultas.slice(0,-1)}}, {recibo:{...prova,categoriaId:''}}, {recibo:null}])(
    'não aceita conferência divergente %#', divergencia => {
      expect(etapasVigentesCatalogTeste([...anteriores,{...linha,...divergencia}])).toBeNull();
    });
  it('exige o método, a ordem e a resposta exatos nas duas sequências', () => {
    for (const alteracao of [{http:202},{metodo:'PUT'},{etapa:'outra'},{tentativa:2}]) {
      seq.forEach((_,i) => {
        const incorreta = { ...incerta, recibo:{...incerta.recibo,chamadas:seq.map((c,j)=>i===j?{...c,...alteracao}:c)} };
        expect(dadosParaConferencia([falha,incorreta])).toBeUndefined();
      });
      consultas.forEach((_,i) => {
        const incorreta = { ...linha, recibo:{...prova,chamadas:consultas.map((c,j)=>i===j?{...c,...alteracao}:c)} };
        expect(etapasVigentesCatalogTeste([...anteriores,incorreta])).toBeNull();
      });
    }
  });
});
