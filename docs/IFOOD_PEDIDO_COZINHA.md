# Pedidos na Cozinha · leitura do iFood

O operador consulta os pedidos da loja pelo módulo **Pedidos na Cozinha** no ERP. O parceiro precisa da liberação do módulo, e a pessoa precisa da permissão `kds.ver` naquela loja. A tela apresenta o estado observado no iFood e a revisão dos itens. Um evento pode chegar antes do detalhe do pedido.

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
