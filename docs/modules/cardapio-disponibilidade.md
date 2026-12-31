# Disponibilidade do cardápio

## Consulta

A página Disponibilidade usa a última captura autorizada da grade. As rotas do parceiro e do painel administrativo verificam o perfil e o recorte por loja. O parceiro mantém o acesso à consulta de itens pausados, com a fonte da vitrine quando conhecida. Valores financeiros e detalhes da receita ficam fora da tela. Com a captura limitada aos itens, a tela avisa que faltam complementos. Sem leitura válida, não há contadores.

Uma restrição de categoria, grupo ou produto principal pode impedir a venda de um complemento cujo próprio cadastro está ativo. A leitura distingue essas condições. Uma captura isolada não comprova horários, estoque, disponibilidade efetiva, tempo de pausa ou histórico. A consulta não altera o catálogo.

## Ensaio de retorno

O componente `SimuladorDisponibilidade` só participa da montagem de teste com dados sintéticos. As duas rotas do ERP montam apenas `Disponibilidade`. Os comandos de pausa e reativação são locais. Ambos mantêm o transporte remoto desligado. Nenhum comando agenda um processo do sistema, registra uma inscrição ou contata uma loja.

O motor recebe um relógio, um operador autorizado e a grade de uma única vitrine. Cada lote exige seleção explícita, motivo e identificador de pedido. Uma busca não seleciona produtos. Um pedido repetido mantém a decisão original. Mudanças de estado contam uma vez e o intervalo anterior à primeira leitura permanece desconhecido.

1. O operador pode deixar a pausa sem previsão ou autorizar um retorno com data, hora e fuso de Brasília.
2. Dez minutos antes do retorno, o relógio cria um aviso para o responsável, com os formatos do push e da caixa do ERP. A chave inclui empresa, loja, vitrine, destinatário, ocorrência, ciclo e prazo.
3. Confirmar mantém o horário. Prorrogar cria novo ciclo. Manter pausado cancela o retorno. Uma nova pausa invalida a decisão anterior.
4. No instante do retorno, o ensaio exige uma única prova atual, compatível com o aviso, de que o item segue pausado e não há impedimentos. Sem resposta explícita, exige ainda prova de entrega com dez minutos completos de antecedência. Aceite do provedor, falha, atraso, recusa, expiração, ambiguidade ou ausência de prova deixam o item pausado para revisão.

A interface de ensaio mantém estado na memória. O adaptador `abrirLaboratorio` só funciona no ambiente de teste, em uma pasta temporária privada por vitrine e destinatário. Ele persiste o agendamento e os recibos em versões locais exclusivas para verificar retomada e concorrência. Um conflito exige releitura. O teste de retomada reabre a pasta entre as etapas.

## Identificação no laboratório

A decisão na caixa de avisos, o histórico e a lista de pausas identificam oferta, prato principal, grupo, contexto, categoria e vitrine da simulação. Se duas ocorrências ainda tiverem a mesma identificação, ambas ficam indisponíveis para seleção. A troca do destino durante uma pausa exige revisão. A agenda conserva o rótulo do evento original após reabertura. Uma agenda de teste antiga sem esses rótulos deve ser recriada com dados fictícios.

O aviso simulado fora do ERP contém apenas a referência numerada na agenda e o horário. Os nomes ficam na caixa interna. A troca de operador, vitrine ou captura reinicia a prévia em memória.

## Limites

Não há worker, envio, gravação comercial ou comprovante real de entrega. A ativação conjunta dos dois comandos depende da validação externa do recurso e de leitura de confirmação. O retorno programado também depende de armazenamento operacional, agendador, autorização vigente do destinatário e entrega comprovada. O cadastro de estoque, as regras de horário e outras ofertas não são destinos desses comandos.

## Verificação local

Execute `npm test -- --no-file-parallelism tests/erp-cardapio-disponibilidade.test.ts tests/erp-cardapio-disponibilidade-ui.test.ts tests/erp-agenda-cardapio-local.test.ts`. Os testes usam apenas dados sintéticos.
