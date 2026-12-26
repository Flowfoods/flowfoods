# Review — preparação local da aprovação (INT-3.3)

Este recorte prepara contrato, modelo puro e simulador com dados inventados. Não conclui a INT-3.3, não abre a operação da Onda 3 e não implementa coletor, fila persistente ou envio. Todo estado pertence à origem `LOCAL_SIMULATION`, inclusive `CONFIRMADA` e o papel `HUMANO_SIMULADO`.

## Contrato do ensaio

- Identidade: parceiro, loja e avaliação, conferidos em cada transição e no preflight. Fatos da fonte, rascunho, política versionada, editor e responsável pela aprovação são campos separados. Comentários são texto não confiável, sem execução ou geração por IA.
- Aprovação: snapshot imutável de identidade, fatos/versão, texto, visibilidade, política/versão, revisão, responsável e instante. Texto só em branco é recusado; espaços e quebras de um texto válido são preservados, sem normalização silenciosa. Edição material volta a rascunho; o histórico aprovado permanece intacto. Conteúdo diferente não pode reutilizar uma versão de política/fonte já aprovada. Alterar política nunca reescreve uma resposta aprovada silenciosamente.
- Antes da intenção: exige observação completa e posterior à aprovação, identidade correta, frescor/prazo explícitos e ainda vigentes, elegibilidade confirmada, `NOT_REPLIED` e nenhuma resposta `from=MERCHANT`. Respostas ausentes, autoria desconhecida, cobertura parcial, visibilidade desconhecida, versão divergente ou limite não confirmado bloqueiam a tentativa.
- Parâmetros: não há prazo, frequência, retenção ou limite operacional padrão. O cenário fornece instantes, validade da observação, prazo de resposta e limites textuais. Valores 10–300 são fixtures; a contagem deste modelo usa pontos de código Unicode e precisa ser confrontada com o contrato do canal antes de qualquer adaptador real.
- Intenção: identificador e correlação únicos no histórico local, snapshot aprovado e preflight são registrados antes do resultado. `APROVADA`, `EM_ENVIO`, `CONFIRMADA`, `FALHOU` e `INCERTA` são estados distintos. A intenção e o histórico de resultados sobrevivem ao timeout.
- Reconciliação: uma leitura `NOT_REPLIED` sem respostas, mesmo completa e fresca, não comprova ausência de uma escrita que ainda pode aparecer. Resultado incerto continua bloqueado. Confirmação exige recibo sintético com a mesma correlação e ID de resposta observado. Texto igual não prova autoria.
- Resposta existente: sem recibo correlacionado, encerra a pendência como `ENCERRADA_EXTERNAMENTE`, com motivo `RESPOSTA_EXISTENTE_SEM_ATRIBUICAO`, ID da resposta, instante e observação imutável. O preflight que encontra resposta MERCHANT encerra antes de criar intenção. A transição explícita de encerramento também atende rascunho/aprovação/falha conclusiva, preservando histórico e validando identidade, cobertura e frescor; não contorna envio ou resultado incerto, que exigem reconciliação. Esse estado não afirma quem publicou; impede sobrescrita, reaprovação ou repetição. Uma prova negativa conclusiva, consistente com a observação, permite nova aprovação e nova intenção, preservando a anterior.

## Recusas simuladas

O cenário `RECUSA_HTTP_SIMULADA` exige a identidade da avaliação e a correlação da intenção em envio. O ensaio aceita somente três códigos numéricos e recusa campos adicionais, inclusive o corpo de uma resposta.

| Código simulado | Caso do ensaio | Resultado e próxima ação |
| --- | --- | --- |
| 400 | Validação do texto | `FALHOU`. Corrigir o texto e obter uma nova aprovação. |
| 422 | Moderação do texto | `FALHOU`. Rever o conteúdo e submeter uma nova redação à aprovação. |
| 409 | Conflito de estado | `INCERTA`. Bloquear nova tentativa e conferir se a loja já respondeu. |

Nos casos 400 e 422, trocar o editor ou alterar apenas espaços nas extremidades mantém o bloqueio da redação recusada. A comparação usa o histórico da própria avaliação. O modelo preserva o texto original.

No conflito, uma resposta da loja encerra a pendência sem atribuir autoria à tentativa recusada. Uma leitura vazia isolada mantém a incerteza. O modelo rejeita um recibo positivo contraditório. Uma nova aprovação só é possível com prova conclusiva de que a tentativa não foi aplicada e uma leitura compatível.

Se uma reconciliação comprovar que a tentativa falhou, o instante da prova fica no histórico. Nova aprovação, leitura para outra intenção e encerramento por resposta externa exigem dados a partir desse instante. Uma edição não reinicia esse prazo.

## Limites da evidência

As entradas e os resultados são fictícios. Não há transporte HTTP. Os códigos representam somente os casos definidos acima. Qualquer integração futura precisa conferir o motivo real da resposta, a identidade, a autorização e o resultado observado no provedor.

As funções retornam cópias congeladas, sem rede, relógio global, leitura de variáveis, banco ou escrita em disco. Duas chamadas sobre a mesma cópia antiga ainda podem produzir duas intenções independentes: este ensaio **não prova concorrência, persistência, idempotência distribuída ou integração real**. Antes de operação, são necessários armazenamento atômico, controle de versão, exclusão mútua, permissões reais, quota, reconciliação com o provedor e seus testes próprios.

Não há cadastro, segredo, grant, pedido TEST, resposta real, IA externa, notificação, worker ou alteração de interface neste recorte. Não utilizar fixtures como dados de uma loja nem interpretar saída do simulador como TEST oficial, homologação ou produção.

## Executar e conferir

```sh
npx --no-install tsx scripts/integracao-review-simular.ts
npx --no-install vitest run tests/ifood-review-aprovacao-simulada.test.ts --no-file-parallelism
```

O cenário principal passa por rascunho, aprovação e intenção. Após o timeout, uma leitura vazia mantém a incerteza. A resposta encontrada depois encerra a pendência sem atribuir autoria. O campo `recusas` mostra três finais alternativos para a mesma intenção inicial, cada um com código, estado e motivo. Não há reenvios. Os testes exercitam também correlação, versões, identidade, prazo, visibilidade e entradas inválidas.

## Referência e continuação

Os [critérios oficiais de homologação](https://developer.ifood.com.br/pt-BR/docs/food/guides/modules/review/homologation), o [fluxo das avaliações](https://developer.ifood.com.br/pt-BR/docs/food/guides/modules/review/flow) e o [guia de erros](https://developer.ifood.com.br/pt-BR/docs/food/guides/modules/review/errors) orientam os cenários. Antes de qualquer integração, reconferir o contrato vigente do aplicativo e da loja, a elegibilidade, o tamanho do texto, os prazos, a visibilidade e as respostas existentes.

A primeira adaptação com transporte real segue este contrato somente na loja TEST e fica desligada por padrão. Consulte [Resposta oficial de Avaliações na loja TEST](IFOOD_RESPOSTA_REVIEW_TEST.md).

Próxima etapa desta preparação: revisão independente e portão completo do repositório. Operação, massa TEST, homologação e autorização por loja continuam dependentes de suas liberações próprias.
