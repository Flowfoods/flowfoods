# Shipping Outside em TEST

Na Central de Integrações, um administrador FlowFoods pode selecionar uma loja de homologação e autorizar uma cotação. A conexão TEST deve estar associada a uma única origem válida com o módulo Loja (MERCHANT) autorizado ou ativo no aplicativo de teste. Esse vínculo permite conferir a loja. A disponibilidade de Shipping depende do retorno do iFood.

## Consulta

1. Confira parceiro, loja, final do merchant e o [ponto público de Bujari do exemplo do iFood](https://developer.ifood.com.br/en-US/docs/food/guides/modules/logistics/order-structure). O formulário não aceita dados do consumidor.
2. Confirme uma vez. A autorização vale por 90 segundos. O serviço de integração verifica a origem no ERP e confere se o aplicativo enxerga a loja no iFood antes do GET de `deliveryAvailabilities`.
3. Atualize o andamento para ler o recibo local. A tela apresenta HTTP, frete líquido, distância, prazo e validade quando disponíveis. Se o serviço parar, após a tolerância de 25 segundos a tela informa que o prazo terminou sem resultado confirmado.

O banco limita o piloto a uma única solicitação por parceiro, aplicativo, merchant e ponto, inclusive se duas abas confirmarem juntas. Falha, recusa de acesso, limite de chamadas e expiração não geram nova tentativa. Trate uma resposta perdida como inconclusiva. Preserve o registro e consulte o histórico do Developer. A chave da cotação fica fora da interface.

## Pedidos externos fictícios

A consulta avulsa permanece separada. O ponto original vem do endereço do estabelecimento no exemplo de Logistics. Uma distância de zero metros não comprova uma rota. O painel de pedidos exige uma nova cotação para cada cenário e recusa distância zero.

O piloto de criação fica restrito à combinação autorizada de loja e merchant, aos módulos de integração e cozinha e ao administrador que iniciou a operação. O worker confere a lista de lojas e o detalhe do mesmo merchant com indicação explícita de teste. Se o indicador estiver ausente ou for diferente do esperado, pare e confira o contrato. O sufixo do ID e o nome da loja não bastam.

1. Selecione o cenário disponível e solicite a cotação do ponto sintético da Avenida Parque, em Bujari. As coordenadas aproximadas do CEP não indicam uma residência. A tela mostra o frete, a distância e a validade. Nenhum dado de consumidor é necessário.
2. Confirme a disponibilidade da cozinha e do único receptor da loja. Inicie a gravação com data e hora, sem expor dados de terceiros. Abra a janela na oferta TEST vinculada. Aguarde a primeira consulta sem eventos e atualize os recibos. Uma janela em acompanhamento de outro pedido não serve para criar.
3. Confira o destino e o valor antes de autorizar uma única criação. A autorização expira em até 90 segundos. O serviço verifica novamente a janela, a oferta, o ambiente e o operador. A reserva é gravada antes do POST. Falha, perda da resposta e indisponibilidade não provocam repetição.
4. Um HTTP 202 indica recebimento da solicitação. Acompanhe a importação e o pedido em **Pedidos na Cozinha**. Confira a identidade oficial, o canal POS, o tipo DELIVERY e o horário IMMEDIATE. Um pedido apenas despachado não está concluído. Exija o evento final do mesmo pedido e a confirmação do receptor antes do próximo cenário.

A etapa A corresponde ao ciclo de entrega. B aguarda a conclusão de A, e C aguarda o cancelamento de B. O painel cria pedidos e observa estados. Antes de iniciar B e C, verifique o suporte aos eventos e comandos de alteração de endereço, cancelamento e código de coleta. A criação não executa essas ações nem substitui os vídeos e o [aceite do iFood](https://developer.ifood.com.br/pt-BR/docs/food/guides/modules/shipping/homologacao).

Um pedido Outside vem do canal externo. Para produzir uma avaliação acessível ao consumidor de teste, use a [compra manual no aplicativo](https://developer.ifood.com.br/en-US/docs/getting-started/first-steps/generate-test-order) em uma janela própria, sem outro pedido em andamento.
