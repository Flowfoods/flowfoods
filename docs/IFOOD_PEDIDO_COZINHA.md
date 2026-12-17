# Pedidos na Cozinha · iFood

O operador consulta os pedidos da loja pelo módulo **Pedidos na Cozinha** no ERP. O parceiro precisa da liberação do módulo, e a pessoa precisa da permissão `kds.ver` naquela loja. A tela apresenta o estado observado no iFood e a revisão dos itens. Um evento pode chegar antes do detalhe do pedido.

## Operar um pedido de homologação pelo Barney

1. Use apenas uma loja de homologação TEST ativa, com o módulo da cozinha liberado. Mantenha o Barney como único receptor de Events dessa loja durante o ensaio. A janela de recepção precisa estar com importação de pedidos habilitada. Faça um único pedido sintético no aplicativo em modo de teste. Não prepare nem entregue produtos reais.
2. No Barney, abra **Pedidos na Cozinha** e confira loja, número, itens e horário. Para uma entrega imediata importada pela janela, um administrador FlowFoods pode selecionar **Aceitar pedido** e confirmar antes de oito minutos da criação. A tela do parceiro continua em consulta.
3. Aguarde o evento de confirmação. Use **Iniciar preparo** e **Marcar como pronto**. O início do preparo é opcional no fluxo imediato. O botão **Despachar pedido** requer entrega da própria loja e evento de pronto. A conclusão e o cancelamento são informados pelo iFood. [Comandos de Orders](https://developer.ifood.com.br/en-US/docs/food/guides/modules/order/endpoints) e [eventos do pedido](https://developer.ifood.com.br/en-US/docs/food/guides/modules/order/events).
4. Confira o histórico. Um HTTP 202 registra que o provedor aceitou a solicitação. O estado da venda só avança com o evento oficial. Uma resposta incerta impede repetir o comando. Confira o histórico e a situação no aplicativo do consumidor. Se o iFood limitar chamadas, encerre os comandos deste ensaio.

A solicitação expira em até 90 segundos e respeita os prazos do pedido. O worker revalida o operador, a conexão, o app, a loja, o ambiente TEST, a revisão, o detalhe e a logística antes do envio. O banco registra a intenção antes do único POST. Uma interrupção depois desse registro exige conferência. Pedidos antigos sem logística, agendados, retiradas e lojas de produção continuam em consulta.

Depois de um envio, o mesmo receptor consulta Events em intervalos de pelo menos 30 segundos até o encerramento ou o limite de uma hora da criação. O polling e o ACK abrangem os eventos FOOD da loja TEST. O acompanhamento não importa outros pedidos nem dispara comandos adicionais. Uma falha, perda de autorização ou quebra de continuidade pode interromper o acompanhamento. A atualização da tela consulta os dados já recebidos no ERP.

## Receber eventos em TEST

No worker da integração, escolha o cadastro do app, o parceiro de homologação e a conexão TEST da loja. Confira quem opera a recepção de Events nesse app e merchant antes de executar. O ACK confirma o recebimento dos eventos ao iFood.

```sh
npm run integracao:receber-events-test -- --parceiro <id-interno> --conexao <id-da-conexao> --app <id-do-app>
```

O comando faz uma consulta de eventos FOOD para a loja selecionada e grava os eventos na inbox do ERP. Depois da gravação, confirma os recebimentos pendentes daquele app e daquela origem. O resultado informa os identificadores internos dos recebimentos operacionais do lote, que podem ser usados na importação. Um retorno 204 informa que a consulta não trouxe eventos novos. Esta é uma execução individual de homologação. Separe as consultas manuais por pelo menos 30 segundos e respeite eventuais esperas maiores informadas pelo iFood. [Guia de Events do iFood](https://developer.ifood.com.br/en-US/docs/food/guides/modules/events/homologation)

## Importar um detalhe em TEST

No worker da integração, use o identificador interno do recebimento do app na inbox de Events:

```sh
npm run integracao:importar-pedido-test -- --parceiro <id-interno> --recebimento <id-do-recebimento>
```

O recebimento identifica loja, merchant, app e pedido. O comando exige uma conexão TEST ativa da mesma loja. Primeiro confere o merchant entre as lojas autorizadas ao app. Depois lê um detalhe de Orders com o mesmo token. A gravação valida a identidade, conserva as quantidades, as opções e as personalizações e devolve a revisão. Quando o pedido já tem detalhe, a fila aproveita os itens armazenados e lê as mudanças de estado na inbox. Uma conclusão ou um cancelamento observado há mais de oito horas encerra a janela de consulta ao provedor. [Boas práticas de Orders](https://developer.ifood.com.br/en-US/docs/getting-started/documentation/best-practices)

O worker admite uma importação TEST por vez e precisa de conexão PostgreSQL direta para manter a posse. Se o processo parar entre a resposta de Orders e a gravação, confira o pedido na inbox e no KDS antes de repetir. Um detalhe indisponível deixa o pedido pendente. A fila pode abrir com dados locais mesmo quando o provedor está indisponível. O PDV continua responsável pelas transições que já opera na loja.
