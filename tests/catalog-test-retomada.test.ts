import { randomUUID } from 'node:crypto';
import type { GestaoCatalogTest } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { dadosParaConferencia, dadosParaConferenciaPausa, dadosParaConferenciaPausaSimples,
  dadosParaConferenciaPreco, dadosParaConferenciaSimples, dadosParaReconferenciaSimples, dadosParaRetomada,
  dadosParaReconferenciaPreco, etapasVigentesCatalogTeste } from '@/lib/integracoes/core/retomada-catalog-test';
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

    describe('conferência somente por leitura após o PATCH do item composto', () => {
      const detalhes = ['itens da categoria','conferir item','conferir item'].map(get);
      const inicioEtapa = chamadas.slice(0,3);
      const produto = { ...dados, nome:'Lanche', descricao:'Lanche sintético', centavos:2390,
        ids:Array.from({length:10},()=>randomUUID()) };
      const criado = { ...falha, id:randomUUID(), etapa:3, operacao:'CRIAR_COMPOSTO', estado:'CONFIRMADO',
        dados:produto, recibo:{ mensagem:'Etapa confirmada por nova consulta ao catálogo TEST.', duracaoMs:901,
          imagem:loja+'/lanche.png', chamadas:[...chamadas,get('conferir item'),...criacao.slice(4)] } };
      const alteracao = { ...falha, id:randomUUID(), etapa:4, operacao:'PRECO_ITEM', estado:'INCERTO',
        dados:{centavos:2490}, recibo:{ mensagem:incerta.recibo.mensagem, chamadas:[
          ...inicioEtapa,...detalhes,{...get('alterar item'),metodo:'PATCH'},get('conferir item'),
        ] } };
      const originais = [...historico,parada,nova,criado,alteracao];
      const leitura = { ...alteracao, id:randomUUID(), tentativa:2, operacao:'CONFERIR_PRECO_ITEM', estado:'CONFIRMADO',
        recibo:{ mensagem:'Preço do item confirmado por leitura, sem novo envio.',
          chamadas:[...inicioEtapa,...detalhes,...detalhes,get('revalidar catálogo')] } };
      const emExecucao = { ...leitura, estado:'EM_EXECUCAO', concluidoEm:null, recibo:null };
      const fila = { ...emExecucao, estado:'PENDENTE', iniciadoEm:null };
      const proxima = { ...emExecucao, id:randomUUID(), tentativa:1, etapa:5, operacao:'PRECO_OPCAO', dados:{centavos:400} };
      const normalizar = (...linhas:GestaoCatalogTest[]) => etapasVigentesCatalogTeste([...originais,...linhas],loja);
      const recusar = (h:GestaoCatalogTest[]) => {
        expect(dadosParaConferenciaPreco(h,loja)).toBeUndefined();
        expect(etapasVigentesCatalogTeste([...h,leitura],loja)).toBeNull();
      };

      it('recupera só o preço do PATCH e preserva as tentativas originais inclusive após a confirmação', () => {
        const antes = structuredClone(originais);
        const preco = dadosParaConferenciaPreco(originais,loja);
        expect(preco).toEqual({centavos:2490});
        expect(preco).not.toBe(alteracao.dados);
        expect(normalizar()).toEqual([linha,nova,criado,alteracao]);
        expect(normalizar(proxima)).toBeNull();
        for (const consulta of [fila,emExecucao,leitura]) {
          expect(normalizar(consulta)).toEqual([linha,nova,criado,consulta]);
          expect(dadosParaConferenciaPreco([...originais,consulta],loja)).toBeUndefined();
          expect(normalizar(consulta,leitura)).toBeNull();
        }
        expect(normalizar(leitura,proxima)).toEqual([linha,nova,criado,leitura,proxima]);
        expect(planoCatalogTeste(normalizar(leitura,proxima)!).composto?.precoCentavos).toBe(2490);
        expect(originais).toEqual(antes);
      });

      const divergencia = {...leitura,estado:'FALHA',recibo:{
        mensagem:'O preço do contexto DEFAULT diverge do preço do item. Nenhuma alteração foi reenviada.',
        chamadas:[...inicioEtapa,...detalhes],
      }};
      const terceira = {...leitura,id:randomUUID(),tentativa:3};
      describe('conferência da pausa do Queijo após a terceira tentativa do preço do item', () => {
        const passagem = [...detalhes,get('itens da categoria'),get('conferir exclusividade')];
        const finais = [get('categorias'),get('revalidar catálogo')];
        const envio = [...inicioEtapa,...passagem,...finais,{...get('alterar opcao'),metodo:'PATCH'},get('conferir item')];
        const precoOpcao = {...proxima,estado:'CONFIRMADO',concluidoEm:new Date(inicio),
          recibo:{mensagem:criado.recibo.mensagem,duracaoMs:650,chamadas:envio}};
        const pausa = {...falha,id:randomUUID(),etapa:6,operacao:'PAUSAR_OPCAO',estado:'INCERTO',dados:{},
          recibo:{mensagem:incerta.recibo.mensagem,chamadas:envio}};
        const base = [...originais,divergencia,terceira,precoOpcao,pausa];
        const consultas = [...inicioEtapa,...passagem,...passagem,...finais];
        const prova = {mensagem:'Pausa do complemento Queijo confirmada por leitura, sem novo envio.',chamadas:consultas};
        const lida = {...pausa,id:randomUUID(),tentativa:2,operacao:'CONFERIR_PAUSA_OPCAO',estado:'CONFIRMADO',recibo:prova};
        const executando = {...lida,estado:'EM_EXECUCAO',recibo:null,concluidoEm:null};
        const aguardando = {...executando,estado:'PENDENTE',iniciadoEm:null};
        const sete = {...executando,id:randomUUID(),etapa:7,tentativa:1,operacao:'PAUSAR_SIMPLES'};
        const confirmadas = [linha,nova,criado,terceira,precoOpcao];
        const agrupar = (...extra: GestaoCatalogTest[]) => etapasVigentesCatalogTeste([...base,...extra],loja);
        const negar = (h: GestaoCatalogTest[]) => {
          expect(dadosParaConferenciaPausa(h,loja)).toBeUndefined();
          expect(etapasVigentesCatalogTeste([...h,lida],loja)).toBeNull();
        };

        describe('conferência da pausa do item simples depois da pausa do Queijo', () => {
          const envioItem = [...inicioEtapa,...detalhes,{...get('alterar item'),metodo:'PATCH'},get('conferir item')];
          const incertaItem = {...sete,estado:'INCERTO',concluidoEm:new Date(inicio),
            recibo:{mensagem:incerta.recibo.mensagem,chamadas:envioItem}};
          const anterioresItem = [...base,lida,incertaItem];
          const provaItem = {mensagem:'Pausa do item simples confirmada por leitura, sem novo envio.',chamadas:consultas};
          const lidaItem = {...incertaItem,id:randomUUID(),operacao:'CONFERIR_PAUSA_SIMPLES',tentativa:2,
            estado:'CONFIRMADO',recibo:provaItem};
          const emLeitura = {...lidaItem,estado:'EM_EXECUCAO',concluidoEm:null,recibo:null};
          const naFila = {...emLeitura,estado:'PENDENTE',iniciadoEm:null};
          const oito = {...sete,id:randomUUID(),etapa:8,operacao:'PAUSAR_COMPOSTO'};
          const vigentesItem = (...linhas:GestaoCatalogTest[]) => agrupar(lida,incertaItem,...linhas);
          const bloquear = (h:GestaoCatalogTest[]) => {
            expect(dadosParaConferenciaPausaSimples(h,loja)).toBeUndefined();
            expect(etapasVigentesCatalogTeste([...h,lidaItem],loja)).toBeNull();
          };

          it('mantém os dois recibos de cada pausa e só libera a próxima etapa após a segunda prova', () => {
            const antes = structuredClone(anterioresItem);
            expect(dadosParaConferenciaPausaSimples(anterioresItem,loja)).toEqual({});
            expect(dadosParaConferenciaPausa(anterioresItem,loja)).toBeUndefined();
            expect(vigentesItem()).toEqual([...confirmadas,lida,incertaItem]);
            expect(vigentesItem(oito)).toBeNull();
            for (const atual of [naFila,emLeitura,lidaItem,...['FALHA','INCERTO'].map(estado=>({...lidaItem,estado,
              recibo:{mensagem:'Sem confirmação.',chamadas:[]}}))]) {
              expect(vigentesItem(atual)).toEqual([...confirmadas,lida,atual]);
              expect(dadosParaConferenciaPausaSimples([...anterioresItem,atual],loja)).toBeUndefined();
              expect(vigentesItem(atual,{...lidaItem,id:randomUUID(),tentativa:3})).toBeNull();
              if (atual.estado !== 'CONFIRMADO') expect(vigentesItem(atual,oito)).toBeNull();
            }
            expect(vigentesItem(lidaItem,oito)).toEqual([...confirmadas,lida,lidaItem,oito]);
            expect(anterioresItem).toEqual(antes);
          });

          it('exige a mesma origem e a cadeia completa de 14 registros, inclusive a conferência do Queijo', () => {
            expect(dadosParaConferenciaPausaSimples(anterioresItem,randomUUID())).toBeUndefined();
            expect(etapasVigentesCatalogTeste([...anterioresItem,lidaItem])).toBeNull();
            expect(etapasVigentesCatalogTeste([...anterioresItem,lidaItem],randomUUID())).toBeNull();
            for (const i of anterioresItem.keys()) {
              bloquear(anterioresItem.filter((_,j)=>i!==j));
              bloquear(anterioresItem.map((r,j)=>i===j?{...r,ofertaId:randomUUID()}:r));
            }
            for (const mudanca of [{estado:'FALHA'},{estado:'INCERTO'},{operacao:'PAUSAR_OPCAO'},
              {tentativa:1},{recibo:provaItem},{recibo:{...prova,chamadas:consultas.slice(1)}}]) {
              bloquear([...base,{...lida,...mudanca},incertaItem]);
            }
            bloquear([...base.slice(0,-1),{...pausa,estado:'CONFIRMADO'},incertaItem]);
          });

          it('rejeita identidade, dados, estado e datas incompatíveis em qualquer recibo da etapa 7', () => {
            for (const mudanca of [{id:lida.id},{parceiroId:randomUUID()},{ofertaId:randomUUID()},{usuarioId:randomUUID()},
              {conexaoId:randomUUID()},{consultaSha256:'b'.repeat(64)},{etapa:8},{tentativa:3},{dados:{itemId:randomUUID()}},
              {dados:null},{estado:'OUTRO'},{recibo:null},{solicitadoEm:new Date(0)},{iniciadoEm:new Date(0)},
              {concluidoEm:new Date(0)},{iniciadoEm:null},{concluidoEm:null}]) {
              bloquear([...base,lida,{...incertaItem,...mudanca}]);
              expect(vigentesItem({...lidaItem,...mudanca})).toBeNull();
            }
            for (const mudanca of [{estado:'CONFIRMADO'},{estado:'FALHA'},{operacao:'PRECO_ITEM'},{tentativa:2},
              {recibo:{...incertaItem.recibo,duracaoMs:1}},{recibo:{...incertaItem.recibo,mensagem:'Outra'}}]) {
              bloquear([...base,lida,{...incertaItem,...mudanca}]);
            }
            for (const invalida of [{...lidaItem,tentativa:1},{...lidaItem,id:incertaItem.id},{...lidaItem,recibo:prova},
              {...lidaItem,recibo:{...provaItem,duracaoMs:1}},{...naFila,iniciadoEm:new Date(inicio)},
              {...naFila,recibo:provaItem},{...emLeitura,iniciadoEm:null},{...emLeitura,recibo:provaItem},
              {...emLeitura,concluidoEm:new Date(inicio)},{...emLeitura,iniciadoEm:new Date(0)}]) {
              expect(vigentesItem(invalida)).toBeNull();
            }
          });

          it('requer o único PATCH do item seguido de GET e duas passagens completas sem envio', () => {
            const adulterar = (lista:typeof chamadas) => [lista.slice(0,-1),[...lista,get('conferir item')],lista.slice().reverse(),
              ...[{metodo:'PUT'},{http:202},{etapa:'outra'},{tentativa:2},{requestId:'erro'},{inicio:'2026-01-02T03:04:05.124Z'}]
                .flatMap(m=>lista.map((_,i)=>lista.map((c,j)=>i===j?{...c,...m}:c)))];
            for (const chamadas of [...adulterar(envioItem),envio,envioItem.map(c=>({...c,metodo:'GET'}))]) {
              bloquear([...base,lida,{...incertaItem,recibo:{...incertaItem.recibo,chamadas}}]);
            }
            for (const chamadas of [...adulterar(consultas),envioItem]) {
              expect(vigentesItem({...lidaItem,recibo:{...provaItem,chamadas}})).toBeNull();
            }
          });
        });

        it('conserva cada recibo e só habilita a etapa 7 após a conferência por GET', () => {
          const antes = structuredClone(base);
          expect(dadosParaConferenciaPausa(base,loja)).toEqual({});
          expect(agrupar()).toEqual([...confirmadas,pausa]);
          expect(agrupar(sete)).toBeNull();
          expect(agrupar({...pausa,tentativa:2})).toBeNull();
          for (const atual of [aguardando,executando,lida,...['FALHA','INCERTO'].map(estado=>({...lida,estado,
            recibo:{mensagem:'Não confirmado.',chamadas:[]}}))]) {
            expect(agrupar(atual)).toEqual([...confirmadas,atual]);
            expect(dadosParaConferenciaPausa([...base,atual],loja)).toBeUndefined();
            expect(agrupar(atual,{...lida,id:randomUUID(),tentativa:3})).toBeNull();
            if (atual.estado !== 'CONFIRMADO') expect(agrupar(atual,sete)).toBeNull();
          }
          expect(agrupar(lida,sete)).toEqual([...confirmadas,lida,sete]);
          expect(base).toEqual(antes);
        });

        it('exige as doze linhas de mesma origem, preços verificados e vínculo à loja', () => {
          expect(dadosParaConferenciaPausa(base,randomUUID())).toBeUndefined();
          expect(etapasVigentesCatalogTeste([...base,lida],randomUUID())).toBeNull();
          expect(etapasVigentesCatalogTeste([...base,lida])).toBeNull();
          for (const i of base.keys()) {
            negar(base.filter((_,j)=>i!==j));
            negar(base.map((r,j)=>i===j?{...r,usuarioId:randomUUID()}:r));
          }
          negar([...originais,leitura,precoOpcao,pausa]);
          negar(base.map(l=>l===criado?{...criado,dados:{...produto,centavos:2395}}:l));
          negar(base.map(l=>l.etapa===4?{...l,dados:{centavos:2590}}:l));
          const precos = [{dados:{centavos:401}},{dados:{centavos:400,opcaoId:randomUUID()}},
            {recibo:{...precoOpcao.recibo,duracaoMs:2001}},{recibo:{...precoOpcao.recibo,duracaoMs:-1}},
            {estado:'INCERTO'},{operacao:'PRECO_ITEM'},{tentativa:2}];
          for (const alteracao of precos) negar([...base.slice(0,10),{...precoOpcao,...alteracao},pausa]);
          for (const alteracao of [{dados:{opcaoId:randomUUID()}},{dados:null},{id:precoOpcao.id},
            {estado:'CONFIRMADO'},{estado:'FALHA'},{operacao:'PRECO_OPCAO'},{tentativa:2},
            {recibo:{...pausa.recibo,duracaoMs:1}},{recibo:{...pausa.recibo,mensagem:'Outra'}}]) {
            negar([...base.slice(0,11),{...pausa,...alteracao}]);
          }
        });

        it('recusa troca de origem, cronologia inválida e prova incompleta na conferência', () => {
          for (const alteracao of [{usuarioId:randomUUID()},{parceiroId:randomUUID()},{conexaoId:randomUUID()},
            {ofertaId:randomUUID()},{consultaSha256:'b'.repeat(64)},{iniciadoEm:null},{concluidoEm:null},
            {iniciadoEm:new Date(0)},{concluidoEm:new Date(0)},{solicitadoEm:new Date(Date.parse(inicio)+10)},
            {recibo:null}]) {
            for (const i of [10,11]) negar(base.map((r,j)=>i===j?{...r,...alteracao}:r));
            expect(agrupar({...lida,...alteracao})).toBeNull();
          }
          for (const alteracao of [{id:pausa.id},{tentativa:3},{etapa:7},{estado:'OUTRO'},{dados:{status:'UNAVAILABLE'}},
            {solicitadoEm:new Date(0)},{recibo:{...prova,mensagem:'Outra'}},{recibo:{...prova,duracaoMs:1}}]) {
            expect(agrupar({...lida,...alteracao})).toBeNull();
          }
          for (const incorreta of [{...aguardando,iniciadoEm:new Date(inicio)},{...executando,iniciadoEm:null},
            {...executando,concluidoEm:new Date(inicio)},{...executando,recibo:prova},{...aguardando,recibo:prova}]) {
            expect(agrupar(incorreta)).toBeNull();
          }
        });

        it('exige os dois PATCH seguidos de GET e exatamente quinze GETs na prova nova', () => {
          const adulterar = (lista:typeof chamadas) => [lista.slice(1),[...lista,get('conferir item')],lista.slice().reverse(),
            ...[{metodo:'PUT'},{http:201},{etapa:'outra'},{tentativa:2},{inicio:'2026-01-01T00:00:00.123Z'}]
              .flatMap(m=>lista.map((_,i)=>lista.map((c,j)=>i===j?{...c,...m}:c)))];
          for (const chamadas of adulterar(envio)) {
            for (const i of [10,11]) negar(base.map((r,j)=>i===j?{...r,recibo:{...(i===10?precoOpcao:pausa).recibo,chamadas}}:r));
          }
          for (const chamadas of adulterar(consultas)) {
            expect(agrupar({...lida,recibo:{...prova,chamadas}})).toBeNull();
          }
          expect(agrupar({...lida,recibo:{...prova,chamadas:envio}})).toBeNull();
        });
      });

      it('admite uma reconferência após a falha de contexto e mantém o envio e os recibos intactos', () => {
        const h = [...originais,divergencia];
        const antes = structuredClone(h);
        expect(dadosParaConferenciaPreco(h,loja)).toBeUndefined();
        expect(dadosParaReconferenciaPreco(h,loja)).toEqual({centavos:2490});
        expect(dadosParaReconferenciaPreco(h,randomUUID())).toBeUndefined();
        expect(dadosParaReconferenciaPreco(originais,loja)).toBeUndefined();
        for (const consulta of [fila,emExecucao,divergencia,leitura]) {
          const ultima = {...consulta,id:terceira.id,tentativa:3};
          expect(normalizar(divergencia,ultima)).toEqual([linha,nova,criado,ultima]);
          expect(dadosParaReconferenciaPreco([...h,ultima],loja)).toBeUndefined();
          expect(normalizar(divergencia,ultima,terceira)).toBeNull();
          if (ultima.estado !== 'CONFIRMADO') expect(normalizar(divergencia,ultima,proxima)).toBeNull();
        }
        expect(normalizar(divergencia,terceira,proxima)).toEqual([linha,nova,criado,terceira,proxima]);
        expect(h).toEqual(antes);
      });

      it('exige cadeia íntegra, operação, origem, seis leituras e falha específica antes da tentativa 3', () => {
        const r = divergencia.recibo;
        for (const variacao of [{estado:'INCERTO'},{tentativa:1},{tentativa:3},{operacao:'PRECO_ITEM'},{etapa:3},
          {usuarioId:randomUUID()},{conexaoId:randomUUID()},{parceiroId:randomUUID()},{ofertaId:randomUUID()},
          {consultaSha256:'f'.repeat(64)},{iniciadoEm:null},{concluidoEm:null},{concluidoEm:new Date(0)},
          {dados:{centavos:2491}},{dados:{centavos:2490,extra:true}},{recibo:null},{recibo:{...r,mensagem:'Outra'}},
          {recibo:{...r,duracaoMs:2}},{recibo:{...r,chamadas:r.chamadas.slice(1)}},
          ...[{metodo:'PATCH'},{http:202},{etapa:'alterar item'},{tentativa:2},{ms:-1},{requestId:'outro'}]
            .map(c=>({recibo:{...r,chamadas:[{...r.chamadas[0],...c},...r.chamadas.slice(1)]}}))]) {
          const previa = {...divergencia,...variacao} as GestaoCatalogTest;
          expect(dadosParaReconferenciaPreco([...originais,previa],loja)).toBeUndefined();
          expect(normalizar(previa,terceira)).toBeNull();
        }
        for (const v of [{tentativa:2},{operacao:'PRECO_ITEM'},{dados:{centavos:2500}},{usuarioId:randomUUID()},
          {recibo:r},{recibo:{...terceira.recibo,chamadas:terceira.recibo.chamadas.slice(1)}}]) {
          expect(normalizar(divergencia,{...terceira,...v})).toBeNull();
        }
      });

      it('bloqueia a etapa seguinte em espera, execução, falha genérica ou incerteza e não abre terceira tentativa', () => {
        for (const consulta of [fila,emExecucao,...['FALHA','INCERTO'].map(estado=>({...leitura,estado,
          recibo:{mensagem:'Não confirmado.',chamadas:[]}}))]) {
          expect(normalizar(consulta)).toEqual([linha,nova,criado,consulta]);
          expect(normalizar(consulta,proxima)).toBeNull();
          expect(normalizar(consulta,{...leitura,tentativa:3})).toBeNull();
          expect(dadosParaConferenciaPreco([...originais,consulta],loja)).toBeUndefined();
        }
        for (const invalida of [{...fila,iniciadoEm:new Date(inicio)},{...emExecucao,iniciadoEm:null},
          {...fila,recibo:leitura.recibo},{...emExecucao,concluidoEm:new Date(inicio)},
          {...leitura,estado:'OUTRO'},{...leitura,iniciadoEm:null},{...leitura,concluidoEm:null},
          {...leitura,recibo:null},{...leitura,etapa:5},{...leitura,tentativa:3},{...leitura,tentativa:1},
          {...leitura,dados:{centavos:2491}},{...leitura,dados:{...leitura.dados,extra:true}},
          {...leitura,recibo:{...leitura.recibo,duracaoMs:1}},{...leitura,recibo:{...leitura.recibo,mensagem:'Outra'}}]) {
          expect(normalizar(invalida)).toBeNull();
        }
      });

      it('exige a mesma origem e a sequência completa, incluindo as duas conferências do item simples', () => {
        expect(dadosParaConferenciaPreco(originais,randomUUID())).toBeUndefined();
        expect(etapasVigentesCatalogTeste([...originais,leitura])).toBeNull();
        expect(etapasVigentesCatalogTeste([...originais,leitura],randomUUID())).toBeNull();
        for (const i of originais.keys()) recusar(originais.filter((_,j)=>i!==j));
        for (const alterado of [{usuarioId:randomUUID()},{ofertaId:randomUUID()},{parceiroId:randomUUID()},
          {conexaoId:randomUUID()},{consultaSha256:'b'.repeat(64)}]) {
          for (const i of originais.keys()) recusar(originais.map((l,j)=>i===j?{...l,...alterado}:l));
          expect(normalizar({...leitura,...alterado})).toBeNull();
          expect(normalizar(leitura,{...proxima,...alterado})).toBeNull();
        }
        recusar([...historico,parada,{...nova,recibo:null},criado,alteracao]);
        recusar([...historico,parada,{...nova,estado:'INCERTO'},criado,alteracao]);
        recusar([...historico,parada,{...nova,dados:{...dados,nome:'Outro'}},criado,alteracao]);
      });

      it('recusa cadastro, imagem, identidades e preço divergentes ou sem prova de escrita', () => {
        for (const modificado of [{estado:'FALHA'},{etapa:2},{operacao:'CRIAR_SIMPLES'},{tentativa:2},
          {iniciadoEm:null},{concluidoEm:null},{recibo:null},
          ...[{duracaoMs:-1},{duracaoMs:1.5},{mensagem:'Outra'},{imagem:randomUUID()+'/lanche.png'},{imagem:''},
            {extra:true}].map(r=>({recibo:{...criado.recibo,...r}})),
          ...[{ids:produto.ids.slice(1)},{nome:' Lanche'},{foto:''},{foto:'data:image/png;base64,AAAA'},{extra:true},
            ...[produto.ids[1],dados.ids[0],loja,prova.categoriaId].map(id=>({ids:[id,...produto.ids.slice(1)]}))]
            .map(d=>({dados:{...produto,...d}}))]) {
          recusar([...originais.slice(0,6),{...criado,...modificado},alteracao]);
        }
        for (const modificado of [{estado:'CONFIRMADO'},{estado:'FALHA'},{tentativa:2},{operacao:'PRECO_OPCAO'},
          {iniciadoEm:null},{concluidoEm:null},{recibo:null},{recibo:{...alteracao.recibo,duracaoMs:1}},
          {recibo:{...alteracao.recibo,mensagem:'Outra'}},{dados:{...alteracao.dados,id:randomUUID()}},
          ...[0,2390,100000,2490.1,'2490'].map(centavos=>({dados:{centavos}}))]) {
          recusar([...originais.slice(0,7),{...alteracao,...modificado}]);
        }
      });

      it('confere cada chamada da criação, do único PATCH e dos dez GETs, sem aceitar outra escrita', () => {
        const adulterar = (chamadas:typeof leituras) => [chamadas.slice(1),[...chamadas,get('outra')],
          ...[{etapa:'outra'},{metodo:'DELETE'},{http:202},{tentativa:2},{requestId:'inválido'},{ms:-1},{extra:true}]
            .flatMap(m=>chamadas.map((_,i)=>chamadas.map((c,j)=>i===j?{...c,...m}:c)))];
        for (const chamadas of adulterar(criado.recibo.chamadas)) {
          recusar([...originais.slice(0,6),{...criado,recibo:{...criado.recibo,chamadas}},alteracao]);
        }
        for (const chamadas of adulterar(alteracao.recibo.chamadas)) {
          recusar([...originais.slice(0,7),{...alteracao,recibo:{...alteracao.recibo,chamadas}}]);
        }
        for (const chamadas of adulterar(leitura.recibo.chamadas)) {
          expect(normalizar({...leitura,recibo:{...leitura.recibo,chamadas}})).toBeNull();
        }
      });
    });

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
