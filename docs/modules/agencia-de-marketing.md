# Agência de Marketing

**Estado:** catálogo Em breve. A chave interna `anuncios` e o ícone existentes foram preservados. O card não ganha tela, ações, permissões ou integrações. Anúncios é a frente de mídia paga, não um segundo módulo. Não altera a prioridade iFood.

## Frentes (proposta, sem aprovação de implementação)

- **Planejamento e resultados:** metas, calendário e diagnóstico por marca, loja, canal e período. Separar vendas observadas, vendas atribuídas e efeito incremental. Sem base compatível, não calcular retorno sobre gasto publicitário.
- **Anúncios:** leitura por conta expressamente vinculada à loja. Distinguir campanha, promoção, subsídio, verba planejada e gasto. Google, Meta e iFood Ads têm acessos próprios; Analytics não autoriza mídia.
- **Conteúdo:** pauta, roteiros, acervo de imagens reais do produto, variantes por unidade, calendário e revisão de marca.
- **Marketing local:** tarefas para o responsável da loja, presença local e materiais de salão.
- **Relacionamento e parcerias:** indicadores autorizados de reputação, fidelização e criadores locais. CRM mantém clientes, consentimento, audiências e atendimento; nenhum cadastro paralelo. Integração mantém credenciais e vínculos; Financeiro mantém valores.

## Primeira prévia

[Protótipo offline](../prototipos/agencia-de-marketing.html), com uma peça fictícia em duas lojas fictícias. O arquivo não é servido pelo ERP. Abrir localmente, sem login, rede ou gravação permanente. Mostra calendário, referência de acervo, versão, responsável, prazo, fila e histórico de aprovações. A edição de preço ou validade invalida somente a aprovação da versão daquela loja. Aprovar não publica. Rejeitar exige motivo e o histórico é preservado.

Para uma futura implementação no ERP: escopo e autorização no servidor por parceiro, marca e loja; identidade do autor da sessão; persistência de versão e decisão; concorrência rejeita decisão sobre revisão obsoleta; consulta por perfis e auditoria. Não usar o protótipo como mecanismo de autenticação ou autorização.

## Depois da base

Começar pela leitura de uma fonte e loja autorizadas, declarando período, moeda, cobertura e ausência de dados. Só depois considerar IA para diagnóstico e rascunhos. Contas, orçamento, publicação, respostas externas ou movimentação de verba dependem de escopo e autorização próprios. Não copiar de outras ferramentas os papéis que agem sozinhos, os limites ou os custos.
