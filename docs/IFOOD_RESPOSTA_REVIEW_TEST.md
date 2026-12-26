# Resposta oficial de Avaliações na loja TEST

A Voz do Cliente já consulta as avaliações, abre o caso e aprova a resposta. Este recorte acrescenta o envio da resposta aprovada e as leituras de erro pedidas na homologação do Review v2. Vale para uma única loja TEST e nasce desligado. Não há envio automático, em lote ou por outra loja.

## Ativação restrita

Sem a variável `IFOOD_REVIEW_TEST_ALVO`, a tela, o pedido e o worker se comportam como antes: nenhum caminho de envio aparece e a fila nem é consultada.

O valor é o resumo de uma única combinação autorizada: `sha256:` seguido do SHA-256, em hexadecimal, de `JSON.stringify([parceiroId, lojaId, appId, merchantId, usuarioId])`. Use o mesmo valor no serviço web e no worker. Ele não contém credencial. Não reutilize em outro aplicativo, loja ou pessoa. Para desligar, retire o valor dos dois serviços depois de conferir se há operação em andamento. Desligar não apaga uma resposta já publicada.

Além da variável, cada pedido exige nível FlowFoods, administrador ativo, parceiro ativo de homologação, loja ativa e origem Review TEST autorizada. O worker confere tudo de novo antes de cada chamada e, uma última vez, na transação que antecede o POST.

## Operações

Todas começam em uma avaliação oficial com caso aberto, exigem a caixa de confirmação e rodam uma por vez na loja.

| Operação | Chamadas ao iFood | Quando aparece |
| --- | --- | --- |
| Enviar resposta | Detalhe, um POST e até três leituras | `NOT_REPLIED`, de uma a quatro estrelas, sem resposta da loja e com a versão aprovada |
| Testar resposta em avaliação publicada | Detalhe, um POST e uma leitura | `PUBLISHED` sem resposta da loja. Serve para provar a recusa por estado |
| Conferir resposta por leitura | Detalhe | Depois de um envio sem confirmação |
| Consultar avaliação inexistente | Detalhe, identificador de zeros e detalhe | Sempre que o caso está aberto |
| Pedir 100 avaliações por página | Lista com 100 e lista com 50 | Sempre que o caso está aberto |

O texto precisa ter de 10 a 300 caracteres e sai como foi aprovado, sem ajuste. Fora do tamanho, o bloqueio é local e nenhuma chamada é feita. Esse bloqueio complementa a prova oficial do 422, mas não a substitui.

## Regras de envio

1. A leitura do detalhe vem logo antes do POST. Data, nota, situação, visibilidade, versão e presença de resposta precisam ser iguais às da aprovação. Qualquer diferença cancela o envio.
2. A reserva do envio é gravada antes do POST. Depois dela, uma queda do serviço não autoriza repetir.
3. Um envio aceito ou sem confirmação bloqueia novos envios para a mesma avaliação, também no banco. O iFood trata um segundo POST em até dez minutos como edição da resposta.
4. HTTP 400 e 422 exigem outro texto e nova aprovação. Mudar apenas os espaços das pontas não libera. O 422 também pode indicar uma moderação em andamento. A mensagem literal fica no registro do iFood Developer.
5. HTTP 409 em uma resposta comum fica sem confirmação, porque outra resposta pode ter entrado. No teste em avaliação publicada, a leitura seguinte precisa mostrar que nada mudou.
6. HTTP 401 e 403 encerram a operação sem nova credencial. HTTP 429 também encerra e o prazo informado vale para as próximas operações e consultas da loja.
7. A confirmação vem da leitura do detalhe com a resposta da loja e o texto enviado. Texto igual depois de uma queda mostra que a resposta existe, sem atribuir o envio.

## Recibo

Cada operação guarda responsável, versão do texto, horários, resultado e uma linha por chamada: etapa, método, HTTP, início, duração e identificador da requisição. Não guarda corpo, comentário, nome de cliente, texto da resposta nem credencial. As linhas não podem ser apagadas ou reabertas.

O pedido vale 90 segundos. Depois desse prazo, o que não saiu fica como não executado e o que já tinha a reserva fica sem confirmação.

## Limites desta entrega

- Não comprova a homologação. Os [critérios oficiais](https://developer.ifood.com.br/pt-BR/docs/food/guides/modules/review/homologation) ainda pedem avaliações reais na loja TEST, gravações e análise do iFood.
- Só há resposta para avaliação com menos de cinco estrelas e comentário. As demais já chegam publicadas. O [fluxo oficial](https://developer.ifood.com.br/pt-BR/docs/food/guides/modules/review/flow) informa seis dias para responder. O ERP não bloqueia por esse prazo, porque o iFood pode mudá-lo por configuração.
- O 403 de avaliação de outra loja e o 422 por conteúdo impróprio não têm botão. Dependem de orientação do analista e de decisão própria.
- O teste em avaliação publicada pode publicar o texto se o iFood aceitar o POST. Escolha a avaliação antes de autorizar.
- Resposta em produção, notificação, IA e resposta automática ficam fora.

## Verificação

Aplique a migração antes de atualizar o web e o worker. Os testes usam PostgreSQL descartável e iFood simulado:

```sh
npx --no-install vitest run tests/ifood-review-operacao.test.ts tests/voz-do-cliente-operacoes-ui.test.ts
npx --no-install vitest run tests/ifood-consulta-periodo-review.db.test.ts --no-file-parallelism
```
