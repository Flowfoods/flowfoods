# Resumo diário de disponibilidade

O contrato em `src/lib/erp/cardapio-diario.ts` só funciona em memória. Exercite-o com `npm test -- tests/erp-cardapio-diario.test.ts`. Os links em `erp.invalid` representam rotas autenticadas. Não há conexão com um provedor de e-mail, agendamento ou consulta a uma base real.

## Origem e destinatário

O ERP resolve o vínculo vigente e confere o parceiro, o módulo, a pessoa, a permissão e as lojas antes de enfileirar ou registrar resultados. O dono ou gestor recebe uma loja por resumo. O nível administrativo recebe o consolidado das lojas autorizadas de um parceiro. O dia é o dia civil de referência da loja. O relatório distingue a contagem de ocorrências pausadas da frequência de transições por ocorrência. Uma fonte ausente, parcial ou com erro deixa a cobertura pendente. Só há parabéns quando todas as lojas têm cobertura completa e a lista de pausas está vazia.

## Contrato de fila e recibos

A chave combina parceiro, pessoa, dia e loja ou consolidado. Alterar o conteúdo na mesma chave requer revisão. Um aceite tem um recibo exclusivo e não confirma entrega. Entrega e devolução dependem de evidência da mesma tentativa. Uma falha definitiva permite a tentativa seguinte. Timeout, devolução e resultado incerto não geram reenvio automático. O histórico registra a pessoa, o recorte, o horário, a tentativa e o estado.

## Dependências para uma futura operação

O ERP deverá reservar a chave de forma transacional e conservar a fila e o histórico entre reinicializações. Uma fila em memória não atende a essa condição. A instalação, a licença, a capacidade de execução e a conta empresarial ainda precisam de confirmação. O candidato é um único agendador interno no n8n com entrega por SMTP empresarial com TLS ou pela API empresarial do Gmail. A autorização e a auditoria permanecem no ERP. O transportador precisará devolver recibos correlacionados e receber somente o conteúdo permitido ao destinatário. Ativação e testes com caixa real precisam de autorização específica.
