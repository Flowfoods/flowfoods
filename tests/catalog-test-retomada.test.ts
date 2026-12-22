import { randomUUID } from 'node:crypto';
import type { GestaoCatalogTest } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { dadosParaConferencia, dadosParaConferenciaSimples, dadosParaReconferenciaSimples, dadosParaRetomada,
  etapasVigentesCatalogTeste } from '@/lib/integracoes/core/retomada-catalog-test';
import { planoCatalogTeste } from '@/lib/integracoes/ifood/catalog-test-plano';
import { PNG_LIMPO } from './erp-fotos-teste';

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

  describe('conferência do item simples com foto na mesma categoria', () => {
    const loja = randomUUID();
    const imagem = loja + '/foto.png';
    const dados = { nome:'Bolo', descricao:'Fatia de bolo', centavos:1234, ids:[randomUUID(),randomUUID()],
      foto:'data:image/png;base64,' + Buffer.from(PNG_LIMPO).toString('base64') };
    const criacao = [ ...chamadas, { ...get('enviar foto'), metodo:'POST', http:201 },
      { ...get('criar item'), metodo:'PUT' }, get('conferir item') ];
    const item = { ...falha, id:randomUUID(), etapa:2, operacao:'CRIAR_SIMPLES', dados, estado:'INCERTO',
      recibo:{ mensagem:incerta.recibo.mensagem, imagem, chamadas:criacao } };
    const historico = [...anteriores,linha,item];
    const leituras = [...chamadas,get('conferir item'),get('itens da categoria'),get('conferir item'),get('revalidar catálogo')];
    const confirmada = { ...item, id:randomUUID(), tentativa:2, operacao:'CONFERIR_SIMPLES', estado:'CONFIRMADO',
      recibo:{ mensagem:'Item simples confirmado por leitura, sem novo envio.', imagem, chamadas:leituras } };
    const emCurso = { ...confirmada, estado:'EM_EXECUCAO', concluidoEm:null, recibo:null };
    const pendente = { ...emCurso, estado:'PENDENTE', iniciadoEm:null };
    const composto = { ...pendente, id:randomUUID(), etapa:3, tentativa:1, operacao:'CRIAR_COMPOSTO' };
    const vigentes = (...linhas: GestaoCatalogTest[]) => etapasVigentesCatalogTeste([...historico,...linhas], loja);
    const parada = { ...confirmada, estado:'FALHA', recibo: {
      mensagem:'O item não foi confirmado por leitura. Confira o histórico e a oferta no Portal. Nenhum produto foi reenviado.',
      chamadas:leituras.slice(0,5),
    } };
    const nova = { ...confirmada, id:randomUUID(), tentativa:3 };

    it('só a falha de leitura no detalhe habilita uma nova consulta, sem mutação ou reenvio', () => {
      const h = [...historico,parada];
      const antes = structuredClone(h);
      expect(dadosParaReconferenciaSimples(h,loja)).toEqual({dados,imagem});
      expect(dadosParaReconferenciaSimples(h,randomUUID())).toBeUndefined();
      expect(dadosParaReconferenciaSimples(historico,loja)).toBeUndefined();
      expect(dadosParaConferenciaSimples(h,loja)).toBeUndefined();
      for (const consulta of [pendente,emCurso]) {
        const terceira = { ...consulta, tentativa:3, id:nova.id };
        expect(vigentes(parada,terceira)).toEqual([linha,{ ...terceira,recibo:{imagem} }]);
        expect(vigentes(parada,terceira,composto)).toBeNull();
        if (consulta === emCurso) {
          const plano = planoCatalogTeste(vigentes(parada,terceira)!);
          expect(plano.simples).toMatchObject({id:dados.ids[0],imagem});
          expect(plano.foto).toBeUndefined();
        }
      }
      expect(vigentes(parada,nova,composto)).toEqual([linha,nova,composto]);
      expect(vigentes(parada,nova,nova)).toBeNull();
      expect(vigentes(parada,confirmada)).toBeNull();
      expect(vigentes(nova)).toBeNull();
      expect(vigentes(parada,{...nova,recibo:{...nova.recibo,imagem:loja+'/outra.jpg'}})).toBeNull();
      for (const encerrada of [nova,{...parada,id:nova.id,tentativa:3}]) {
        expect(dadosParaReconferenciaSimples([...h,encerrada],loja)).toBeUndefined();
      }
      expect(h).toEqual(antes);
    });

    it('bloqueia uma nova consulta para recibo divergente, trocas de origem e troca de item', () => {
      const registro = parada.recibo;
      const invalidos = [confirmada,pendente,emCurso,{...parada,estado:'INCERTO'},
        {...parada,concluidoEm:null},{...parada,tentativa:3},{...parada,usuarioId:randomUUID()},
        {...parada,dados:{...dados,centavos:999}},{...parada,recibo:{...registro,imagem}},
        {...parada,recibo:{...registro,mensagem:'Outro'}},
        ...[registro.chamadas.slice(1),[...registro.chamadas,get('catálogos')],
          ...registro.chamadas.flatMap((_,i)=>[{metodo:'PUT'},{http:201},{etapa:'outra'},{tentativa:2}]
            .map(m=>registro.chamadas.map((c,j)=>i===j?{...c,...m}:c)))].map(chamadas=>({...parada,recibo:{...registro,chamadas}})),
      ];
      for (const linha of invalidos) {
        expect(dadosParaReconferenciaSimples([...historico,linha],loja)).toBeUndefined();
        expect(vigentes(linha,nova)).toBeNull();
      }
      expect(vigentes(parada,{...nova,ofertaId:randomUUID()})).toBeNull();
      expect(vigentes(parada,{...nova,dados:{...dados,centavos:999}})).toBeNull();
    });

    it('preserva a criação incerta e só recupera a imagem para a consulta, sem novo upload', () => {
      const antes = structuredClone([...historico,pendente,emCurso]);
      expect(dadosParaConferenciaSimples(historico,loja)).toEqual({dados,imagem});
      expect(vigentes()).toEqual([linha,item]);
      for (const consulta of [pendente,emCurso]) {
        expect(dadosParaConferenciaSimples([...historico,consulta],loja)).toBeUndefined();
        expect(vigentes(consulta)).toEqual([linha,{...consulta,recibo:{imagem}}]);
        expect(vigentes(consulta,composto)).toBeNull();
      }
      const plano = planoCatalogTeste(vigentes(emCurso)!);
      expect(plano.simples).toMatchObject({id:dados.ids[0],produtoId:dados.ids[1],imagem});
      expect(plano.foto).toBeUndefined();
      expect([...historico,pendente,emCurso]).toEqual(antes);
      expect(vigentes(confirmada,composto)).toEqual([linha,confirmada,composto]);
      expect(vigentes(composto)).toBeNull();
      expect(vigentes(confirmada,confirmada)).toBeNull();
      for (const estado of ['INCERTO','FALHA']) {
        const encerrada = {...confirmada,estado,recibo:{mensagem:'Sem confirmação.',chamadas:[]}};
        expect(vigentes(encerrada)).toEqual([linha,encerrada]);
        expect(vigentes(encerrada,composto)).toBeNull();
        expect(dadosParaConferenciaSimples([...historico,encerrada],loja)).toBeUndefined();
      }
    });

    it('exige as três linhas de categoria confirmada, o cadastro original e a loja da foto', () => {
      for (const h of [[], [item], [linha,item], [...anteriores,item], [...anteriores,{...linha,estado:'PENDENTE'},item],
        [...anteriores,{...linha,recibo:null},item], [falha,{...incerta,estado:'CONFIRMADO'},linha,item],
        [...historico,composto], [...historico,confirmada]]) {
        expect(dadosParaConferenciaSimples(h,loja)).toBeUndefined();
      }
      expect(dadosParaConferenciaSimples(historico,randomUUID())).toBeUndefined();
      expect(etapasVigentesCatalogTeste([...historico,emCurso])).toBeNull();
      expect(etapasVigentesCatalogTeste([...historico,confirmada],randomUUID())).toBeNull();
      expect(vigentes({...emCurso,recibo:{imagem}})).toBeNull();
      expect(vigentes({...pendente,iniciadoEm:new Date(inicio)})).toBeNull();
    });

    it.each([{parceiroId:randomUUID()},{usuarioId:randomUUID()},{ofertaId:randomUUID()},
      {conexaoId:randomUUID()},{consultaSha256:'b'.repeat(64)},{iniciadoEm:null},{concluidoEm:null},
      {etapa:3},{tentativa:3},{operacao:'CRIAR_COMPOSTO'},{recibo:null}])(
      'não aceita troca de origem ou de etapa na criação ou na leitura %#', divergencia => {
        const h = [...anteriores,linha,{...item,...divergencia}];
        expect(dadosParaConferenciaSimples(h,loja)).toBeUndefined();
        expect(etapasVigentesCatalogTeste([...h,confirmada],loja)).toBeNull();
        expect(vigentes({...confirmada,...divergencia})).toBeNull();
      });

    it('recusa campos extras, dados inválidos, foto divergente, troca de preço ou de identificadores', () => {
      for (const alteracao of [{foto:''},{foto:'data:image/png;base64,AAAA'},{ids:[dados.ids[0],dados.ids[0]]},
        {ids:[...dados.ids,randomUUID()]},{centavos:0},{descricao:' '},{nome:' Bolo'},{extra:1}]) {
        const invalido = {...item,dados:{...dados,...alteracao}};
        expect(dadosParaConferenciaSimples([...anteriores,linha,invalido],loja)).toBeUndefined();
      }
      for (const alteracao of [{nome:'Doce'},{descricao:'Outra'},{centavos:1235},{ids:[...dados.ids].reverse()},{foto:''}]) {
        expect(vigentes({...confirmada,dados:{...dados,...alteracao}})).toBeNull();
      }
      for (const alteracao of [{imagem:''},{imagem:loja + '/../foto.jpg'},{mensagem:'Outra'},{duracaoMs:0}]) {
        const invalido = {...item,recibo:{...item.recibo,...alteracao}};
        expect(dadosParaConferenciaSimples([...anteriores,linha,invalido],loja)).toBeUndefined();
        expect(vigentes({...confirmada,recibo:{...confirmada.recibo,...alteracao}})).toBeNull();
      }
      expect(vigentes({...confirmada,recibo:{...confirmada.recibo,imagem:loja + '/outra.png'}})).toBeNull();
    });

    it('confere todos os passos, os métodos e os códigos HTTP sem tolerar chamadas extras', () => {
      const divergencias = (originais: typeof chamadas) => [originais.slice(1), [...originais,get('conferir item')],
        ...[{metodo:'PATCH'},{etapa:'outra'},{tentativa:2},{http:202},{requestId:'inválido'},{ms:-1},{erro:true}]
          .flatMap(mudanca=>originais.map((_,i)=>originais.map((c,j)=>i===j ? {...c,...mudanca} : c)))];
      for (const chamadas of divergencias(criacao)) {
        const invalido = {...item,recibo:{...item.recibo,chamadas}};
        expect(dadosParaConferenciaSimples([...anteriores,linha,invalido],loja)).toBeUndefined();
      }
      for (const chamadas of divergencias(leituras)) {
        expect(vigentes({...confirmada,recibo:{...confirmada.recibo,chamadas}})).toBeNull();
      }
    });
  });
});
