# Cardápio · prévia de preços por vitrine

A simulação calcula uma proposta por ocorrência do catálogo. Não altera o preço manual da ficha, o catálogo ou o custo. Não há rota, ação de servidor, gravação, integração externa ou agenda. O estado de promoção é sempre **não verificada** e a publicação fica bloqueada. O preço original do catálogo, por si só, não comprova uma campanha.

## Entrada interna

A aplicação que montar o laboratório controla as fontes. Nunca receba da tela a pessoa, o alcance, as autorizações, os vínculos, os custos ou os valores sugeridos. Para cada consulta e novamente antes de simular uma decisão, use um retrato coerente da mesma sessão.

- Resolva o parceiro, o alcance, o acesso de escrita, o módulo liberado e as vitrines autorizadas. Confira loja, marca, estabelecimento, catálogo, grupo, módulo, autorização e revisão vigente.
- Use a revisão de ocorrências do catálogo V2, já validada para a pessoa e a captura. A chave é opaca. Não deduza uma ocorrência pelo nome ou pela posição. Contextos sem evidência, chaves duplicadas e fontes sem permissão ficam de fora. Não use a grade de itens V1 para completar opções ausentes.
- Para a ficha ativa da revisão, obtenha o detalhe de `obterFichaComCanais` com preço autorizado, no mesmo parceiro e instante da confirmação da revisão. `custoDaVitrine` recebe do chamador esse parceiro e a revisão da ficha. Ele não busca vínculos nem comprova a procedência de uma estrutura arbitrária. Sem essa garantia, deixe o custo pendente.
- `previaDePrecos` fornece apenas valores de apresentação e um identificador de seleção. `PreviaDePrecos` recebe a seleção controlada pelo chamador. Ao mudar de pessoa ou parceiro, descarte os dados, as seleções e o histórico anterior.

## Cálculo e decisão

O preço atual é o preço observado naquela ocorrência, em centavos. O custo físico inclui a porção da ficha e as embalagens do canal. A sugestão usa a meta explícita e o arredondamento de cardápio já adotado pelo ERP. O CMV teórico divide custo físico pelo preço. O farol classifica o valor exato antes de exibi-lo. O resultado unitário estimado desconta custo físico e taxa do iFood. Não é uma venda realizada.

Cada complemento consumível tem proposta unitária própria. A conta não adiciona extras à tabela do prato nem calcula o custo de um pedido. O prato e o grupo identificam a opção. Se o rótulo continuar ambíguo, as ofertas ficam em consulta. Montagens sem consumo próprio não geram sugestão.

A tela envia à simulação apenas os identificadores selecionados. `simularAprovacao` exige o lote inteiro válido, permissão de edição e recálculo pelo mesmo acesso. Mudança de captura, ficha, versão do vínculo, custo, configuração, taxa ou preço invalida a seleção anterior. A função devolve uma entrada de histórico de simulação em memória com autor, instante, destinos, versões e comparação. Esse registro interno não é uma autorização de publicação e não deve ser entregue ao navegador. Para exibição, use os campos de apresentação.

## Conferência

Execute `npx vitest run tests/erp-cardapio-preco.test.ts tests/erp-cardapio-preco-ui.test.ts`. As massas são fictícias. Cubra as duas vitrines, os complementos homônimos, o custo incompleto, a seleção desatualizada e as restrições de acesso. Na prévia de navegador, confira também foco, tema, telas estreitas, esvaziamento e recuperação após mudança de seleção.
