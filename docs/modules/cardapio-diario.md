# Resumo diário de disponibilidade

Em Disponibilidade, a pessoa autenticada pode consultar a prévia da vitrine selecionada. O horário e os instantes das últimas 20 aberturas ficam no navegador, separados por pessoa e vitrine. O histórico local não armazena o conteúdo, nomes nem endereços. A prévia representa a captura existente e mantém a cobertura parcial. Não há envio, agendamento operacional ou consulta ao iFood.

O contrato em `src/lib/erp/cardapio-diario.ts` alimenta o ensaio em `src/lib/erp/agenda-diaria-local.ts`. Rode `npm test -- tests/erp-cardapio-diario.test.ts tests/erp-agenda-diaria-local.test.ts tests/erp-cardapio-previa.test.ts` para verificar o contrato, a fila de teste e o histórico local.

## Origem e destinatário

O ERP resolve o vínculo vigente e confere o parceiro, o módulo, a pessoa, a permissão e as lojas antes de enfileirar ou registrar resultados. O dono ou gestor recebe uma loja por resumo. O nível administrativo recebe o consolidado das lojas autorizadas de um parceiro. O dia é o dia civil de referência da loja. O relatório distingue a contagem de ocorrências pausadas da frequência de transições por ocorrência. Uma fonte ausente, parcial ou com erro deixa a cobertura pendente. Só há parabéns quando todas as lojas têm cobertura completa e a lista de pausas está vazia.

## Leitura do e-mail simulado

O resumo usa a data civil de Brasília. A lista atual conta ocorrências da loja autorizada. Com a leitura incompleta, o número mostrado é o observado e o traço indica falta de confirmação. Só existe duração quando o início da pausa e o instante da leitura estão disponíveis. O retorno é uma previsão e inclui data, ano, hora e fuso.

O histórico é opcional e separado da lista atual. Cada loja informa a cobertura e as entradas em pausa dos sete dias civis até o dia do resumo, inclusive. Uma reentrega idêntica conta uma vez. Eventos contraditórios, de outra loja ou fora da janela invalidam a prévia. A frequência agrupa pelo identificador da ocorrência dentro da loja e usa o nome mais recente. Sem histórico completo, a lista de frequência fica pendente. O campo legado de transições continua na conferência da origem e na ordenação da lista atual.

O botão da prévia no ERP abre Disponibilidade na vitrine selecionada com o filtro de pausados. O servidor valida as permissões novamente. No ensaio, as URLs usam o domínio reservado `erp.invalid`. Com as chaves por loja resolvidas no destino autorizado, há um botão por loja com leitura. Sem essas chaves, a simulação mantém os links de consulta de itens pausados para a loja e de entrada do Barney para o perfil administrativo. Nenhum botão envia comandos ao iFood.

O instante da primeira preparação fixa a referência para a prévia. O início e as entradas em pausa não podem ultrapassar a leitura ou, na falta dela, a referência. A previsão vencida aparece em laranja e fica fora dos retornos futuros. Repetir uma preparação idêntica devolve o recibo original.

A simulação compara os instantes com precisão de milissegundos, da leitura ao registro dos recibos. Pode receber zeros adicionais, como em `.123000Z`. Recusa valores como `.123001Z` antes de comparar horários para evitar que um evento posterior ao corte pareça ter ocorrido no mesmo instante.

## Contrato de fila e recibos

A fila de ensaio opera somente com `NODE_ENV=test` e pasta temporária exclusiva. Cada operação revalida o destino e recompõe a fila pelos registros em disco. O teste retoma uma falha em um segundo processo e confirma a entrega em outro. A caixa de teste exibe apenas as entregas confirmadas no ensaio, sem transporte de e-mail nem conexão com um provedor. O relógio avança por instrução explícita do teste.

A chave combina parceiro, pessoa, dia e loja ou consolidado. Alterar o conteúdo na mesma chave requer revisão. Um aceite tem um recibo exclusivo e não confirma entrega. Entrega e devolução dependem de evidência da mesma tentativa. Uma falha definitiva permite a tentativa seguinte. Timeout, devolução e resultado incerto não geram reenvio automático. O histórico registra a pessoa, o recorte, o horário, a tentativa e o estado.

Uma repetição da mesma tentativa e estado conserva o primeiro registro. A fila aceita a mesma referência de recibo no mesmo instante, inclusive em outro fuso, ou mais tarde. Recusa uma data anterior ao primeiro registro daquele estado. Assim, repetir o aceite depois da entrega não altera a entrega nem a data do aceite.

## Dependências para uma futura operação

O ERP deverá reservar a chave de forma transacional e conservar a fila e o histórico entre reinicializações. Uma fila em memória não atende a essa condição. A instalação, a licença, a capacidade de execução e a conta empresarial ainda precisam de confirmação. O candidato é um único agendador interno no n8n com entrega por SMTP empresarial com TLS ou pela API empresarial do Gmail. A autorização e a auditoria permanecem no ERP. O transportador precisará devolver recibos correlacionados e receber somente o conteúdo permitido ao destinatário. Ativação e testes com caixa real precisam de autorização específica.
