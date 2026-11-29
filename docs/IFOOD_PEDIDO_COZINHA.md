# Pedidos na Cozinha · leitura do iFood

O operador consulta os pedidos da loja pelo módulo **Pedidos na Cozinha** no ERP. O parceiro precisa da liberação do módulo, e a pessoa precisa da permissão `kds.ver` naquela loja. A tela apresenta o estado observado no iFood e a revisão dos itens. Um evento pode chegar antes do detalhe do pedido.

## Importar um detalhe em TEST

No worker da integração, use o identificador interno do recebimento do app na inbox de Events:

```sh
npm run integracao:importar-pedido-test -- --parceiro <id-interno> --recebimento <id-do-recebimento>
```

O recebimento identifica loja, conexão, merchant, app e pedido. O comando atende um evento operacional do parceiro de homologação ativo e da conexão TEST ativa. Primeiro confere o merchant entre as lojas autorizadas ao app. Depois lê um detalhe de Orders com o mesmo token. A gravação valida a identidade, conserva as quantidades, as opções e as personalizações e devolve a revisão. A repetição de um evento já materializado aproveita a revisão armazenada. Uma conclusão ou um cancelamento observado há mais de oito horas encerra a janela de consulta ao provedor. [Boas práticas de Orders](https://developer.ifood.com.br/en-US/docs/getting-started/documentation/best-practices)

Em caso de falha, confira o motivo do recibo antes de repetir. Um detalhe indisponível deixa o pedido pendente. O comando é individual e o KDS pode abrir com dados locais mesmo quando o provedor está indisponível. O PDV continua responsável pelas transições que já opera na loja.
