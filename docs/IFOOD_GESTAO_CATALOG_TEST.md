# Gestão de uma categoria exclusiva no Catálogo TEST

A área administrativa de Fichas oferece uma sequência única em **Ofertas do iFood**. A oferta selecionada identifica a origem e permanece intacta. O operador escolhe e confirma cada etapa. Não existe execução automática da sequência.

## Ativação restrita

Por padrão, a seção fica oculta e a fila de escrita fica desligada. A operação requer o nível FlowFoods, sessão do administrador indicado, parceiro ativo de homologação, loja ativa, oferta atual e aplicativo iFood TEST com conexão ativa. O serviço de integração usa o cofre e a configuração existentes. Antes de qualquer envio, confira no Developer a habilitação para Catalog e o dono do cardápio TEST. A autorização Merchant sozinha não comprova a liberação de Catalog.

A variável privada de configuração `IFOOD_CATALOG_TEST_ALVO` deve estar idêntica no serviço web e no worker. Use o resultado de `JSON.stringify([parceiroId, ofertaId, appId, merchantId, usuarioId])` para uma única combinação autorizada. Não inclua credenciais. Não reutilize a configuração em outro aplicativo ou estabelecimento. Desligue a autorização retirando o valor de ambos os serviços, depois de verificar etapas em andamento. Desligar a fila não desfaz uma publicação.

## Operação e limites

1. Confira a identificação da loja no Portal do Parceiro e a situação das solicitações anteriores no Developer. Preserve o catálogo existente. O fluxo recusa mais de um catálogo e qualquer contexto além de DEFAULT.
2. Crie a categoria identificada pelo sufixo aleatório. Adicione um item simples e um com dois grupos. Os nomes, descrições, preços e fotos opcionais vêm da tela. As fotos do produto devem ser PNG ou JPEG de até 240 KiB. Confira as imagens na consulta e no Portal.
3. Atualize o preço do item composto e do adicional Queijo. Pause o adicional e os dois itens. A categoria permanece registrada. A consulta posterior confere o estado dos recursos. O tempo mostrado mede até a confirmação da leitura, sem inferir o instante de propagação no aplicativo do consumidor.
4. Em falha, divergência, demora ou perda de resposta, consulte histórico, Portal e logs oficiais. A etapa permanece bloqueada. Não exclua linhas nem force o estado no banco. Mudanças fora do fluxo e desativação da categoria exigem reconciliação e autorização próprias.

Cada operação guarda um resumo técnico sem cabeçalhos de autenticação nem corpo HTTP. O resumo inclui status, método, etapa, horário, duração e identificador da requisição quando retornado em formato UUID. Preserve os logs exigidos pelo analista em separado. Os arquivos enviados pelas ações de cadastro ficam no plano privado da etapa, após o tratamento das imagens do ERP. Use somente material sintético sem dados pessoais.

O [guia de endpoints](https://developer.ifood.com.br/en-US/docs/food/guides/modules/catalog/endpoints) exemplifica o POST de categorias na raiz do estabelecimento. A [tabela de limites](https://developer.ifood.com.br/en-US/docs/getting-started/documentation/rate-limit) registra a rota por catálogo. Esta implementação usa apenas a rota por catálogo. Não alterna rotas se houver resposta incerta.

Esta entrega parcial cobre a sequência descrita. A [homologação de Food](https://developer.ifood.com.br/pt-BR/docs/food/guides/modules/catalog/homologation) ainda depende da cobertura dos critérios aplicáveis, de demonstração na interface final, das gravações solicitadas e da análise do iFood. O fluxo não cobre edição de nome e foto após o cadastro, fotos por adicional, outros contextos, agendamento, operações em massa ou testes de carga no provedor.

## Verificação

Use o PostgreSQL descartável e os três perfis da esteira. Execute as migrations e os testes `catalog-test-*`, `ifood-previa-catalog-ficha.db.test.ts` e `erp-tenant-portao.test.ts` com os demais testes da integração. O transporte dos testes é simulado.
