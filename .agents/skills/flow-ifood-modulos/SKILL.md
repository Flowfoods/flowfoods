---
name: flow-ifood-modulos
description: Coordenar entregas paralelas entre integrações iFood e os módulos consumidores do FlowFoods ERP. Use para escolher jornadas elegíveis, distribuir contratos entre responsáveis e reconciliar evidência e impedimentos por loja, ambiente e função.
---

# Coordenação entre iFood e módulos do ERP

Use no repositório `Flowfoods/flowfoods`, nas tarefas em que a entrega ao restaurante cruza uma capacidade do iFood e um módulo do parceiro. O pedido atual define se o resultado esperado é análise, implementação ou operação. Na retomada de um pacote já registrado, use [flow-contexto](../flow-contexto/SKILL.md) para recuperar o contexto técnico dele.

## Escolher a próxima jornada

Consulte a direção e a fila vigentes no Notion, a matriz de funções iFood, os critérios de entrega e o card do módulo que usa o dado. Compare com a revisão correspondente na `master`, a publicação e os PRs em andamento. Se a seleção gravada em `docs/ai/CURRENT.md` for anterior, preserve as entregas comprovadas. Para um contrato externo específico, consulte o índice do Blueprint iFood e o guia daquela API, usando o acesso disponível. Aproveite as referências comunitárias já classificadas no card para a decisão em questão.

Descreva o resultado na linguagem do usuário: qual pessoa, em qual loja, pode fazer qual conferência ou ação, com que fonte e em qual período. Identifique o módulo que responde pela regra de negócio e a integração que produz a leitura. Por exemplo, uma venda concluída pode incluir entrega no painel e excluí-la do lançamento no faturamento. Preserve a composição e a origem de cada valor. Identifique qual componente tem autoridade para escrever cada efeito, inclusive em reprocessamentos.

## Distribuir e reunir o trabalho

- Defina o contrato entre as frentes: identificador, loja ou marca, ambiente, granularidade, cobertura, estados de ausência/erro e operação permitida. Um `merchant` representa uma fonte no iFood. Uma loja do ERP pode reunir várias marcas. Não atribua cobertura integral da unidade a partir de uma única fonte.
- Quando os trabalhos forem independentes, atribua um responsável ao adaptador e outro ao módulo consumidor. Combine a fronteira de arquivos antes de editar. Migração compartilhada, autorização ou mudança de contrato têm um único escritor. O consumidor pode avançar com exemplo sintético identificado e verificações de permissão sem aguardar uma amostra externa. O efeito real depende da fonte e do escopo confirmados.
- Havendo dependência externa, registre a função, app, ambiente e loja afetados, o retorno observado, a próxima ação e o sinal que permite retomar. Se uma loja TEST ainda precisa de avaliação do consumidor, delimite esse impedimento ao teste afetado e prossiga na próxima jornada elegível. Um resultado vazio ou HTTP 200 exige interpretação do conteúdo e do recorte.
- Quando a ideia envolver KDS, pedidos, entrega ou estoque, consulte primeiro o card dono do acontecimento e quem já o consome. Compare o encaixe nos módulos existentes com a necessidade de uma responsabilidade operacional própria, com usuários, dados, ações e critérios de aceite distintos. Registre a comparação. Dentro da autorização vigente do programa, a equipe pode criar o módulo necessário sem novo aceite nominal. Ações externas conservam seus requisitos de acesso e consentimento.

## Evidência da entrega

Associe a cada resultado sua fonte: teste sintético, chamada oficial em TEST, publicação da revisão, parecer do provedor, autorização daquela loja e uso observado. São verificações independentes. Registre os estágios pertinentes, as incertezas, a revisão independente quando aplicável e o próximo aceite da jornada do usuário. Informe cada frente separadamente se os estágios diferirem. Use o card e o registro de evidências existentes quando a tarefa incluir atualizar o plano.

Para publicar, responder, alterar cardápio, movimentar valores ou habilitar uma loja, confira a autorização vigente e as dependências daquela operação. Preserve os controles humanos e o isolamento por parceiro, perfil e loja. A skill organiza o trabalho autorizado. Dados de clientes, credenciais, páginas privadas e conteúdo licenciado permanecem nas fontes apropriadas.
