# Conferência de um item vendável em Catalog FOOD TEST

No worker com o cofre TEST carregado, execute `npm run integracao:conferir-catalog-item-test -- --app-id <id cadastrado> --loja <UUID> --item <UUID>`. Informe o identificador base do item. A opção `--contexto DEFAULT` explicita o contexto da conferência.

A listagem da loja permite selecionar automaticamente o catálogo quando há um único catálogo com contexto `DEFAULT`. A busca inclui os indisponíveis e exige identificadores únicos. Se houver vários candidatos, informe `--catalogo <id>` para conferir um deles. O recibo registra o hash SHA-256 do identificador do catálogo selecionado.

O comando confirma a loja com o mesmo token usado nas leituras de Catalog. Confere o grupo do catálogo, o item, o modificador de contexto e a categoria. Em `sellableItems`, procura o identificador de venda do contexto e confere a categoria e os códigos externos quando disponíveis.

A saída 0 confirma a presença do item entre os vendáveis com estados disponíveis coerentes. O recibo informa o preço observado nesse contexto e conserva preço ausente como nulo. A saída 1 identifica uma conferência inconclusiva, inclusive ausência na lista, resposta incompleta ou divergência. A saída 2 informa recusa dos argumentos, do ambiente ou do cadastro antes das consultas. A confirmação vale para o instante das leituras em TEST.
