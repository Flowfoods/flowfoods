# Financial — leitura de produção e contrato de simulação

## Credencial privada do coletor

O `worker` usa primeiro `IFOOD_FIN_CLIENT_SECRET` quando o painel fornece um valor não vazio. Se faltar, o serviço lê `/run/flowfoods/financial/client_secret` no volume `financial-worker` do próprio projeto Compose. Só o worker monta esse volume, em modo de leitura. Os administradores do host e processos do worker podem acessar o segredo. Não use o volume compartilhado `segredos`.

O responsável autorizado deve confirmar o app de Finanças de produção e o projeto antes de provisionar a chave por canal privado. Grave um único token ASCII imprimível sem espaços, com quebra de linha final opcional e no máximo 8 KiB no arquivo. Use arquivo regular de leitura exclusiva para o usuário do worker (UID 1001, modo 0400). Na troca, valide o arquivo temporário antes da substituição atômica. Mantenha o valor fora da árvore do projeto, da imagem, dos argumentos de comandos, do histórico e dos logs.

O worker lê a configuração ao iniciar. Um arquivo ausente, ilegível ou inválido mantém o Financial sem credencial e permite que as outras rotinas continuem. Para voltar ao painel, configure a variável por canal protegido e reaplique o serviço. Confira a rotina automática antes de retirar a cópia anterior. Preserve o volume nas publicações e nos backups protegidos. Não rode o comando manual durante a coleta automática.


## Conferir os eventos de uma marca no worker

Em um shell do serviço `worker`, defina `PARCEIRO_ID` e `CONEXAO_ID` com o ID interno do parceiro e o da **conexão iFood da marca**. Marcas que compartilham uma unidade do ERP podem ter conexões diferentes. A competência define o primeiro e o último dia da consulta ao iFood.

```sh
. ./scripts/exportar-segredos.sh
npm run --silent integracao:conferir-financial-producao -- --parceiro "$PARCEIRO_ID" --conexao "$CONEXAO_ID" --competencia 2026-03
```

O comando exige a integração ligada e a credencial do app Finanças configurada no ambiente privado. O cadastro deve identificar o app homologado, a conexão de produção ativa e a permissão Financial da marca como autorizada ou ativa. O worker obtém um token emitido a partir do registro da autorização e da configuração vigente do app, confirma o ID externo no detalhe da loja na API Merchant e usa a mesma credencial para percorrer as páginas de Financial Events v3.

O recibo de uma consulta paginada identifica a origem por hash, a competência, o intervalo, a data da leitura e as quantidades de páginas e eventos. `impactoCentavos` soma, com sinal, os valores em BRL que o iFood marcou com impacto no repasse. A API pode devolver eventos com valor e sem moeda. Nesse caso, o recibo comprova a leitura e registra a pendência da soma. Uma resposta vazia, parcial ou incompatível mantém o valor indisponível. O código `0` e `registroERP: CONFIRMADO` indicam que o ERP guardou a evidência da competência. Código `1` indica leitura inconclusiva, falha ou registro sem confirmação. Código `2` indica impedimento de configuração ou autorização local.

**Coleta mensal automática (decisão de 10/12/2026).** O próprio worker roda a mesma conferência para todas as conexões candidatas: iFood de produção, conexão e loja ativas, marca ativa quando a conexão é de uma marca, permissão Financial autorizada ou ativa, de parceiro ativo fora da homologação e com o módulo de integração liberado. A partir do dia 8 de cada mês (São Paulo), ele lê o mês anterior e olha de novo a cada 6 horas. A espera até o dia 8 deixa entrar lançamentos que o iFood registra com atraso. Uma competência com recibo confirmado não é lida de novo. Sem recibo, cada conexão tem no máximo uma tentativa por dia, contada só dentro do mesmo processo, de modo que um deploy recomeça a contagem. A rotina usa uma trava de sessão no banco para que um único worker colete por vez. O comando manual acima não usa essa trava: rodado ao mesmo tempo, pode deixar duas observações da mesma competência, sem lançamento. No log do worker (`financial-mensal`), `coletada` e `sem-posse` (outro worker está coletando) saem como informação; `recusada`, `inconclusiva`, `falha-parceiro` e `falha` saem como aviso. O log traz estado, motivo e quantidade de eventos, nunca valores. Cada tentativa também fica registrada no ERP, sem valores, e a mesa de fechamento mostra a última de cada conexão na competência, com data, resultado e motivo (decisão 544). Se esse registro falhar, `tentativa-nao-registrada` sai como aviso e a coleta segue. Uma competência que ficar sem recibo até o fim do mês seguinte só é lida pelo comando manual.

Em **Integrações → Conferência financeira do iFood**, selecione a unidade e a competência. Em **Leituras da API Financial Events**, localize a conexão da marca e confira a data da observação, as páginas, os eventos e a disponibilidade do valor. Registre a conferência na linha da marca e do aplicativo no plano operacional. Os recibos de arquivos mensais têm histórico próprio. O fechamento mensal no ERP continua dependendo das demais fontes de conciliação e da conferência de cobertura do período. [Guia oficial de Financial Events](https://developer.ifood.com.br/es-CO/docs/guides/modules/financial/api-financial-events)

## Conferir repasses por apuração

Para uma conexão e uma competência já coletadas, execute no worker somente com autorização para a nova consulta. A rotina mensal não chama este comando.

```sh
. ./scripts/exportar-segredos.sh
node --import tsx scripts/integracao-apuracoes-financial.ts --grupo "$GRUPO" --loja "$LOJA_ID" --conexao "$CONEXAO_ID" --competencia "$COMPETENCIA"
```

Informe o slug do grupo, os IDs internos da loja e da conexão iFood e o mês. A conexão pode estar vinculada diretamente à loja ou a uma marca ativa. Se não houver marca interna, o recibo precisa ter marca nula e pertencer à mesma conexão da loja. O comando usa a trava mensal e a autorização vigente. Exige recibo da mesma origem, aplicativo e revisões. Verifica as contagens de páginas e eventos, o que não comprova que cada linha histórica permaneceu idêntica. Mudança nas contagens, na credencial ou na origem e falhas de API interrompem a conferência sem publicar totais parciais. O cache técnico de autenticação pode ser renovado. Não são gravados corpos das respostas, recibos, tentativas, receitas ou baixas.

- A conferência agrupa por `period`. Eventos sem período impedem atribuir o saldo integral. Períodos sobrepostos ou fora da competência não geram consulta a Settlements.
- Para cada intervalo elegível, confronta a soma com sinal dos eventos com impacto no repasse com o saldo `balance` pela data de cálculo. Não adiciona os títulos ao saldo. Exige recebedor identificado, mesmo produto, consolidação exclusiva da origem, grupo da apuração e comprovação de BRL em cada fonte.
- A saída mostra apenas datas, contagens e estados. `IGUAL`, `EVENTOS_MAIOR` e `SALDO_MAIOR` descrevem a relação aritmética observada. `BLOQUEADA` informa as pendências. O êxito técnico não comprova fechamento, cobertura integral do mês ou crédito bancário.
- A página de Events ou `amount.currency` deve confirmar BRL para cada valor com impacto. Moeda explícita divergente na página, evento ou valor interrompe a leitura. A moeda apenas no evento ou no CSV não libera a soma dos eventos. O pacote manual v1 também exige essa confirmação antes de gravar as somas. Os recibos históricos permanecem inalterados.

## Contrato local de simulação, versão 1

Recorte das INT-2.2/2.3: domínio, normalização monetária e comparação pura de eventos com impacto no repasse versus liquidação. Não encerra as INT-2.2–2.4, nem a integração Financial.

O comparador aceita entradas com `origem: SIMULACAO`. Os leitores v3 recebem o JSON do contrato de cada operação. O comando local exercita ambos os formatos de envelope com respostas sintéticas e identifica a saída como simulação.

O comparador opera em memória. As consultas v3 usam o transporte injetado pelo chamador, e a demonstração fornece respostas em memória. O acesso por loja, a homologação e a conciliação operacional dependem de etapas próprias.

## Autoridade e fontes

O plano vigente autoriza esta construção independente e estabelece tolerância de **0,01%**. A independência técnica não libera chamadas reais, homologação ou produção.

- [Financial Events — guia oficial](https://developer.ifood.com.br/es-CO/docs/guides/modules/financial/api-financial-events): o conteúdo oficial indexado descreve `amount.value` textual, sinal de crédito/débito, `hasTransferImpact` e paginação própria `page/size/hasNextPage`.
- [Homologação Financial — guia oficial](https://developer.ifood.com.br/en-US/docs/food/guides/modules/financial/homologation): cada API tem seus dados e critérios; integração parcial não representa homologação completa.
- [Reconciliation — guia oficial](https://developer.ifood.com.br/es-CO/docs/guides/modules/financial/api-reconciliation/): distingue lançamentos com impacto e apresenta um exemplo com tolerância fixa de R$ 0,01. Esse exemplo não substitui a tolerância percentual do plano FlowFoods.

Na primeira consulta de 10/11/2026, os guias diretos retornaram 403. O PR49 usou o conteúdo oficial indexado para o domínio de simulação. Na consulta seguinte, a referência de API do portal abriu no navegador. Foram inspecionados os parâmetros, o exemplo e o modelo expandido da resposta 200 das operações Financial Events e Settlements na versão 3.0. O recorte implementado está em [Leitura do Financial v3](#leitura-do-financial-v3).

## Entradas normalizadas da simulação

Ambas as fontes exigem `origem: SIMULACAO`, `versao: 1`, identidade e cobertura. Objetos são estritos: campos desconhecidos e metadados obrigatórios ausentes são recusados.

| Campo | Contrato local |
| --- | --- |
| Identidade | `parceiro`, `loja`, `merchant`, `produto`, `competencia` (YYYY-MM) e `moeda: BRL`. Identificadores sintéticos com letras, números, `_` ou `-`, até 120 caracteres. |
| Cobertura | `estado: COMPLETA / INCOMPLETA / AUSENTE`, `apuracao: ENCERRADA / PENDENTE`. Declarações do cenário; não são deduzidas da quantidade de linhas ou igualdade dos totais. |
| Eventos | `natureza: EVENTOS_FINANCEIROS`, array `eventos`; cada ocorrência exige `nome`, `gatilho`, `impactoNoRepasse` booleano ou null, e `valorReais` textual ou null. |
| Liquidação | `natureza: LIQUIDACAO`, `valorReais` textual ou null. Venda, recebível, repasse previsto e crédito bancário não são tipos intercambiáveis. |

`AUSENTE` exige array vazio nos eventos ou valor null na liquidação. Array vazio com cobertura explicitamente completa e apuração encerrada tem soma zero; array vazio por ausência nunca tem esse significado. A cobertura futura precisará demonstrar identidade, período, todas as páginas e maturidade da apuração; paginação completa isoladamente não prova período financeiro encerrado.

O cenário simulado acima não fornece identificador de lançamento. Cada ocorrência permanece distinta, mesmo com nome, gatilho e valor iguais. A leitura de Financial Events v3 confere o identificador quando presente, conforme detalhado abaixo.

## Dinheiro e comparação

`decimalFinancialEmCentavos` aceita decimal textual assinado com ponto, sem espaços, expoente, vírgula, sinal `+` ou zeros inteiros à esquerda. Converte diretamente para `bigint`. Frações além de duas casas só são aceitas quando todas as casas extras são zero (`1.2300` → 123 centavos); `1.005` é recusado sem arredondar. Null/ausência não entram nessa função: os normalizadores conservam null.

Limites defensivos locais: 80 caracteres por valor decimal e 10.000 eventos por cenário. Não são limites da API, teto comercial ou declaração de retenção. Não se usa o parser monetário numérico de Analytics. O comparador não calcula taxas. O leitor de antecipações preserva o percentual informado pelo provedor.

Somente eventos com impacto explicitamente `true` são somados. `false` exclui o evento do repasse e preserva seu valor ausente, se houver. Impacto null ou valor null em evento com impacto tornam o total inelegível. Nomes futuros não são classificados por inferência.

Para uma comparação elegível, ambas as identidades devem coincidir, as coberturas devem estar completas e as apurações encerradas. Cada fonte incompleta/pendente retorna total elegível null; nunca apresenta soma parcial como total conciliável. Diferença só é emitida quando não houver pendência.

```text
diferença = eventosComImpactoCentavos − liquidacaoCentavos
compatível se abs(diferença) × 10000 ≤ abs(liquidacaoCentavos)
```

**A referência `abs(liquidação)` é hipótese técnica explícita desta simulação, a confirmar antes de adaptar dados reais. Não é política oficial iFood nem decisão financeira nova.** O resultado expõe `baseConfirmadaParaDadosReais: false`. Não há piso de um centavo. Liquidação zero exige diferença zero; valor negativo usa a magnitude da liquidação. A comparação inteira evita arredondar a tolerância.

Exemplo: liquidação de R$ 10.000,00 aceita diferença de R$ 1,00 e rejeita R$ 1,01. Para liquidação de R$ 1,00, diferença de R$ 0,01 é rejeitada.

## Saída e limites

`conciliarFinancialSimulado` retorna origem/versão, as duas identidades, política, contagem de ocorrências, totais elegíveis em `bigint` ou null e estado `COMPATIVEL`, `DIVERGENTE` ou `PENDENTE`. A diferença mantém o sinal eventos menos liquidação. Motivos distinguem identidade, cobertura, apuração, impacto e valor ausente. Erros estruturais são exceções com código e mensagem fixa, sem conteúdo da entrada.

Saída em `bigint` não é JSON serializável diretamente. Um consumidor futuro precisa de contrato explícito de serialização, sem converter valores grandes para Number.

O plano de implementação fornecido registra uma diferença a confirmar nos futuros adaptadores: Sales por criação da venda e liquidações por apuração. Isso não foi revalidado integralmente nos contratos atuais nesta entrega. Não comparar períodos recentes só porque compartilham datas aparentes. Este contrato exige competência explícita e deixa apuração pendente sem concluir. Não altera preço, custo, taxa configurada, estimativa, receita, recebível, repasse, crédito bancário ou período do ERP.

Para avançar à conciliação com dados reais, comprovar moeda, escopo do merchant, produto, cobertura temporal e encerramento da apuração para as duas fontes. Confirmar também a base percentual. A aquisição do arquivo de Reconciliation tem contrato próprio. TEST oficial, homologação e autorização por loja seguem etapas específicas do plano.

## Leitura do Financial v3

As consultas recebem o transporte do chamador. O comando `npm run integracao:financial-simular` percorre duas páginas de eventos, uma liquidação, uma antecipação e duas páginas de vendas. Também solicita um relatório mensal de conciliação, acompanha sua geração e confere um CSV.gz sintético vinculado ao protocolo. Os cenários usam respostas em memória. A saída JSON serializa centavos como strings de inteiros. [Referência oficial Financial v3.0](https://developer.ifood.com.br/es-CO/docs/references#financial)

| Operação GET em `/financial/v3.0/merchants/{merchantId}` | Consulta e resposta observadas |
| --- | --- |
| `/financial-events` | O adaptador informa `beginDate`, `endDate`, `page` a partir de 1 e `size=100`. O intervalo inclui até 33 datas civis. A referência também documenta o filtro opcional `idSaldo`. O modelo `FinancialEventsResponse` exige `page`, `size`, `hasNextPage` e `financialEvents`. O leitor confere os metadados da página solicitada e conserva as ocorrências. |
| `/settlements` | A consulta informa o par de datas de pagamento (`beginPaymentDate/endPaymentDate`) ou de apuração (`beginCalculationDate/endCalculationDate`). O modelo `ListTransferResponse` exige `beginDate`, `endDate`, `merchantId`, `balance` e `settlements`. O leitor verifica o merchant e as datas retornadas. |
| `/anticipations` | Por apuração, usa `beginCalculationDate/endCalculationDate`. Por pagamento antecipado, usa `beginAnticipatedPaymentDate/endAnticipatedPaymentDate`. O modelo `ListAnticipationsResponse` exige `beginDate`, `endDate`, `merchantId`, `balance` e `settlements`. O leitor confere o merchant e o intervalo devolvidos. |
| `/sales` | Informa `beginSalesDate`, `endSalesDate` e `page`, a partir de 1. O modelo `ListSalesResponse` exige as duas datas, `page`, `size`, `sales`, `total` e `pageCount`. O tamanho da página é informado pelo provedor na resposta. |

Nas quatro operações, o schema expandido apresenta um objeto. O exemplo 200 da mesma referência envolve esse objeto em uma lista. Os leitores identificam as duas representações e aceitam uma lista com exatamente um envelope. Uma lista vazia ou com vários envelopes produz erro de contrato. Cabe confirmar a forma retornada no ambiente TEST para cada consulta.

Nos eventos, `amount.value` é texto decimal assinado e `hasTransferImpact` indica impacto no repasse. Competência e período conservam o significado recebido. A página final encerra a navegação da consulta. Moeda e encerramento do mês exigem evidência adicional.

Em 17/12/2026, o [esquema da resposta 200 de Financial Events v3](https://developer.ifood.com.br/pt-BR/docs/references#operations-Conciliation-listFinancialEvents) descrevia `financialEvents[].id` como UUID único do lançamento, sem marcá-lo como obrigatório. O exemplo omitia esse campo. A referência `reference.id` pode identificar um pedido com vários lançamentos.

Na consulta e no pacote mensal, cada leitura de uma loja mantém um conjunto temporário de UUIDs, limitado pelo total de linhas permitido. Um UUID repetido em qualquer página, inclusive com outra capitalização, valor ou impacto, interrompe a leitura inteira antes do recibo e do confronto com liquidações. Um campo presente fora do formato UUID, inclusive nulo, também invalida a leitura. Sem o campo, o leitor preserva cada ocorrência e não consegue comprovar ausência de reenvio. Os IDs não entram no resultado nem são compartilhados entre leituras. Recibos existentes permanecem inalterados.

Em Settlements, `balance` e `amount` são números JSON. O leitor usa o literal numérico original antes de calcular centavos em `bigint`. Aceita decimais e notação exponencial quando representam exatamente centavos. Subcentavos significativos e valores além dos limites locais produzem erro. Campos opcionais sem valor permanecem nulos. O exemplo apresenta títulos diretos e grupos por datas de apuração com títulos em `closingItems`. A saída preserva saldo, grupos e títulos separadamente. O resumo de `consolidatedMerchants` indica se o envelope inclui outras lojas. A projeção descarta detalhes bancários, documentos e identificadores de transação.

Para Events, Settlements e Anticipations, HTTP diferente de 200 encerra a consulta com erro. O tratamento específico do 204 em Sales está abaixo. Falha de transporte, escopo divergente e paginação incompatível impedem usar o resultado. O cliente só devolve a lista de eventos depois da última página. Há limites locais de 2 MiB por resposta e 32 níveis JSON. Para a consulta que retém toda a lista de Events, o limite é de 100 páginas de 100 eventos. A coleta mensal de produção processa uma página por vez e mantém apenas contagem, soma em centavos e pendências entre as páginas. O limite local desse caminho é de 1.000 páginas de 100 eventos. A janela de chamadas é compartilhada entre marcas no processo. A rotina somente registra o recibo depois de validar a última página sem continuação e reconfirmar a origem. Continuação após o limite gera `limite-paginas-eventos`. Uma página vazia inconsistente gera `paginacao-inconclusiva`, código que antes também podia indicar o limite. Nenhum desses erros confirma a leitura ou autoriza gravar um total parcial. A falta de moeda comprovada impede divulgar a soma mesmo quando há recibo. O leitor conserva a precisão numérica com o contexto de origem de `JSON.parse`, disponível no Node 22 utilizado pelo projeto.

O registro de um título `SUCCEED` descreve o estado enviado pelo provedor. A comparação com crédito bancário depende da evidência desse crédito. A [conciliação mensal com Settlements](#conciliação-mensal-com-settlements) usa evidência sintética para vincular o saldo do envelope ao recorte de eventos.

### Antecipações

Em `settlements[].closingItems[]`, cada título conserva seu tipo, estado, datas original e antecipada e os valores informados. `originalPaymentAmount`, `anticipatedPaymentAmount` e `feeAmount` são valores monetários e seguem a conversão exata para centavos. `feePercentage` é um percentual. A saída `taxaPercentual` preserva sua representação numérica original em texto, inclusive casas decimais e notação exponencial. Na simulação, a taxa de R$ 0,10 resulta em `taxaCentavos: "10"` e o percentual de 0,125% em `taxaPercentual: "0.125"`.

A ausência de um valor fica explícita. Um grupo com lista vazia é distinguível de um grupo que omitiu os títulos. Saldo, grupos e valores dos títulos permanecem separados. O merchant do envelope identifica a consulta. A atribuição contábil do saldo a uma loja e a um produto depende de evidência adicional de consolidação e moeda. O cálculo de uma taxa efetiva depende da confirmação de sua base. Cada título conserva as datas do provedor, mesmo quando o período da consulta se refere a outra dimensão.

A consulta lê uma resposta e informa `cobertura: "NAO_COMPROVADA"`. A referência v3 apresenta filtros de datas. O guia de homologação exige paginação e suporte a D+1 e D+7. O comportamento de paginação, a cobertura do período e os dois regimes aguardam verificação em TEST. [Critérios oficiais de homologação](https://developer.ifood.com.br/en-US/docs/food/guides/modules/financial/homologation)

### Vendas

O cliente informa `page=1` na primeira chamada e segue até `pageCount`, conforme a [referência versionada Financial v3.0](https://developer.ifood.com.br/es-CO/docs/references#financial). O [guia de Sales](https://developer.ifood.com.br/en-US/docs/food/guides/modules/financial/api-sales) descreve zero como padrão. A consulta usa explicitamente a convenção da operação v3. A verificação no ambiente TEST deve registrar a primeira página efetivamente retornada.

O cliente confere a página recebida, o período e os totais informados. Exige localmente `id` e `merchant.id` em cada venda para detectar repetições e conferir a loja. O tamanho pode variar entre páginas. Antes de devolver a lista, verifica se a quantidade de IDs distintos coincide com o total da consulta. O número curto do pedido aceita texto e inteiro JSON conforme os formatos documentados. Na saída ele é texto, preservando os zeros à esquerda enviados pelo provedor.

O guia define os filtros como datas civis no fuso da loja e descreve `createdAt` como instante de criação em UTC. A consulta encaminha as datas solicitadas e o leitor preserva o instante recebido. A correspondência por competência com as liquidações, inclusive em viradas de dia, depende da apuração de cada fonte.

O leitor mantém separados os componentes de `saleGrossValue`, o saldo de `billingSummary.saleBalance`, os lançamentos de `billingEntries` e os métodos de pagamento com valor, moeda e responsável. O schema descreve os valores monetários como textos decimais e o exemplo também traz números JSON. O leitor converte as duas formas em centavos exatos e conserva os opcionais ausentes. O saldo da venda e a responsabilidade pelo pagamento exigem evidência própria para conciliá-los com um crédito bancário.

Uma leitura 200 coerente devolve a lista e o total informado. Um 204 vazio, mesmo em página intermediária, devolve `INCONCLUSIVO_204` e o número da página, sem lista nem total. A referência da operação documenta 200 e 400. O significado do 204 observado anteriormente aguarda confirmação em TEST. A simulação conta as duas datas extremas na janela máxima de 90 dias documentada pelo guia. Os limites de 100 páginas e 10.000 ocorrências somadas entre vendas, lançamentos e formas de pagamento são locais. O fim da paginação comprova apenas que foram lidas as páginas declaradas pelo provedor.

### Protocolo de conciliação mensal

O cliente envia um único POST a `/merchants/{merchantId}/reconciliation/on-demand` com `competence` no formato `YYYY-MM`, conforme a operação v3. O exemplo de código do guia usa `competencia`. A referência ilustra HTTP 200 com `requestId`, loja e competência. O guia ilustra HTTP 202 com o identificador. O cliente vincula o protocolo à loja e ao mês solicitados e confere os campos de identificação quando retornam. Trata o identificador como texto opaco e admite localmente até 128 caracteres não reservados de URL, exceto os segmentos `.` e `..`. [Referência Financial v3](https://developer.ifood.com.br/es-CO/docs/references#financial) · [Guia de Reconciliation On-Demand](https://developer.ifood.com.br/en-US/docs/food/guides/modules/financial/api-reconciliation-ondemand)

HTTP 409 indica uma solicitação recente. A referência mostra código e mensagem. O guia também usa `lastRequestId`. O cliente só reutiliza um protocolo conhecido para a mesma loja e competência. Quando o servidor informa outro identificador ou falta um protocolo conhecido, o resultado é `CONFLITO_SEM_PROTOCOLO`. O chamador pode retomar um protocolo por GET. O guia associa a janela de seis horas à repetição do **POST**. [Guia de solicitação](https://developer.ifood.com.br/en-US/docs/food/guides/modules/financial/api-reconciliation-ondemand)

O primeiro GET é imediato. HTTP 202 e os estados `created` e `enqueue` em HTTP 200 indicam processamento. A referência usa `processed` e um endereço HTTPS em `downloadPath` no exemplo ou `filePath` no modelo. O guia usa `downloadUrl`. O leitor verifica a disponibilidade do arquivo e devolve somente o estado e os dados do protocolo. Para `error`, reconhece as mensagens documentadas que declaram ausência de lançamentos. Outros erros ou representações incompatíveis interrompem a consulta. HTTP 404 indica protocolo indisponível. O provedor não apresenta data de conclusão nesses exemplos. [Referência Financial v3](https://developer.ifood.com.br/es-CO/docs/references#financial) · [Guia de consulta](https://developer.ifood.com.br/en-US/docs/food/guides/modules/financial/api-reconciliation-ondemand)

O guia recomenda uma espera inicial de 30 segundos, teto de 60 segundos e janela de 30 minutos. O texto sugere mudar o intervalo após cinco tentativas. Adotamos o exemplo de código do mesmo guia, que aumenta a espera por um fator de 1,5 até o teto (30, 45 e depois 60 segundos). Se a próxima consulta ultrapassar ou atingir a janela, o resultado continua `PROCESSANDO` e conserva o protocolo para retomada. No comando de simulação o relógio de espera é fictício. A disponibilidade do relatório comprova apenas a geração. A leitura do CSV compactado, sua cobertura por competência, o fechamento da apuração e a comparação com os eventos financeiros têm validação própria. [Exemplo de acompanhamento](https://developer.ifood.com.br/en-US/docs/food/guides/modules/financial/api-reconciliation-ondemand#check-status-with-polling)

### Leitura do CSV.gz simulado

O chamador entrega os bytes e o protocolo do arquivo em memória. O leitor exige que o acompanhamento esteja `DISPONIVEL` e confere o identificador da solicitação, a loja e a competência. A validação de cada lançamento usa `loja_id` e `competencia`. O arquivo aceita colunas em qualquer ordem e admite colunas adicionais. Cabeçalhos duplicados, campos obrigatórios ausentes, registro com largura diferente e divergência de escopo causam erro. O formato local usa UTF-8, aceita BOM, separa colunas com ponto e vírgula e admite campos entre aspas com separadores, aspas duplicadas e quebras de linha. [Guia oficial do arquivo On-Demand](https://developer.ifood.com.br/pt-BR/docs/food/guides/modules/financial/api-reconciliation-ondemand)

O ensaio recebe dois totais independentes, a quantidade de registros de dados e a quantidade de pedidos distintos com `pedido_associado_ifood` preenchido. Cada lançamento conta uma vez, inclusive um ajuste sem pedido. Um pedido repetido conta uma vez no segundo total. O guia menciona totalizadores, mas o modelo público do GET não apresenta os campos correspondentes. Os nomes, a origem e a definição exata desses totais no ambiente oficial precisam de confirmação. Os totais do ensaio são fornecidos pelo cenário. Um total informado divergente causa erro. Um total ausente deixa a integridade `PARCIAL`. [Referência oficial do GET](https://developer.ifood.com.br/pt-BR/docs/references#operations-Conciliation-fetchReconciliationFileOnDemand)

A soma usa o sinal de `valor` e a conversão decimal exata em centavos. O ensaio inclui lançamentos com `impacto_no_repasse` igual a `SIM` e exclui os marcados `NAO`. Impacto vazio, arquivo sem lançamentos ou contagens incompletas deixam a soma indisponível. Na demonstração há três lançamentos e um pedido distinto. O crédito de R$ 30,00 e o débito de R$ 3,00 somam R$ 27,00 com impacto.

Os limites locais são 2 MiB compactados, 8 MiB descompactados, 100 mil lançamentos, 128 colunas e 65.536 unidades UTF-16 por campo na representação CSV interna às aspas. A integridade das contagens descreve apenas o arquivo recebido. A atualização do relatório inclui lançamentos até o dia anterior e uma semana de segunda a domingo fica completa na terça-feira. Para comparar a competência com Financial Events, ainda é preciso demonstrar cobertura e fechamento das duas fontes. [Periodicidade do relatório](https://developer.ifood.com.br/pt-BR/docs/food/guides/modules/financial/api-reconciliation-ondemand)

### Comparação mensal do arquivo com Financial Events

A simulação compara o total do arquivo conferido pelo leitor acima com os eventos da mesma loja, competência, produto e moeda. O identificador da loja vem do protocolo do arquivo e da consulta paginada. Cada evento precisa informar a competência e o produto do cenário. Quando o evento informa outra loja como recebedora, a comparação fica pendente. A projeção conserva somente o indicador de divergência. A competência do evento governa sua atribuição ao mês. O período de apuração de uma ocorrência pode atravessar a virada do mês. [Guia Financial Events](https://developer.ifood.com.br/es-CO/docs/guides/modules/financial/api-financial-events)

O cenário fornece evidência separada para cada fonte. A do arquivo identifica o protocolo e a dos eventos identifica a consulta. Ambas informam o produto, a moeda, a cobertura e o encerramento da apuração. Produto do arquivo e moeda são declarações sintéticas vinculadas à fonte. A consulta deve abranger o mês civil inteiro. Mesmo quando todas as páginas chegaram e os totais coincidem, uma semana de consulta ou uma apuração em aberto deixa a comparação pendente.

A diferença em centavos é **eventos com impacto menos arquivo com impacto**. A soma preserva todas as ocorrências e seus sinais. Com fontes comparáveis, zero produz `COINCIDENTE` e qualquer diferença produz `DIVERGENTE`. Um mês comprovadamente completo e encerrado pode ter zero eventos ou um arquivo com zero lançamentos e zero pedidos confirmados pelas contagens externas. A ausência da fonte mantém a comparação pendente.

O resultado descreve a igualdade dos totais do relatório e dos eventos. O critério de 0,01% documentado para liquidações continua no comparador de liquidação. Em `PENDENTE`, os motivos são informados e ambos os totais comparáveis e a diferença ficam nulos.

O comando `npm run integracao:financial-simular` exercita três cenários independentes de fevereiro de 2026. O relatório mensal soma R$ 27,00. Eventos de R$ 27,00 no mês fechado resultam em zero centavo de diferença. Eventos de R$ 27,01 resultam em mais um centavo. A consulta de uma semana continua pendente mesmo somando R$ 27,00. Os cenários usam dados em memória e conservam o resultado financeiro do ERP.

### Conciliação mensal com Settlements

O comando local compara duas consultas independentes, Financial Events e Settlements por data de apuração. O cenário declara parceiro, loja, merchant, produto, competência e moeda. Cada fonte recebe sua própria evidência de cobertura do mês e de encerramento da apuração, vinculada à consulta que a produziu. A evidência de Settlements declara também que o saldo do envelope corresponde integralmente a essa identidade. A data de pagamento de um título pode cair em outro mês.

O comparador confere a lista de lojas consolidadas e o produto dos títulos. Uma lista que identifica outra loja, ou que não permite confirmar a loja exclusiva, deixa o resultado pendente. Um grupo com datas de apuração que atravessam a virada do mês também fica pendente. O guia de Reconciliation ilustra que a mesma semana pode conter lançamentos de duas competências. Nesses casos, os totais elegíveis e a diferença são nulos. O valor de referência no cenário elegível é o `balance` do envelope, usado uma única vez. Os títulos preservam seus valores e estados próprios. [Referência Financial v3](https://developer.ifood.com.br/es-CO/docs/references#financial) · [Exemplo de semana dividida entre competências](https://developer.ifood.com.br/es-CO/docs/guides/modules/financial/api-reconciliation/)

A diferença é **eventos com impacto menos saldo da liquidação**, em centavos inteiros. A política já usada na simulação de liquidação admite diferença absoluta de até 0,01% do módulo do saldo. Com saldo sintético de R$ 10.000,00, R$ 10.001,00 de eventos ficam no limite e R$ 10.001,01 ultrapassam o limite em um centavo. O terceiro cenário envia o mesmo saldo em uma consulta consolidada com outra loja e registra a pendência. A atribuição do saldo e a base percentual para dados reais dependem de verificação no ambiente oficial.

### Taxa configurada e taxa cobrada por loja e competência

O simulador compara a comissão do pedido (`ORDER_COMMISSION`) e a taxa do pagamento (`PAYMENT_TRANSACTION_FEE`) separadamente. Para cada ocorrência, lê o percentual declarado em `billing.feePercentage`, a base em `billing.baseValue` e o movimento assinado em `amount.value`. Uma venda pode ter bases diferentes para as duas taxas. [Guia Financial Events](https://developer.ifood.com.br/es-CO/docs/guides/modules/financial/api-financial-events)

O cadastro `CanalConfig` guarda comissão e taxa de pagamento em pontos-base por parceiro e canal. Na simulação, cada retrato da configuração identifica a loja, o merchant, o produto, a moeda, a competência e as datas de vigência. A fixture atesta a equivalência entre a base contratual de cada tipo e a base do evento. O mês precisa ter cobertura completa e apuração encerrada, com vigências identificáveis em todos os dias. Uma alíquota configurada de 0% é um valor válido. Uma linha criada só para a meta de CMV deixa a taxa pendente.

Na venda, o cenário informa o dia contratual ou atesta que o período inteiro do evento pertence à mesma regra. Se a taxa mudar durante esse período, é preciso identificar o dia aplicável à ocorrência. Para um estorno, o cenário precisa identificar o dia da venda original. Um cálculo que produz fração de centavo fica pendente até haver uma regra de arredondamento comprovada.

A diferença é o movimento cobrado menos o movimento previsto, ambos com o sinal do extrato. Um débito extra de R$ 1,00 aparece como −100 centavos. O percentual e o valor em dinheiro precisam coincidir em cada ocorrência. Duas divergências que se compensam no total continuam visíveis. O resultado por tipo informa os motivos de pendência e preserva o diagnóstico da outra taxa quando ela é comparável.

Em `npm run integracao:financial-simular`, fevereiro de 2026 tem uma comissão de 12% sobre R$ 100,00 e uma taxa de pagamento de 3,2% sobre R$ 50,00. Os débitos de R$ 12,00 e R$ 1,60 conferem. No segundo cenário, a comissão cobrada sobe a 13% e os R$ 13,00 debitados excedem o previsto em R$ 1,00. Os outros dois cenários demonstram uma comissão sem base e um mês sem histórico de vigência. Todos os valores e vínculos comerciais são fictícios.

### Conferência mensal do custo da antecipação

A simulação consulta `/anticipations` pelo mês civil de apuração. Cada título conserva o grupo de origem, o estado do pagamento, as datas original e antecipada e os respectivos valores. A data original pode cair no mês seguinte. Um grupo que atravessa duas competências precisa de evidência adicional para que seu custo seja atribuído a uma delas. O cenário confirma separadamente a cobertura, o fechamento da competência e o vínculo dos títulos com parceiro, loja, merchant, produto e moeda. O saldo do envelope continua disponível no leitor.

Em cada título `SUCCEED`, a conferência em reais compara `feeAmount` com `originalPaymentAmount − anticipatedPaymentAmount` quando a taxa é o único desconto atestado. Para conferir `feePercentage`, o cenário fornece a base usada naquela ocorrência. O percentual efetivo é `100 × taxa em centavos / base em centavos`. Uma base ausente ou igual a zero deixa a conferência percentual pendente. A taxa declarada e a verificação em reais continuam visíveis. Quando a aplicação do percentual declarado produz uma fração de centavo, a confirmação monetária desse percentual depende da regra de arredondamento do provedor. [Critérios do iFood para Anticipations](https://developer.ifood.com.br/en-US/docs/food/guides/modules/financial/homologation)

O resultado mantém os diagnósticos por título. Uma antecipação `FAILED` aparece entre as ocorrências e fica fora do custo realizado. Para títulos comparáveis, o percentual efetivo do mês usa a soma das taxas e a soma das bases comprovadas. A conferência conserva a razão exata. O resumo em português usa uma casa decimal apenas para exibir o percentual mensal.

Em `npm run integracao:financial-simular`, dois títulos de fevereiro antecipam R$ 800,00 e R$ 200,00. Os valores líquidos são R$ 796,00 e R$ 196,00. Com as bases dos dois títulos atestadas no cenário, as taxas de 0,5% e 2% somam R$ 8,00, ou 0,8% de R$ 1.000,00. O comando também demonstra a ausência de base em um título, um desvio de um centavo no líquido e um percentual declarado divergente. Os campos originais e antecipados vêm do mesmo título de Anticipations. O cruzamento com títulos de Settlements, a base comercial real, a paginação e os regimes D+1/D+7 dependem de verificação no ambiente oficial.

### Download do CSV.gz de conciliação simulado

Para salvar uma cópia do relatório fictício de fevereiro de 2026, indique um diretório existente ao simulador. A publicação atômica do arquivo usa um link físico no mesmo diretório, disponível em sistemas de arquivos como NTFS e ext4.

```sh
npm run integracao:financial-simular -- --exportar-conciliacao ./relatorios
```

O comando usa o mesmo cenário de solicitação e acompanhamento do relatório mensal. Antes de gravar, confere a identidade do parceiro e da loja, o merchant, a competência, o produto, a moeda e o protocolo. O arquivo precisa estar disponível e passar pela leitura integral, com as contagens de lançamentos e de pedidos conferidas. A exportação preserva os bytes compactados originais, inclusive cabeçalho e colunas adicionais. A cobertura do mês e o fechamento dos valores continuam sujeitos às verificações de conciliação.

Ao concluir, o comando informa o caminho do arquivo `conciliacao-simulada-<merchant>-<competencia>.csv.gz`, o tipo `application/gzip`, o tamanho e o resumo do conteúdo. No exemplo são três lançamentos, um pedido distinto e R$ 27,00 com impacto no repasse. O nome final só aparece quando a escrita está completa. Se o arquivo já existir, seu conteúdo é preservado. Esta entrega usa transporte e bytes fictícios em memória. O fluxo operacional de disponibilização ao usuário está previsto na integração do ERP com o ambiente autorizado. [Guia iFood de Reconciliation On-Demand](https://developer.ifood.com.br/en-US/docs/food/guides/modules/financial/api-reconciliation-ondemand)

## Verificação

Execute `npm test -- ifood-financial-v3` para conferir os leitores e as consultas por transporte simulado. A suíte inclui precisão do JSON, paginação de vendas e eventos, antecipações e liquidações, conflitos de protocolo, divergência de loja e competência e retomada após o prazo de consulta. A demonstração pelo comando `integracao:financial-simular` usa as mesmas funções de consulta.

`npm test -- tests/ifood-financial-dominio.test.ts` executa os casos sintéticos: precisão, negativos, ausência, limites, identidade/origem, fontes não intercambiáveis, impacto, ocorrências iguais, cobertura/apuração, fronteira de 0,01%, zero, valor grande e imutabilidade. Não necessita de banco nem rede. Esses testes não aprovam o portão ERP nem demonstram integração ou operação real.
