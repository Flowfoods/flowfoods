# Conferência de um item vendável em Catalog FOOD TEST

No worker com o cofre TEST carregado, execute `npm run integracao:conferir-catalog-item-test -- --app-id <id cadastrado> --loja <UUID> --item <UUID>`. Informe o identificador base do item. A opção `--contexto DEFAULT` explicita o contexto da conferência.

A listagem da loja permite selecionar automaticamente o catálogo quando há um único catálogo com contexto `DEFAULT`. A busca inclui os indisponíveis e exige identificadores únicos. Se houver vários candidatos, informe `--catalogo <id>` para conferir um deles. O recibo registra o hash SHA-256 do identificador do catálogo selecionado.

O comando confirma a loja com o mesmo token usado nas leituras de Catalog. Confere o grupo do catálogo, o item, o modificador de contexto e a categoria. Em `sellableItems`, procura o identificador de venda do contexto e confere a categoria e os códigos externos quando disponíveis.

A saída 0 confirma a presença do item entre os vendáveis com estados disponíveis coerentes. O recibo informa o preço observado nesse contexto e conserva preço ausente como nulo. A saída 1 identifica uma conferência inconclusiva, inclusive ausência na lista, resposta incompleta ou divergência. A saída 2 informa recusa dos argumentos, do ambiente ou do cadastro antes das consultas. A confirmação vale para o instante das leituras em TEST.

## Comparar o produto do catálogo com um pedido já importado

No terminal do worker TEST, informe os IDs internos do parceiro, da conexão e do app, o UUID base do item do catálogo e o UUID externo completo do pedido iFood. O número curto exibido na cozinha serve apenas para localizar o pedido. Acrescente `--catalogo` se a loja tiver mais de um catálogo `DEFAULT` elegível.

```sh
npm run --silent integracao:conferir-produto-pedido-test -- --parceiro "$PARCEIRO_ID" --conexao "$CONEXAO_ID" --app "$APP_ID" --item "$ITEM_UUID" --pedido "$PEDIDO_UUID"
```

O worker consulta a oferta no Catalog e compara seus identificadores com as linhas já importadas desse pedido. O recibo identifica a revisão do pedido e mostra quantas linhas coincidem com o produto principal, o item e o item de contexto. A saída `0` confirma que a comparação foi concluída. Uma contagem zero significa que nenhuma linha coincidiu com aquele identificador. Com o pedido sem linhas, as três contagens de coincidência ficam nulas. Quando apenas o produto principal está ausente no catálogo, as contagens do item e do contexto continuam disponíveis. A conferência preserva o estado do pedido no PDV e no KDS.

## Prévia de correspondência com Ficha Técnica

No worker TEST, selecione a conexão do cadastro interno e o identificador base do item.

```sh
npm run integracao:prever-vinculo-catalog-ficha-test -- --parceiro <id> --conexao <id> --app <id> --item <UUID> [--catalogo <id>]
```

Cada prévia concluída registra o instante da observação em UTC e o mesmo `consultaSha256` da conferência Catalog daquela oferta.

O worker só busca correspondências para uma oferta confirmada como vendável. A saída 1 informa `leitura-inconclusiva` quando uma etapa falha e `vendabilidade-nao-confirmada` quando as cinco etapas respondem, mas o item está ausente da lista de vendáveis ou há um estado indisponível.

O ERP resolve a loja e a marca da conexão e confere a mesma origem ao consultar os produtos. Considera os produtos ativos da marca e os produtos sem marca do mesmo parceiro que tenham ficha de prato ativa e ofereçam o canal iFood. Uma conexão sem marca considera apenas os produtos sem marca. A ausência de configuração do canal mantém a oferta habilitada conforme a regra da Ficha Técnica.

A saída apresenta a quantidade de produtos elegíveis e, quando o canal informa código externo, quantos produtos têm o código exato, com a contagem dos que têm marca e dos que pertencem à rede sem marca. Um código presente nos dois grupos é ambíguo. O resultado também distingue a falta de código, a ausência de candidatos e o candidato único ainda sem vínculo. Para um candidato único, a comparação de preço usa o preço publicado no catálogo e o preço manual vigente do canal iFood. A saída informa a falta da base quando algum preço está ausente. A conferência é somente leitura.

Quando a equipe já escolheu um produto para a oferta, a prévia apresenta `vinculo-registrado` e compara o preço do produto escolhido. As contagens por código continuam independentes da escolha. Se o produto escolhido perder a elegibilidade, a prévia informa `vinculo-a-revisar` e suspende a comparação de preço.

## Registrar uma observação para a equipe de Fichas

No worker, faça a captura explícita de uma oferta da loja de homologação.

```sh
npm run integracao:registrar-oferta-ficha-test -- --parceiro <id> --conexao <id> --app <id> --item <UUID> [--catalogo <id>]
```

Após conferir as cinco respostas do provedor e revalidar a conexão, o ERP pode mostrar a oferta em Fichas. Uma leitura completa registra também uma mudança de disponibilidade. Uma leitura interrompida preserva a observação anterior. O recibo indica quando o worker leu a oferta e a impressão da consulta. A pessoa autorizada escolhe o produto e a ficha na loja correspondente.

### Conferir a oferta com um pedido recebido

No detalhe da oferta, abra **Conferência com pedido da cozinha**, escolha o pedido e clique em **Comparar pedido**. O ERP usa a observação do catálogo e o detalhe FOOD já recebido no KDS para contar as linhas cujo identificador de produto coincide com o do item, do contexto ou do produto principal da oferta. A conferência exibe a revisão do pedido, a revisão da oferta e a data da observação. Os pedidos disponíveis pertencem à mesma origem TEST. A pessoa precisa ter acesso a Fichas e ao KDS naquela loja, e o parceiro precisa ter a consulta da cozinha liberada.

As observações anteriores ao registro do produto principal podem conferir o item e o contexto. A tela indica quando o ID do produto principal está ausente. A próxima captura completa pelo worker pode preencher esse dado. O vínculo com a ficha do prato continua sendo uma escolha da equipe de Fichas.

### Reler uma oferta pelo Barney

Na área administrativa do Barney, abra **Fichas → Ofertas iFood** no parceiro de homologação e selecione a oferta atual da loja TEST. Em **Releitura do catálogo TEST**, clique em **Reler oferta no iFood TEST**. A origem vem da oferta selecionada. O worker usa o aplicativo e a conexão cadastrados para conferir a identidade da loja e consultar o catálogo.

Use **Atualizar andamento** para acompanhar a solicitação. Enquanto houver uma leitura em andamento da mesma oferta, pedidos repetidos acompanham essa leitura. O recibo mostra os horários e o resultado. Uma consulta completa pode confirmar a oferta como vendável ou indisponível. Uma resposta inconclusiva ou uma falha técnica conserva a última observação confirmada.

Abra a oferta atual após a conclusão e confira a revisão e o produto principal na comparação com o pedido da cozinha. Se o catálogo criar um novo contexto de venda, confira também a nova oferta. A escolha de uma ficha continua disponível na ação própria.
