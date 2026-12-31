# Resposta oficial de Avaliações na loja TEST

A Voz do Cliente já consulta as avaliações, abre o caso e aprova a resposta. Este recorte acrescenta o envio da resposta aprovada e as leituras de erro pedidas na homologação do Review v2. Vale para uma única loja TEST e nasce desligado. Não há envio automático, em lote ou por outra loja.

## Ativação restrita

Sem a variável `IFOOD_REVIEW_TEST_ALVO`, o envio permanece desligado. O worker só pode assumir leituras avulsas confirmadas individualmente. Aplique a migração antes de atualizar o web e o worker. Os registros anteriores continuam no modo original.

O valor é o resumo de uma única combinação autorizada: `sha256:` seguido do SHA-256, em hexadecimal, de `JSON.stringify([parceiroId, lojaId, appId, merchantId, usuarioId])`. Use o mesmo valor no serviço web e no worker. Ele não contém credencial. Não reutilize em outro aplicativo, loja ou pessoa. Para desligar, retire o valor dos dois serviços depois de conferir se há operação em andamento. Desligar não apaga uma resposta já publicada.

Além da variável, cada pedido exige nível FlowFoods, administrador ativo, parceiro ativo de homologação, loja ativa e origem Review TEST autorizada. O worker confere esses requisitos e a posse da operação antes de cada chamada, inclusive nas releituras após o POST. A confirmação de envio mostra o texto integral da versão aprovada, separado do editor.

## Leituras avulsas com envio desligado

Na Voz do Cliente, use a última consulta completa de uma única origem de Avaliações TEST. O administrador que solicitou essa consulta precisa ser o responsável pela abertura do caso oficial e ter permissão de escrita no ERP. A origem da consulta e a do caso precisam coincidir, inclusive a conexão, o aplicativo e a marca. A demonstração e uma configuração de envio apontando para outro destino não habilitam o painel.

Em **Leituras avulsas no iFood TEST**, confirme apenas o cenário escolhido. **Consultar avaliação inexistente** verifica o detalhe válido, o identificador de zeros e o detalhe válido novamente. **Pedir 100 avaliações por página** testa primeiro o tamanho 100 e depois o tamanho 50, no período do recibo. O ERP mostra no recibo o resultado real de cada chamada. Uma falha de autorização ou limite interrompe o teste.

Cada confirmação cria uma operação por até 90 segundos, vinculada ao operador, à avaliação e ao recibo. O servidor recusa o reenvio de uma tela desatualizada. O worker revalida a autorização antes de cada chamada e usa apenas GET no módulo Review. A autenticação do aplicativo pode exigir renovação de token. A leitura avulsa dispensa aprovação de texto e mantém bloqueados o envio, a tentativa de conflito e a conferência de uma resposta. Nenhum vínculo permanente é criado.

## Operações

Todas começam em uma avaliação oficial com caso aberto, exigem a caixa de confirmação e rodam uma por vez na loja. Antes das chamadas da tabela, cada uma confirma a loja na lista do aplicativo e pede novo acesso quando o guardado venceu.

| Operação | Chamadas ao iFood | Quando aparece |
| --- | --- | --- |
| Enviar resposta | Detalhe, um POST e até três leituras | `NOT_REPLIED`, de uma a quatro estrelas, sem resposta da loja e com a versão aprovada |
| Testar resposta em avaliação publicada | Detalhe, um POST e uma leitura, ou até três se o iFood aceitar | `PUBLISHED` sem resposta da loja, com versão aprovada e sem conflito já comprovado nessa avaliação |
| Conferir resposta por leitura | Detalhe | Depois de um envio sem confirmação |
| Consultar avaliação inexistente | Detalhe, identificador de zeros e detalhe | Sempre que o caso está aberto |
| Pedir 100 avaliações por página | Lista com 100 e lista com 50 | Sempre que o caso está aberto |

O texto precisa ter de 10 a 300 caracteres e sai como foi aprovado, sem ajuste. Fora do tamanho, o bloqueio é local e nenhuma chamada é feita. Essa validação não comprova uma recusa da API por tamanho ou conteúdo.

## Regras de envio

1. A leitura do detalhe vem logo antes do POST. Data, nota, situação, visibilidade, versão e presença de resposta precisam ser iguais às da aprovação. Qualquer diferença cancela o envio.
2. A reserva do envio é gravada antes do POST. Depois dela, uma queda do serviço não autoriza repetir.
3. Um envio aceito ou sem confirmação bloqueia novos envios para a mesma avaliação, também no banco. O iFood trata um segundo POST em até dez minutos como edição da resposta.
4. Após HTTP 400 ou 422, a releitura precisa confirmar os mesmos fatos sem resposta da loja. Uma falha ou divergência mantém o envio bloqueado. O código sozinho não comprova a causa. Verifique a orientação do iFood antes de revisar o texto. Uma recusa conferida exige outra redação e nova aprovação, inclusive no teste de conflito. Mudar apenas os espaços das pontas não libera. A tela e o serviço também bloqueiam outra redação se um recibo antigo de envio normal não comprovar a releitura. O histórico fica intacto.
5. HTTP 409 em uma resposta comum fica sem confirmação, porque outra resposta pode ter entrado. No teste em avaliação publicada, o 409 com os mesmos fatos e sem resposta na releitura comprova o conflito. A tela e o serviço impedem repetir esse teste para a mesma avaliação, mesmo após uma nova listagem ou aprovação. Se uma recusa vier com resposta da loja visível, o envio continua bloqueado e a conferência é no Portal do Parceiro.
6. HTTP 401 e 403 encerram a operação sem nova credencial. HTTP 429 também encerra e o prazo informado vale para as próximas operações e consultas da loja, inclusive as que já estavam na fila. Durante a reserva do envio, a loja aguarda o fim da conferência antes de pedir nova consulta.
7. A confirmação vem da leitura do detalhe com a resposta da loja e o texto enviado. Texto igual depois de uma queda mostra que a resposta existe, sem atribuir o envio.

## Recibo

Cada operação guarda responsável, versão do texto, horários, resultado e uma linha por chamada: etapa, método, HTTP, início, duração e identificador da requisição. A renovação do acesso só aparece quando falha. Não guarda corpo, comentário, nome de cliente, texto da resposta nem credencial. As linhas não podem ser apagadas ou reabertas.

O pedido vale 90 segundos, e a reserva do envio, outros 90. Depois desse prazo, nenhuma nova chamada pode começar. Antes de fechar um recibo abandonado, a tela e o worker aguardam cinco segundos para a última reserva e, se o worker assumiu a operação, mais 20 segundos para registrar o retorno de uma chamada em curso, inclusive um HTTP 429. Sem esse retorno, o que não saiu fica como não executado e o que já tinha a reserva do envio fica sem confirmação.

Quando o serviço é encerrado durante uma operação, só ainda começa a chamada que já estava sendo conferida ou reservada, e o recibo fecha com o que se sabe. Uma chamada pode levar até 20 segundos. Se o serviço for interrompido antes, o recibo fica sem essas linhas e o envio reservado fica sem confirmação. Nesse caso, confira o registro do iFood Developer.

## Limites desta entrega

- Não comprova a homologação. Os [critérios oficiais](https://developer.ifood.com.br/pt-BR/docs/food/guides/modules/review/homologation) ainda pedem avaliações reais na loja TEST, gravações e análise do iFood.
- Só há resposta para avaliação com menos de cinco estrelas e comentário. As demais já chegam publicadas. O [fluxo oficial](https://developer.ifood.com.br/pt-BR/docs/food/guides/modules/review/flow) informa seis dias para responder. O ERP não bloqueia por esse prazo, porque o iFood pode mudá-lo por configuração.
- O 403 de avaliação de outra loja e o 422 por conteúdo impróprio não têm botão. Dependem de orientação do analista e de decisão própria.
- O comentário do cliente não é guardado. Se só ele mudar depois da aprovação, o ERP não percebe.
- O teste em avaliação publicada pode publicar o texto se o iFood aceitar o POST. Escolha a avaliação antes de autorizar.
- Resposta em produção, notificação, IA e resposta automática ficam fora.

## Verificação

Aplique a migração antes de atualizar o web e o worker. Os testes usam PostgreSQL descartável e iFood simulado:

```sh
npx --no-install vitest run tests/ifood-review-operacao.test.ts tests/voz-do-cliente-operacoes-ui.test.ts
npx --no-install vitest run tests/ifood-consulta-periodo-review.db.test.ts --no-file-parallelism
```
