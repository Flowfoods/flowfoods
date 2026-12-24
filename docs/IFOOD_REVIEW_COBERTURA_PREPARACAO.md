# Review — preparação de cobertura (INT-3.2)

Modelo puro para conferir um conjunto de páginas **abstratas e sintéticas**, com origem obrigatória `LOCAL_SIMULATION`. Não recebe payloads iFood, não representa seus cursores e não implementa coletor, caixa de avaliações, resumo de notas ou operação. A preparação da INT-3.3 é independente: este recorte não a importa nem lhe fornece autorização de envio.

## Contrato do cenário

- Cada consulta possui parceiro, loja, consulta, execução, snapshot esperado e intervalo `[início, fim)` em instantes inteiros. Inclui o início e exclui o fim; não interpreta datas locais ou fuso. O intervalo deve ter terminado antes do início da coleta para ser declarado coberto.
- Páginas identificadas apontam explicitamente para outra página, para `FIM` ou para continuação `DESCONHECIDA`. Só uma cadeia desde a primeira página, sem lacuna, ciclo ou página órfã, com término confirmado, pode produzir cobertura completa.
- Contexto, intervalo e execução precisam coincidir em todas as páginas. Snapshot desconhecido impede completude; snapshots divergentes invalidam o conjunto. O identificador é uma declaração da fixture, não prova de que a API oferece isolamento de snapshot.
- `OK`, `ERRO` e `SEM_ACESSO` são resultados do cenário, sem mapeamento HTTP. Observação anterior à coleta, futura ou com validade incoerente invalida o conjunto. Validade ausente ou vencida impede cobertura completa. Não há TTL, frequência, retenção ou janela operacional padrão.
- Registros têm ID estável, versão, instante, conteúdo inventado e elegibilidade explicitamente declarada. Nenhuma elegibilidade é inferida de nota, comentário ou status. Registros fora do intervalo e duplicatas conflitantes invalidam o conjunto; não existe escolha silenciosa da primeira ou última versão.

## Contagens e ausência de evidência

`paginasRecebidas` conta todas as entregas. Reentrega integralmente idêntica do mesmo ID incrementa `paginasRepetidas`, mas não as contagens de registros. O mesmo ID de página com qualquer diferença é um conflito; não se presume que uma nova observação corresponda ao mesmo conteúdo.

Nas páginas distintas, `observado.recebidos` conta as ocorrências de registros. Repetições idênticas de registros, dentro da página ou entre páginas, incrementam `repetidos` sem inflar `unicos`. Assim, `recebidos = repetidos + unicos` nos conjuntos coerentes. As categorias confirmadas mais `pendentesDeClassificacao` somam os únicos. Pendência significa classificação desconhecida, não resposta aprovada ou aptidão a enviar.

Contagens observadas podem existir em consulta parcial, inclusive zero registros recebidos numa página vazia. Elas **não são os totais do intervalo**. `totais`, `intervaloCoberto` e `vaziaConfirmada` ficam nulos quando falta cobertura completa e atual. Sem nenhuma página OK, ou diante de inconsistência, as contagens observadas e os registros também ficam nulos; a ausência de dado não vira zero. Erro, falta de acesso, atraso e os demais problemas são preservados separadamente na lista `problemas`.

Com cobertura completa, `totais.avaliacoes` pode ser zero. Mesmo nesse estado, `totais.elegiveis` e `inelegiveis` ficam nulos se algum registro não foi classificado; os confirmados continuam separados dos pendentes. Não são calculadas média de notas, contagem de respostas pendentes, cumprimento de SLA ou outras métricas sem contrato e dados suficientes.

## Limites e verificação

O resultado é uma nova estrutura congelada, sem reutilizar estado `COMPLETA` de consulta anterior. Não há relógio global, rede, banco, leitura de ambiente, IA ou escrita em arquivo. Há limites técnicos de entrada de 1.000 páginas e 1.000 registros por página para este ensaio; não são limites oficiais da API nem autorização para usá-los numa coleta.

```sh
npx --no-install tsx scripts/integracao-review-cobertura-simular.ts
npx --no-install vitest run tests/ifood-review-cobertura-simulada.test.ts --no-file-parallelism
```

As fixtures demonstram consulta completa com duplicatas, falta de página e atraso. Os testes incluem consulta completa vazia, repetição/conflito de páginas e registros, encadeamento, escopo, intervalo, snapshots, relógios e preservação de desconhecidos.

Esta preparação **não conclui a INT-3.2**, não prova acesso, cobertura oficial, consistência real entre páginas, persistência ou concorrência. Um adaptador futuro depende do contrato vigente e de evidência suficiente de completude/frescor; não deve inventar snapshot, traduzir um booleano em prova ou promover automaticamente o resultado para o preflight de envio. Antes disso permanecem revisão independente, portão do repositório e as liberações próprias de TEST/operação. A [documentação oficial Review](https://developer.ifood.com.br/en-US/docs/food/guides/modules/review/homologation) é referência para futura reconferência, não um payload reproduzido aqui.

## Preparo da leitura Review v2

`src/lib/integracoes/ifood/review-leitura.ts` define os pedidos GET de listagem, detalhe e resumo para o cliente iFood existente e confere a parte da resposta usada na preparação. Na listagem, solicita uma página por vez com `pageSize` de 1 a 50, contagem e ordenação por criação. A conversão dos limites para UTC e a conferência do período preservam a fração de segundo recebida.

A validação mantém o offset retornado separado da página pedida, conforme a [referência de listagem](https://developer.ifood.com.br/pt-BR/docs/references#operations-Review-getReviews). Quando total ou contagem de páginas está ausente, a contagem fica incompleta. Uma página vazia além do total continua identificada como fora da contagem. Itens fora do intervalo consultado, IDs repetidos na mesma página e quantidades incompatíveis sinalizam divergência. Observar uma página ainda exige conciliar as demais para confirmar cobertura.

O [detalhe](https://developer.ifood.com.br/pt-BR/docs/references#operations-Review-getReview) confere a identidade da avaliação e da loja. A projeção conserva status, versão, visibilidade, nota, data e presença de resposta da loja. Autor desconhecido deixa a presença indeterminada quando nenhuma resposta da loja está confirmada. A projeção exclui comentários, nomes e texto das respostas. Falhas HTTP, inclusive 404, continuam no resultado do cliente iFood.

No worker TEST, `npm run integracao:conferir-review-test -- --app-id <id> --loja <UUID> --de <início ISO> --ate <fim ISO>` confere uma amostra da primeira página. Acrescente `--pedido <UUID>` para procurar a avaliação de um pedido manual. Após confirmar a loja em `/merchants`, o comando lê o resumo da loja e percorre até 20 páginas de 50 avaliações, em ordem crescente de criação. Confere o período, os offsets, as contagens e as repetições. A busca exige um único vínculo identificável com o pedido e confere a loja, a avaliação, o pedido e o período no detalhe.

Sem `--pedido`, a amostra solicita a primeira página com até dez avaliações. Aceita o deslocamento inicial 0 ou a página 1. Uma página diferente, mesmo vazia, ou uma nota fora da escala inteira de uma a cinco estrelas interrompe a conferência. Havendo avaliações, o comando compara o primeiro item com o detalhe da mesma loja e avaliação. O instante de criação deve estar no período e coincidir nas duas leituras. Nota, estado, visibilidade, versão e presença de resposta da loja também devem coincidir. Campos opcionais ausentes nas duas leituras continuam ausentes.

Um resumo HTTP 200 com todos os agregados nulos ou apenas nota zero deixa a amostra inconclusiva (`sem-metricas`, saída 1), mesmo se a listagem veio vazia. Contagem explícita igual a zero é uma métrica. Uma amostra aprovada comprova apenas a página e o detalhe conferidos.

Quando a busca começa e a localização fica indeterminada, o recibo traz `pedido.motivoIndeterminacao`. Se atingir `limite-de-paginas`, restrinja a janela ao horário em que o consumidor enviou a avaliação. Se a contagem estiver ausente ou a paginação divergir, confira a resposta da listagem. Se todas as páginas foram lidas e o provedor omitiu o vínculo com um pedido, o recibo registra essa omissão. Em `listagem-interrompida`, o passo `listagem` conserva o estado, o HTTP e o código de contrato disponíveis.

A evidência registra a quantidade de páginas conferidas, a cobertura observada e hashes SHA-256 dos identificadores do pedido, da avaliação localizada e das requisições. Se a paginação atingir o limite com páginas por conferir, a cobertura fica parcial. Uma avaliação sem vínculo de pedido deixa a localização indeterminada. O detalhe confirmado registra a data e a nota disponível do alvo.

O resumo registra as contagens e a nota disponíveis para a loja. Se todos os campos vierem sem métricas, a conferência fica inconclusiva. Um HTTP 404 do resumo fica registrado como indisponível e a busca pelo detalhe prossegue. A recusa de acesso ou a troca de credencial interrompe as consultas. No modo por pedido, o comando retorna 0 quando valida detalhe e resumo, 1 quando a execução é inconclusiva ou a gravação da auditoria falha e 2 quando recusa os argumentos ou o ambiente antes da consulta.

O [resumo adicional](https://developer.ifood.com.br/en-US/docs/food/guides/modules/review/homologation) usa `GET /review/v2.0/merchants/{merchantId}/summary` sem filtros de listagem. Projeta `totalReviewsCount`, `validReviewsCount` e `score` para a loja solicitada. Contagens explícitas iguais a zero são preservadas e ausência fica nula. A projeção considera disponível a nota de 1 a 5 e conserva suas casas decimais. Se o campo vier ausente, nulo ou zerado, a nota fica indisponível. HTTP 403 e 404 ficam como falhas do cliente. O guia define a nota como média das avaliações válidas dos últimos três meses. A projeção usa a nota recebida sem aplicar esse intervalo às contagens nem recalcular com a listagem. [Escala publicada pelo iFood](https://blog-parceiros.ifood.com.br/avaliacao-ifood/).

Os testes em `tests/ifood-review-leitura.test.ts` usam respostas sintéticas e transporte em memória. O contrato aguarda a primeira comparação de listagem, detalhe e resumo com o TEST oficial da loja autorizada, incluindo offset, identidade da avaliação, interpretação das contagens e disponibilidade da nota. A fila editorial simulada e esse ensaio permanecem independentes da operação de Review.
