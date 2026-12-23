# Gestão de uma categoria exclusiva no Catálogo TEST

A área administrativa de Fichas oferece uma sequência única em **Ofertas do iFood**. A oferta selecionada identifica a origem e permanece intacta. O operador escolhe e confirma cada etapa. Não existe execução automática da sequência.

## Ativação restrita

Por padrão, a seção fica oculta e a fila de escrita fica desligada. A operação requer o nível FlowFoods, sessão do administrador indicado, parceiro ativo de homologação, loja ativa, oferta atual e aplicativo iFood TEST com conexão ativa. O serviço de integração usa o cofre e a configuração existentes. Antes de qualquer envio, confira no Developer a habilitação para Catalog e o dono do cardápio TEST. A autorização Merchant sozinha não comprova a liberação de Catalog.

A variável privada de configuração `IFOOD_CATALOG_TEST_ALVO` deve estar idêntica no serviço web e no worker. Use o resultado de `JSON.stringify([parceiroId, ofertaId, appId, merchantId, usuarioId])` para uma única combinação autorizada. Não inclua credenciais. Não reutilize a configuração em outro aplicativo ou estabelecimento. Desligue a autorização retirando o valor de ambos os serviços, depois de verificar etapas em andamento. Desligar a fila não desfaz uma publicação.

## Operação e limites

1. Confira a identificação da loja no Portal do Parceiro e a situação das solicitações anteriores no Developer. Preserve o catálogo existente. O fluxo recusa mais de um catálogo e qualquer contexto além de DEFAULT.
2. Crie a categoria identificada pelo sufixo aleatório. Adicione um item simples e um com dois grupos. Os nomes, descrições, preços e fotos opcionais vêm da tela. As fotos do produto devem ser PNG ou JPEG de até 240 KiB. Confira as imagens na consulta e no Portal.
3. Atualize o preço do item composto e do adicional Queijo. Pause o adicional e os dois itens. A categoria permanece registrada. A consulta posterior confere o estado dos recursos. O tempo mostrado mede até a confirmação da leitura, sem inferir o instante de propagação no aplicativo do consumidor.
4. Em falha, divergência, demora ou perda de resposta, consulte histórico, Portal e logs oficiais. Não exclua linhas nem force o estado no banco. Mudanças fora do fluxo e desativação da categoria exigem reconciliação e autorização próprias.

### Inventário e retomada da primeira etapa

O ERP confere cada item da listagem da categoria com a consulta individual. Quando a resposta inclui produtos, grupos e opções, as três coleções precisam estar presentes e coincidir com a união dos detalhes. O inventário anterior deve permanecer intacto e a categoria recém-criada deve estar vazia, inclusive nas coleções relacionadas.

Há uma única possibilidade de retomada manual. O primeiro recibo precisa registrar falha antes de qualquer escrita, exatamente nas quatro leituras bem-sucedidas de lojas, catálogos, categorias e itens da categoria. Confira o recibo e verifique no Portal que a categoria está ausente. Use a confirmação específica da retomada. O servidor reutiliza o lote, confere novamente destino, autor e catálogo e registra uma segunda tentativa separada. A primeira continua imutável. Formulários antigos não autorizam a retomada. Uma resposta incerta ou uma tentativa de escrita impede repetir a criação. Uma segunda falha ou uma falha em qualquer etapa seguinte mantém o bloqueio.

### Categoria criada com HTTP 201 e sem leitura posterior

Quando o segundo recibo contém as seis leituras esperadas e um único POST 201, sem leitura seguinte, o operador pode conferir a categoria existente. Confira o nome completo com o sufixo do lote no Portal do Parceiro, a categoria vazia, a oferta original e os registros do Developer. Se houver divergência, pare. Na tela da oferta, confirme a verificação e use **Conferir categoria no iFood TEST**.

O worker faz apenas consultas ao iFood, com autenticação pelo conector existente. Exige duas categorias no catálogo DEFAULT, uma única categoria vazia com o nome do lote e a oferta original vendável, com o mesmo conteúdo da observação salva. Compara duas leituras do inventário e revalida o catálogo e a autorização. As 13 consultas precisam retornar HTTP 200. O recibo de conferência fica separado das duas tentativas de criação. Só a confirmação por leitura libera o cadastro do item simples. Uma divergência mantém a sequência bloqueada. A nova leitura não recupera o corpo da resposta anterior.

Em ambientes com a conferência habilitada, aplique a migração de conferência antes de servir a interface e o worker atualizados. A configuração de destino e as permissões da loja continuam as mesmas.

Cada operação guarda um resumo técnico sem cabeçalhos de autenticação nem corpo HTTP. O resumo inclui status, método, etapa, horário, duração e identificador da requisição quando retornado em formato UUID. Preserve os logs exigidos pelo analista em separado. Os arquivos enviados pelas ações de cadastro ficam no plano privado da etapa, após o tratamento das imagens do ERP. Use somente material sintético sem dados pessoais.

O [guia de endpoints](https://developer.ifood.com.br/en-US/docs/food/guides/modules/catalog/endpoints) exemplifica o POST de categorias na raiz do estabelecimento. A [tabela de limites](https://developer.ifood.com.br/en-US/docs/getting-started/documentation/rate-limit) registra a rota por catálogo. Esta implementação usa apenas a rota por catálogo. Não alterna rotas se houver resposta incerta.

Esta entrega parcial cobre a sequência descrita. A [homologação de Food](https://developer.ifood.com.br/pt-BR/docs/food/guides/modules/catalog/homologation) ainda depende da cobertura dos critérios aplicáveis, de demonstração na interface final, das gravações solicitadas e da análise do iFood. O fluxo não cobre edição de nome e foto após o cadastro, fotos por adicional, outros contextos, agendamento, operações em massa ou testes de carga no provedor.

## Conferência do item simples já cadastrado

Se o envio do item simples terminou sem confirmação, não envie novamente a foto ou o produto. Abra a categoria exclusiva no Portal da mesma loja TEST. Verifique se existe um único item, com a imagem e o preço esperados. A ação de conferência só aparece para o mesmo responsável e origem, após a conferência da categoria e um recibo específico de sete chamadas. Esse recibo inclui o upload com HTTP 201, a inclusão com HTTP 200 e a leitura com HTTP 200.

Após confirmação do operador, o servidor usa os dados originais e o caminho de imagem já devolvido pelo iFood. A segunda linha da etapa 2 só permite consulta. O worker verifica a identidade da loja, catálogo e categoria, compara duas listagens com os detalhes do item e exige a mesma versão do catálogo ao fim das oito leituras. O nome de exibição pode variar em capitalização. IDs, códigos, preço, descrição e caminho da foto continuam com comparação exata. Uma divergência interrompe o fluxo.

O histórico preserva os dois recibos, e o item simples conta uma vez. Somente a confirmação permite cadastrar o item com complementos. A migração de conferência do item simples deve ser aplicada antes da atualização do web e do worker.

### Nova conferência após a leitura da foto

O upload retorna um caminho relativo da loja. O detalhe do produto pode exibir esse caminho ou a URL completa com o prefixo literal `https://static-images.ifood.com.br/pratos/`. Em ambos os casos, o identificador da loja e o nome do arquivo precisam coincidir exatamente com o recibo. O ERP não baixa a imagem nem segue redirecionamentos. O recibo conserva o caminho original.

Se a primeira consulta do item simples parou logo após a leitura do detalhe com cinco GETs HTTP 200, confira o histórico e abra a categoria exclusiva no Portal do Parceiro. Verifique se há um único item com a foto e o preço esperados. Se todos os dados conferirem, use **Conferir novamente no iFood TEST**. A confirmação anterior não serve para esta ação.

A nova consulta mantém as duas tentativas anteriores imutáveis e usa os dados do envio original. Ela exige a mesma origem e as mesmas oito leituras da primeira conferência completa. Uma nova falha mantém o bloqueio. Não há repetição automática ou novo cadastro. Aplique a migração de reconferência antes de atualizar a interface e o worker.

### Conferência do preço do item após uma resposta incerta

Quando a etapa 4 terminar sem confirmação, não repita a alteração. Compare a categoria, os dois itens e o preço solicitado com o Portal do Parceiro. O controle **Conferir preço no iFood TEST** exige a categoria e o item simples já confirmados na terceira tentativa, o composto confirmado com foto e o recibo da mudança de preço com oito HTTP 200, incluindo um único PATCH seguido pela leitura do detalhe.

Se os dados conferirem, confirme somente a consulta. A fila recupera o preço do recibo original, mantém o histórico e aceita uma única solicitação de leitura. O trabalhador verifica a loja e o catálogo, compara duas vezes a lista e os dois detalhes e revalida o catálogo. São dez GETs no total. A divergência mantém a sequência bloqueada. Apenas a leitura confirmada libera a etapa 5. A duração da mudança inicial continua sem comprovação.

Aplique a migração de conferência do preço antes de atualizar o web e o worker. A conferência não altera a configuração da loja.

## Verificação

Use o PostgreSQL descartável e os três perfis da esteira. Execute as migrations e os testes `catalog-test-*`, `ifood-previa-catalog-ficha.db.test.ts` e `erp-tenant-portao.test.ts` com os demais testes da integração. O transporte dos testes é simulado.
