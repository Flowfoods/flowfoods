# Shipping Outside em TEST

Na Central de Integrações, um administrador FlowFoods pode selecionar uma loja de homologação e autorizar uma cotação. A conexão TEST deve estar associada a uma única origem válida com o módulo Loja (MERCHANT) autorizado ou ativo no aplicativo de teste. Esse vínculo permite conferir a loja. A disponibilidade de Shipping depende do retorno do iFood.

## Consulta

1. Confira parceiro, loja, final do merchant e o [ponto público de Bujari do exemplo do iFood](https://developer.ifood.com.br/en-US/docs/food/guides/modules/logistics/order-structure). O formulário não aceita dados do consumidor.
2. Confirme uma vez. A autorização vale por 90 segundos. O serviço de integração verifica a origem no ERP e confere se o aplicativo enxerga a loja no iFood antes do GET de `deliveryAvailabilities`.
3. Atualize o andamento para ler o recibo local. A tela apresenta HTTP, frete líquido, distância, prazo e validade quando disponíveis. Se o serviço parar, após a tolerância de 25 segundos a tela informa que o prazo terminou sem resultado confirmado.

O banco limita o piloto a uma única solicitação por parceiro, aplicativo, merchant e ponto, inclusive se duas abas confirmarem juntas. Falha, recusa de acesso, limite de chamadas e expiração não geram nova tentativa. Trate uma resposta perdida como inconclusiva. Preserve o registro e consulte o histórico do Developer. A chave da cotação fica fora da interface.

## Limite da evidência

Uma cotação válida comprova a leitura naquele contexto e instante. A criação da entrega, mudança de endereço, cancelamento e validação de coleta permanecem fora desta etapa. O ERP não abre recepção de eventos, não cria pedido nem aciona entregador por essa consulta. A homologação deve seguir o [roteiro oficial](https://developer.ifood.com.br/pt-BR/docs/food/guides/modules/shipping/homologacao).
