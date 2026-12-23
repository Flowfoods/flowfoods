# DECISÕES — Caminho 3

Formato: data · decisão · alternativa · razão.

---

### 1. 2026-08-24 · Subtree isolado em `flowfoods/` dentro do `portal-bibi`

**Alternativas:** (a) construir dentro de `apps/`/`packages/` do Bibi;
(b) criar o repo `Flowfoods/portal-flowfoods` por conta própria; (c) não
escrever código e entregar só a auditoria.

**Razão:** (a) viola a parada de segurança #2 do próprio Master Prompt, que
nomeia o Bibi como território proibido — e mistura a base de leads de
concorrentes do empregador com o repositório do empregador. (b) criar
repositório é ação externa e irreversível, e o harness fixa o push em
`Flowfoods/portal-bibi`, branch `claude/rodolfo-barney-cadence-bc7dcy`. (c)
reduzir a entrega é decisão do Rodolfo, não minha.

O subtree fica fora do `pnpm-workspace.yaml` (`apps/*`, `packages/*`), então não
entra em build, lint, typecheck nem deploy do Bibi. Quando o repo próprio
existir, é um `git mv`. Ver `AUDITORIA_C3.md` #1.

---

### 2. 2026-08-24 · Luxon mantido, `America/Sao_Paulo` explícito em todo lugar

**Alternativa:** `Intl.DateTimeFormat` nativo, sem dependência.

**Razão:** o Master Prompt fixa Luxon na stack, e o subtree tem
`node_modules` próprio — o custo é zero para o Bibi. Toda data passa por
`setZone(TIMEZONE)`, inclusive a chave de dedup: às 22h de Brasília já é o dia
seguinte em UTC, e um dedup em UTC discordaria do `DailyCounter` justamente no
fim do expediente. Há teste para isso.

---

### 3. 2026-08-24 · Núcleo de domínio puro, com dependências injetadas

**Alternativa:** escrever direto contra Prisma, Redis e a Evolution.

**Razão:** o ambiente não tem nenhuma credencial (`AUDITORIA_C3.md` #2). Com
portas injetadas (`RepositorioOutbox`, `TransporteEvolution`, `PortasInbound`), o
motor inteiro roda em teste sem infra — e é o que permitiu entregar e **provar**
as regras invioláveis com o ambiente vazio. É também o que faz o dry-run poder
afirmar zero chamadas de rede em vez de prometer.

---

### 4. 2026-08-24 · Amostra mínima de 10 envios antes da taxa de entrega pausar o dia

**Alternativa:** aplicar o piso de 70% desde o 1º envio, ao pé da letra.

**Razão:** literal, a primeira mensagem que demora a confirmar entrega deixa o
dia em 0% e pausa tudo às 10h01, todo dia. O stop-loss viraria ruído e o Rodolfo
o desligaria — que é o pior desfecho possível para uma trava de segurança. As
outras duas causas (3 falhas consecutivas, instância fora do ar) continuam sem
amostra mínima, porque essas são inequívocas. Constante em
`regras.ts` (`STOP_LOSS.amostraMinimaEntrega`), com teste dos dois lados.

---

### 5. 2026-08-24 · Assinatura exigida no WhatsApp, dispensada no Instagram

**Alternativa:** exigir de todo texto, como diz a regra 3 de `mensagens.md`.

**Razão:** o próprio `mensagens.md` traz o template de Direct sem assinatura, e o
gate de F2 exige que todo o seed passe. O Instagram não é canal do Barney — a
plataforma bloqueia mensagem pré-preenchida, o fluxo é copiar/colar. Ver
`AUDITORIA_C3.md` #3.

---

### 6. 2026-08-24 · Duas correções contra o `montar_pacote.py`

**Alternativa:** porte 100% fiel, replicando os defeitos para portal e planilha
nunca discordarem.

**Razão:** os dois defeitos aparecem no texto que o dono do restaurante lê —
ângulo errado no Centro (#4) e traço órfão no nome (#5). Fidelidade a um defeito
visível ao cliente não vale a consistência. As duas divergências estão anotadas
no código, na auditoria e como patch pendente para o script, para a planilha
voltar a bater.

---

### 7. 2026-08-24 · Envio manual pula a janela, mas nunca o stop-loss nem os tetos

**Alternativa:** "Enviar agora" ignora todas as travas.

**Razão:** a janela protege o **destinatário** de receber fora de hora — o
Rodolfo é adulto e escolhe a hora dele. Teto, intervalo e stop-loss protegem o
**número**, e o WhatsApp não distingue mensagem manual de automática. A chave
geral (`disparoAtivo`) também vence o manual: chave geral que tem exceção não é
chave geral. Três testes cobrem isso.

---

### 8. 2026-08-24 · Opt-out enviesado para o falso positivo

**Alternativa:** casamento estrito, só quando a intenção for inequívoca.

**Razão:** falso positivo custa **um lead**; falso negativo custa denúncia no
WhatsApp, número queimado (2–3 semanas para aquecer outro) e exposição de LGPD.
Assimetria óbvia. Mitigação contra o excesso: palavra isolada ("não", "pare")
só conta quando é a mensagem inteira — senão "não sei, me manda mais info" viraria
saída. Testado nos dois sentidos.

---

### 9. 2026-08-24 · Opt-out e conflito checados antes de qualquer IA

**Alternativa:** classificar a intenção e deixar o modelo decidir a saída.

**Razão:** honrar a saída é obrigação legal e não pode depender de a Anthropic
estar no ar, de `ANTHROPIC_API_KEY` existir ou do orçamento diário. Por isso é
palavra-chave, determinística e testada. O modelo entra depois, para o que ele é
bom: classificar nuance e sugerir rascunho.

---

### 10. 2026-08-24 · Pausa do enrollment antes de tudo que pode falhar

**Alternativa:** processar tudo numa transação e pausar no fim.

**Razão:** o pior desfecho aceitável é "respondeu e ninguém classificou". O
inaceitável é o D+4 sair para quem já respondeu — queima o lead e queima o
número. Então a pausa não pode depender de nada falível. O retorno de
`processarResposta` expõe `passos` justamente para o teste **provar** a ordem, em
vez de confiar na leitura do código.

---

## Segunda rodada — no repositório do portal (2026-08-25)

### 11. 2026-08-25 · Worker em laço único, sem BullMQ e sem Redis

**Alternativa:** BullMQ + Redis, como o Master Prompt pede.

**Razão:** o teto é 30 mensagens por dia com no mínimo 120 s entre elas — um job
a cada 5 minutos, no pico. Fila distribuída nesse volume adiciona Redis,
serialização e modos de falha novos sem resolver problema nenhum. O contrato do
próprio prompt já condiciona o Redis dedicado a sobrar RAM na VPS (parada de
segurança #6), e a interface para o Dokploy é idêntica: um app `worker` de pé.
Se o volume mudar de ordem de grandeza, trocar o laço por BullMQ é local —
`dispararProximo` continua sendo a unidade de trabalho.

---

### 12. 2026-08-25 · Prisma 6, não 7

**Alternativa:** Prisma 7 com `prisma.config.ts` e driver adapter.

**Razão:** a 7 removeu `url = env("DATABASE_URL")` do schema e exige adapter +
arquivo de config. O contrato de env do Master Prompt é `DATABASE_URL`, e as
migrations rodam no boot do container (`prisma migrate deploy`) — caminho batido
na 6. Menos peça nova numa área que ainda não tem banco de verdade.

---

### 13. 2026-08-25 · O `/rodolfo` usa a marca do REPOSITÓRIO, não a do prompt

**Alternativa:** aplicar Syne e `#EA1D2C` como o Master Prompt manda.

**Razão:** o site no ar usa Playfair Display e `#b91c1c`. Uma área interna com
outra fonte e outro vermelho seria uma segunda marca dentro da mesma casa, e a
divergência é do site contra o prompt — não algo que o `/rodolfo` deva arbitrar.
Registrado como achado #4 e pendência 8. A assinatura das mensagens segue exata,
porque essa é regra de copy e tem teste.

---

### 14. 2026-08-25 · `apertar()` roda na leitura, não só na escrita

**Alternativa:** validar só no formulário de `/rodolfo/config`.

**Razão:** `Setting` é uma tabela como outra qualquer. Validar apenas na escrita
deixaria um `UPDATE` no Postgres passar por cima de todos os tetos. Apertando na
leitura, o valor efetivo é sempre o mais restritivo entre banco, rampa e
constante — venha de onde vier. Teste em `config.test.ts`.

---

### 15. 2026-08-25 · Dry-run automático quando a Evolution não está configurada

**Alternativa:** estourar exceção a cada tentativa de envio sem credencial.

**Razão:** o ambiente hoje não tem `EVOLUTION_API_URL`. Com dry-run automático,
o Rodolfo monta lote, roda a fila inteira e **lê cada mensagem renderizada**
antes de existir número conectado — que é exatamente o ensaio que o prompt pede
antes de ligar a chave. A tela e as ações dizem "SIMULADO" em toda resposta, para
não haver dúvida sobre o que aconteceu.

---

### 16. 2026-08-25 · A resposta manual do Inbox não passa pelo validador de template

**Alternativa:** aplicar as 8 regras também no texto que o Rodolfo escreve.

**Razão:** as regras de template existem contra disparo em série — mensagem
idêntica, promessa de gratuidade colada em 30 casas, prova social antes do
pedido. Uma resposta que ele leu e escreveu para uma pessoa específica não tem
esse risco, e um validador que recusasse "sem compromisso" numa conversa em
andamento seria atrito sem ganho. Os TETOS continuam valendo: a resposta passa
pelo `WhatsAppService` e conta contra o número como qualquer outra saída.

---

### 17. 2026-08-25 · Modo telefone pessoal: notificação suprimida sozinha

**Contexto:** o Rodolfo decidiu começar prospectando pelo próprio telefone. O
Master Prompt manda número dedicado ("nunca o pessoal"), mas a decisão é dele e
tem base técnica: `whatsapp-ban-prevention.md` classifica número pessoal antigo
como *mais* tolerante (200/dia) que chip novo (50/dia).

**Alternativa:** manter a notificação sempre, ou exigir uma env var extra para
desligá-la.

**Razão:** com um número só, `notificar()` mandaria mensagem do Rodolfo para o
Rodolfo. Não informa nada — a resposta do lead já chegou no aparelho dele — e
ainda gasta atividade do número, que é justamente o recurso escasso. Detectar é
melhor que configurar: o worker lê o `ownerJid` da instância e guarda em
`InstanceState.numeroProprio`; se bate com `RODOLFO_WHATSAPP` e não há
`EVOLUTION_NOTIFY_INSTANCE` separada, a notificação é suprimida.

Na dúvida (número desconhecido, Evolution fora do ar) **notifica** — perder um
aviso é pior que mandar um redundante.

O que NÃO mudou: a rampa e os 10 envios manuais continuam valendo. Eles não são
sobre aquecer o número, são sobre não acumular denúncia rápido — e denúncia é o
risco real aqui, não ban por número frio.

---

### 18. 2026-08-25 · `seo-schema.ts` passa a ler de `CONTACT_INFO`

**Alternativa:** corrigir só o Instagram, que era o que o Rodolfo confirmou.

**Razão:** ao abrir o arquivo para trocar o `@`, apareceram mais três valores
divergentes na mesma estrutura — LinkedIn (`rodolfo-flowfoods` contra
`rodolfo-cavalcante` do rodapé e do Master Prompt) e o domínio (`flowfoods.com.br`
em `@id` e `url`, contra `consultoriaflowfoods.com.br`, que é onde o site roda).

Todos são a mesma classe de defeito: dado de contato duplicado em dois arquivos,
divergindo com o tempo. Num JSON-LD isso é caro — `sameAs` e `url` são o que o
Google usa para casar a entidade com os perfis e o domínio. Corrigir um e deixar
os outros sabendo que estavam errados seria pior. Agora há uma fonte só.

---

### 19. 2026-08-26 · O Barney vai para a `master` — porque é onde o deploy mora

**Alternativa:** manter o Caminho 3 na branch e pedir para o Dokploy apontar
para ela.

**Razão:** enquanto eu desenvolvia, as outras frentes deram à `master` um CI
próprio ("Portão e deploy": lint, portão de conteúdo, tsc, testes, build →
webhook do Dokploy) e provaram, lendo a produção pelo runner do GitHub, que o
ar ainda serve o build de julho — falta a primeira subida pelo painel. Ou
seja: o único caminho de deploy que existe passa pela `master`. Branch parada
não deploya.

Como foi feito, na ordem que protege o site:

1. `origin/master` entrou NA branch primeiro; conflitos resolvidos e portão
   inteiro rodado ali (330 testes = 184 do Barney + 146 do Diagnóstico).
2. Arquivos do SITE ficaram com a versão da `master` (`constants.ts`,
   `seo-schema.ts`) — a F1 fez as mesmas correções que eu, melhor.
3. zod unificado na v4: o motor do Diagnóstico tinha UM zod-3-ismo
   (`errorMap`), adaptado em uma linha; os `z.record` deles já eram de dois
   argumentos, válidos nas duas versões. Os 146 testes deles validam que nada
   mudou de comportamento.
4. Vitest num config só (`vitest.config.mts`), com os dois `include` e fuso
   `America/Sao_Paulo`.
5. Só então `master ← branch` (merge `8b0b9aa`) e push.

**A trava que fez isso ser seguro:** o middleware ganhou o gate de banco —
sem `DATABASE_URL` no processo, todo `/rodolfo/*` responde **503 "em
configuração"** (testado em runtime nos dois modos). O app da produção não
tem banco hoje; quando este merge subir, o site continua idêntico e a área
privada degrada com honestidade em vez de estourar 500. Ligar o banco no
painel desliga o gate sozinho, sem redeploy de código.

---

### 20. 2026-09-25 · Portal do cliente dentro do site, não num app separado

**Alternativa:** o pacote original (`index.html` e `admin.html` estáticos,
webhooks no n8n, schema `portal` à parte e Basic Auth no proxy).

**Razão:** o site já tinha Postgres, login do `/rodolfo`, integração com a
Evolution e deploy preparado. Dentro dele, é uma publicação em vez de três,
sem senha extra e com teste automatizado. O Rodolfo escolheu este caminho em
25/09. O conteúdo veio do `questionario-valentins.json` do Drive: o pacote
`.tar.gz` em duas partes chegou corrompido, com o md5 errado.

O aviso do Enviar não reusa o `notificar` do Barney, que se cala quando a
instância é o próprio número do Rodolfo. Aqui o aviso é a única notícia de
que o formulário chegou, então vai sempre.

---

### 21. 2026-09-25 · Site institucional refeito na identidade FlowFoods

**Alternativa:** manter o site de maio (Playfair, chão escuro, três pacotes,
marquee de fotos) e só acrescentar o botão de login.

**Razão:** o Rodolfo pediu visual mais moderno e conteúdo atualizado, e o
briefing de setembro fixou a identidade (creme #F5F0EB, preto, vermelho
#EA1D2C como único acento, Gelasio e Libre Franklin) e o conteúdo (seis
frentes, ciclo de quatro passos, formato com 2 visitas/mês e reunião mensal,
o que fica fora do escopo). O site passou a ser a mesma coisa que o material
da consultoria. O "Entrar" para o `/rodolfo` fica no cabeçalho e no rodapé,
discreto. Preço não vai para o site: é definido depois do diagnóstico.

Ficaram de fora, de propósito: os três pacotes (Diagnóstico, Consultoria,
Parceria), que não batiam com o ciclo contínuo; o modal de contato, que só
abria o WhatsApp; as fotos 1, 4 e 6, que são prints do Instagram com etiqueta
de carrossel. Dois pontos do briefing não entraram por conflitarem com
decisões anteriores: o handle `@flowfoods.rj` (confirmado como `@rrodolfoac`
em 25/08 e vetado pelo portão de conteúdo) e o rótulo "360°" (vetado pelo
portão como posicionamento antigo); o site usa "do diagnóstico à execução" e
"muito além do delivery".

**Adendo 25/09:** a seção "Formato" (2 visitas/mês, reunião mensal, mínimo
de 3 meses, investimento, o que fica fora do escopo) saiu do site a pedido do
Rodolfo: são termos particulares de cada consultoria e ficam na proposta. No
lugar entrou "O que a casa recebe": diagnóstico, plano de 90 dias, relatório
mensal e materiais de operação, mais como o trabalho se combina, sem número.


---

### 22. 2026-09-25 · Redefinir a senha do `/rodolfo` trocando o token de setup

**Alternativa:** manter o setup de uso único absoluto (como era) e redefinir
senha à mão no banco; ou um "esqueci a senha" por e-mail.

**Razão:** o Rodolfo ficou sem entrar no painel e não tem terminal nem e-mail
transacional. O que ele tem é o painel do Dokploy. Então o setup passou a
gravar o hash do token usado no audit (`admin_senha_definida`) e a aceitar
qualquer token que nunca foi usado: trocar o `ADMIN_SETUP_TOKEN` no painel e
fazer o redeploy reabre o setup, e o log do `web` volta a imprimir o link. O
token antigo continua morto (registro sem hash, de antes desta regra, também
conta como usado). A redefinição troca a senha do admin que já existe; nunca
nasce um segundo admin. O `docs/RUNBOOK.md` tem o passo a passo.

---

### 23. 2026-09-25 · Áudio gravado na hora e estado por cartão no Portal

**Alternativa:** manter o "Anexar áudio" abrindo a biblioteca de arquivos do
celular; e manter só a barra fixa no pé da tela como retorno de "salvo".

**Razão:** o Rodolfo testou e viu duas dores. Gravar no app de notas de voz,
salvar em Arquivos e depois anexar é um caminho que o dono de restaurante não
faz. E a barra de status fica longe do cartão onde ele está digitando: ele
não sabe se a resposta pegou. Então cada pergunta ganhou um gravador pelo
microfone (MediaRecorder, com prévia para ouvir antes de enviar, teto de 10
min), e cada cartão mostra o próprio "Salvando…" / "Salvo" / "Não salvou".
O "Anexar arquivo" continua como caminho reserva, sem filtro de tipo. No
painel, áudio toca inline (`Content-Type` de áudio e `inline`; o resto segue
`octet-stream` e anexo, pelo mesmo motivo de sempre). Chrome e Android gravam
WebM/Opus; iPhone grava MP4/AAC. O nome do arquivo diz item, dia e hora.


---

### 24. 2026-10-15 · ERP 0.1: tenant garantido também pelo banco (FK composta)

**Alternativa:** FK simples (`insumoId → Insumo.id`) e confiar só no portão
`doParceiro` para impedir referência entre parceiros.

**Razão:** o portão amarra o `parceiroId` da linha, mas não confere o dono do
id apontado: uma ficha de B poderia citar o insumo de A e o `include` vazaria
o nome. Com FK composta `(parceiroId, xId) → (parceiroId, id)` o banco recusa,
inclusive por SQL cru. Custo: um `@@unique([parceiroId, id])` por tabela
referenciada e FKs nunca `SetNull` (anularia o `parceiroId`). O teste-guarda
reprova FK de tenant que não seja composta.

---

### 25. 2026-10-15 · ERP 0.1: unidades inteiras e nada de `BigInt`

**Alternativa:** `Decimal` para dinheiro; custo unitário gravado em
micro-unidades; `BigInt` para acumulados.

**Razão:** quantidade em milésimos, dinheiro em centavos, percentual em
pontos-base (1% = 100), fator em milésimos (FC 1,18 = 1180), validade em
minutos. Custo unitário não é gravado: guarda-se quantidade e valor total e o
custo médio é derivado, sem perda de precisão para item de centavo fracionado
(palito, sachê). Nenhum acumulado é gravado (DRE, CMV, total do mês são
somas na hora), então `Int` (até R$ 21 mi por linha) basta; `BigInt` só
traria atrito no JS sem caso real.

---

### 26. 2026-10-15 · ERP 0.1: pré-preparo é Insumo; subficha é item da ficha

**Alternativa:** tabela própria de pré-preparo, ou ficha de produto separada
de ficha de preparo.

**Razão:** o estoque só conhece `Insumo`. Um pré-preparo que vai para a
câmara vira `Insumo` tipo PRE_PREPARO produzido pela sua `FichaTecnica`
(`insumoProduzidoId`); a produção dá entrada nele e baixa os insumos. Item de
ficha aponta insumo OU subficha (CHECK `num_nonnulls = 1`), o que cobre
molho feito na hora e combo. Ciclo entre fichas fica para a regra da 1.3.
`ProdutoVenda` é separado da ficha porque preço, canal e embalagem são da
venda, não da receita.

---

### 27. 2026-10-15 · ERP 0.1: livro-razão de estoque, saldo como cache

**Alternativa:** só uma tabela de saldo atualizada no lugar; ou só
movimentos, somando na hora.

**Razão:** `MovimentoEstoque` é a verdade (só INSERT, trigger recusa UPDATE;
saldo antes/depois e snapshot do insumo em cada linha: todo ajuste mostra de
quanto para quanto). `SaldoEstoque` é cache por loja × insumo, gravado na
mesma transação (`cliente.transacao`) com `versao` para trava otimista. Lista
do dia (3.2) não tem tabela: é ordem PLANEJADA × saldo, derivada.

---

### 28. 2026-10-15 · ERP 0.1: faturamento idempotente por chave, não por dia

**Alternativa:** uma linha única por loja × canal × dia.

**Razão:** integração pode mandar por pedido, por dia ou reenviar o mesmo
relatório; planilha pode ser reimportada. Cada lançamento leva
`chaveIdempotencia` única no parceiro (manual usa chave determinística, então
redigitar é correção, registrada em `HistoricoAlteracao`). O dia é a soma.

---

### 29. 2026-10-15 · ERP 0.1 (revisão): tenant travado em runtime e no banco

**Alternativa:** manter só o teste de grep contra `prisma.<modelo>` e confiar
na FK composta para impedir referência cruzada.

**Razão:** os fiscais provaram dois furos. (1) `connect` numa relação
composta grava `parceiroId` junto com a FK: um `update` de B "conectando" a
ficha de A movia a linha para A e lia a receita. Agora o portão recusa
qualquer campo de relação no dado (lista lida do esquema, `Prisma.dmmf`) e um
trigger em toda tabela de tenant recusa UPDATE do `parceiroId`, o que também
neutraliza o ON UPDATE CASCADE. (2) grep não pega alias nem `tx` de
`$transaction`. Agora o `prisma` do portal é travado em runtime para os
modelos de tenant e o portão usa um PrismaClient base privado. Custo: um
segundo pool de conexões (lazy, só abre quando o ERP é usado). O SQL cru do
portal continua possível e segue vigiado só pelo teste-guarda.

---

### 30. 2026-10-15 · ERP 0.1 (revisão): farol por linha do DRE com sentido

**Alternativa:** farol só de margem líquida por canal (versão reprovada).

**Razão:** o contrato (2.4) pede farol por canal em todas as linhas com meta.
`FarolFaixa` aponta `DreLinha` (FK composta) e canal (nulo = rede); a faixa é
o desvio vs meta em pontos-base, já com o `sentido` da linha (receita: maior
é melhor; CMV e despesa: menor). Meta e despesa ganharam canal opcional (nulo =
rede/rateio). Uniques com canal nulo usam `NULLS NOT DISTINCT` no SQL
(Postgres 15+; o Prisma não descreve e o diff não reverte).

---

### 31. 2026-10-15 · ERP 0.2: RLS com papel `erp_tenant` (SET LOCAL ROLE), instalada só quando dá

**Alternativa:** (a) não fazer RLS e seguir só com portão + teste-guarda;
(b) app conectando com um usuário Postgres não-superusuário dedicado ao ERP.

**Razão:** relatório de DRE/CMV vai precisar de SQL cru, e SQL cru é onde se
esquece o `WHERE "parceiroId"`. (b) fecharia também o `$queryRaw` do portal,
mas exige credencial nova e mudança no docker-compose/Dokploy. Ficou o padrão
oficial (prisma-client-extensions/row-level-security) adaptado ao superusuário:
papel NOLOGIN `erp_tenant` (sem BYPASSRLS, GRANT só nas 29 tabelas de tenant;
livro-razão e histórico só SELECT/INSERT), `ENABLE` + `FORCE ROW LEVEL
SECURITY` e política `"parceiroId" = NULLIF(current_setting('app.parceiro_id',
true), '')`. O portão abre TODA transação com `set_config('app.parceiro_id',
id, true), set_config('role', 'erp_tenant', true)`.

**Deploy seguro nos dois cenários** (o deploy roda `migrate deploy` sozinho e
`docs/DEPLOY_DOKPLOY.md` admite usuário não-superusuário): a migration só
instala a RLS se quem roda é dono das 29 tabelas E o papel existe (ou dá para
criá-lo: SUPERUSER/CREATEROLE) E consegue assumi-lo (`pg_has_role ... 'SET'`,
ou concede a si mesmo). Senão, `RAISE NOTICE` e segue sem RLS. O portão confere
em runtime, uma vez por cliente (cache), se o papel existe, se o usuário pode
assumi-lo e se ele tem GRANT/RLS forçada; se não, opera sem o `SET ROLE` e
avisa UMA vez no log — o isolamento do portão (filtro, FK composta, triggers,
status) continua. Testado em banco scratch com dono não-superusuário: com o
papel concedido (RLS instalada, 38/38 testes) e sem (RLS pulada, 32 + 6 pulados).

**`cliente.sql`** é o caminho do relatório em SQL cru, dentro do contexto; o
texto (fora dos parâmetros) não pode ter `set_config`, `SET` como comando,
`SET LOCAL/SESSION`, `RESET`, `ROLE`, `COMMIT`, `ROLLBACK`, `BEGIN`,
`START TRANSACTION`, `SAVEPOINT`. Leitura avulsa abre read-only.

**Custo:** cada operação avulsa vira uma transação curta (contexto, operação);
e a RLS protege contra esquecimento, não contra quem tem acesso ao código. O
`$queryRaw` do portal segue superusuário e vigiado pelo teste-guarda; fechar de
vez = alternativa (b), quando houver janela de infra. Com dono
não-superusuário e RLS instalada, o FORCE já tira dado de tenant do portal.

---

### 32. 2026-10-15 · ERP 0.2: escrita só em parceiro ATIVO, conferido DENTRO da transação

**Alternativa:** conferir o status só na server action (Passo zero), ou só no
`exigirParceiro`.

**Razão:** worker ou webhook futuro vai chamar `doParceiro(id)` direto, e uma
suspensão pode acontecer entre a conferência e a escrita. Agora toda escrita do
portão (modelo, `transacao`, `cliente.sql` com INSERT/UPDATE/DELETE...) chama
`erp_exigir_parceiro_ativo(id)` na mesma transação: função da migration
(SECURITY DEFINER, lê só o status daquele id) com `SELECT ... FOR SHARE`, que
recusa se não for ATIVO. A suspensão concorrente espera a escrita em curso
terminar; a seguinte já é recusada (teste com banco). Exceções do nível 1
(renomear, mudar status) usam `gravarParceiroFlow`, que não passa pela
conferência — suspender grava histórico de um parceiro que acabou de ficar
SUSPENSO, e o nome pode ser corrigido em suspenso (decisão do Maestro).
Por cima, `exigirParceiro` entrega cliente `somenteLeitura` para parceiro não
ATIVO: recusa no portão antes do banco e abre a transação read-only. RASCUNHO
(aguardando liberação) também não recebe escrita.

---

### 33. 2026-10-15 · ERP 0.2: histórico do ParceiroFlow mora no próprio parceiro, na mesma transação

**Alternativa:** tabela de auditoria separada para o nível 1, ou gravar o
histórico depois, fora da transação.

**Razão:** `HistoricoAlteracao` já é por parceiro e só aceita INSERT; o que
mudou no cadastro de um parceiro é dele. `gravarParceiroFlow` (no portão)
grava o ParceiroFlow como usuário do app e, na MESMA transação, entra no
contexto do parceiro e insere o histórico sob RLS: ou ficam os dois, ou
nenhum. Slug é editável só na criação (é endereço de link e relatório);
mudanças de nome e status são condicionais ao valor lido (sem atropelo entre
abas). Suspender exige motivo, que vai para `HistoricoAlteracao.motivo`.
Cadastro de loja, marca e insumo também passa a gravar o "depois".

---

### 34. 2026-10-15 · ERP 0.3: pessoa do parceiro é `UsuarioErp`, não o `User` do /rodolfo; vínculo por parceiro

**Alternativa:** estender o `User` com papel e `parceiroId`; ou um usuário por
parceiro (e-mail único por parceiro).

**Razão:** o `User` é o login do nível 1 e o next-auth do /rodolfo autentica
contra ele; misturar abriria o /rodolfo para a pessoa do parceiro ao primeiro
erro de papel. Modelo novo, outra sessão, outro cookie: a pessoa nunca alcança
o /rodolfo por construção. Consultor e sócio de rede entram em mais de um
parceiro com o mesmo e-mail, senha e rosto: identidade única (`UsuarioErp`) e
vínculo por parceiro (`AcessoParceiro`, com status próprio — desativar em B não
mexe em A). Quem tem mais de um escolhe o parceiro depois de entrar; o
parceiro escolhido fica gravado na sessão e é a única fonte do parceiro em
`/erp`. Perfis e setores ficam para a 0.4 (vão no vínculo).

---

### 35. 2026-10-15 · ERP 0.3: credenciais fora do tenant, travadas num módulo só

**Alternativa:** pôr vínculo, link e sessão (que têm `parceiroId`) no
`MODELOS_DE_TENANT` com RLS.

**Razão:** no login ainda não se sabe o parceiro: a RLS forçada esconderia o
vínculo do próprio login (com dono não-superusuário) e não protegeria nada que
a validação não proteja. Ficaram fora, com travas equivalentes: o `prisma` do
portal recusa os 7 modelos e as 3 relações em runtime; só
`src/lib/erp/credenciais.ts` toca neles (teste-guarda, que também restringe
`base.ts` e `fecharComHistorico`); o papel `erp_tenant` não tem GRANT (a
migration revoga, condicional como na 0.2) e o teste de RLS confere; e toda
mudança de acesso grava antes/depois no `HistoricoAlteracao` DO parceiro na
mesma transação (`fecharComHistorico`, último passo da transação).

---

### 36. 2026-10-15 · ERP 0.3: sessão própria no banco, não um segundo next-auth

**Alternativa:** segundo provider/instância do next-auth com outro cookie; ou
papel dentro do JWT do mesmo next-auth.

**Razão:** o contrato exige que acesso desativado caia na próxima requisição.
JWT só cai quando vence; seria preciso consultar o banco a cada requisição de
qualquer jeito. Sessão no banco faz isso direto: o cookie leva um token
aleatório (só o SHA-256 no banco), e `validarSessao` confere token, validade,
encerramento e vínculo ATIVO numa ida só por requisição. Sair e trocar a senha
encerram de verdade. O limite de tentativas também vai para o banco (não para
memória como no /rodolfo): vale com várias réplicas do `web` e já é a
auditoria de login ok/falhou.

**Revisão (Guardião):** contar → bcrypt → gravar deixava 60 chutes simultâneos
passarem do limite. Agora contar e reservar é uma transação só, sob
`pg_advisory_xact_lock` do e-mail e do IP (sempre nessa ordem: sem deadlock):
a tentativa entra como falha antes do bcrypt e é corrigida no fim. Alternativa
descartada: `SERIALIZABLE` com nova tentativa — mais código e erro de
serialização visível sob ataque. O desafio do rosto ganhou teto de abertos
por IP pelo mesmo motivo (inundar a tabela).

---

### 37. 2026-10-15 · ERP 0.3: "rosto" é passkey com verificação obrigatória; ativar pede senha recente

**Alternativa:** reconhecimento facial no servidor (foto/vídeo + modelo); ou
passkey sem exigir verificação do usuário.

**Razão:** rosto é dado biométrico sensível na LGPD; capturar, mandar ou guardar
imagem não tem justificativa quando o celular já faz isso melhor. WebAuthn com
`userVerification: 'required'` deixa o Face ID / reconhecimento facial /
digital do aparelho conferir a pessoa; o servidor guarda só a chave pública e
confere assinatura, desafio (banco, 5 min, uso único), origem, domínio e
contador. Chave residente: a pessoa entra sem digitar e-mail. Ativar um
aparelho exige sessão aberta COM SENHA há até 30 min: um cookie roubado não
pendura um aparelho novo na conta. Versão `@simplewebauthn` 13.3 (a 14 saiu em
setembro; ficamos na linha estável conhecida).

---

### 38. 2026-10-15 · ERP 0.3: parceiro suspenso ou aguardando — entra e só lê

**Alternativa:** bloquear o login enquanto o parceiro não está ATIVO.

**Razão:** é a regra que o portão já tem (decisão 32): parceiro não ATIVO recebe
cliente somente leitura, recusado no portão e no banco. Deixar entrar permite
ao Rodolfo preparar o acesso antes de liberar o parceiro e não apaga o
histórico de quem está suspenso; a tela avisa o porquê. Bloquear o acesso de
uma pessoa é outra ação (desativar o vínculo), com efeito imediato.


---

### 39. 2026-10-15 · ERP 0.4: catálogo e perfis base em código; perfil próprio é fotografia; tudo no vínculo, fora do tenant; setor não concede

**Alternativas:** (a) perfis base como linhas no banco, semeadas por parceiro;
(b) perfil próprio guardado como diferença do base (herda permissão nova);
(c) permissões e perfis em tabelas de tenant (RLS); (d) setor como papel que
concede permissões.

**Razão:** (a) catálogo e perfis base mudam junto com o código (módulo novo traz
permissão nova): em código, versionados (`VERSAO_DO_CATALOGO`), sem migration
de dado por parceiro. (b) herdar sozinho é dar acesso que ninguém escolheu:
perfil próprio guarda a lista completa (menor privilégio) e a versão do
catálogo em que foi salvo. (c) o alcance é resolvido em `validarSessao`, a cada
requisição, antes do contexto do parceiro e na mesma ida ao banco do vínculo;
e qualquer relação Prisma entre credencial e tenant abriria `include` sem o
portão (o teste-guarda reprova). Ficou tudo do lado das credenciais
(`AcessoParceiro` + `PerfilAcesso`), travado em `credenciais.ts`, sem GRANT
para `erp_tenant`, com histórico no tenant do parceiro. (d) "cozinha" não diz
o que a pessoa pode (o cozinheiro-chefe e o auxiliar são da cozinha): setor
filtra e sugere o perfil próprio pensado para ele; quem concede é o perfil.

---

### 40. 2026-10-15 · ERP 0.4: lojas no vínculo (rede inteira OU lista), 3 níveis, checagem única no servidor

**Alternativas:** tabela de junção pessoa × loja com FK para `Loja`; nível
explícito (enum) na pessoa; checagem só na tela.

**Razão:** "rede inteira" precisa valer para loja aberta amanhã — é um
booleano, não a lista de hoje. Sócio de uma unidade e gerente de loja são o
mesmo caso (lista de lojas) com perfis diferentes. O nível sai do vínculo
(FLOWFOODS para o /rodolfo, REDE com rede inteira, LOJA com lista), sem campo
para ficar incoerente. `lojaIds` sem FK porque credencial não aponta para
tenant; em troca, a lista é validada contra as lojas do parceiro (lidas pelo
portão) na gravação e toda consulta de loja passa pelo portão (`filtroDeLojas`),
então um id estranho não acha nada. CHECK: rede inteira XOR lista não vazia;
um perfil só; FK composta para o perfil do mesmo parceiro. Permissão "por
loja" é checada com `lojaId`; `lojas.gerir` e `historico.ver` exigem a rede
inteira (mexem na estrutura ou mostram toda a rede). Uma função decide
(`exigirPermissao`, com `pode`/`recusaDaAcao`/`exigirPermissaoNaPagina` sobre
a mesma regra) e o teste-guarda reprova página ou action do `/erp` sem ela.
Vínculos da 0.3 viraram Gerente com rede inteira: continuam podendo o que
podiam (cadastrar insumo) sem ganhar a equipe.

---

### 41. 2026-10-15 · ERP 0.4: sem escalada por cobertura, último administrador sob trava, link de senha restrito

**Alternativas:** conferir só "o ator tem `acessos.gerir`"; contar
administradores fora de transação; manter o link de senha liberado a qualquer
administrador do parceiro (ou só redefinir e avisar a pessoa).

**Razão:** com "cuidar da equipe" sozinho, um gerente com esse extra se faria
dono, ou tiraria o dono. Regra única: o ator precisa **cobrir** a pessoa —
todas as permissões dela e as lojas dela — antes (não mexe em quem está acima)
e depois (não sobe ninguém acima de si). Perfil próprio só por quem tem a rede
inteira e todas as permissões do perfil. Último administrador = ativo +
cuidar da equipe + rede inteira; nenhuma mudança (nem do nível 1) deixa o
parceiro com zero, se tinha algum. A contagem antes/depois roda na transação
da mudança, sob `pg_advisory_xact_lock` do parceiro: dois administradores
tirando um ao outro ao mesmo tempo, um só consegue (teste). Link de senha: a
senha é da pessoa e vale em TODOS os parceiros dela; um administrador de A que
gerasse o link de quem também está em B tomaria a conta e entraria em B. Por
isso só o nível 1 gera, ou o administrador de um parceiro onde a pessoa está
sozinha (sem vínculo em outro, ativo ou não). "Só redefinir e avisar" não
serve: ainda não há canal de aviso (0.5). E-mail travado pelo limite: o nível
1 libera (grava uma "tentativa ok" marcada; o limite por IP segue).

**Revisão (Guardião, volta 1):** a regra só valia na geração do link. Sequência
provada: o dono de A gera link para quem só está em A; o nível 1 põe essa
pessoa em B; o link de A seguia valendo e entregava B. Agora: (1) o link
guarda quem gerou (`doNivel1`) e o de parceiro é reconferido no uso, dentro da
transação, sob `pg_advisory_xact_lock` da pessoa (a mesma trava de criar
vínculo e gerar link); (2) vínculo novo revoga links pendentes da pessoa; (3)
senha criada por link de parceiro fica marcada com o parceiro e não atravessa:
ao ganhar outro parceiro ela é apagada, as sessões caem e o nível 1 manda
link novo (custo: a pessoa cria senha de novo uma vez). Só o nível 1 vincula
e-mail de outro parceiro; para a pessoa do parceiro a recusa é neutra (não
revela que o e-mail existe). As funções de equipe releem o ator no banco.

**Revisão (Guardião, volta 2):** apagar só a senha não bastava: quem conhecia a
senha do link podia ter ativado o rosto (passkey) e entrar por ele em B. Agora,
na mesma transação em que a senha "do parceiro" é apagada, saem também todos
os rostos da pessoa e os desafios WebAuthn pendentes dela, além das sessões e
dos links já tratados; o histórico de B registra quantos rostos saíram.
Inventário das credenciais da pessoa: senha, sessões, links, rostos, desafios
— todas tratadas; tentativas de entrada não deixam entrar.

**Revisão (Fiscal QA + Guardião, volta 3):** dois furos com o mesmo princípio.
(a) Redefinir a senha pelo link encerrava as sessões mas deixava os rostos:
o dono de A definia a senha da pessoa (só em A) e ativava o rosto no aparelho
dele; a pessoa pedia ajuda, o nível 1 mandava link novo, ela refazia a senha
(marca do parceiro volta a nula); o nível 1 a punha em B como Dona; nada era
apagado e o atacante entrava pelo rosto em B. (b) Corrida: um login que leu a
senha antes da limpeza gravava a sessão depois dela; `escolherParceiro(B)` dava
Dono em B (o mesmo valia para ativar rosto e entrar pelo rosto). **Princípio:
recuperar/redefinir a senha pelo link revoga TODOS os outros meios de entrar
da pessoa.** Uma função só, `revogarMeiosDeEntrada(tx, usuarioId, motivo)`,
usada pelos dois caminhos que mudam a senha (definir/redefinir pelo link;
senha "de outro parceiro" apagada ao ganhar vínculo): encerra as sessões,
revoga os links pendentes, apaga rostos e desafios, apaga a senha quando é o
caso e sobe `UsuarioErp.versaoCredencial`, sob a trava da pessoa; o histórico
de CADA parceiro dela registra quantos rostos saíram. Contra a corrida, a
versão é lida antes do bcrypt/da assinatura e a gravação é condicional, sob a
mesma trava: `abrirSessao` (senha e rosto) só grava se a versão não mudou (e o
contador do rosto sobe ali dentro); `concluirRegistroDeRosto` só pendura o
aparelho se a sessão ainda está aberta e da versão atual; e a sessão guarda a
versão em que nasceu (`validarSessao` recusa a velha — segunda trava).
"Seu acesso" avisa que os aparelhos foram removidos e que dá para ativar de
novo (`rostosRemovidosEm`, limpo ao ativar). Varredura dos outros pontos:
vínculo ganho sem senha "de parceiro" só revoga links (as credenciais que
restam nasceram da senha atual, que é da pessoa ou do nível 1); desativar
encerra as sessões e links DAQUELE parceiro e mantém senha e rosto (valem nos
outros; reativar devolve), e o vínculo desativado continua contando para a
regra do link; mudar perfil/lojas, liberar tentativas e remover um rosto não
mudam a senha nem vínculo. Custo: quem redefine a senha ativa o rosto de novo.
Alternativa descartada: apagar rostos também a cada vínculo novo (derrubaria
quem não tem nada de errado).

### 42. 2026-10-16 · ERP 1.1: um shell só, com o Barney antigo dentro, e um design system só

**Alternativas:** (a) dois shells (um do /rodolfo, outro do /erp) com o mesmo
visual; (b) manter o Barney antigo com o menu horizontal e só o ERP novo no
shell; (c) shell único com os dados entregues pelo layout de cada área.

**Razão:** (c). Regra Nº 2 do contrato: revisar o velho e reconstruir na
arquitetura nova, sem empilhar. Havia três kits visuais paralelos e duas abas
copiadas (deriva X1); agora há `src/components/erp/{shell,ui,telas}` e
nenhuma rota importa de outra. As sessões continuam duas (decisões 34/36): o
shell é o mesmo componente, cada layout resolve a SUA sessão e passa dados
prontos (menu filtrado por `pode`, visão conferida, server actions que
reconferem). Login e setup do nível 1 ficam num grupo de rota próprio
`(acesso)` — o shell exige sessão, e envolver o login seria um laço.

### 43. 2026-10-16 · ERP 1.1: tema por cookie lido no servidor, escopado no wrapper

**Alternativas:** (a) `next-themes`/script no `<head>` do layout raiz; (b)
classe no `<html>` lida no layout raiz; (c) cookie `ff_tema` lido pelos
layouts do shell, `data-tema` no wrapper `.ff-app`, "do aparelho" por
`prefers-color-scheme` no CSS.

**Razão:** (c). (a) e (b) tornam o layout raiz dinâmico (o site institucional
perderia o estático) ou exigem script antes da pintura. Em (c) não há flash
(o servidor já pinta o tema), não há JS para pintar e o `/` segue ○ no build
(teste em `tests/erp-shell.test.ts`). Tokens em canais RGB para o Tailwind
aplicar opacidade; fora do `.ff-app` os tokens caem no valor escuro, então
peça do DS usada no /entrar (Marca, Ponto) mantém o visual de antes.

### 44. 2026-10-16 · ERP 1.1: visão "Rede Completa ↔ loja" é filtro, nunca permissão

**Alternativas:** (a) a visão escolhida vira o alcance da requisição; (b)
cookie com o id da loja, aceito como veio; (c) cookie
`<parceiroId>:<rede|lojaId>` conferido a cada requisição contra
`listarLojasDoAlcance` (0.4), com recusa na action.

**Razão:** (c). (a) faria um cookie conceder ou tirar permissão — a checagem
única é `exigirPermissao` (decisão 40). (b) aceitaria loja forjada ou de
outro parceiro. Em (c) o valor fora do alcance cai na primeira opção
permitida e a action não grava nada; N3 não tem "Rede Completa".

### 45. 2026-10-16 · ERP 1.1: kit Kairu Dark "pulso" na geometria, FlowFoods na cor e no tipo

**Alternativas:** (a) o kit inteiro (menta, Inter, vidro); (b) só a
identidade FlowFoods, sem kit; (c) geometria e comportamento do kit + cor e
tipo FlowFoods + tabelas do Corporativo.

**Razão:** (c). O contrato pede o kit puxado de verdade (código lido via MCP:
`design-kit.css`, `DesignKit.tsx`) e a identidade FlowFoods (CLAUDE.md).
Ficam do kit: menu de altura total com indicador de 2 px, cards 14 px,
botões 7 px, foco 3 px/4 px, 160/220 ms, gaveta < 900 px, sheet < 600 px,
`<dialog>` nativo. Não vêm: vidro/blur, gradiente, glow, Inter/Sora, menta.
Botão principal em #C41522 (branco ≈ 6:1); #EA1D2C fica para acento
(indicador, filete, foco). Cor de módulo só no quadrado do ícone. Rótulo em
caixa alta só no hub e nos grupos do menu. Contrato completo em
`.interface-design/system.md`.

### 46. 2026-10-16 · ERP 1.1: embalagem digitada como se compra; custo com frete e um arredondamento; "Sem preço" ≠ R$ 0,00

**Alternativas:** (a) pedir tudo na unidade base (5,000 kg; 0,750 kg); (b)
unidade de compra própria (caixa, fardo) com fator; (c) "quanto vem" em kg ou
g (L ou ml), convertido no servidor para milésimos.

**Razão:** (c). Ninguém compra "0,750 kg": a embalagem diz 750 g. A
conversão é só aqui (`lerQuantidadeNa`), sem float, e 1 g é o menor passo
(meio grama recusado). Unidade de uso na ficha (colher, porção) é 1.2.
Custo de referência = (preço + frete) × 1000 ÷ conteúdo, somando ANTES de
dividir: arredondar preço e frete separados erra 1 centavo
(`tests/erp-insumos.test.ts`). Frete é por embalagem, no insumo e em cada
outra embalagem. Preço desconhecido grava 0 e o custo vira null: a tela diz
"Sem preço" (Notion Core: custo incompleto não é custo baixo), filtra e ordena
no fim; 0 digitado sem marcar é recusado. Custo pela última compra continua
travado para a 1.5.

### 47. 2026-10-16 · ERP 1.1: variante é outra embalagem de compra, na mesma unidade; a unidade do insumo trava

**Alternativas:** (a) variante como "sabor/tamanho" com unidade própria; (b)
outra embalagem de compra do mesmo insumo, conteúdo na unidade dele.

**Razão:** (b). Comparar custo entre caixa, fardo e outra marca só faz
sentido na mesma unidade; a tela diz qual sai mais barata. Na tela o nome é
"Embalagem" (variante é palavra de sistema). Por isso a unidade do insumo só
muda sem outra embalagem e sem uso: os milésimos gravados passariam a
significar outra coisa. A conferência roda com a linha do insumo travada
(UPDATE) e a embalagem nova trava o insumo em FOR SHARE: uma não entra no
meio da outra. "Tornar padrão" e fornecedor por embalagem ficam para depois.

### 48. 2026-10-16 · ERP 1.1: edição concorrente recusada, nunca sobrescrita

**Alternativas:** (a) último a salvar vence; (b) trava pessimista ao abrir o
formulário; (c) gravação condicional à versão lida.

**Razão:** (c). Insumo: `updateMany where { id, atualizadoEm: lido }` — 0
linhas = "alguém alterou, recarregue", nada gravado. Embalagem não tem
`atualizadoEm` (e a 1.1 não faz migration por isso): a tela leva uma
impressão dos valores lidos e o `updateMany` repete esses valores no `where`.
(a) perde trabalho em silêncio; (b) deixa insumo preso por aba esquecida.
Desativar/reativar é condicional à situação lida.

### 49. 2026-10-16 · ERP 1.1: histórico com retrato legível (custo fotografado, ordem da tela, alvo da linha)

**Alternativas:** (a) gravar só os campos crus e recalcular na leitura; (b)
gravar o retrato do que a tela mostrou.

**Razão:** (b). O histórico guarda, além dos campos que mudaram, o custo por
unidade daquele momento (o mesmo número da tela) e o contexto (nome, unidade,
insumo da embalagem) para a linha dizer de quem é ("Cebola · Caixa 10 kg").
Na criação, campo vazio não aparece; a leitura segue a ordem da tela porque o
jsonb do Postgres não guarda a ordem das chaves. Só se acrescentou a
`ENTIDADE`/`CAMPO`: o histórico antigo continua lido igual.

### 50. 2026-10-16 · ERP 1.1: novo, editar e embalagem em tela própria; filtros na URL

**Alternativas:** (a) painel lateral (diálogo) por cima da lista; (b) tela
própria para cada formulário.

**Razão:** (b). Funciona sem JS, vira tela cheia no celular de graça, o
botão voltar do navegador faz o que se espera e a URL de editar pode ser
mandada para alguém. A lista guarda busca, filtros, ordem e página na URL, e
o detalhe volta para ela (`?de=`, só filtros conhecidos passam). Sucesso leva
ao detalhe com uma frase fixa do que mudou (`?feito=`, a URL só escolhe a
frase). Ordenar por custo é em memória, com o mesmo cálculo da tela
(custo derivado, nunca gravado).

### 51. 2026-10-16 · ERP 1.1 (fiscais do shell): destino depois do login só dentro da área; login e /entrar no tema do app

**Alternativas:** (a) confiar no `callbackUrl` do next-auth; (b) aceitar só
mesma origem e caminho da área.

**Razão:** (b). `window.location.assign(callbackUrl)` executava
`javascript:` e levava a outro site. `destinoSeguro` resolve a URL contra a
origem e exige o caminho `/rodolfo/...` (no /entrar, `/erp` ou
`/entrar/escolher`); o resto vira o padrão. No mesmo passe, `/rodolfo/login`
e `/entrar` passaram a usar os tokens do ERP e o tema do cookie `ff_tema` (o
`/` continua estático), e o estado da Evolution aparece em palavra
(Conectado/Conectando/Desconectado), não "close".

### 52. 2026-10-16 · ERP 1.1 (revisão do Guardião): custo de referência exato, como fração inteira

**Problema:** o custo por unidade era arredondado ao centavo na origem. R$ 4,00
por 1000 guardanapos virava "R$ 0,00/un" na lista e `0` no histórico, e duas
embalagens (R$ 4,00/1000 un e R$ 15,00/5000 un) "saíam pelo mesmo custo". Na
ficha técnica (1.3) isso zeraria o custo de todo item barato.

**Alternativas:** (a) milésimos de centavo por unidade base (inteiro, mas
ainda arredonda; e embalagem de 2.000 un a R$ 0,01 já some); (b) float (proibido
pela decisão 25); (c) guardar a fração exata (preço + frete) ÷ conteúdo,
reduzida, e arredondar só no uso.

**Razão:** (c). `custoDaEmbalagem` devolve `{ centavos, milesimos }` (inteiros,
divididos pelo MDC); `custoDaQuantidade` multiplica pela quantidade e
arredonda UMA vez (é o que a ficha usa); `compararCustos` compara por
multiplicação cruzada; produtos grandes vão em BigInt por dentro (nunca no
banco: decisão 25 continua). A tela mostra duas casas a partir de 1 centavo e,
abaixo disso, as casas necessárias para dois algarismos ("R$ 0,004/un",
"R$ 0,0035/un"), mais o milheiro na conta de itens em un — é como guardanapo,
copo e sachê se compram. O histórico grava a fração exata
(`custoPorUnidade`); as linhas antigas com `custoPorUnidadeCentavos`
continuam legíveis. Revisa a parte de arredondamento da decisão 46.

### 53. 2026-10-16 · ERP 1.2: ficha é a receita; custo da ficha é fração exata, nunca gravado

**Alternativas:** (a) ficha = produto de venda (com preço junto); (b) custo
gravado na ficha e recalculado quando o insumo muda; (c) ficha = receita
(prato ou pré-preparo), custo derivado na hora, em fração exata.

**Razão:** (c). Preço, canal e embalagem são da venda (`ProdutoVenda`,
1.9/1.10; decisão 26). Custo gravado envelhece quando a farinha sobe (Notion
Core: "o custo é um número velho numa planilha"). A soma é Σ custo ×
quantidade × fator em BigInt e arredonda uma vez, na tela: 180 g de blend +
pão + 2 guardanapos dá R$ 4,92 exato, não 4,93 da soma de linhas arredondadas
(cada linha da tela mostra o seu arredondado; a nota da tabela diz isso).
Insumo "Sem preço" deixa o custo INCOMPLETO, dito com o nome do insumo — nunca
R$ 0,00 escondido. `custoDaQuantidade` passou a recusar acima de 2^53.

### 54. 2026-10-16 · ERP 1.2: foto no disco do parceiro, conferida pelos bytes, servida pelo portão

**Alternativas:** (a) foto no banco (bytea); (b) pasta pública em `/public`
ou CDN; (c) disco em volume nomeado, isolado por parceiro, servido por rota
que lê a ficha pelo portão.

**Razão:** (c), o mesmo padrão do Portal (`portal-uploads`), num volume
próprio (`erp-arquivos`). (a) incha o banco e o backup; (b) deixa a foto de
um parceiro acessível a quem tiver o link. O nome é sorteado no servidor (32
hex; CHECK no banco), o tipo vem dos bytes (JPEG/PNG/WebP; SVG pode levar
script), 8 MB no máximo, `nosniff` + CSP fechada na resposta. O id do
parceiro do caminho vem da sessão/portão, nunca da URL. Foto nova vai ao disco
antes da transação e sai se ela falhar; a velha só sai depois do commit (um
arquivo órfão é melhor que uma ficha sem foto). Uma foto por ficha: colunas
na própria `FichaTecnica` (sem tabela nova, sem mexer em RLS). O navegador
reduz a foto (1600 px, JPEG) antes de enviar; o servidor confere de novo.

### 55. 2026-10-16 · ERP 1.2: importar fichas por CSV, com prévia, idempotente pelo nome, numa transação

**Alternativas:** (a) XLSX com lib nova; (b) importar direto, sem prévia;
(c) CSV (modelo para baixar), prévia que não grava e confirmação numa
transação, chave = nome da ficha.

**Razão:** (c). Não há lib de XLSX no repo e o Excel salva CSV (lido em
UTF-8 ou Windows-1252, `;` ou `,`). A prévia usa o MESMO leitor do formulário
(`lerFormFicha`), então formulário e planilha não discordam; erro volta com
a linha do arquivo. Ficha com linha ruim fica de fora, as outras entram;
insumo não encontrado é sinalizado com atalho para cadastrar (não se cria
insumo pela planilha de ficha: preço e embalagem precisam de alguém). Pelo
nome: reimportar não duplica nem gera histórico; o que mudou atualiza só
aquela ficha (condicional à versão, como a edição). Campos de texto vazios na
planilha não apagam o que a ficha tem (planilha de itens não é lugar de
apagar descrição).

### 56. 2026-10-16 · ERP 1.2: peças de cadastro generalizadas em `telas/cadastro`

**Alternativas:** (a) copiar estado, erros, situação e paginação dos insumos
para as fichas; (b) importar de `telas/insumos/*` nas fichas; (c) mover para
`telas/cadastro/*` e `ui/paginacao.tsx` e as duas telas usarem.

**Razão:** (c), Regra Nº 2. (a) é a deriva X1 de novo; (b) amarraria a ficha
ao insumo. `EstadoInsumo` virou `EstadoCadastro`, `FormSituacao` ganhou o
gênero ("a ficha desativada"), `ResumoDeErros` recebe os rótulos de quem usa.

### 57. 2026-10-16 · ERP 1.3: pré-preparo é ficha; custo em cascata exato, lido por nível, nunca gravado

**Alternativas:** (a) custo do pré-preparo gravado no insumo produzido e
recalculado "em cascata" quando um insumo muda (gatilho ou fila); (b) item
aponta o insumo produzido e o custo vem dele; (c) item aponta a ficha
(`subfichaId`) e o custo do pré-preparo é a conta da ficha dele ÷ rendimento,
calculada na hora, em fração exata, lida por nível.

**Razão:** (c). (a) volta ao "número velho numa planilha" (decisão 53) e
exige ordem topológica de escrita a cada preço; (b) misturaria a face de
estoque (o insumo produzido) com a receita. Fator de correção é bruto ÷
líquido por item (a quantidade digitada é a limpa; paga-se a bruta), o
rendimento da ficha já carrega a perda/ganho da cocção — um fator só por item,
nenhum "fator de cocção" separado. A leitura vai por nível (`id in`), no
máximo 5, com memória: o custo de 50 fichas sai em 8 consultas. Incompleto
sobe pela cascata dizendo o insumo que falta. A tela recusa mostrar acima de
2^53 centavos ("acima do limite") e a gravação recusa ficha que passaria
disso; o banco ganhou CHECK de fator ≤ 10.

### 58. 2026-10-16 · ERP 1.3: círculo e profundidade conferidos sob trava do grafo do parceiro

**Alternativas:** (a) trigger no banco com CTE recursiva; (b) conferir no
servidor sem trava; (c) conferir no servidor com `pg_advisory_xact_lock` por
parceiro tomado antes de ler as ligações.

**Razão:** (c). (b) deixa passar duas edições simultâneas (A passa a usar B
enquanto B passa a usar A: cada uma lê o grafo sem a outra) — o teste com
banco prova que, sem a trava, o círculo entra. (a) também precisaria de trava
(READ COMMITTED) e mensagem em SQL. Com (c) as gravações de ficha de um
parceiro entram uma de cada vez (são curtas), a conferência é pura
(`conferirGrafo`) e a frase diz o caminho ("“Base de cebola” usa “Molho
cheddar”, que usa “Base de cebola”"). Profundidade máxima: 5 fichas numa
cadeia, contando quem usa (acima) e o que é usado (abaixo). Pré-preparo em
uso não vira prato nem troca a família da unidade do rendimento.

### 59. 2026-10-16 · ERP 1.3: o pré-preparo mantém o insumo que produz, na mesma transação

**Alternativas:** (a) a pessoa cadastra o insumo do pré-preparo à mão; (b)
o insumo é criado só quando houver produção (3.1); (c) a ficha cria e mantém
o insumo (nome, unidade, situação) ao gravar.

**Razão:** (c). O contrato pede o pré-preparo na lista de insumos com o
custo da ficha, e o esquema da 0.1 já previa `insumoProduzidoId` 1:1. O
insumo produzido não tem embalagem nem preço próprio (o custo vem da ficha),
não se edita pela tela de insumos e não entra no seletor da receita (vale o
pré-preparo). Nome em uso por outro insumo é recusado com sugestão; insumo
de pré-preparo solto e sem preço com o mesmo nome é adotado. Ficha que deixa
de ser pré-preparo solta o insumo e o desativa (histórico preservado).

### 60. 2026-10-16 · ERP 1.3 (herança da 1.2): foto limpa nos bytes e enviada por rota que confere a sessão antes do corpo

**Alternativas:** (a) `sharp` (reencoda e tira metadados); (b) remover os
segmentos de metadados nos bytes, sem reencodar; (c) confiar no navegador
(o canvas já tira o EXIF).

**Razão:** (b). (a) traz binário nativo (libvips para musl no Alpine), versão
fixa a manter e reencode com perda; (c) não vale contra quem manda o arquivo
cru. A limpeza guarda só o que desenha a imagem (lista do que FICA, não do
que sai), mantém a orientação num APP1 mínimo e recusa arquivo malformado.
O envio saiu da server action (que lia até 9 MB antes de qualquer conferência,
com limite global) para uma rota própria que confere sessão, permissão,
bloqueio e origem antes de ler, exige Content-Length e lê com teto; a foto
espera em `pendentes/` e a action só move o nome sorteado. As server actions
voltaram ao limite padrão de 1 MB (planilha até 256 KB). Importação limitada
a 300 fichas por arquivo, com o estouro de tempo traduzido.

### 61. 2026-10-17 · ERP 1.4: validade por conservação — o mesmo modelo no insumo e na ficha; aceita = tem validade

**Alternativas:** (a) tabela nova `ValidadeConservacao` (item × conservação);
(b) as 4 colunas em minutos + a principal, que o Insumo já tinha desde a 0.1,
repetidas na `FichaTecnica`; (c) guardar só no insumo produzido do pré-preparo.

**Razão:** (b). (a) pedia tabela nova de tenant (portão, RLS, GRANT) para 4
linhas fixas; (c) deixava o prato sem lugar e a ficha dependente do insumo.
Com (b), "o item aceita uma conservação" é ter validade nela (não existe
"aceita, sem saber quanto dura"), a principal é uma das aceitas, e o banco
garante isso por CHECK (com `COALESCE`: um CHECK que dá NULL passa). Na ficha
é opcional (principal nula = "Validade não informada", com aviso em atenção no
pré-preparo — a etiqueta da 3.4 vai precisar); no insumo a principal sempre
existe (coluna NOT NULL: é onde se guarda) e as validades são opcionais. Para
o insumo COMPRADO a validade é a de depois de aberto/manipulado; a do
fabricante vem do lote (3.4) — o gancho de pós-abertura cabe nas colunas que
já existem, sem coluna nova. Dias ou horas inteiros na tela, minutos no banco,
teto 730 dias. Os CHECKs novos do Insumo entram `NOT VALID` (não reprovam a
migration por linha antiga gravada por fora; valem para toda escrita nova).

### 62. 2026-10-17 · ERP 1.4: o insumo produzido herda a validade da ficha na mesma transação

**Alternativas:** (a) editar a conservação do insumo produzido na tela de
insumos; (b) a ficha do pré-preparo é a fonte e o insumo acompanha.

**Razão:** (b), como nome, unidade e situação na 1.3 (decisão 59): uma fonte
só, sem duas telas discordando. `sincronizarInsumoProduzido` copia principal e
validades e grava o antes/depois no histórico do insumo; recusada a gravação
da ficha (nome em uso, conflito), nada muda nos dois (teste com banco). Ficha
sem validade deixa as validades do insumo nulas e a principal como estava; a
lista mostra "validade não informada" no lugar de um "Seco" que ninguém disse.

### 63. 2026-10-17 · ERP 1.4: planilha sem as colunas novas não mexe na validade; formulário sempre diz

**Alternativas:** (a) coluna ausente = apagar a validade; (b) ausente ou vazia
= manter a da ficha; com alguma preenchida = substituir o conjunto.

**Razão:** (b), como descrição e modo de preparo na 1.2: planilha antiga
reimportada continua "igual". O formulário manda um marcador do bloco
(`validadeNoFormulario`), então "nada marcado" ali é uma escolha (limpa); envio
sem o marcador mantém a validade. Colunas: `conservacao` e
`validade_seco|pista_fria|refrigerado|congelado` ("3 dias", "3", "6 h"; só
número = dias). Conservação principal sem validade é erro na linha.

### 64. 2026-10-18 · ERP 1.5: a nota de entrada não movimenta estoque antes da abertura (1.6)

**Alternativas:** (a) gravar a nota já como `ENTRADA_COMPRA` no livro-razão
(não perde histórico); (b) só registrar a nota e deixar o movimento para quando
o estoque da loja abrir.

**Razão:** (b). Antes da abertura não existe saldo: só entradas, nenhum
consumo, então o `SaldoEstoque` seria um número errado na tela. A abertura
(1.6) é a 1ª contagem, que já inclui o que foi comprado: com (a) ela teria de
descontar as entradas anteriores (e `ABERTURA` só aceita sinal +), e cancelar
ou editar uma nota hoje exigiria estorno num razão imutável sem uso nenhum. O
histórico não se perde: a nota e os itens são o documento, com snapshot, e
`MovimentoEstoque.notaItemId` deixa a 1.6 ligar o movimento à nota. Regra para
a 1.6: nota lançada numa loja já aberta gera o movimento na mesma transação;
as anteriores já estão na contagem. `LANCADA` passa a significar "conferida,
vale para o custo".

### 65. 2026-10-18 · ERP 1.5: custo pelo último preço de compra, derivado na leitura; desempate pela data da nota

**Alternativas:** (a) gravar o preço da nota no insumo (embalagem padrão) ao
lançar; (b) guardar um "custo atual" em coluna e recalcular ao cancelar; (c)
derivar na leitura: a nota lançada mais recente de cada insumo, numa consulta.

**Razão:** (c), como o custo da ficha (decisões 53 e 57). (a) reescreveria o
cadastro da pessoa e exigiria restaurar o preço anterior ao cancelar; (b) é
número velho que precisa de gatilho. Com (c), cancelar a última volta ao preço
anterior sem código nenhum, e a cascata acompanha porque `custoDoInsumo` é a
única porta (ela prefere `ultimaCompra`; sem compra, o preço cadastrado). A
última é a de maior **data da nota** (a que a pessoa digita, que é quando a
mercadoria foi comprada); mesma data, a lançada por último; depois o id. Data
de digitação não serve: lançar uma nota velha esquecida não pode "baratear" o
custo de hoje. Mesmo insumo em duas linhas da nota: a soma ÷ a soma. Uma
consulta `DISTINCT ON` por leitura, debaixo da RLS (`cliente.sql`). Decisão
travada em 15/10: último preço, não médio nem PEPS (é o do prompt Kairu e é o
custo de reposição).

### 66. 2026-10-18 · ERP 1.5: item pelo valor total da linha; frete da nota rateado pelo valor; total conferido no servidor

**Alternativas:** (a) preço unitário por embalagem; (b) valor total do item,
como na nota; frete (c) por item, digitado, ou (d) da nota, rateado.

**Razão:** (b) e (d). A nota impressa sempre traz o total da linha com 2 casas;
o unitário vem arredondado (às vezes com 4 casas) e é o "erro que apaga a
diferença de preço" (Notion Core): o custo sai de total ÷ quantidade, exato.
O frete vem uma vez no rodapé; ratear pelo valor (maior resto, a soma bate ao
centavo) é como a contabilidade faz e evita a pessoa dividir à mão. O total
digitado é conferido no servidor (Σ itens + frete): pega item esquecido ou
vírgula errada antes de virar custo. Embalagem: a padrão, outra cadastrada ou
"a granel" (por kg/L/un) para o que vem pesado.

### 67. 2026-10-18 · ERP 1.5: a mesma nota não entra duas vezes (índice parcial); nota por loja; importação manual = lançar

**Alternativas:** (a) chave de acesso da NF-e (já única desde a 0.1); (b)
fornecedor + número + série, único entre as não canceladas.

**Razão:** (b). Feira, atacarejo e recibo não têm chave de 44 dígitos;
fornecedor + número + série tem sempre. Número só de dígitos perde zeros à
esquerda ("000123" = "123"). A conferência antes da gravação dá a frase com o
link (ou "em outra loja", sem dizer qual, para quem não vê aquela loja); o
índice único parcial garante na corrida (clique duplo, duas pessoas). A
cancelada sai da chave: a nota digitada errado é cancelada e lançada certa. A
nota é da loja (alcance da 0.4: `compras.ver`/`compras.lancar` com `lojaId`,
conferidos também dentro da regra, com a loja de antes e a de depois);
fornecedor é cadastro da rede. CSV de notas e XML de NF-e ficaram como
pendência: lançar é a importação manual que sempre existe.

### 68. 2026-10-19 · ERP 1.6: a nota entra no estoque da loja aberta, na mesma transação; o razão aponta a nota e estorna com o mesmo tipo

**Alternativas:** nota × abertura — (a) toda nota de data igual ou posterior à
abertura movimenta; (b) só a nota LANÇADA depois de concluir a abertura e com
data a partir do dia da abertura. Ligação — (c) movimento aponta o item da
nota (`notaItemId`, da 0.1); (d) aponta a nota (`notaId`, novo). Estorno — (e)
`AJUSTE` negativo; (f) o mesmo tipo com sinal contrário e `estornoDeId`.

**Razão:** (b): a contagem é o retrato do que está na loja quando conclui;
nota lançada antes disso (durante a contagem, ou de data anterior digitada
depois) é mercadoria que já estava na prateleira e foi contada — movimentar
de novo dobraria o saldo. A tela diz isso na nota ("lançada antes da
abertura… a contagem já incluiu") e a conferência avisa das notas de hoje
("o que veio nelas tem de estar na contagem"). A nota trava a abertura da
loja (`FOR SHARE`) antes de marcar `lancadaEm`; concluir trava com `FOR
UPDATE`: as duas se esperam e a ordem decide. (d): editar troca os itens por
inteiro (1.5) e o item ligado ao razão não poderia sair (FK); a nota nunca se
apaga (cancela), e o movimento guarda o item no próprio snapshot. (f): Σ
`ENTRADA_COMPRA` continua sendo a compra líquida (CMV da 2.3); o CHECK do
sinal passou a inverter para o estorno, `estornoDeId` é único (nada se estorna
duas vezes) e um trigger confere o espelho exato (loja, insumo, tipo,
documento, −quantidade, −valor). Editar estorna tudo o que valia e entra o novo
só se o efeito no estoque mudou (mudar só o número da nota não mexe no razão).
Entrada = valor do item + frete rateado; `ocorridoEm` = quando entrou no
sistema (a data da nota fica na nota).

### 69. 2026-10-19 · ERP 1.6: abertura por loja derivada da contagem; concorrência por versão e trava; concluir é idempotente e não se desfaz

**Alternativas:** (a) coluna "estoque aberto em" na Loja; (b) derivar da
`Contagem` tipo ABERTURA (nenhuma / ABERTA / FECHADA). Reabrir: (c) permitir;
(d) não, correção é contagem (1.7).

**Razão:** (b), sem número duplicado para discordar; um índice único PARCIAL
deixa uma abertura não descartada por loja (dois "Abrir estoque" juntos dão a
mesma contagem). Salvar um número faz `UPDATE Contagem SET versao + 1 WHERE
ABERTA` (trava e confere) e muda o item só na versão lida: outra pessoa salvou
antes = conflito com o número e o nome dela, e a pessoa escolhe; o mesmo
número de novo (rede caiu depois de gravar) = ok. Concluir pega `FOR UPDATE`,
confere a versão que a pessoa conferiu (mudou = "confira de novo") e grava um
`ABERTURA` por item com chave única (`abertura:<item>`): concluir duas vezes
devolve a abertura feita. (d): o razão é imutável; reabrir apagaria
movimentos. Descartar só vale para a contagem EM ANDAMENTO (nada foi para o
razão), com motivo. Permissões do catálogo 0.4, sem permissão nova: contar =
`estoque.contar` (operador conta), abrir/concluir/descartar =
`estoque.ajustar` (gerente e dona), ver = `estoque.ver`, sempre com a loja.

### 70. 2026-10-19 · ERP 1.6: conta-se em embalagens fechadas + solto; vazio é "não contado"; valor inicial pelo custo de referência, fotografado

**Alternativas:** forma de contar — (a) só a unidade base; (b) embalagens da
padrão + solto (kg/g, L/ml, un); (c) qualquer embalagem/variante. Não contado
— (d) vira zero sozinho; (e) bloqueia; (f) entra com zero só com confirmação
explícita. Valor — (g) gravar o custo no saldo; (h) snapshot no movimento de
abertura e, na tela, o valor pelo custo de referência de hoje.

**Razão:** (b) é o mínimo útil na câmara fria ("3 caixas + 2,4 kg"); variantes
ficam para a 1.7. A lista e o fator da embalagem são congelados ao começar
(Notion: mudança no cadastro não altera o passado); o digitado
(`embalagensMilesimos`, `soltoMilesimos`, escala) fica separado do
normalizado (`contadoMilesimos`). (f): Notion — "nenhum item não contado zera
silenciosamente"; o item fica `null` (verdade: ninguém contou) e o histórico
diz quantos entraram com zero e quem confirmou. Zero contado ("Não tem") é
contagem. (h): o movimento de ABERTURA guarda o valor da época (um
arredondamento por item; o total da contagem é a soma, bate com o razão); o
`SaldoEstoque` soma quantidade e valor do razão; a tela mostra o valor pelo
custo de referência de hoje (derivado, como todo custo do ERP). Sem preço ou
pré-preparo com custo incompleto = valor pendente, nunca "R$ 0,00" como fato
(no razão entra 0 e a tela conta à parte).

---

### 71. 2026-10-16 · Exceção registrada à regra "migrations só aditivas": troca do CHECK de sinal do livro de estoque (1.6)

**Alternativa:** manter o CHECK da 0.1 e representar o estorno como um tipo novo de movimento.

**Razão:** o estorno precisa do mesmo tipo do original (para o CMV e o livro contarem certo) com o sinal invertido. A migration `20261019000000_erp_estoque_abertura` faz DROP + ADD do CHECK na mesma transação: para movimento sem `estornoDeId` a regra é idêntica à da 0.1; o estorno é conferido por gatilho como espelho exato do original (mesma loja, insumo, tipo e documento, sinal trocado, nunca estorno de estorno) e índice único impede estorno duplo. O ADD valida as linhas existentes: se houvesse dado fora da regra, a migration falharia inteira. Provado pelos fiscais com dados da 1.5 (superuser e não-superuser, `migrate diff` vazio). **Não é precedente:** qualquer outra troca de regra existente passa pelo mesmo crivo (prova com dados reais + registro aqui).

### 72. 2026-10-20 · ERP 1.7: o ciclo é um pedaço por vez, pelo lugar; a frequência vem da curva ABC da loja

**Alternativas:** subconjunto — (a) sorteio diário; (b) por grupo/setor; (c) pelo lugar (conservação) com os vencidos pela frequência; frequência — (d) fixa por insumo; (e) por classe ABC do valor do saldo na loja.

**Razão:** (c) + (e): conta-se onde se está (câmara, freezer, prateleira) e o que mais pesa em valor volta mais vezes (A 7, B 15, C 30 dias por padrão, mudável na loja). Nunca contado = vencido. O gerente ainda marca à mão; "Recontar" no saldo abre com um insumo só — é como se corrige número errado da abertura (a 1.6 não reabre). Um insumo fica numa contagem aberta só (trava da loja ao planejar): duas contagens aplicando diferença sobre o mesmo item dobrariam o ajuste.

### 73. 2026-10-20 · ERP 1.7: o ajuste é contado − esperado do momento da contagem, somado ao saldo de agora

**Alternativas:** (a) saldo = contado (o que o Notion proíbe: apaga a nota que entrou depois); (b) diferença contra o saldo na hora de aplicar; (c) diferença contra o livro fotografado a cada número salvo.

**Razão:** (c): o esperado (`saldoSistemaMilesimos`) é o livro no instante em que a pessoa contou; a nota que entra depois continua no estoque (fica = atual + diferença), e a conferência mostra "depois de contar" para o gerente decidir se a mercadoria já estava na prateleira. Vale também para a corrida nota × contagem: qualquer ordem dá o saldo certo, porque a diferença não depende do saldo na hora de aplicar. `CONTAGEM` ± com `contagemItemId` (CHECK novo) e chave por item; valor pelo custo de referência de agora; não contado fica como está; item reaplicado depois por outra contagem fica de fora.

### 74. 2026-10-20 · ERP 1.7: "fecha sozinha" quando tudo bate dentro da tolerância; passou do prazo, fecha sem aplicar

**Alternativas:** (a) sempre o gerente aplica; (b) aplica sozinha quando o último item é contado e tudo bate dentro de uma tolerância por item definida pela loja; prazo — (c) cron que fecha; (d) estado derivado + gravado na próxima escrita.

**Razão:** (b): é o "contagem que fecha sozinha" (Notion) sem dar ao operador o poder de ajustar — quem decide é a regra que a dona deixou (tolerância em R$ por item, padrão R$ 5,00; 0 = só exato). Nunca fecha sozinha com item sem preço com diferença nem com movimento depois de contado (pede olho humano). (d): sem infraestrutura nova; cron atrasado não existe; contagem velha não se aplica como se fosse de agora (prazo = fim do dia seguinte, Rio). O "fechou sem aplicar" fica gravado na primeira escrita depois do prazo (salvar, aplicar, planejar, fechar), e a tela já o mostra antes.

### 75. 2026-10-20 · ERP 1.7: piso obrigatório = cobertura do período por valor E por insumos; fechamento por loja; números na loja, só a dona muda

**Alternativas:** piso — (a) contagem completa no fim do período; (b) cobertura mínima de contagens aplicadas no período; medida — (c) só itens; (d) valor e itens; onde configurar — (e) no parceiro; (f) na loja, pelo gerente; (g) na loja, só com "cadastrar lojas".

**Razão:** (b)+(d): é o inventário cíclico — o livro é confiável se o que pesa foi verificado no período; o fechamento conta o que falta ("para o piso": os de maior valor primeiro) e só aplica com as duas medidas no piso (padrão 80 % do valor, 50 % dos insumos; faixa 50–100 % e 0–100 %). A cobertura do fechamento conta os números dele pelo saldo de depois do ajuste (a mesma antes e depois de aplicar). (g): o gerente é quem fecha; se pudesse baixar o piso, ele não seria obrigatório. O fechamento é por loja (índice parcial loja × período), abre nos 3 últimos dias do período, sem cíclica aberta, e fotografa o estoque final (base do CMV real, 2.3). O período vem do `ParceiroFlow` (semanal: dia 1–7 = segunda…domingo); `PeriodoApuracao` é criado ao começar e o status dele segue do DRE (2.2). Migration aditiva: nenhuma regra existente trocada (a decisão 71 não se repete).

### 76. 2026-10-20 · ERP 1.7 (revisão do Guardião): o número vale para o instante em que foi digitado

**Alternativas:** (a) o esperado é o livro na hora em que o servidor recebe o número (1ª versão: o rascunho reenviado horas depois, com uma nota no meio, era comparado com o livro que já incluía a nota — a diferença apagava a nota e, dentro da tolerância, fechava sozinha); (b) o cliente manda a hora absoluta; (c) o cliente manda a IDADE do número (agora − quando digitou, no relógio do próprio aparelho) e o servidor prende o instante entre o início da contagem e agora.

**Razão:** (c): relógio errado do celular não conta (a idade é diferença no mesmo relógio); o instante nunca fica no futuro nem antes de a contagem existir (rascunho de 2 dias vale para o início dela). O esperado é o livro naquele instante — saldo de agora − Σ movimentos com `ocorridoEm` depois dele, numa consulta (um retrato) — e `contadoEm` é esse instante: o que entrou depois aparece em "depois de contar" e impede o "fecha sozinha" mesmo dentro da tolerância. A idade é dado do cliente, não confiável: o pior que um aparelho consegue é dizer que contou mais tarde (o mesmo que recontar de verdade). Junto: rascunho por contagem E pessoa (aparelho compartilhado), fotografia da contagem fechada imutável por gatilho (migration aditiva) e regras da loja só com as regras lidas (a trava de edição simultânea não desliga).

### 77. 2026-10-21 · ERP 1.8: requisição = pedido de saída do estoque da loja para um setor; a baixa é na ENTREGA, item a item, e não se repete

**Alternativas:** baixa — (a) ao pedir; (b) ao entregar. Parcial — (c) entrega única e o resto cortado; (d) várias entregas, o resto pendente até sair ou ser encerrado. Duplicidade — (e) confiar no botão; (f) versão lida + `FOR UPDATE` + chave por item × versão.

**Razão:** (b): pedir não tira nada da prateleira; quem entrega é quem sabe o que saiu. A baixa é um `REQUISICAO` (−) por item, valor pelo custo de referência de agora (como abertura e contagem), `requisicaoItemId` (CHECK novo: a requisição aponta o item), razão e saldo na mesma transação. (d): restaurante entrega o que tem e completa depois; "Atendida em parte" fica no quadro até sair o resto ou alguém encerrar (o corte fica à vista no detalhe e no histórico). Passar do pedido até o dobro é normal (a peça de queijo); acima, dedo errado. (f): duas abas, clique duplo ou rede que caiu: a segunda recebe "já atendida" ou "alguém entregou" — nunca baixa dupla. Estados com `PARCIAL` (ADD VALUE, migration aditiva); cancelar só a pedida (nada saiu), com motivo. Precisa do estoque aberto (a entrega trava a abertura, como a nota). Setor = os da 0.4 (CHECK), número por loja sob trava.

### 78. 2026-10-21 · ERP 1.8: saldo insuficiente não para a cozinha — entrega com confirmação, o negativo é o alarme

**Alternativas:** (a) recusar a entrega acima do saldo; (b) permitir em silêncio; (c) permitir com confirmação explícita de quem entrega e mostrar o negativo como alarme.

**Razão:** (c). Se o produto está na mão do estoquista, o livro é que está errado (nota sem lançar, contagem velha); travar a cozinha por saldo de sistema é pior que entregar e acusar (Notion "Da Ficha ao Fornecedor": "estoque negativo permitido de propósito"). A tela de entregar mostra "no livro fica −500 g" em vermelho com a palavra; o servidor só aceita com "entregar mesmo assim" marcado; o histórico registra; Divergências lista "abaixo de zero agora" até a próxima contagem. Sem o produto, entrega-se parcial.

### 79. 2026-10-21 · ERP 1.8: devolução por estorno + a baixa do líquido; nenhum tipo novo, nenhum CHECK trocado

**Alternativas:** (a) tipo novo `DEVOLUCAO` (+); (b) `AJUSTE` positivo; (c) estornar as baixas ativas do item e baixar de novo o líquido.

**Razão:** (c). (a) exigiria trocar o CHECK do sinal (a decisão 71 não se repete); (b) misturaria devolução com ajuste e tiraria o consumo da conta da requisição. Com (c), o estorno é espelho exato (o trigger confere), Σ `REQUISICAO` do item é o que de fato ficou com o setor (o consumo requisitado líquido que o cruzamento e o CMV usam), e o valor do líquido é proporcional ao das baixas da época (um arredondamento). `devolvidoMilesimos` fica à vista; quem recebe de volta é o estoque (`requisicao.atender`).

### 80. 2026-10-21 · ERP 1.8: cruzamento requisição × contagem por trechos entre contagens aplicadas; sumiço em R$; vigiar o pequeno e repetido; só leitura

**Alternativas:** (a) somar os `CONTAGEM` negativos do período; (b) por insumo, trechos entre duas contagens aplicadas consecutivas: consumo apurado (inicial + entradas − final) × requisitado × outras saídas lançadas. Pequenas diferenças — (c) ignorar o que ficou dentro da tolerância; (d) contar quantas vezes se repetiu e somar. Gravar — (e) lançar perda; (f) só relatório.

**Razão:** (b): é a conta que o dono entende ("tinha 3 kg, chegou 0, contou 1,9; consumiu 1,1 kg; a cozinha pediu 600 g; sumiram 500 g") e dá o mesmo número que o "esperado − contado" da 1.7, sem depender de quando o ajuste foi aplicado. A abertura vale da conclusão (o livro começa ali); as outras contagens, de quando o item foi contado; estornos entram com o sinal deles. A janela pega os trechos que TERMINAM nela (padrão: o período do parceiro). R$ pelo custo de referência de hoje (como a conferência). (d): o "fecha sozinha" aplica sem olho humano tudo o que cabe na tolerância; 2+ trechos assim no período viram "pequeno e repetido", com a soma (herança da 1.7). Por setor: o que pediu e o sumiço nos insumos que ele pede — onde olhar, não culpa (o sumiço não tem dono). (f): divergência não é perda comprovada (Notion "Estoque unificado"); o acerto do saldo já foi a contagem. Ver = `estoque.ajustar` (quem confere contagem).

### 81. 2026-10-22 · ERP 1.9: a precificação mora na ficha de prato; por baixo, o produto de venda da casa com as embalagens por canal

**Alternativas:** (a) tabela nova de embalagem por ficha; (b) colunas na `FichaTecnica`; (c) usar o `ProdutoVenda` da 0.1 (aponta a ficha) com `ProdutoEmbalagem` (produto × canal × insumo), criando o produto "da casa" (sem marca, nome = o da ficha) na primeira gravação.

**Razão:** (c), Regra Nº 2: o esquema da 0.1 já separou a venda da receita (decisão 26) e já tinha a camada de embalagem por canal com CHECK (nunca na loja) e FK composta. Sem tabela nova, portão e RLS ficam iguais. O nome do produto acompanha a ficha (mesma transação de `gravarFicha`), então o único `(parceiro, marca nula, nome)` também serializa dois "primeiros" produtos. Embalagem é insumo tipo Embalagem do estoque, por porção, SEM fator (rendimento ~100 %), pelo custo de referência (último preço, decisão 65): a nota mais cara muda o custo sem gravar nada. Gravar trava a ficha e confere a impressão da lista lida (como a variante da 1.1). Ver = `precos.ver`; editar embalagens = `fichas.editar` + `precos.ver` (o que vai no saco é operação); o operador não vê.

### 82. 2026-10-22 · ERP 1.9: taxa do iFood = comissão + pagamento online, por parceiro, sobre o preço; nada pré-preenchido

**Alternativas:** (a) uma porcentagem só; (b) comissão + pagamento online separados (como o contrato do iFood e o Notion "Lucro por pedido" mostram); (c) planos pré-cadastrados (Básico/Entrega) com os números do iFood.

**Razão:** (b). Separadas, a pessoa confere cada uma com o contrato; somadas, fica opaco. (c) inventaria número que muda por contrato e por época — a tela diz onde achar e nada vem preenchido: sem configurar, o iFood fica "Não configurada" e o canal, incompleto (ausência de dado é achado). Hipóteses registradas: as duas incidem sobre o preço do prato; mensalidade, taxa de entrega e taxa fixa por pedido não entram no custo do PRATO (são do mês e do pedido). Migration aditiva: `taxaPagamentoBp` + CHECK da soma < 100 %. Só quem muda preços (`precos.editar`, a dona) configura; editar é condicional ao `atualizadoEm`.

### 83. 2026-10-22 · ERP 1.9: a taxa sobre o preço aparece como porcentagem até a 1.10 — nunca um preço inventado

**Alternativas:** (a) supor um preço (ex.: custo × 3) para mostrar a taxa em R$; (b) esconder a taxa até a 1.10; (c) mostrar a camada como "26,2% do preço", com "a cada R$ 10,00: R$ 2,62", e o total como "custo sem a taxa + 26,2% do preço"; a conta com preço pronta e testada.

**Razão:** (c). (a) seria um número sem origem na tela de custo; (b) esconderia o canal mais caro. Com (c) o dono vê o peso da taxa sem preço, e a 1.10 só passa `precoCentavos` a `camadasDoCanal` (taxa em fração exata, um arredondamento na tela) — preço sugerido = custo sem taxa ÷ (1 − taxa − margem) cabe sem mudar as camadas.

### 84. 2026-10-22 · ERP 1.9 (herança a da 1.8): o negativo da entrega é conferido com os saldos travados

**Alternativas:** (a) ler o saldo sem trava e confiar na trava da requisição; (b) travar os saldos (`FOR UPDATE`, na ordem de `gravarMovimentos`, linha que falta criada em zero) antes de conferir.

**Razão:** (b). A trava da requisição só serializa a MESMA requisição; duas requisições do mesmo insumo entregues juntas liam o mesmo saldo e as duas passavam sem a confirmação. Com os saldos travados, a segunda espera e confere o saldo que a primeira deixou. Mesma ordem de trava do razão: sem deadlock com contagem e nota.

### 85. 2026-10-23 · ERP 1.10: margem bruta = preço − insumos − embalagens; líquida = bruta − taxa do canal; % sobre o preço

**Alternativas:** (a) bruta = preço − CMV dos insumos (embalagem fora); (b) bruta = preço − insumos − embalagens, líquida = bruta − taxa do canal; (c) líquida já descontando despesas fixas rateadas.

**Razão:** (b). Embalagem é custo do prato no canal (decisão 81); a taxa é o que o canal leva do preço. "Líquida" aqui é o que sobra do PRATO para pagar a casa e o lucro — dito assim na tela —, não o lucro do restaurante: despesa fixa, mensalidade e entrega são do DRE e do lucro por pedido (c misturaria rateio sem dado). Loja e delivery próprio não cobram sobre o preço: líquida = bruta. % sempre sobre o preço (como o dono lê CMV).

### 86. 2026-10-23 · ERP 1.10: margem-alvo da líquida, por canal do parceiro; sugerido = custo ÷ (1 − taxa − alvo), para cima ao centavo

**Alternativas:** alvo — (a) da bruta (estilo "CMV 30 %"); (b) da líquida; origem — (c) `DreMeta`; (d) `CanalConfig.margemAlvoPadraoBp` por parceiro × canal, com ou sem (e) override por prato. Arredondamento — (f) metade para cima; (g) para cima; (h) regra de cardápio gravada.

**Razão:** (b)+(d) sem (e)+(g). Com a taxa sobre o preço, só o alvo da líquida dá a fórmula do contrato (P = C ÷ (1 − t − m)) e o mesmo alvo vale em canais com e sem taxa; o alvo da bruta faria o iFood "bater a meta" perdendo dinheiro. `DreMeta` é meta de linha do DRE com vigência (outra pergunta, 2.x). O override por prato é o próprio preço; o campo `ProdutoCanal.margemAlvoBp` fica para quando houver o caso. Para cima ao centavo: o sugerido é o MENOR preço em centavos que atinge o alvo (metade para cima podia ficar um centavo abaixo). "De cardápio" (próxima ,90) é só um botão que preenche o campo — nenhuma regra inventada. iFood: alvo só com a taxa configurada, e taxa + alvo < 100 % conferido ao salvar qualquer um dos dois (a mesma linha, a mesma versão).

### 87. 2026-10-23 · ERP 1.10: preço próprio sobrescreve; vazio vale o sugerido; com custo incompleto o preço entra e as margens esperam

**Alternativas:** (a) exigir preço em todo canal; (b) vazio = o sugerido (acompanha o custo); (c) recusar preço com custo incompleto.

**Razão:** (b), e não (c): o preço é do cardápio, não depende de saber o custo; recusar travaria a dona por um insumo sem nota. O que não pode é número falso: com custo incompleto, sugerido e margens viram "Incompleto/Incompleta" com o porquê. Preço > 0 e ≤ R$ 100.000,00 por porção.

### 88. 2026-10-23 · ERP 1.10: o servidor recalcula tudo; a prévia é a mesma função, e o formulário só manda o texto do preço

**Alternativas:** (a) o navegador manda preço, sugerido e margens e o servidor confere; (b) o navegador manda só o texto do preço; o servidor trava a ficha, confere os preços lidos, lê o custo de agora e recalcula.

**Razão:** (b). Não há o que conferir se nada calculado vem do navegador — campo forjado nem é lido (teste). A prévia ao vivo chama a MESMA `precoDoCanal` com as entradas que o servidor serializou (BigInt em texto, ida e volta testada), então a tela e o salvo batem (prova visual). Duas abas: impressão dos preços lidos sob a trava da ficha (a mesma das embalagens); a segunda recebe "alguém mudou os preços".

### 89. 2026-10-23 · ERP 1.10: snapshot no histórico da ficha — preço, margem líquida antes/depois e o custo do canal na hora

**Alternativas:** (a) tabela nova de preços com o custo fotografado; (b) o retrato em texto no `HistoricoAlteracao` da ficha, na mesma transação.

**Razão:** (b): sem migration, no lugar onde o dono já olha ("Últimas alterações"), só o canal que mudou. O custo "na hora" é o lido DEPOIS da trava, na transação do preço; a nota que entra junto não espera o preço, e o histórico fica coerente (custo e margem do mesmo instante — teste de corrida). Se o custo mudou desde que a tela abriu, a frase avisa. Número para o DRE, se precisar, é herança (tabela própria na 2.x).

### 90. 2026-10-23 · ERP 1.10 (veto do Guardião): o histórico obedece "ver preços" — o leitor declara, o servidor tira

**Alternativas:** (a) mover o retrato do preço para uma entidade própria e filtrá-la como `NotaEntrada`; (b) `listarHistorico` com `verPrecos` OBRIGATÓRIO: sem ele, some a entidade `CanalConfig` e saem da ficha os campos de precificação (preço, margem, custo na hora, embalagens por canal; taxa e alvo vão com a entidade); linha que só tinha isso some.

**Razão:** (b). (a) cobriria só o preço e deixaria as embalagens e qualquer campo futuro na ficha; (b) é uma regra só, num lugar só, e o tipo obriga todo leitor (os 12 de hoje e os próximos) a decidir — esquecer não compila. O corte é no servidor, antes de virar texto da tela: o payload não leva. `obterFicha` nega por padrão. Os campos de precificação são uma lista (`CAMPOS_DE_PRECIFICACAO`) ao lado dos rótulos do histórico: campo novo de preço entra nela.



### 91. 2026-10-16 · ERP 0.5: o pedido de acesso mora FORA do tenant; o Parceiro Flow só nasce na ativação, já ATIVO e com dono

**Alternativas:** (a) criar o `ParceiroFlow` em RASCUNHO no envio da landing (a letra do contrato); (b) pedido em tabela própria (`PedidoParceiro`) fora do tenant, e o parceiro nasce quando o Rodolfo ativa; (c) reaproveitar o `Lead` do Barney.

**Razão:** (b). Spam nunca vira tenant: o `ParceiroFlow` não se apaga (o histórico tem FK Restrict), aparece na lista, na busca e no seletor do shell, e o slug (fixo depois de criado, decisão 33) seria escolhido por um desconhecido. Com (a) seria preciso slug editável em RASCUNHO, status RECUSADO no enum, um caminho para apagar spam e filtros em três lugares; e o RASCUNHO não recebe escrita (decisão 32), então não teria uso. (c) não serve: a unicidade do telefone do Lead devolveria um erro diferente (enumeração) e o lead entraria na cadência automática. O papel `erp_tenant` não lê o pedido (migration revoga; teste confere "permission denied"), o `prisma` do portal recusa os modelos e só `pedidos.ts` e a ativação em `credenciais.ts` os tocam. Na tela, o pedido aberto é "Aguardando liberação". **Desvio da letra do contrato, mesmo objetivo: registrar na seção 8 do Notion para o Rodolfo validar.**

### 92. 2026-10-16 · ERP 0.5: parceiro em RASCUNHO não entra; suspenso entra e lê (revoga a decisão 38 só para RASCUNHO)

**Alternativas:** (a) manter a 38 (rascunho entra e só lê); (b) rascunho não entra: login, sessão, escolha de parceiro e convite o ignoram, e criar acesso/link recusa nele.

**Razão:** (b). Com a ativação, quem deve ter acesso é parceiro ATIVO; um rascunho que "já entra" abre porta para quem ainda não foi liberado. A sessão já aberta morre na próxima requisição (`validarSessao` filtra o vínculo). Suspenso segue como na 38: entra e só lê (ele já foi cliente). Sem acesso à produção para contar quem ficaria de fora, a lista de parceiros do nível 1 avisa na linha de cada RASCUNHO com pessoas ativas: "ative para liberar o acesso". Ativar é a transição RASCUNHO → ATIVO que já existe.

### 93. 2026-10-16 · ERP 0.5: ativação atômica (parceiro + dono + convite + pedido + histórico) numa função de `credenciais.ts`, com trava e gravação condicional

**Alternativas:** (a) chamar `criarParceiro` e `criarAcesso` em sequência; (b) uma transação só que extrai o miolo de `criarAcesso` (`criarAcessoNaTransacao`) e cria o parceiro dentro dela.

**Razão:** (b): em (a) uma falha entre as duas deixaria parceiro sem dono, ou dono sem link. Trava `erp-pedido:<id>` + `updateMany` condicional à etapa e à versão lida: duas ativações (ou ativar × recusar) deixam um vencedor, e o outro recebe a frase com quem decidiu; nenhum segundo parceiro, dono ou link nasce (teste de corrida). O histórico do parceiro é o ÚLTIMO passo (depois dele a transação roda no papel do tenant, sem acesso a pedido nem a credencial, `tenant.ts`). O dono é o perfil Dono com a rede inteira. Só o nível 1 ativa. **Revisão (veto do Guardião, decisão 99): a ativação só cria pessoa nova; e-mail que já existe é recusado.**

### 94. 2026-10-16 · ERP 0.5: anti-abuso do formulário — trava e limite por IP, teto global, armadilha e resposta única, sem CAPTCHA de terceiros

**Alternativas:** (a) CAPTCHA de terceiros; (b) só armadilha; (c) limite por IP (3/h, 10/dia) + teto global (100 cartões/dia) em tabela própria, sob `pg_advisory_xact_lock`, + armadilha + resposta idêntica.

**Razão:** (c), a técnica da 0.3 (contar e anotar numa transação sob trava: 20 envios paralelos do mesmo IP dão exatamente 3). Tabela própria: pedido que falha não pode travar o login de quem divide o IP. CAPTCHA de terceiros mandaria dado do visitante para fora e exige conta e chave; o volume de hoje não justifica. A resposta é a mesma para pedido novo, reenvio (mesmo e-mail ou WhatsApp com pedido aberto: entra no mesmo cartão, que NÃO é reescrito) e armadilha, e o formulário nunca lê `UsuarioErp`: não dá para descobrir quem é cliente. Um teto de ruído por IP (40 linhas/hora) impede a tabela de crescer sem fim.

### 95. 2026-10-16 · ERP 0.5: convite sem SMTP — o link aparece uma vez, com "Copiar" e "Abrir no WhatsApp"; o token nunca é gravado

**Alternativas:** (a) enviar e-mail (não há SMTP); (b) enviar pela Evolution API (instância sem conexão); (c) mostrar o link uma vez, com wa.me para o número do pedido.

**Razão:** (c). Fecha a herança "o envio do link entra em `criarAcesso`" sem servidor de envio. O token vive só na resposta da ativação (estado da tela); não vai para o banco (só o SHA-256), o AuditLog, o histórico nem a URL (teste procura o token em 7 tabelas). Perdeu: "Gerar link novo" na Equipe, que já existe.

### 96. 2026-10-16 · ERP 0.5: LGPD — consentimento versionado e guarda de 180 dias do recusado; a rotina de expurgo fica como pendência

**Alternativas:** (a) guardar tudo sem prazo; (b) apagar o recusado sozinho aos 180 dias; (c) registrar o prazo e dar o botão "Excluir dados pessoais"; rotina automática depois.

**Razão:** (c). Caixa obrigatória com o texto decidido ("Autorizo a FlowFoods a usar estes dados só para falar comigo sobre a consultoria e o sistema.", versão `v1`, data gravada). O recusado fica guardado por 180 dias (o detalhe diz até quando); "Excluir dados pessoais" anonimiza o pedido recusado (nome, contato, cidade) e mantém o cartão e o histórico sem dado pessoal. O worker que apaga sozinho fica para a rotina de retenção (herança da 0.3).

### 97. 2026-10-16 · ERP 0.5: atraso do pedido — Novo > 2 dias, Em conversa > 7 dias sem movimento; filete de 2 px, não borda colorida

**Alternativas:** (a) prazo único; (b) por etapa; contagem — (c) 24 h corridas; (d) dias de calendário no Rio.

**Razão:** (b)+(d): Novo precisa de resposta rápida; conversa em andamento pode esperar uma semana. Dia de calendário no Rio (23:00 de ontem e 01:00 de hoje são dias diferentes). "Movimento" é mudar de etapa: o lead mandar de novo é sinal de interesse, não ação do Rodolfo, e não esconde o atraso. O sinal é o filete vermelho de 2 px à esquerda + "Xd de atraso" (a cor nunca é o único sinal); a identidade proíbe card com borda colorida, então é o filete pedido, como na 1.8 (que usa 3 px).

### 98. 2026-10-16 · ERP 0.5 (Regra Nº 2): um caminho só para criar parceiro — o formulário "Novo parceiro" sai; o pedido manual e a ativação o substituem

**Alternativas:** (a) manter o formulário e acrescentar o quadro ao lado; (b) o formulário sai: "Aguardando liberação" é o quadro, "Cadastrar pedido manual" é a entrada de quem não veio do site, e a ativação é a mesma.

**Razão:** (b). Dois caminhos criariam parceiros sem dono e sem link, e deixariam "Aguardando liberação" com dois significados. `criarParceiro` fica como função interna do seed e dos testes. O rótulo de RASCUNHO vira "Rascunho" (legado). O quadro é próprio (não uma generalização do da 1.8): o teste-guarda proíbe as telas compartilhadas de importar pedido.


### 99. 2026-10-17 · ERP 0.5 (veto do Guardião): a ativação do pedido só cria pessoa NOVA; e-mail que já existe em `UsuarioErp` é recusado

**Alternativas:** (a) reaproveitar a regra da 0.4 (e-mail existente só ganha o vínculo; senha de link de parceiro é revogada; link do nível 1); (b) recusar, com frase neutra, qualquer e-mail que já exista (com senha, convite pendente, acesso desativado), sem tocar em credencial nenhuma.

**Razão:** (b). Em (a), quem manda o e-mail de outra pessoa no formulário público e o próprio WhatsApp faz a ativação apagar a senha e os rostos dela e mandar o link do nível 1 (`wa.me`) para o atacante, que cria a senha e ganha uma sessão com o parceiro dele E o da vítima; o convite pendente sem senha caía do mesmo jeito. O dado do público não pode chegar a `criarAcesso`/`gerarNovoLink` com poder de revogar credencial. A frase: "Este e-mail já tem acesso ao ERP. Use outro e-mail para o dono; depois, em Equipe do parceiro, dê acesso a essa pessoa." (a Equipe, que é do nível 1 digitando, segue com a regra da 0.4). A conferência é dentro da transação e a corrida com a Equipe criando o mesmo e-mail cai no único do e-mail. Teste de regressão que vai até a sessão do atacante, em quatro variantes, e falha sem a correção. O formulário de ativação mostra a frase uma vez, no campo, e desabilita o botão enquanto o e-mail está em conflito.

### 100. 2026-10-17 · ERP 0.5: o motivo da recusa mora só no pedido; "Excluir dados pessoais" o troca por "[apagado]"

**Alternativas:** (a) copiar o motivo para o evento RECUSOU (só-inclusão: não dá para apagar); (b) o evento não leva o motivo; o pedido o guarda e a exclusão o anonimiza; (c) afrouxar o gatilho do evento.

**Razão:** (b). O motivo é texto livre e pode citar a pessoa; um registro que não se altera não pode guardá-lo. O histórico mostra "Recusado", quem e quando; o motivo aparece no painel do pedido e some na exclusão (a CHECK pede 3+ letras: "[apagado]"). O gatilho só-inclusão fica como está.

### 101. 2026-10-17 · UX.9: navegação por áreas — área = módulo, aba = item do menu (1:1), ações em `acoes[]`

**Alternativas:** (a) manter um item de menu por tela e só mudar o hub; (b) criar uma estrutura de abas separada do menu; (c) a mesma estrutura de `modulos.ts` serve o hub (área), o menu e as abas (aba), e as ações ("Novo insumo", "Lançar nota"...) saem do menu e vão para `acoes` da área.

**Razão:** (c). Uma fonte só: menu, abas, hub e ⌘K nunca divergem, e o hub deixa de mostrar 16 cards (5 deles ações) para mostrar 4 áreas. A ação fica no cabeçalho da aba (os botões "Novo" já existiam) e no ⌘K. Só configuração mudou; as telas são as mesmas.

### 102. 2026-10-17 · UX.9: nenhuma URL antiga muda e não há rota de "visão geral de área"; a entrada da área é a primeira aba permitida; única rota nova `/estoque/contagens`

**Alternativas:** (a) criar `/erp/cadastros`, `/erp/compras-e-fornecedores`... como visão geral; (b) redirecionar as URLs antigas; (c) o card do hub é a visão geral e leva à primeira aba permitida.

**Razão:** (c). `/erp/compras` e `/erp/estoque` já são telas e a visão geral as quebraria; `/erp/cadastros` ficaria ambígua com o Cadastro do parceiro do nível 1; um resumo pediria consultas e indicadores novos ("sem inventar indicadores"). Favoritos, `?de=`, `?feito=`, `?sem-acesso=1` e o histórico seguem iguais. A única rota nova é `/estoque/contagens` (escolhe a loja; uma só vai direto ao período), no `/erp` e no espelho do nível 1, porque as contagens só tinham entrada dentro da loja.

### 103. 2026-10-17 · UX.9: Precificação = aba sobre `/fichas/canais` (precos.ver); preço e margem por ficha ficam na lista e no detalhe

**Alternativas:** (a) uma lista de preços nova; (b) uma aba na mesma rota `/fichas` filtrada (inviável: `itemAtivo` lê só o caminho, sem a query); (c) a aba é a tela dos canais (taxa do iFood, embalagens, margem-alvo) e ganha o link "Margem de cada prato" para `/fichas?tipo=PRATO`.

**Razão:** (c). Preço e margem por ficha já estão nas colunas da lista, filtrados no servidor por "ver preços" (1.10); nenhuma lista nova, nenhuma permissão nova. O título da tela passa a ser o da aba ("Precificação").

### 104. 2026-10-17 · UX.9: abas como links de rota (`<nav>` + `aria-current`), em `src/components/erp/ui/abas.tsx`, montadas pelo shell

**Alternativas:** (a) `role=tablist` com painéis; (b) cada tela renderiza as próprias abas; (c) o shell renderiza, acima do conteúdo, as abas da área do item ativo (`abasDaArea`), como links.

**Razão:** (c). Cada aba é uma rota (voltar, link e prefetch funcionam), então `tablist` seria mentira semântica. Gerar no shell evita tocar 25 telas e garante que toda rota profunda mostre onde está. Visual de abas (sublinhado de 2 px, como o menu), distinto das pílulas de filtro. O teste de 1.1 que proíbe `src/app/erp/abas.tsx` continua valendo.

### 105. 2026-10-17 · UX.9: trilha `Início › Área › Aba › extra`, com a área como link; as telas de ação declaram a própria trilha

**Alternativas:** (a) deixar a área sem link; (b) mostrar também a área no nível 1; (c) área com link para a entrada dela; nível 1 como estava.

**Razão:** (c). A área sem link era um beco; no nível 1 as abas já dizem a área, então a trilha continua `Parceiros Flow › Aba` (menos níveis no tablet). As telas que eram itens do menu (Novo insumo, Nova ficha, Importar, Lançar nota, Novo fornecedor) agora dizem o próprio nome, e o "Fornecedores" repetido saiu; o teste proíbe a repetição.

### 106. 2026-10-17 · UX.9: rótulos — "Lançar nota" continua; "Fichas e produtos" é só rótulo; "Visão geral" é o `/estoque`; o hub e o seletor dizem "Áreas"

**Alternativas:** (a) "Nova compra" e "Produtos" como entidade; (b) manter os rótulos antigos nas abas.

**Razão:** "Lançar nota" é o termo das telas e do histórico da 1.5. "Produto" não existe como entidade nova (a ficha continua sendo a receita; `ProdutoVenda` é preço por canal): é rótulo da aba. O hub vira "Áreas da Rede" e o seletor "Área"; o nome longo de área quebra em duas linhas no menu em vez de cortar.

### 107. 2026-10-17 · UX.9: ação no ⌘K só com a área visível E a permissão da ação; achar nunca mostra dinheiro

**Alternativas:** (a) listar todas as ações e deixar o servidor recusar; (b) filtrar só pela permissão da ação; (c) a área precisa ter alguma aba permitida e a ação precisa da própria permissão.

**Razão:** (c). Quem só tem "lançar nota" sem "ver compras" não vê a área, então não vê a ação (perfil custom). O servidor segue recusando a tela e a action. Os resultados de busca de insumo e ficha não selecionam custo, preço nem margem (teste estático).

### 108. 2026-10-17 · UX.9: nível 1 — um grupo por área dentro de "Parceiros Flow"; Cadastro do parceiro fica em Rede e Equipe

**Alternativas:** (a) manter todas as telas num grupo só; (b) um módulo do nível 1 por área.

**Razão:** (a) deixaria o menu do nível 1 sem a estrutura que o parceiro vê; (b) misturaria as áreas do parceiro com Comercial e Clientes. Um grupo por área dá o mesmo vocabulário do parceiro, as abas saem de `item.area` e as ações vão para o ⌘K do nível 1.

### 109. 2026-10-17 · UX.9 (aprovação): título da tela = nome da aba; card de área com as abas como links irmãos; seletor com resumo curto

**Alternativas:** (a) renomear as abas para os títulos antigos ("Notas de compra", "Estoque por loja"); (b) alinhar os títulos às abas do contrato ("Compras", "Visão geral"); para o card — (c) manter as abas em texto; (d) cada aba um link próprio, com o título como link esticado.

**Razão:** (b) porque as abas são palavras do contrato do dono; "Estoque por loja" passa ao subtítulo da Visão geral. (d) porque o atalho "Contagens" no card poupa um clique: o título é o link principal e estica sobre o card (o card inteiro continua clicável) e as abas são links irmãos acima da camada esticada, sem link dentro de link e com foco por Tab. O seletor de área (estreito) ganha um `resumo` próprio de até 20 caracteres, para não cortar a frase. "Margem de cada prato" só aparece com "ver fichas".

### 110. 2026-10-17 · ERP 0.6: o texto da ajuda mora no código, versionado junto com a tela (`ajuda-textos.ts`), e um teste reprova ajuda desatualizada

**Alternativas:** (a) texto no banco, editável pela tela; (b) texto no Notion; (c) texto em código, uma entrada por tela, com versão por entrada e um `ajuda.lock.json` que guarda o hash do texto.

**Razão:** (c). A ajuda só vale se muda quando a tela muda: no mesmo diff, revisada com ela. Banco e Notion deixariam o texto andar sozinho, sem revisão e sem versão. O teste `tests/erp-ajuda.test.ts` reprova rota do ERP sem entrada, entrada órfã, permissão que não existe, jargão, "!", emoji, HTML e texto alterado sem subir a versão; `npm run ajuda:lock` regrava o lock e se recusa a gravar texto novo com a versão velha. É o "ajuda sempre atualizada" do contrato, em forma de gate. A regra entra no modelo de subfase: "Ajuda: chaves novas/alteradas".

### 111. 2026-10-17 · ERP 0.6: a chave da ajuda é a ROTA (padrão do Next); uma entrada pode cobrir várias rotas; sem variante por estado da tela

**Alternativas:** (a) chave por área ou por módulo; (b) chave por rota, com `variante` para a tela que muda de conteúdo (contagem cíclica × fechamento); (c) chave por rota, uma aula só por tela, com o caso especial escrito num bloco.

**Razão:** (c). A seção 9 manteve todas as URLs, então a rota é a identidade estável e a área só agrupa (o teste confere que a `area` da entrada é a área onde a tela acende no menu). Uma variante exigiria a página avisar o shell (`TrilhaDaPagina` só chega depois da hidratação: a caixa piscaria). Na contagem, um bloco diz "no fechamento do período, conte o que falta...". Novo e editar dividem a entrada. A única rota nova da seção 9, `/estoque/contagens`, tem a dela no `/erp` e no espelho do nível 1.

### 112. 2026-10-17 · ERP 0.6: a preferência é da PESSOA (global), numa tabela própria FORA do tenant, lida junto com a sessão

**Alternativas:** (a) por pessoa × parceiro, dentro do tenant; (b) cookie no aparelho; (c) tabela `PreferenciaErp` por `UsuarioErp`, sem `parceiroId`, como as outras credenciais.

**Razão:** (c). Aprender o sistema é da pessoa: quem está em dois parceiros escolhe uma vez, e a escolha vale em qualquer aparelho (cookie não vale). Vem na MESMA ida ao banco de `validarSessao` (sem consulta extra, sem flash) e fica fora da RLS: nenhuma tabela de tenant muda, `erp_tenant` não tem GRANT (a migration revoga no padrão condicional da 0.3), o `prisma` do portal recusa e só `credenciais.ts` grava. Apagar a pessoa apaga a preferência (CASCADE). `fechadas` guarda `chave@versão`, no máximo 300 (CHECK com função imutável, o mais velho sai), e `escolhidaEm` nulo = ainda não respondeu. Migration aditiva `20261024000000_erp_preferencia_ajuda`, `migrate diff` vazio.

### 113. 2026-10-17 · ERP 0.6: a aula é filtrada pela PERMISSÃO efetiva, não por setor nem por perfil; o filtro é conforto, e o servidor só entrega o que a pessoa pode ler

**Alternativas:** (a) texto por perfil (dono, gerente, operador); (b) por setor; (c) bloco com `para: [permissões]` (qualquer uma).

**Razão:** (c). Perfil próprio existe e setor não concede nada (decisão 39): o que a pessoa faz é o que ela pode. O operador nem recebe o bloco sobre preço, na caixa e na gaveta (o layout entrega ao shell o registro já filtrado). Mas o texto é documentação do produto, sem dado de nenhum parceiro: o filtro não é segurança, e a permissão de verdade continua sendo decidida pela página e pela action. Todo registro precisa de ao menos um bloco para todos.

### 114. 2026-10-17 · ERP 0.6: a caixa é desenhada pelo shell a partir da rota, no HTML do servidor; funciona sem JavaScript

**Alternativas:** (a) cada página pede a sua caixa (80 edições); (b) o shell, cliente com SSR, resolve a rota (`usePathname`) e a preferência vem do layout.

**Razão:** (b). Zero edição nas páginas, nenhuma tela esquece. A caixa é a mesma conta no servidor e no navegador (`caixaDaTela`), então quem fechou ou desligou recebe o HTML SEM a caixa: sem flash e sem diferença de hidratação (provado com CPU 6× e rede lenta). Os botões são `<form action>` de server action: sem JavaScript a caixa vem e "não mostrar de novo" recarrega sem ela; com JavaScript some na hora (otimista, descartada se a preferência do servidor mudar). O botão "Ver tudo", que precisa de JavaScript, nasce escondido.

### 115. 2026-10-17 · ERP 0.6: a pergunta da 1ª vez mora dentro da primeira caixa, sem modal; sem resposta, as dicas ficam ligadas

**Alternativas:** (a) modal na 1ª entrada; (b) pergunta na caixa, "Manter as dicas" ou "Desligar".

**Razão:** (b). Quem conta estoque de luva não pode ser travado por uma janela. A pergunta aparece na caixa de qualquer tela até ser respondida; responder (ou religar em "Seu acesso") grava `escolhidaEm`. Desligar tira só as caixas: o "?" no topo continua sempre à mão, e instrução de campo (microtexto ligado por `aria-describedby`) nunca some.

### 116. 2026-10-17 · ERP 0.6: texto novo sobe a versão e a caixa volta com "Mudou"; "fechar" só aceita `chave@versão` que existe no registro agora

**Alternativas:** (a) fechar guarda só a chave; (b) fechar guarda `chave@versão` e a action aceita qualquer texto; (c) idem, com lista branca contra o registro e teto.

**Razão:** (c). Fechar a versão 1 não cala a versão 2: quem tinha fechado vê a caixa de novo, com a etiqueta Mudou (só quem teve uma versão antiga fechada; quem nunca viu não ganha etiqueta). Chave forjada, de versão que não existe ou gigante é recusada sem gravar. A gravação é uma instrução só (`ON CONFLICT`, trava a linha): duas abas fechando caixas ao mesmo tempo não perdem nenhuma, fechar de novo não duplica, a versão antiga da mesma caixa sai e o teto de 300 tira a mais velha.

### 117. 2026-10-17 · ERP 0.6: a `Dica` morre; um caminho só para explicar (`LinkDeAjuda` abre a gaveta na seção certa)

**Alternativas:** (a) manter a `Dica` ao lado do framework; (b) migrar os textos soltos de aula para o registro e apagar a `Dica`.

**Razão:** (b), Regra Nº 2. "Como a conta é feita" (3 parágrafos) virou a seção `conta` da ficha, só para quem tem `precos.ver`; "Como abre o estoque de uma loja" virou a seção `abertura` do estoque; o texto solto das telas de contar (`explicacao`) virou a aula de `abertura` e `contagens/[id]`. No lugar ficam `LinkDeAjuda` (só abre a gaveta). Ficam como estão, por não serem aula: dicas de campo (`aria-describedby`), `<details>` que mostram dado e subtítulos de painel. "O servidor refaz a conta ao salvar" virou "A conta é refeita na hora de salvar".

### 118. 2026-10-17 · ERP 0.6: o nível 1 dentro do parceiro só tem o "?"; as telas do Barney não têm ajuda

**Alternativas:** (a) o Rodolfo também com caixas e preferência; (b) só o botão "?", lendo o mesmo registro com todas as permissões.

**Razão:** (b). O nível 1 não é uma `UsuarioErp`: não tem onde gravar preferência, e a caixa de aula é para quem usa o ERP todo dia. A gaveta dele não fala de preferência. Telas do Barney (Hoje, Leads, a lista de parceiros, o quadro de onboarding) não casam com nenhuma entrada, então não têm "?".

### 119. 2026-10-17 · ERP 0.6: as ações da preferência são da própria pessoa e nunca recebem quem ela é

**Alternativas:** (a) a action recebe o id da pessoa; (b) o id vem só da sessão validada dentro de `credenciais.ts`.

**Razão:** (b). `acaoAjudaFechar`, `acaoAjudaDicas` e `acaoAjudaReabrir` só leem o texto da caixa ou a escolha; o `usuarioId` sai da sessão do cookie `ff_erp`, revalidada a cada gravação (sessão encerrada não grava). Campo `usuarioId` forjado no formulário é ignorado (teste com banco). O nível 1 (JWT do next-auth) não tem esse cookie: nada grava. Não pedem permissão (é preferência da pessoa) e valem até em parceiro suspenso, porque não tocam dado do tenant.

### 120. 2026-10-17 · ERP 0.6: o "?" fica no topo entre a busca e o sino; a gaveta entra pela direita (desktop) ou vira folha embaixo (< 600 px)

**Alternativas:** (a) popover colado no botão; (b) página de ajuda; (c) `Dialogo` nativo com `lado="direita"`.

**Razão:** (c), estendendo o `Dialogo` (não criando outro): fundo inerte, Esc fecha, foco vai ao título ao abrir e volta a quem abriu (o "?" quando o atalho `?` abriu). O atalho `?` não dispara dentro de campo nem com outra janela aberta. O botão tem alvo de 44 px também no celular (o seletor de visão cede espaço na barra estreita). A gaveta traz a aula, as seções, "Outras telas de {área}" (as abas que a pessoa já pode abrir) e a saída "Fale com a FlowFoods".

### 121. 2026-10-17 · ERP 0.6 (aprovação): a caixa das telas de contar nasce recolhida

**Alternativas:** (a) caixa aberta em toda tela; (b) caixa recolhida (uma linha que abre) onde a lista precisa ficar à vista no celular.

**Razão:** (b) para `abertura` e `contagens/[id]`. Medido a 390 × 844: aberta, a caixa tem 313 px e leva o 1º campo de contagem a 931 px (fora da tela); recolhida tem 46 px e o campo fica em 665 px. É um `<details>` (funciona sem JavaScript), só muda o desenho: fechar, "Mudou", versão e a pergunta da 1ª vez (que a deixa aberta) valem igual. Marca `recolhida: true` na entrada.

### 122. 2026-10-17 · ERP 0.6 (aprovação): `/entrar` passa de `no-referrer` para `same-origin`

**Alternativas:** (a) manter `no-referrer` e aceitar o login sem JavaScript quebrado; (b) `same-origin`.

**Razão:** (b). A intenção da 0.3 (commit 9ac5b61) era o token do link de primeiro acesso, que vai no endereço, não vazar por Referer: com `same-origin` nenhum site de fora recebe o endereço (provado interceptando o WhatsApp). Com `no-referrer` o navegador mandava `Origin: null` no POST e o Next recusava a server action (500 sem JavaScript). Provado: login e senha errada sem JavaScript funcionam.


### 123. 2026-10-17 · ERP 2.1: o grão do faturamento é loja × canal × dia civil do Rio, sem marca

**Alternativas:** (a) loja × marca × canal × dia (a coluna `marcaId` já existe); (b) loja × canal × dia, `marcaId` nulo por ora.

**Razão:** (b). Não há vínculo loja × marca no esquema: misturar linhas com e sem marca no mesmo grão somaria em dobro. A marca entra com a integração por loja do iFood, sob a regra "um grão é lançado sem marca OU por marca, nunca os dois". O dia é o civil do Rio (`@db.Date`, `hojeNoRio`), nunca derivado de UTC: o caixa que fecha à meia-noite não muda de dia.

### 124. 2026-10-17 · ERP 2.1: o número é a venda de produtos dos pedidos concluídos, líquida do desconto da casa ("o pedido não é a venda")

**Alternativas:** (a) total do pedido como o canal reporta (com taxa de entrega, gorjeta, cancelados); (b) venda dos produtos, de pedidos concluídos, já sem desconto/cupom pago pela casa.

**Razão:** (b). É o que vira receita do DRE (2.2); taxa de entrega cobrada do cliente, 10 %/gorjeta e pedido cancelado não são venda. No iFood: total dos itens menos o incentivo que a loja bancou; a comissão é dedução da 2.2 (via `CanalConfig`). `pedidos` = pedidos concluídos; `clientes` = atendimentos (salão: pessoas; delivery e iFood: em branco vale os pedidos), não clientes únicos. Desconto não vira campo agora; se entrar, bruto = valor + descontos (aditivo, o significado de `valor` não muda). Ticket médio é Σ valor ÷ Σ pedidos do recorte, derivado: nunca gravado, nunca média de médias.

### 125. 2026-10-17 · ERP 2.1: uma fonte por grão: o humano (digitado ou planilha) divide UMA linha, e a integração vence na leitura

**Alternativas:** (a) somar digitado + planilha + integração; (b) a mesma chave determinística para digitado e planilha (reimportar é correção) e, havendo linha de integração no grão, vale só a soma dela, com a digitada à vista como conferência.

**Razão:** (b). Chave humana `manual:<loja>:-:<canal>:<dia>` (índice único parcial no SQL como cinto); a integração usa outro espaço de chave (`<fonte>:<tipo>:<idExterno>`, o CHECK separa os dois). Somar duplicaria venda quando o digitado e a integração descrevem o mesmo dia. A leitura é UMA, `faturamentoDosGraos`; a 2.2 só lê por ela. Teste com linha de integração plantada prova a precedência e a conferência.

### 126. 2026-10-17 · ERP 2.1: vazio não é zero; "Não vendeu" grava 0/0/0; `Loja.canaisDeVenda` diz o que cobrar

**Alternativas:** (a) canal em branco = zero; (b) em branco = sem lançamento (falta), zero só se a pessoa disser; (c) idem, com os canais que a loja vende configuráveis.

**Razão:** (c). Falta = canal que a loja vende, sem lançamento, de quando ela começou a lançar (1º lançamento) até ontem; hoje fica "em aberto". Unidade 100 % delivery desliga a Loja em `canaisDeVenda` (CHECK: pelo menos um canal), editável em Lojas e marcas por quem tem `lojas.gerir`, com antes/depois no histórico; desligar não apaga o que já foi lançado. A falta conta canal-dia (cada canal em cada dia).

### 127. 2026-10-17 · ERP 2.1: corrigir é no lugar, condicional ao `atualizadoEm`; remover exige motivo

**Alternativas:** (a) estorno e lançamento novo (como o livro-razão do estoque); (b) UPDATE condicional à versão lida de cada canal, antes/depois no histórico; remover = DELETE com motivo.

**Razão:** (b). Faturamento é a fotografia do dia, não movimento. Duas abas: a segunda recebe "Fulano lançou o iFood deste dia agora: R$ X · N pedidos" e nada é sobrescrito; salvar tudo ou nada. Regravar o mesmo número (duplo clique, 10 gravações paralelas iguais) é "igual": uma linha, um histórico. Números diferentes na corrida: 1 vence, N−1 recebem o conflito (`INSERT … ON CONFLICT DO NOTHING`, não a exceção, para a transação não abortar). Remover (3 a 200 letras de motivo) guarda o lançamento inteiro no histórico e o dia volta a "sem lançamento"; linha de integração não se remove à mão.

### 128. 2026-10-17 · ERP 2.1: a planilha é CSV com modelo, prévia sem gravar, erro por linha e proteção contra fórmula

**Alternativas:** (a) importar direto; (b) prévia (nova, vai mudar com antes → depois, igual, com erro) e confirmação que leva a impressão da prévia.

**Razão:** (b). `;` recomendado (a vírgula é o decimal do Brasil); loja pelo nome (sem caixa nem acento), canal por loja | delivery | ifood; limites de 256 KB, 5.000 linhas, 20 colunas, 200 letras por campo, 30 s. Célula que começa com `= + - @`, tab ou CR nunca casa loja ou canal e é recusada no número; o eco é cortado em 40 letras, sem controle nem bidi, e renderizado como texto. A importação refaz a prévia DENTRO da transação, sob a trava, e se a impressão não bate recusa tudo ("mudou desde a prévia"). Linha repetida no arquivo = erro nas duas; loja inexistente, de outro parceiro ou fora do acesso recebem a MESMA frase. Planilha e digitação compartilham a chave: dia lançado à mão e depois importado é a mesma linha (origem passa a IMPORTACAO), sem soma.

### 129. 2026-10-17 · ERP 2.1: o contrato da integração fica desenhado, sem implementação

**Alternativas:** (a) implementar o iFood agora; (b) só o formato e a leitura.

**Razão:** (b). `<fonte>:<tipo>:<idExterno>` (`pedido` ou `dia`), `origem = INTEGRACAO`, `origemRef = idExterno`, upsert por chave (reenviar atualiza, nunca soma), pedido só entra CONCLUÍDO e cancelado depois é a mesma chave zerada. O worker grava por `doParceiro` (o portão confere parceiro ATIVO), pega a mesma trava e respeita período fechado. O mapeamento loja do iFood → `Loja` é da fase da integração. Nada disso grava na 2.1: só `chaveDeIntegracao`, o tipo `EntradaDeIntegracao` e a leitura que já faz a integração vencer.

### 130. 2026-10-17 · ERP 2.1: permissões sem catálogo novo; gravar exige ver e lançar na loja de CADA linha

**Alternativas:** (a) permissão nova (`faturamento.importar`); (b) as que o catálogo já tinha: `faturamento.ver` e `faturamento.lancar`, ambas por loja.

**Razão:** (b); `VERSAO_DO_CATALOGO` fica 1 e o módulo deixa de ser `emBreve`. Telas pedem `faturamento.ver` com a loja; gravar, remover e importar pedem ver e lançar, e a planilha confere a loja de cada linha. Dono e Gerente têm; Operador não (o caixa que fecha o dia ganha as duas como extra no ajuste por pessoa). Loja fora do alcance, de outro parceiro e inexistente são 404 iguais. Quem não tem `faturamento.ver` não recebe nada de faturamento: nem na área, nem no ⌘K, nem no histórico (decisão 133).

### 131. 2026-10-17 · ERP 2.1: migration aditiva, robusta a linha antiga, segura para superusuário e dono não-superusuário

**Alternativas:** (a) CHECKs que podem reprovar a migration por dado antigo; (b) NOT VALID + tentativa de VALIDATE que avisa e segue.

**Razão:** (b). `20261025000000_erp_faturamento`: `FaturamentoLancamento.atualizadoPorNome`, `Loja.canaisDeVenda`, oito CHECKs (tetos de R$ 1 mi, 100 mil pedidos/clientes, valor > 0 exige pedido, data ≥ 2020, espaço de chave, integração com `origemRef`, tamanhos, loja com pelo menos um canal) e o índice único parcial do grão humano. Cada CHECK entra NOT VALID e é validado em seguida; linha antiga que viole deixa o CHECK NOT VALID e um WARNING com o nome (vale para escrita nova). O índice único do grão é criado dentro de `BEGIN … EXCEPTION WHEN unique_violation`: duplicidade humana antiga não cria o índice e avisa. **Veto do Guardião (1ª reprovação):** a primeira versão checava duplicidade com `SELECT … HAVING count(*) > 1`; com dono não-superusuário e FORCE RLS esse SELECT enxerga 0 linhas (a RLS vale para a consulta, não para a construção do índice nem para o VALIDATE, que leem a tabela inteira), "passava" e o `CREATE UNIQUE INDEX` quebrava com 23505, prendendo o deploy (P3018). Agora nenhum passo da migration depende de SELECT sob RLS, e o teste planta duplicada antes da migration como superusuário, dono com RLS forçada e dono sem RLS (rodado contra a migration antiga, os dois cenários do dono com RLS falham). Como o WARNING não aparece no log do deploy automático, `npm run erp:conferir-migracao` lista, depois do deploy, os CHECKs que ficaram NOT VALID e o índice ausente (sai com código 1 se houver pendência). Provado com dado antigo plantado (contagem preservada, `tests/erp-faturamento-migracao.db.test.ts`) e em banco novo como superusuário, dono não-superusuário com RLS e sem RLS; `migrate diff` vazio. Nenhuma tabela nova: portão, RLS e GRANT iguais.

### 132. 2026-10-17 · ERP 2.1: o período FECHADO recusa escrita de faturamento, pela trava compartilhada que a 2.2 usará

**Alternativas:** (a) conferir o período sem trava; (b) trava `pg_advisory_xact_lock_shared('erp-faturamento:'||parceiroId)` em toda escrita, e o fechamento da 2.2 pega a MESMA chave exclusiva.

**Razão:** (b). Sem trava há janela: o fechamento lê o faturamento enquanto alguém ainda grava no período. Com a trava, ou a escrita termina antes e entra no fechamento, ou espera e é recusada ("O período X já foi fechado no DRE"). A 2.1 não cria nem fecha período: só lê `PeriodoApuracao` e expõe `travarParaFechar` (testado: lançar espera o fechamento em curso e depois é recusado).

### 133. 2026-10-17 · ERP 2.1: o histórico só entrega faturamento a quem passa `verFaturamento: true`; ausente é fechado

**Alternativas:** (a) parâmetro obrigatório como o `verPrecos` da 1.10 (editar ~50 chamadas); (b) opcional, e ausente = não vê.

**Razão:** (b) é mais forte que (a): quem esquece de decidir não vaza. As linhas de `FaturamentoLancamento` saem na consulta (lição da decisão 90: o filtro é no servidor, o payload não leva a linha); o filtro "Faturamento" da tela some para quem não pode. Teste monta a página do Histórico de um perfil com `historico.ver` sem `faturamento.ver` e confere HTML e payload; o mesmo teste tem o controle positivo (quem tem as duas vê).

### 134. 2026-10-17 · ERP 2.1: "Faturamento e DRE" é uma área com uma aba ("Faturamento") e duas ações

**Alternativas:** (a) abas "Lançamentos" e "Importar"; (b) aba única e as ações "Lançar o dia" e "Importar faturamento" no cabeçalho e no ⌘K.

**Razão:** (b), a regra da seção 9 (área → abas → ações): lançar e importar são ações, não seções. Uma aba sozinha não vira barra de abas; o menu e o hub levam a ela. As ações são só de quem tem `faturamento.lancar`; "Importar faturamento" (e não "Importar planilha") para não repetir o rótulo da ação das fichas no ⌘K. Com uma loja só no acesso, "Lançar o dia" vai direto ao dia de hoje (o gerente no celular não escolhe nada).


### 135. 2026-10-17 · ERP 2.2a: a 2.2 se divide em 2.2a (DRE ao vivo) e 2.2b; o plano de contas padrão vive em código

**Alternativas:** (a) entregar a 2.2 inteira (metas, comparação, fechamento); (b) 2.2a = o DRE que já funciona no meio do mês; 2.2b = metas, ano passado, fechar e reabrir período.

**Razão:** (b), aprovada pelo Maestro: o dono precisa ver o resultado do mês antes de precisar de meta ou de fechamento, e a fotografia do fechamento só faz sentido sobre um DRE já provado. O plano padrão fica em código (`PLANO_PADRAO`) com `codigo` estável por linha; o parceiro o grava na primeira escrita (idempotente, sob trava) e, até lá, a leitura é virtual (sem gravar). Assim uma mudança do padrão não vira migration de dado e o parceiro novo nunca vê DRE vazio.

### 136. 2026-10-17 · ERP 2.2a: linha do plano se renomeia e se oculta, nunca se apaga; o grupo não muda; só quem tem a rede inteira edita

**Alternativas:** (a) apagar linha sem uso; (b) renomear, ocultar e criar, sem apagar nem mover de grupo; (c) deixar o gerente de uma loja editar.

**Razão:** (b). Apagar quebra histórico e a futura fotografia; mover de grupo muda resultados já vistos. Oculta sai do formulário e continua no DRE dos períodos em que tem valor. Plano e regra do período valem para a casa toda, então `metas.editar` passou a ter `exigeRede` (o gerente de uma loja não edita nem vê o botão). A chave da linha é o `codigo` ou `id:<id>`, nunca o nome (renomear não perde nada).

### 137. 2026-10-17 · ERP 2.2a: despesa é por competência e a apropriação é por arredondamento acumulado, exata ao centavo

**Alternativas:** (a) dividir o valor pelos dias e arredondar cada dia; (b) arredondar o acumulado, `round(V·k/D)`, e tirar a diferença; (c) guardar uma linha por dia.

**Razão:** (b). A soma das fatias fecha o valor ao centavo, o erro de qualquer fatia é menor que 1 centavo e não depende de como os outros períodos cortam o mesmo valor (semana, quinzena, mês). (a) perde ou sobra centavos; (c) infla o banco e torna a edição frágil. A competência é um dia, um mês ou um intervalo de até 366 dias; o valor guardado é o da despesa inteira, a apropriação é conta (BigInt), não coluna. Exemplo da prova: R$ 6.000,00 em outubro, até ontem (16 de 31 dias) = R$ 3.096,77.

### 138. 2026-10-17 · ERP 2.2a: loja ou rede, sem rateio; duplo envio, duas abas e período fechado têm resposta própria

**Alternativas:** (a) ratear a despesa da rede entre as lojas; (b) a despesa é de UMA loja ou da rede, e o DRE mostra o resultado da loja antes das despesas da rede.

**Razão:** (b). Rateio é opinião (por faturamento? por área?) e esconde o que a loja realmente rende; a tabela "Por loja" fecha com a linha "Rede, com as despesas da rede". Lançar leva um `envio` aleatório (duplo clique = uma despesa, "já lançada"); editar, remover, pagar e desfazer são condicionais a `atualizadoEm` (a segunda aba recebe o conflito e nada é sobrescrito); remover exige motivo; despesa em período FECHADO é recusada pela trava compartilhada da 2.1, olhando o intervalo inteiro da competência.

### 139. 2026-10-17 · ERP 2.2a: recorrência é uma cadeia de despesas, e "Lançar as do mês passado" é idempotente e confere o valor

**Alternativas:** (a) uma despesa recorrente que se projeta sozinha nos meses; (b) cada mês é uma despesa própria encadeada (`repeteDeId`), criada quando a pessoa confirma.

**Razão:** (b). O aluguel muda, o salário reajusta e a luz varia: projetar sozinho põe número que ninguém conferiu no DRE. A tela mostra o valor do mês passado só como ponto de partida e cria apenas as que faltam (índice único `parceiroId + repeteDeId`: repetir não duplica); o gerente de uma loja só enxerga e lança as da loja dele. "Repete todo mês" vale só para mês inteiro; "Não repete mais" interrompe a cadeia. O DRE avisa "Falta lançar" quando uma recorrente do mês passado ainda não tem a deste mês.

### 140. 2026-10-17 · ERP 2.2a: contas a pagar mínimas, sem caixa nem conciliação

**Alternativas:** (a) módulo financeiro completo; (b) `vencimento` e `pagaEm` opcionais na despesa, filtro "A pagar" e três números (vencidas, vencem em 7 dias, total).

**Razão:** (b). O dono precisa saber o que vence, não conciliar banco. Pagar não muda o DRE (o DRE é competência) e se desfaz. Conciliação, fornecedor e forma de pagamento ficam fora até alguém pedir.

### 141. 2026-10-17 · ERP 2.2a: o período tem UMA regra por parceiro, versionada, e o DRE e a contagem de estoque leem pelo mesmo módulo

**Alternativas:** (a) deixar `ParceiroFlow.periodoTipo` para o estoque e criar outra regra para o DRE; (b) tabela `RegraDoPeriodo` (mensal, quinzenal, semanal e o dia em que começa, por `vigenteDesde`), lida só por `periodos.ts`.

**Razão:** (b). O CMV só fecha se o DRE e o estoque usam as mesmas datas. A migration copia a regra antiga para a primeira linha (antes de ligar a RLS), a 1.7 passa a ler por `periodoDe`/`periodoAnteriorDe`/`registrarPeriodo`, e as colunas antigas ficam sem uso (limpeza própria depois). `PERSONALIZADO` sai da tela e de regra nova; vira só legado. A tabela é só inclusão (gatilho) e o `parceiroId` é imutável.

### 142. 2026-10-17 · ERP 2.2a: regra nova nunca é retroativa e o banco recusa períodos que se sobrepõem

**Alternativas:** (a) a regra nova vale já e recalcula o passado; (b) vale a partir do dia seguinte ao fim do período de agora, com o primeiro período novo cortado no começo.

**Razão:** (b). Nenhum período passado ou em curso muda de data nem de número; uma regra futura ainda pendente pode ser trocada ou cancelada. Um gatilho (`PeriodoApuracao_sem_sobreposicao`) impede dois períodos que se sobrepõem, mesmo com duas abas ou uma contagem registrando o período ao mesmo tempo (`registrarPeriodo` pega `travarPeriodos`). Período já registrado pela contagem mantém as datas dele. Na prova: regra quinzenal salva em 17/10 vale em 01/11; outubro continua igual.

### 143. 2026-10-17 · ERP 2.2a: o DRE é uma estrutura única, percentuais sobre a receita bruta, zero é "—"

**Alternativas:** (a) DRE só com o que tem valor; (b) estrutura fixa (receita por canal, deduções, CMV, variáveis, pessoal, ocupação, utilidades, administrativas, marketing, outras, financeiras) com as linhas sem valor visíveis; (c) percentual sobre a receita líquida.

**Razão:** (b) com % da receita bruta (em pontos-base, inteiro): é o que o dono de restaurante lê e permite comparar lojas. A estrutura estável mostra o que NÃO foi lançado (ausência de dado é achado). Zero vira "—", nunca "R$ 0,00" nem "0,0 %"; sem faturamento, a receita também é "—". Linha calculada (receita líquida, margem, resultados) é do sistema.

### 144. 2026-10-17 · ERP 2.2a: a taxa do iFood é ESTIMADA pela configuração da loja, um arredondamento por loja

**Alternativas:** (a) esperar o repasse real do iFood; (b) faturamento do iFood × (comissão + pagamento online) do `CanalConfig`, arredondado uma vez por loja; a rede é a soma.

**Razão:** (b), dito na tela ("estimada pela taxa configurada"). O repasse real chega depois e muda; sem estimativa o DRE do mês corrente mente para cima. Um arredondamento por loja faz a rede ser exatamente a soma das lojas. Sem a taxa configurada, a linha diz "falta configurar a taxa" e o resultado diz "sem contar a taxa do iFood". Limite conhecido: usa a taxa de HOJE até existir a fotografia do fechamento (2.2b).

### 145. 2026-10-17 · ERP 2.2a: o CMV aparece como "Em breve", sem número, e tudo que depende dele diz "sem contar o CMV" (sem citar fase interna na tela)

**Alternativas:** (a) usar uma porcentagem fixa de CMV; (b) a linha existe, sem número, e margem e resultados se declaram "sem contar o CMV".

**Razão:** (b). Número inventado vira decisão errada; sem número é hipótese dita como hipótese. A linha `cmv` já está no plano e em `montarDre`: quando a 2.3 trouxer o custo, os avisos saem sozinhos.

### 146. 2026-10-17 · ERP 2.2a: período em curso é parcial, dia a dia até ontem, sem projeção; rede e loja são visões do mesmo cálculo

**Alternativas:** (a) projetar o mês pelo ritmo; (b) só o que já aconteceu, até ontem ("dia 17 de 31"), com a despesa entrando dia a dia.

**Razão:** (b). Hoje ainda está aberto e projeção é promessa de resultado. Faturamento faltando aparece como "Incompleto: N lançamentos", e a receita só conta o que foi lançado. A rede e a loja usam a mesma `montarDre`; a loja nunca recebe despesa da rede. Período encerrado mostra o período inteiro.

### 147. 2026-10-17 · ERP 2.2a: permissões sem catálogo novo; o gerente de uma loja nunca recebe a rede; o Histórico fecha por padrão

**Alternativas:** (a) permissões novas (`despesas.ver`, `plano.editar`); (b) `dre.ver`, `despesas.lancar` (por loja) e `metas.editar` (rede inteira).

**Razão:** (b); `VERSAO_DO_CATALOGO` fica 1. Ver despesa = `dre.ver` OU `despesas.lancar`. A URL (`?rede=1`, `?loja=`) só ESCOLHE dentro do alcance, nunca concede. O Histórico ganha `verDre` (ausente = fechado, como o `verFaturamento`): despesa, plano e regra saem da consulta, do filtro e do HTML de quem não tem `dre.ver`; o ⌘K só mostra o que a pessoa abre. Em aberto para o Rodolfo: o gerente de uma loja vê os salários da loja dele? (hoje sim).

### 148. 2026-10-17 · ERP 2.2a: navegação, ajuda e migration aditiva e verificável

**Alternativas:** (a) abas soltas e migration com CHECKs que reprovam por dado antigo; (b) grupo "Resultado" na área Faturamento e DRE, ação "Lançar despesa" e migration `20261026000000_erp_dre_despesas` NOT VALID + VALIDATE tolerante.

**Razão:** (b). Despesas, DRE, Períodos e Plano de contas formam o grupo "Resultado" ao lado de "Faturamento"; a ação "Lançar despesa" entra no cabeçalho e no ⌘K. Toda rota nova tem ajuda (seis chaves novas; `faturamento-dia` e `periodo` subiram de versão). A migration só adiciona (colunas, tabela, valores de enum, CHECKs, gatilhos), copia a regra antiga antes de ligar a RLS, nunca lê tabela de tenant sob RLS e foi provada nos 3 perfis do banco (superusuário, dono com RLS, dono sem RLS) com dado antigo; o passo pós-deploy é `npm run erp:conferir-migracao`. `limparTexto` saiu de `pedido-campos` para `texto-limpo.ts` (puro) porque o formulário roda no navegador e `node:crypto` quebrava o build.

### 149. 2026-10-17 · ERP 2.2b: meta é um percentual da receita bruta por linha, com vigência; "sem meta" também é uma linha

**Alternativas:** (a) uma meta por parceiro que vale para sempre e apaga a anterior; (b) meta em pontos-base de 0 a 100,00 % por linha do DRE, com `vigenteDesde`; vazio grava "sem meta" como linha vigente.

**Razão:** (b). O período fechado e o histórico precisam saber QUAL meta valia, então cada gravação nasce valendo do começo do período em curso e a efetiva de um período é a última com `vigenteDesde` menor ou igual ao começo dele. Apagar a meta é decisão (a casa deixou de acompanhar a linha), por isso vira uma linha `semMeta` com histórico, não um DELETE. A receita não tem meta (é a base do percentual). Salvar é tudo ou nada sob uma trava própria, e o que não mudou não grava. Meta por canal, por loja e em reais ficam para a 2.4.

### 150. 2026-10-17 · ERP 2.2b: realizado × meta em pontos percentuais, a palavra vem do `sentido` e não tem cor

**Alternativas:** (a) farol verde/amarelo/vermelho; (b) coluna Meta, Meta em R$ e Desvio em pp, com "melhor que a meta", "pior que a meta" ou "na meta" (diferença menor que 5 pontos-base), pela direção que a linha diz ser boa.

**Razão:** (b). Pessoal acima da meta é ruim e resultado acima da meta é bom; quem diz isso é o `sentido` da linha, não a cor. Faixas e farol dependem de um acordo com o dono que ainda não existe (2.4). Linha sem meta fica sem comparação, não ganha uma meta inventada; a meta também mede o DRE de cada loja, em % da receita da loja.

### 151. 2026-10-17 · ERP 2.2b: ano passado só para a receita, nas mesmas datas, com a cobertura dita

**Alternativas:** (a) comparar tudo com o ano passado; (b) só a receita (bruta e por canal), nas mesmas datas menos um ano (29/02 vira 28/02), dizendo "N de M dias".

**Razão:** (b). Despesa, plano e taxa mudaram de um ano para o outro e a comparação enganaria; a receita é o dado que existe nos dois lados. Sem lançamento no ano passado vira uma frase ("sem lançamento"), não uma coluna de traços, e a variação não é calculada contra um período incompleto sem avisar.

### 152. 2026-10-17 · ERP 2.2b: condições duras travam; ressalvas se confirmam uma a uma com justificativa de 10 a 300 letras

**Alternativas:** (a) fechar sempre e avisar; (b) travar tudo; (c) o que deixaria o número errado para sempre trava, o que é omissão consciente se confirma.

**Razão:** (c). Duras: período não terminou, faturamento faltando, iFood vendido sem taxa configurada, contagem de fechamento do estoque em andamento, rede sem nenhum lançamento. Ressalvas: recorrente não lançada, estoque não aplicado, loja sem nenhum lançamento. A confirmação é marcar cada ressalva e escrever UMA justificativa; o servidor reconfere as condições dentro da transação (impressão das condições) e o DRE fechado diz "Fechado com ressalvas" para sempre. Em aberto para o Rodolfo: "loja nunca lançou" como ressalva (e não bloqueio) é o certo?

### 153. 2026-10-17 · ERP 2.2b: o fechamento grava uma fotografia imutável, pela mesma leitura do DRE ao vivo

**Alternativas:** (a) fechar só muda o status e o DRE recalcula; (b) guardar o resultado pronto; (c) guardar a ENTRADA e o resultado em BigInt, lidos por `entradaDoDre` (a mesma do ao vivo), imutáveis no banco.

**Razão:** (c). Recalcular um período fechado com plano, taxa ou meta de hoje muda o passado; um resultado sem a entrada não prova de onde veio. Gatilhos recusam UPDATE e DELETE, a linha só se inclui na transação da fotografia, um índice parcial garante uma vigente por período e um gatilho adiado impede período FECHADO sem fotografia vigente (nem SQL na mão cria um). O DRE fechado lê só a fotografia, filtrada pelo alcance de quem lê. Período FECHADO de antes da 2.2b, sem fotografia, é lido ao vivo até alguém reabrir e fechar de novo.

### 154. 2026-10-17 · ERP 2.2b: só o nível 1 reabre, com motivo, e a versão anterior nunca se perde

**Alternativas:** (a) o dono reabre; (b) qualquer pessoa com `metas.editar`; (c) só a FlowFoods (`alcance.nivel === 'FLOWFOODS'`), com motivo de 3 a 200 letras.

**Razão:** (c). Fechamento é o ponto de controle do consultor; se o dono reabre sozinho, o período fechado deixa de ser prova. A action de reabrir só existe no espelho do nível 1. Reabrir marca a fotografia como substituída (nunca apaga), guarda antes e depois no Histórico, e fechar de novo gera a versão seguinte. O dono vê a frase "só a FlowFoods reabre". Em aberto para o Rodolfo: se o dono passar a poder reabrir, é uma permissão nova.

### 155. 2026-10-17 · ERP 2.2b: nota de compra e fechamento de estoque obedecem o período fechado; uma ordem de travas só

**Alternativas:** (a) deixar nota e estoque fora do fechamento; (b) as duas escritas pegam a trava compartilhada e recusam período fechado.

**Razão:** (b). Lançar, editar e cancelar nota, e iniciar e concluir a contagem de fechamento, pegam `travarParaEscrever` PRIMEIRO. Ordem fixa: chave do período → loja/aberturas → períodos; ninguém pega na ordem contrária, então não há deadlock, e fechar espera as escritas em curso. Cada teste de corrida falha se a trava for removida.

### 156. 2026-10-17 · ERP 2.2b: a despesa recorrente sobrevive a um mês pulado

**Alternativas:** (a) a cadeia some quando um mês não é lançado; (b) olhar o último elo da cadeia numa janela de 12 meses e desduplicar pela origem.

**Razão:** (b). Era um defeito da 2.2a: quem esquecia um mês perdia a recorrente para sempre e o fechamento não avisava. Agora a recorrente que falta aparece em "Falta lançar" e vira ressalva do fechamento até ser lançada ou parar de repetir.

### 157. 2026-10-17 · ERP 2.2b: navegação, ajuda, histórico e migration aditiva e verificável

**Alternativas:** (a) página de fechar solta e migration com CHECKs que reprovam por dado antigo; (b) "Plano e metas" e a página do período no grupo "Resultado", ajuda por tela e migration `20261027000000_erp_dre_fechamento` segura nos três perfis de banco.

**Razão:** (b). `dre-periodo` nasce com ajuda; `dre`, `dre-plano`, `dre-periodos`, `periodo`, `compra` e `compra-nova` sobem de versão. O Histórico ganha FECHOU, REABRIU e a meta atrás de `verDre`. A migration é aditiva, com CHECKs `NOT VALID` + `VALIDATE` que avisa e segue, gatilhos de imutabilidade, RLS condicional e nenhum passo que dependa de SELECT sob RLS; `erp:conferir-migracao` verifica os CHECKs e os gatilhos, e `migrate diff` fica vazio.

### 158. 2026-10-17 · ERP 2.2b (revisão de UX): toda recusa por período fechado diz o que fazer, e a tela avisa antes

**Alternativas:** (a) frases soltas em cada tela ("já foi fechado"); (b) um aviso único com a saída, a alternativa de quem lança e o link para Períodos, que aparece antes de preencher quando a tela já sabe.

**Razão:** (b). Recusar sem dizer o caminho deixa a pessoa parada. O aviso diz o período, o que não dá, "peça à FlowFoods para reabrir o período" (só a FlowFoods reabre, decisão 154) e a alternativa de quem lança: na nota, a data de hoje se a compra entrou agora; na despesa, a competência no período em aberto. A frase que o servidor devolve também carrega a saída. Quem não abre Períodos vê o aviso sem o link. O servidor continua decidindo; a tela só adianta o que já sabe (datas dos períodos fechados).

### 159. 2026-10-17 · ERP 2.2b (revisão do Guardião): a fotografia só nasce com o período aberto, e fechar e reabrir esperam as escritas

**Alternativas:** (a) confiar nos dois gatilhos adiados; (b) mais um gatilho `BEFORE INSERT`: período ABERTO, versão = última + 1, nasce vigente; e `BEFORE TRUNCATE`.

**Razão:** (b). Com só os gatilhos adiados, marcar a vigente como substituída e inserir uma "v999" vigente deixava o período FECHADO, sem REABRIU, lendo uma fotografia falsa. Como a migration ainda não foi para a master, ela foi editada (e o checksum atualizado no `ff_dev`). Fechar e reabrir pegam a trava exclusiva; o teste determinístico segura a trava compartilhada, vê o fechamento esperar e confere que a despesa gravada durante a espera está na fotografia (cai se a trava for removida). A conclusão de contagem pega a trava compartilhada como primeira instrução. Um gatilho adiado fecha o outro lado: período ABERTO com fotografia vigente não existe (o UPDATE solto FECHADO → ABERTO é recusado no commit; reabrir pelo sistema segue passando).

### 160. 2026-10-17 · ERP 2.3: o CMV de compra é a soma das notas lançadas, pela data da nota

**Alternativas:** (a) pela data em que a nota foi digitada; (b) pela data da nota (`entradaEm`), só notas LANÇADAS (cancelada e rascunho fora), com frete rateado, no recorte do DRE (até ontem no período em curso).

**Razão:** (b). É a mesma data que trava o período (155) e que ordena o último preço (65): período fechado não muda de compra. Vale sem estoque aberto (é o CMV de quem ainda não conta) e a rede é a soma das lojas do alcance. Embalagem entra (é custo do prato). Limpeza e descartável da operação não deviam ser nota: a ajuda diz "lance como despesa"; sem tipo novo nesta fase.

### 161. 2026-10-17 · ERP 2.3: o CMV real é estoque inicial + compras − estoque final, só com o período encerrado e os dois estoques

**Alternativas:** (a) real parcial no meio do período; (b) só com `fim < hoje`, estoque inicial e final apurados, compras = o que o livro registrou das notas do período (`ENTRADA_COMPRA` pela data da nota, estornos com sinal).

**Razão:** (b). Período em curso nunca tem real, mesmo com o fechamento aplicado no dia 29. As compras do real vêm do livro, não das notas: igual à compra em todo período depois do da abertura; difere só quando uma nota lançada antes de concluir a abertura já está na contagem (não conta duas vezes).

### 162. 2026-10-17 · ERP 2.3: o estoque final é o retrato do fechamento corrigido pelos movimentos, por dia de competência (responde a pergunta aberta da 1.7)

**Alternativas:** (a) o retrato como está (inclui o que entrou depois do fim, ou deixa de fora o que saiu antes do fechamento); (b) retrato + movimentos depois do retrato com competência até o fim do período − movimentos até o retrato com competência depois do fim, fora os ajustes do próprio fechamento.

**Razão:** (b). Competência do movimento = data da nota (compra e o estorno dela) ou dia do Rio em que entrou no livro (o resto). Ajuste de cíclica, requisição ou devolução aplicado depois do fim cai no período em que foi aplicado, nunca reabre o anterior; o ajuste do fechamento é de P mesmo aplicado em P+1. Nota de data de P lançada depois do retrato soma na compra e no estoque final (o livro assume que chegou depois da contagem, decisão 73): o real não muda, a diferença muda. Derivado de dado imutável, somado no banco numa consulta só. Sem premissa sobre a data da nota: ela pode ser trocada de mês depois do retrato (com o DRE ainda aberto), e o movimento fica com o instante de quando entrou no livro mas conta para o mês da data de agora. Por isso a consulta do corte tem duas listas (movimentos de instante recente, e movimentos de nota com data depois do fim, de qualquer instante), unidas sem contar duas vezes; testado nos dois sentidos, com e sem mudança de valor (estorno), contra o consumo de verdade.

### 163. 2026-10-17 · ERP 2.3: o estoque inicial é sempre o estoque final do período anterior, pela mesma regra

**Alternativas:** (a) reavaliar o estoque inicial a cada leitura; (b) EF(P−1) derivado, nunca reavaliado, um caminho só; a abertura concluída no primeiro dia do período vale como inicial dele.

**Razão:** (b). É o que faz o real de períodos seguidos encadear ao centavo (a soma dos reais é o inicial do primeiro + compras − final do último; teste para N períodos). Sem o fechamento anterior aplicado, "não apurado" com a frase. Abertura no meio do período: o período não tem real ("o estoque abriu em dd/mm; o real começa em …").

### 164. 2026-10-17 · ERP 2.3: valoração pelo último preço do instante do retrato; sem preço vale zero e vira aviso

**Alternativas:** (a) reavaliar o estoque inicial pelo preço de hoje; (b) final pelo custo de referência do instante do retrato (o que a 1.7 já fotografa, coerente com 65 e 70), movimentos do corte pelo valor do livro, inicial nunca reavaliado; `Contagem.itensSemPreco` gravada ao aplicar abertura e fechamento.

**Razão:** (b). Nota nova muda o custo de hoje, não o passado. Limitação dita na ajuda: com preço subindo, o estoque valorizado puxa o real para baixo. Insumo sem preço entra com zero e a tela diz quantos ("estoque sem o valor de N insumos sem preço"); nulo (contagem de antes da 2.3) é "não registrado". Saldo negativo segue fora do retrato (limitação anotada). A coluna é a única mudança de esquema: gravada no mesmo UPDATE que fecha a contagem, CHECK ≥ 0.

### 165. 2026-10-17 · ERP 2.3: em cada loja entra o real, senão a compra, senão nulo; a rede soma o que vale em cada loja

**Alternativas:** (a) zero quando não há nota; (b) nulo com a frase ("sem nota de compra no período"), nunca R$ 0,00.

**Razão:** (b). Uma casa que não lança nota teria resultado inflado; margem e resultados seguem "sem contar o CMV". A rede soma o que vale em cada loja (rede = Σ lojas, decisão 146) e o selo diz as fontes ("misto: real em …; pelas compras em …; sem o CMV de …"), cabendo nas 120 letras que o banco aceita (perde o motivo, depois os nomes). Loja parada (sem venda, nota nem real) não pesa nem avisa. Sob a linha `cmv` ficam duas de detalhe, `cmv:compra` e `cmv:real`, de tipo `linha` e fora do plano de contas (`garantirPlano` adota linha da casa pelo nome e quebraria); não têm meta.

### 166. 2026-10-17 · ERP 2.3: o painel "compra × real" fica dentro do DRE e diz o que a diferença significa

**Alternativas:** (a) rota nova de CMV; (b) painel na página do DRE, por loja, com a soma das lojas comparadas, só no período encerrado.

**Razão:** (b). Diferença = real − compra = (inicial − final) + (entradas do livro − notas lançadas), em R$ e em pontos da receita. Estoque que sobe: "comprou mais do que consumiu, é dinheiro parado na prateleira"; que desce: "consumiu do que já tinha"; notas que já estavam na contagem de abertura aparecem à parte. Lojas que ficaram só pelas compras dizem o motivo.

### 167. 2026-10-17 · ERP 2.3: fechar grava a fotografia na versão da conta 2, com o CMV; a v1 nunca é recalculada

**Alternativas:** (a) recalcular o CMV das fotografias v1; (b) v2 grava as linhas `cmv`, `cmv:compra`, `cmv:real` da rede e de cada loja e `entrada.cmv` (compra, real, inicial, final, compras do real, instante do retrato, ids do fechamento e da abertura, motivo, sem preço); a v1 mostra "não apurado neste fechamento (fechado antes do CMV)".

**Razão:** (b). Fechado lê só a fotografia (153); para ter CMV, o nível 1 reabre e fecha de novo (154), e a v1 fica nas versões. A leitura do painel numa fotografia extrai do JSON só as lojas do alcance de quem lê. O Histórico do fechamento ganha "cmv: R$ X (real|compras|misto)" atrás de `verDre`. Nenhuma ressalva nova: a de estoque (2.2b) já cobre o que ainda dá para consertar.

### 168. 2026-10-17 · ERP 2.3: a meta da linha CMV compara com o que vale (real ou compras)

**Alternativas:** (a) meta separada para compra e real; (b) uma meta só, na linha `cmv` (já existia desde a 2.2b), comparada com o valor que vale e com o selo da fonte.

**Razão:** (b). A meta é do custo da casa, não da fonte. As duas linhas de detalhe não aceitam meta (`aceitaMeta`) e nem aparecem no formulário de metas. Sem valor (nulo), a linha diz "sem valor apurado", nunca compara com zero.

### 169. 2026-10-17 · ERP 2.3: sem permissão nova; vazamento fechado

**Alternativas:** (a) permissão própria do CMV; (b) `dre.ver` (já é "Ver DRE e CMV"), com o servidor entregando só o alcance.

**Razão:** (b). Sem `dre.ver` nada de CMV; gerente de uma loja só recebe a loja dele (a leitura filtra pelo alcance, também na fotografia, e a base da conta nunca vai para a tela); operador não vê nada. "Ver as notas" só com `compras.ver` e "Ver o estoque" só com `estoque.ver`. CMV não aparece nas telas de estoque. Ajuda: `dre` v3→v4, `dre-plano` v2→v3, `dre-periodo` v1→v2, `periodo` v3→v4, `compra-nova` v2→v3; migration `20261028000000_erp_cmv` aditiva, segura nos três perfis do banco, com o CHECK no `erp:conferir-migracao`; `VERSAO_DO_ERP` "fase 2.3".

### 170. 2026-10-17 · ERP 2.3: transferência entre lojas não existe, e isso é um risco conhecido

**Alternativas:** (a) criar transferência agora; (b) fora desta fase, anotado.

**Razão:** (b). O real da REDE fecha certo; loja a loja distorce (quem manda perde, quem recebe "sobra"). Risco para o Valentin's, onde o endereço só delivery pode abastecer-se do salão. Também fora: CMV teórico (ficha × venda), CMV por canal ou marca, PEPS/médio, desconto e bonificação, tipo "limpeza", perda à mão.

### 171. 2026-10-17 · ERP 2.3 (revisão da UX): o CMV é SUBTRAÍDO da receita líquida; o aviso diz quais lojas ficaram sem CMV

**Alternativas:** (a) mostrar o CMV e deixar a margem e os resultados como na 2.2 (o espaço do CMV era "Em breve"); (b) margem de contribuição = receita líquida − CMV − variáveis, e os resultados herdam; o CMV é o que vale em cada loja (real ou compra), e loja sem CMV não entra na conta.

**Razão:** (b). Era um defeito da primeira entrega da 2.3: o CMV aparecia com valor e a margem continuava igual a antes. A conta mora em `montarDre` (por isso o ao vivo, a fotografia, os cartões do topo, o Histórico e o "Por loja" andam juntos). O aviso passou de "sem contar o CMV" para "sem contar o CMV de Centro" quando só algumas lojas ficam de fora, e segue "o CMV" quando nenhuma tem. Números do cenário (outubro, Casa Alfa): VP receita R$ 120.000,00 − CMV R$ 23.950,00 = margem e resultado R$ 96.050,00; rede R$ 160.000,00 − R$ 27.950,00 = margem R$ 132.050,00 e, com o contador do grupo (R$ 1.000,00), resultado R$ 131.050,00; Centro sem CMV fica em R$ 10.000,00 "sem contar o CMV". Junto: selo da linha CMV por situação (real, parcial, só compras, misto, ausente), painel compra × real em cartões abaixo de 1280 px (a explicação de cada loja em linha própria na tabela larga), "e agora?" no painel, e a contagem de fechamento aplicada mostra o estoque final fotografado no lugar da cobertura contra o piso.

### 172. 2026-10-17 · ERP 2.4: "por canal em todas as linhas com meta" foi lido como "por canal só onde o número nasce no canal"

**Alternativas:** (a) a letra do plano: um farol de cada linha com meta em cada canal (loja, delivery próprio, iFood), o que exige ratear CMV e despesa pela receita; (b) farol por canal só nas linhas que nascem no canal (a receita de cada canal, contra o ano passado) e farol no total nas demais.

**Razão:** (b), desvio consciente da letra do plano, a registrar na seção 8 do Notion. O CMV é a compra da loja e a despesa é da loja (decisão 138); rateá-las pela receita dá ao iFood o MESMO CMV % do salão por construção, três faróis iguais parecem três diagnósticos e são um só, e a margem do iFood sairia pior só pela taxa, escondendo embalagem e motoboy. O dono decidiria (subir preço, sair do iFood) em cima de conta inventada. Regra da casa: sem número é hipótese, e cor é afirmação. As Taxas do iFood têm farol no total (variam com o mix) e nenhum por canal: o % do canal é a taxa configurada, constante, e o farol seria teatro. CMV por canal de verdade só com venda por prato × ficha por canal (CMV teórico, fora, decisão 170). `FarolFaixa` e `DreMeta.canal` seguem sem uso.

### 173. 2026-10-17 · ERP 2.4: cinco faixas fixas no código, em pontos absolutos, com duas escalas

**Alternativas:** (a) limites configuráveis por parceiro (a tabela `FarolFaixa`); (b) limites relativos à meta (10 % acima da meta); (c) `FAIXAS_DO_FAROL` v1, em código, iguais para todo parceiro, em pontos percentuais da receita absolutos.

**Razão:** (c). Uma régua só, para a consultoria comparar clientes e cada casa com ela mesma ao longo do tempo; zero formulário de 5 × N limites; nada a vazar nem a corromper. Pontos absolutos porque 1 ponto da receita é o mesmo dinheiro em qualquer linha, e o dono entende "1 ponto". Com `s` o desvio já com o sentido (positivo = melhor), lido de cima para baixo: custo, margem e resultado: azul s ≥ +3,0 pp, verde ≥ −0,5, amarelo ≥ −1,5, laranja ≥ −3,0, vermelho abaixo; receita (crescimento sobre o ano passado): azul ≥ +5,0 pp, verde ≥ −1,0, amarelo ≥ −3,0, laranja ≥ −6,0, vermelho abaixo. A palavra da faixa SUBSTITUI a da 2.2b (um vocabulário só): bem melhor que a meta · na meta · um pouco pior · pior que a meta · muito pior que a meta; o "na meta" de menos de 5 pontos-base aposentou. O azul numa linha em que menos é melhor traz "confira se está tudo lançado". As constantes são `FAIXAS_DO_FAROL` v1, congeladas (teste de retrato); mudar um limite é a v2, e a fotografia guarda a versão com que foi lida. `FarolFaixa` fica sem uso; sobrescrita por parceiro, um dia, é aditiva.

### 174. 2026-10-17 · ERP 2.4: CMV e despesa têm farol no total, nunca por canal e nunca rateados

**Alternativas:** (a) ratear pela receita do canal e dizer que é hipótese; (b) farol só no total (rede ou loja), e a coluna do canal diz uma vez que compra e despesa são da loja.

**Razão:** (b), pelas razões da decisão 172. O painel de canais traz a frase única "Compra e despesa são da loja, não do canal" e nenhuma cor de custo. Resolve a pergunta que a 2.3 deixou aberta (herança: "a 2.4 decide se o farol do CMV fica só na visão sem canal ou rateia").

### 175. 2026-10-17 · ERP 2.4: a meta da receita é de crescimento sobre o ano passado, de 0 a 100 %, sem migration

**Alternativas:** (a) meta de receita em R$; (b) meta por canal em `DreMeta.canal`; (c) UMA meta de crescimento por linha de receita (bruta e os três canais), no `DreMeta` de sempre com `canal` nulo; (d) meta negativa.

**Razão:** (c). O CHECK de 0 a 10.000 pontos-base já existe, então nenhuma migration: a mesma coluna guarda "percentual da receita" nas linhas de custo e "crescimento" nas de receita (`tipoDaMeta(chave)`). 0 é "igualar o ano passado". O realizado é a variação do canal (pontos-base, divisão exata, `dividirExato`) só com cobertura completa dos dois lados; sentido maior é melhor. Responde a dor do cliente ativo (queda contra o ano passado). Meta em R$ vira "o ano passado × (1 + meta)", derivada. Negativa, em R$ e por loja ficam fora. A receita passou a aceitar meta (a 2.2b a recusava): `aceitaMeta` agora só recusa as duas linhas de detalhe do CMV; as frases de recusa dizem "crescimento".

### 176. 2026-10-17 · ERP 2.4: sem cor quando o dado não fecha; o motivo vem escrito

**Alternativas:** (a) colorir sempre e avisar ao lado; (b) glifo vazio e o motivo, nunca uma cor.

**Razão:** (b). Cor é uma afirmação. Sem cor: comparação inexistente (sem faturamento, sem valor, sem lançamento, ano passado incompleto ou zero, canal que não vendia); falta lançamento de faturamento no escopo (receita baixa infla todo percentual: NENHUMA linha do escopo tem cor, a da rede e a da loja em falta); "sem contar o CMV de Centro" (margem e resultados); despesa que repete todo mês ainda sem lançar (a linha, o subtotal do grupo e os resultados abaixo, nunca o que não depende dela: o falso azul); fechado antes do farol, receita "não apurada". O desvio continua em texto. O CMV "pelas compras · parcial" ou "misto" TEM cor, com o selo da fonte ao lado, MAS o CMV da rede (e o de qualquer escopo de mais de uma loja) fica sem cor quando falta o CMV de alguma loja que vendeu ("Compras, incompleto", "Real, incompleto": "sem o CMV de Delivery"), porque a conta divide o CMV de uma loja pela receita de todas e sai baixo (veto do Guardião: a Penha em +1,5 pp aparecia "na meta" na rede). A cobertura do ano passado é POR LOJA: a receita bruta só tem variação se cada loja ativa do escopo tem lançamento em todos os dias, e a receita de um canal só se cada loja que vende o canal tem todos os dias dele; o motivo traz o nome de quem falta ("ano passado incompleto: Delivery 29 de 30"). Somar as lojas deixava a rede "completa" porque outra loja lançou o dia. Consequência aceita: uma loja ativa nova, sem o ano passado, deixa a receita da rede sem cor até completar um ano (a frase traz o nome dela); comparar só as lojas que já existiam fica para o Rodolfo decidir. Também sem cor: loja que fechou sem nenhum lançamento (ressalva confirmada). A regra mora em `farol-dre-campos.ts` (pura): é a mesma no ao vivo e no fechado.

### 177. 2026-10-17 · ERP 2.4: a cor nunca sozinha; tokens `--ff-farol-*` com contraste medido; cor só no indicador

**Alternativas:** (a) fundo de linha ou borda de card colorido; (b) cor no texto e num glifo, sempre com régua e palavra.

**Razão:** (b). Glifo "régua de 5 casas": cinco quadrados de 10 px, a casa da faixa cheia (azul à esquerda, vermelho à direita), então a POSIÇÃO diz a faixa em escala de cinza; palavra da faixa; desvio ("−1,2 pp"); `aria-label` do glifo com palavra, desvio e "faixa N de 5". Tokens novos dessaturados, medidos nos três blocos de tema sobre `painel`, `fundo` e a linha de resultado (`forte`): ≥ 4,5:1 em todos. Claro: azul #2F5D8A, verde #166534, amarelo #6F6300, laranja #B04400, vermelho #C41522 (o amarelo é oliva e o laranja é queimado: a análise tinha #7A5C00 e #A84B0C, dois marrons que se confundiam). Escuro: azul #8DB4DC, verde #5DBB84 (menos vivo que o #4ADE80 da análise), amarelo #E2C55A, laranja #F0913A e vermelho #F5424D (o #F2323F da análise dava 4,24:1 sobre a linha de resultado; o ajuste é o único desvio da tabela da análise). O `erro` do tema escuro subiu do mesmo #F2323F para #F5424D pelo mesmo motivo: o selo "Sem CMV" sobre a linha de grupo dava 4,42:1 no axe numa tela fechada antiga. Exceção semântica de dado: a cor só aparece em `text-farol-*` e no glifo; nunca `border-`, `bg-`, `ring-`, gradiente ou botão (teste-guarda por grep em `src/`); o vermelho da marca segue único acento decorativo. Sem gradiente, emoji ou ícone de biblioteca.

### 178. 2026-10-17 · ERP 2.4: coluna "Farol" na tabela e um painel modular no topo do DRE, sem rota nova e fora do hub

**Alternativas:** (a) tela nova de faróis; (b) alerta, sino, WhatsApp; (c) coluna na tabela (a pessoa lê a linha e o farol juntos) e um painel no topo da página do DRE.

**Razão:** (c). O painel segue o kit Bento da Kairu (lido pelo MCP, `library:design-mosaico-bento`): blocos modulares que se reorganizam, cada bloco com um propósito, meta também por escrito, o que está incluído dito ("2 lojas incluídas"), dado ausente nunca vira zero. A paleta tonal sálvia/amarelo/coral do kit NÃO entra (a marca e o vermelho único acento mandam; o sistema não usa card com borda colorida): fica a estrutura, na superfície e no tipo da FlowFoods. Um bloco "Faróis do período" (cinco faixas, quantas linhas em cada, as laranja e vermelhas como âncora para a linha da tabela, e as sem cor com o motivo) e um bloco por canal que o escopo vende (receita, % da receita, pedidos, ticket, ano passado, variação, meta de crescimento e farol). Celular: uma coluna, e sob o nome da linha a régua, a palavra e o desvio. "Meta em R$" passou a aparecer a partir de 1280 px (antes de 1024) para a coluna do farol caber. Não entra no hub, no ⌘K, em alerta nem em WhatsApp. Nenhuma rota nova.

### 179. 2026-10-17 · ERP 2.4: a fotografia v3 guarda o ano passado e a versão das faixas; o fechado lê tudo só dela

**Alternativas:** (a) o fechado calcula o farol ao vivo; (b) a v3 grava `entrada.anoPassado` (por loja: o nome, se era exigida, os canais que vendia, os dias com lançamento e, por canal, o total e os dias; a cobertura é lida POR LOJA, igual ao vivo) e `entrada.farol = { versao: 1 }`; a meta de crescimento vai no `metaBp` das linhas de receita; os pedidos vão em `entrada.receitas`.

**Razão:** (b). Editar o faturamento de setembro de 2025 (período antigo ainda aberto) depois de fechar setembro de 2026 não pode mudar o fechado: a leitura extrai do JSON só as lojas do alcance (como o CMV da 2.3), então o gerente nunca recebe o ano passado das outras lojas. O fechado lê as faixas pela versão gravada (`entrada.farol.versao`; versão que o código não conhece não vira cor). Fechado v1/v2: o farol de custo sai das linhas gravadas, com as faixas v1 (mesmo número, só leitura); a receita diz "não apurado neste fechamento (fechado antes do farol)" e nunca se recalcula; o painel "Receita contra o ano passado" da 2.2b segue lendo ao vivo nesses (herança). Reabrir (só o nível 1) e fechar de novo gera a v3. A ressalva de despesa recorrente passou a levar `linhaId` e `grupo` (a v3 sabe quais linhas ficam sem cor; na v2 sem o dado, vale para toda despesa e todo resultado). `gravarFotografia` mantém o padrão 2 para os apoios de teste; o fechamento de verdade grava 3.

### 180. 2026-10-17 · ERP 2.4: nenhuma permissão nova, nenhuma migration, e o texto da ajuda do farol só vai a quem tem `dre.ver`

**Alternativas:** (a) permissão própria do farol; (b) `dre.ver`, com o servidor entregando só o alcance e a ajuda do farol marcada `para: ['dre.ver']`.

**Razão:** (b). Sem `dre.ver` nada de farol: nem na tela, no menu, no ⌘K, no HTML, no Histórico, nem no texto da ajuda que o layout entrega (blocos `para`; teste). Gerente de uma loja só recebe o escopo dele (painel de faróis e de canais, contagem e ano passado), também por `?rede=1` e `?loja=<outra>`. Esquema: nada muda (`DreMeta` já guarda a meta, `entrada` é Json, `versaoDaConta` já aceita 3, `FarolFaixa` fica vazia); `migrate diff` vazio. Ajuda: `dre` v5 → v6 ("O farol: 5 faixas"), `dre-plano` v3 → v4 (meta de crescimento), `dre-periodo` v2 → v3 (a fotografia guarda o ano passado e as faixas); `VERSAO_DO_ERP` fase 2.4.

### 181. 2026-10-17 · ERP 2.4 (herança do fiscal pós-deploy da 2.3): a página do período e as versões antigas dizem "não apurado neste fechamento"

**Alternativas:** (a) deixar o resumo da fotografia v1 dizer "sem contar o CMV" e a linha do CMV da versão antiga mostrar "—"; (b) onde a fotografia é de antes do CMV, o resumo diz "CMV: não apurado neste fechamento (fechado antes do CMV)" e "Ver o DRE desta versão" mostra a mesma frase na linha do CMV.

**Razão:** (b). "Sem contar o CMV" afirma que o CMV existia e foi deixado de fora; na v1 ele não existia. Um traço não explica nada. Coberto por teste sem banco e pela jornada (julho v1 e junho v1 substituída por v2).

> Numeração: as decisões 172 a 189 ficam reservadas à 2.4 (faróis), retirada da branch no commit 650c43b e pendente (código em d1686ce); a 3.1 segue de 190 para não colidir se a 2.4 voltar.

### 190. 2026-10-17 · ERP 3.1: a produção cria a própria requisição dos insumos, na mesma transação; `PRODUCAO_CONSUMO` fica reservado

**Alternativas:** (a) a produção baixa os insumos direto no livro com o tipo `PRODUCAO_CONSUMO`; (b) a produção cria a requisição (setor Cozinha) junto com o lote, e a saída é a `REQUISICAO` da 1.8, entregue pelo estoque.

**Razão:** (b). Quem guarda o estoque entrega e dá baixa, como em qualquer pedido da cozinha; um caminho só de baixa (a requisição) e uma auditoria só. O lote e a requisição nascem na mesma transação (`criarRequisicaoNaTx`), com `requisicaoId` único na ordem (uma requisição, um lote). A requisição do lote não se cancela pela requisição (cancela-se o lote). `PRODUCAO_CONSUMO` segue no enum, sem uso, para uma fase que queira baixar sem requisição.

### 191. 2026-10-17 · ERP 3.1: planejar: código do lote `AAMMDD-NN`, idempotência pela chave do envio, sem data retroativa

**Alternativas:** (a) código sequencial global; (b) `AAMMDD-NN` por loja e dia, tirado sob trava do dia, nunca reaproveitado; data de hoje a 14 dias; chave de idempotência do envio.

**Razão:** (b). O código diz o dia e dá o número sem buraco, e o lote cancelado mantém o dele. Duplo clique ou reenvio devolve o mesmo lote (`@@unique([parceiroId, chaveIdempotencia])`). Produção retroativa fica fora: mexer no passado pede o período aberto e um motivo, e é decisão de negócio (pendência para o Rodolfo).

### 192. 2026-10-17 · ERP 3.1: concluir exige a requisição ATENDIDA

**Alternativas:** (a) concluir com o que já saiu; (b) concluir só quando a requisição está atendida (entregue ou encerrada).

**Razão:** (b). O custo do lote é o que saiu de fato: concluir com a requisição aberta fecharia um custo que ainda muda. A tela diz o que falta ("Faltam sair 885 g de Cebola branca pela requisição #N: entregue ou encerre o resto."). Sobra de insumo volta pela devolução da requisição, antes de concluir.

### 193. 2026-10-17 · ERP 3.1: rendimento: fora de ±10% pede motivo; produzido 0 é lote perdido

**Alternativas:** (a) aceitar qualquer quantidade; (b) faixa de ±10% do planejado (estrito: exatamente 10% passa), com motivo obrigatório fora dela; zero é lote perdido (motivo obrigatório, sem entrada).

**Razão:** (b). O rendimento real é o dado mais útil da cozinha e a diferença sem explicação some. Teto de 2x o planejado (digitação). A faixa é única para todas as fichas: se um pré-preparo precisar de faixa própria, é campo novo na ficha (pendência para o Rodolfo). No lote perdido o custo dos insumos fica registrado como perda e nada entra no estoque.

### 194. 2026-10-17 · ERP 3.1: custo do lote = baixas reais ÷ quantidade, em fração exata, nunca gravado

**Alternativas:** (a) gravar o custo por unidade na ordem; (b) gravar só o total em centavos que saiu e calcular o custo por unidade na tela, em fração.

**Razão:** (b). Um centavo por kg arredondado e gravado distorce o valor da entrada; a fração exata não. O total é a soma das baixas da requisição (R$ 117,81); 4,6 kg dão R$ 25,61/kg, ao lado dos R$ 23,56/kg que a ficha prevê hoje, com rendimento de 92% e a diferença de 400 g custando R$ 9,42. Insumo que saiu sem preço deixa o custo incompleto (`insumosSemPreco`, com a frase). Só quem tem `insumos.ver` recebe valor: o servidor monta a tela sem ele.

### 195. 2026-10-17 · ERP 3.1: o lote entra no insumo produzido da mesma loja, sem sub-estoque de produção

**Alternativas:** (a) estoque de produção separado do da loja; (b) `PRODUCAO_ENTRADA` no insumo que a ficha produz, na loja da ordem, com `ordemProducaoId`.

**Razão:** (b). O molho pronto é insumo como qualquer outro (a próxima ficha o consome pela requisição). O banco confere por gatilho (`MovimentoEstoque_producao_confere`): entrada só no insumo produzido da ficha e na loja da ordem, até com SQL cru; o CHECK `producao_entrada_tem_ordem` exige a ordem. Concluir duas vezes (duas abas) põe uma entrada só.

### 196. 2026-10-17 · ERP 3.1: a validade é escolhida na conclusão e guardada como retrato

**Alternativas:** (a) a validade segue a ficha; (b) o cozinheiro escolhe a conservação (refrigerado ou congelado) ao concluir e a validade (`validadeEm`) e a conservação ficam gravadas na ordem.

**Razão:** (b). O lote vence quando foi guardado, não quando a ficha diz hoje: mudar a ficha depois não muda o lote. A tela diz quando vence em cada conservação ("vence 20/10 às 10:00" no refrigerado de 3 dias, 16/11 no congelado de 30). Sem conservação na ficha o lote conclui sem validade, e a tela avisa.

### 197. 2026-10-17 · ERP 3.1: cancelar só com saída líquida zero; estornar exige `estoque.ajustar`

**Alternativas:** (a) cancelar a qualquer hora, devolvendo o que saiu; (b) cancelar só quando nada saiu ou tudo voltou pela devolução; estornar o lote concluído por quem ajusta o saldo.

**Razão:** (b). Cancelar com insumo na rua esconderia a perda. Cancela a requisição junto, com motivo. O estorno do lote concluído é o espelho exato da entrada (gatilho do livro da 1.6), pede motivo e deixa a ordem CANCELADA guardando a conclusão ("Estornada"); estoque insuficiente exige confirmação explícita. Ordem concluída ou cancelada não muda por SQL cru (`OrdemProducao_concluida_imutavel`).

### 198. 2026-10-17 · ERP 3.1: a trava do período vale na conclusão, no estorno e também em atender e devolver da requisição

**Alternativas:** (a) só a conclusão respeita o período fechado; (b) toda escrita no livro que a produção provoca respeita o período, inclusive atender e devolver (uma lacuna da 1.8).

**Razão:** (b). Entregar insumo num período fechado do DRE mudaria o CMV já fotografado. Atender e devolver ganharam `conferirPeriodoAberto`; a recusa diz o período e a saída ("peça à FlowFoods para reabrir o período"). Provado com testes mutantes: tirar a conferência de qualquer das quatro operações derruba o teste.

### 199. 2026-10-17 · ERP 3.1: ordem fixa das travas: período → abertura da loja → requisição → ordem → saldos

**Alternativas:** (a) cada operação trava na ordem que lhe convém; (b) uma ordem única, a mesma em todo caminho (a trava do período é compartilhada, a de fechar é exclusiva).

**Razão:** (b). Concluir e entregar disputam a mesma requisição e os mesmos saldos; sem ordem fixa há deadlock. Provado segurando `travarParaFechar` e vendo concluir, atender, devolver e estornar esperarem (cerca de 900 ms) e seguirem ao soltar.

### 200. 2026-10-17 · ERP 3.1: os quadros ganham um esqueleto comum; atraso = borda esquerda vermelha + "Xd de atraso"

**Alternativas:** (a) copiar o quadro da 1.8 para a produção; (b) `telas/quadro/quadro.tsx` (`GradeDoQuadro`, `ColunaDoQuadro`, `CartaoDoQuadro`) e os três quadros (0.5, 1.8, 3.1) usam o mesmo.

**Razão:** (b). Regra Nº 2: um componente só. O quadro da 0.5 segue com filete de 2 px e o da 1.8 e o da produção com 3 px (provado na tela). A cor nunca é o único sinal: o atraso diz "2d de atraso". O cartão cancelado ficou sem opacidade (o texto perdia contraste no axe) e usa o fundo da página.

### 201. 2026-10-17 · ERP 3.1: área Produção ativa, sem permissão nova; o custo do lote só com `insumos.ver`; migration aditiva

**Alternativas:** (a) permissões novas de produção e custo; (b) `producao.ver` e `producao.registrar` (já no catálogo) bastam, o custo segue `insumos.ver`, e o grupo `etiquetas` nasce em breve.

**Razão:** (b). O operador da cozinha produz e não recebe valor. O Histórico fala "Lote" (Planejou, Iniciou, Concluiu, Cancelou, Estornou) e tira os campos de custo de quem não vê custos. A migration `20261029000000_erp_producao` é aditiva e tolerante a dado antigo: CHECKs `NOT VALID` + `VALIDATE` em bloco que avisa, índices únicos em bloco que apanha `unique_violation`, nenhum passo depende de SELECT sob RLS (superusuário, dono com FORCE RLS e dono sem RLS provados com dado antigo). `erp:conferir-migracao` lista o que ficar pendente.

### 202. 2026-10-21 · Revisão visual: referência principal Kairu Editorial; Dark v2 descartado como base; Corporativo nas tabelas

**Alternativas:** (a) seguir o Kairu Dark como base, como dizia o plano; (b) trocar a base para o Kairu Editorial (o mais perto da identidade FlowFoods) e manter o Corporativo nas tabelas densas.

**Razão:** (b). Lido pelo MCP da Kairu em 21/10 (material real, não só o nome): o Dark agora é a versão 2.0.0, com vidro (blur), luz violeta, gradientes e raio 24 — conflita com a identidade FlowFoods (gradiente proibido) e com o fiscal anti-"cara de IA". O Editorial pede o que a FlowFoods já é: título serifado, tons naturais, separadores delicados, sidebar creme de 208–240 px, números de tabela sem serifa, unidade ao lado do número, nada de texto introdutório empurrando o trabalho. A cor do Editorial (verde floresta) não entra: o kit manda preservar a marca do projeto, e o acento segue o vermelho FlowFoods. As prévias em imagem dos kits não abriram nesta sessão (rede bloqueada, proxy 403): a escolha usou o texto, o DESIGN.md e o código do kit.

### 203. 2026-10-21 · A caixa "Como funciona" mora abaixo do título da tela, não acima

**Alternativas:** (a) caixa no topo do `<main>` (antes do título); (b) caixa dentro do `PageHeader`, entre o título e a busca/filtros.

**Razão:** (b). Na 1ª visita a caixa (com a pergunta das dicas) ocupava a primeira dobra inteira e o título da tela aparecia depois dela. O título vem primeiro, a aula depois. O shell continua montando a caixa (conhece a rota e a preferência); o `PageHeader` a desenha por um contexto (`ContextoDaCaixa`). As 151 telas usam o `PageHeader`; a varredura de 70 telas (dona) e 25 (operador) confirmou caixa presente e abaixo do h1 em todas. O título em serifa dentro da caixa saiu (repetia o h1 logo acima): fica o rótulo "Como funciona" e o nome da tela para o leitor de tela.

### 204. 2026-10-21 · Tablet é toque: alvos de 44 px por `pointer: coarse`, não pela largura

**Alternativas:** (a) tamanhos só pela largura (44 px abaixo de 600 px; 40/42/36 acima); (b) a largura decide o desenho e o tipo de ponteiro decide o tamanho do alvo.

**Razão:** (b). Um tablet deitado (1180 px) recebia o botão de 40 px e o link do filtro de 36 px, feitos para mouse. Uma regra só em `tokens.css` devolve 44 px a tudo que encolhe a partir de 600/900 px quando o ponteiro é o dedo; link de texto na tabela e na trilha ganha área de toque invisível de 44 px sem mudar a altura da linha.

### 205. 2026-10-21 · Hub em 2 colunas também no celular (Ref.1 vence o kit)

**Alternativas:** (a) 1 coluna abaixo de 600 px (kit); (b) 2 colunas, como pede a Ref.1 do plano ("4 no desktop, caindo pra 2 no celular").

**Razão:** (b). No celular o card fica compacto (ícone, nome, descrição em até 3 linhas) e os links das abas somem: o card abre a área, e as abas estão no topo dela. A tela inicial do celular caiu de 2.369 px para 1.519 px de altura.

### 206. 2026-10-21 · Menu sem grupo de um item só; vermelho de erro mais claro no escuro

**Razão:** "INSUMOS › Insumos" repetia o item no cabeçalho do grupo: grupo com um item vira o item direto. O vermelho de erro no tema escuro (#F2323F) dava 4,42:1 sobre a linha destacada da tabela (selo "Sem CMV" no DRE), abaixo de AA; passou a #F5525A (≥ 4,99:1 em todas as superfícies escuras). A marca ("Foods") não muda.

### 207. 2026-10-21 · ERP 2.4 volta: na receita BRUTA, cada canal que a loja precisa cobrir conta dia a dia (fim do "falso azul")

**Alternativas:** (a) o dia da loja conta como coberto se ela lançou algum canal; (b) o dia só conta se cada canal que ela precisa cobrir foi lançado.

**Razão:** (b). Com (a), a loja que lançou o salão e esqueceu o iFood de um dia somava um ano passado menor e a receita bruta da rede pintava de azul ("bem melhor") quando o certo era pior — e isso ficaria congelado na fotografia do período fechado (2ª reprovação do Guardião, 17/10). Precisa cobrir: o canal que a loja vende hoje e que existia no ano passado (alguma loja lançou), e o canal que ela mesma lançou. Canal que nenhuma loja lançou "não vendia" e não trava (a mesma regra que a linha do canal já usava). O motivo diz a loja e o canal ("Vila da Penha (iFood) 19 de 20"). A fotografia guarda os dias por canal desde a v3: o fechado aplica a mesma regra sem migration. Rodolfo liberou a rodada de correção em 21/10 ("siga sempre de maneira autônoma").

### 208. 2026-10-21 · ERP 2.5: orçamento de compra = meta do CMV × receita prevista − já comprado; aviso, nunca bloqueio

**Alternativas:** (a) bloquear a nota que estoura; (b) orçamento sobre a receita realizada até ontem; (c) orçamento do período inteiro sobre a receita PREVISTA, com o "já comprado" do período inteiro (notas lançadas pela data da nota, valor + frete rateado, a mesma soma do CMV de compra da 2.3, agora até o fim do período: a nota de hoje já conta), e só aviso.

**Razão:** (c). A pergunta do comprador é "quanto ainda cabe neste período"; sobre a realizada, todo começo de mês dá negativo (a casa abastece antes de vender). Bloquear trava a cozinha por causa de uma conta prevista; a regra da casa é "nada aplicado sem estar combinado", então a tela avisa (prévia "Conferir o impacto" e detalhe da nota) e quem decide é a pessoa. Só o período EM CURSO tem orçamento; nota com data em outro período diz isso. Loja desativada fica fora (não compra). A soma das compras é UMA: `comprasPorLoja` saiu de `cmvDasLojas` (`cmv.ts`) e serve o DRE e o orçamento; a prévia da edição tira a versão gravada da própria nota (`semNotaId`) para não contar duas vezes. Sem migration, sem permissão nova (`compras.ver`/`compras.lancar` para ver; `dre.ver` para a conta).

### 209. 2026-10-21 · ERP 2.5: receita prevista = vendido nos dias completos + cada dia que falta pela média do mesmo dia da semana nas últimas 4 semanas (hipótese)

**Alternativas:** (a) ritmo até ontem × dias do período (linear); (b) o mesmo período do ano passado × variação; (c) por loja: o vendido nos dias do período com faturamento COMPLETO (cada canal que a loja vende lançado, a regra da 207) + cada dia que falta (hoje até o fim) e cada dia sem lançamento completo pela média do mesmo dia da semana nos dias completos das últimas 4 semanas (28 dias antes de hoje, atravessando o período anterior); com menos de 14 dias completos na janela, sem número. (Corrigido na 1ª rodada, decisão 214: dia da semana sem amostra conta como zero, não pela média geral; dia antes do primeiro lançamento da loja fica fora.)

**Razão:** (c). A decisão 145 recusou projetar no DRE porque "ritmo × dias restantes ignora fim de semana e dia de pagamento". O orçamento é previsão por natureza, então a projeção entra SÓ aqui, e trata o fim de semana: num outubro com 5 sábados a linear erra (R$ 40.300,00 contra R$ 41.000,00 no teste). A janela de 4 semanas dá número desde o 1º dia do período (é quando a casa faz a compra grande), o que (a) e um mínimo de dias do próprio período não dariam. (b) exige um ano de lançamentos (cliente novo não tem) e ainda erra o dia da semana. Dia sem lançamento nunca vale zero (receita a menos = orçamento a menos: "orçamento sobre receita incompleta mente igual", herança da 2.4): entra pela média e a tela diz quantos. Hipóteses para o Rodolfo validar com o Valentin's: o dia de pagamento e a sazonalidade do mês (feriado, fim de ano) NÃO entram; 4 semanas e o mínimo de 14 dias são escolha, não medida.

### 210. 2026-10-21 · ERP 2.5: quem não vê o DRE recebe só o "cabe", sem a conta (o arredondamento foi refeito na decisão 213)

**Alternativas:** (a) o comprador vê a conta inteira; (b) o comprador vê só o "cabe" exato; (c) o comprador vê o "cabe" arredondado e nada mais; (d) o comprador vê só uma faixa (cabe/passou), sem número.

**Razão:** (c). Ver o orçamento é de quem vê ou lança nota (`compras.ver` ou `compras.lancar`, na loja); a conta inteira (receita prevista, vendido, meta, teto, já comprado, CMV até ontem e o farol do ritmo) só com `dre.ver` NA loja (e, na linha da rede, com a rede inteira). Quem tem só `faturamento.ver` também não recebe a conta (a meta é do DRE). O servidor monta a vista (`orcamento.ts`): a página nunca recebe o que a pessoa não vê, nem no HTML nem no payload (teste de banco e de página). **Corrigido na 1ª rodada (veto do Guardião, decisão 213):** a primeira versão arredondava o SALDO a R$ 100 e afirmava que a prévia não achava o centavo; estava errado (15 prévias de edição davam a faixa de R$ 8,29, e lançar e cancelar 14 notas dava o centavo exato), e a frase "a receita prevista, não a realizada" também (no fim do período a prevista é quase toda realizada). Agora quem arredonda é o TETO, em degraus por faixa.

### 211. 2026-10-21 · ERP 2.5: cobertura por loja e o farol do ritmo das compras

**Alternativas:** (a) somar a rede e depois conferir; (b) a rede só tem número quando cada loja ativa tem; o farol é o da 2.4 sobre o CMV pelas compras até ontem.

**Razão:** (b), herança da 2.4 ("somar primeiro esconde o buraco de uma loja atrás da outra"). Uma loja sem número deixa a rede sem número com o nome dela ("sem o orçamento de Centro"); as outras seguem com o delas. O farol (`faixaDoDesvio`, escala de custo, menos é melhor) é o "ritmo das compras": CMV pelas compras até ontem sobre a receita até ontem contra a meta, a mesma conta da linha do CMV no DRE do período em curso. Sem cor (a regra de `farolDoDre`): algum dia do período sem lançamento completo em alguma loja do escopo, ou uma loja que vendeu sem nota até ontem (CMV zero não é "bem melhor"). O número do orçamento existe nesses casos (os dias entram pela média); a cor, não. Hipótese para o Rodolfo: a compra grande do começo do mês acende o farol mesmo cabendo no orçamento; a ajuda diz isso ("o farol fala do ritmo, o orçamento fala do período").

### 212. 2026-10-21 · ERP 2.5: o orçamento mora na área Compras (aba nova), na prévia da nota e no detalhe da nota; nada no DRE

**Alternativas:** (a) painel dentro do DRE; (b) aba "Orçamento" em Compras (`/compras/orcamento` e o espelho do nível 1), a linha "Orçamento de compra" na prévia "Conferir o impacto" e o aviso no detalhe da nota lançada do período em curso.

**Razão:** (b), pelo fluxo do comprador: ele está em Compras e decide na hora de lançar a nota; o DRE é a tela da reunião e já tem a linha do CMV com o farol. O detalhe da nota avisa como ficou ("passou R$ 700,00 do orçamento de compra… A nota está lançada: o orçamento avisa, não bloqueia"), com link para a aba. Nada de hub novo, ⌘K, sino ou WhatsApp. Ajuda: `compras-orcamento` nova (os blocos da conta e do ritmo são `para: ['dre.ver']`; o do arredondado, para todos), `compra-nova` v3 → v4 e `compra` v2 → v3; lock regravado (53 entradas). `VERSAO_DO_ERP` continua "fase 3.1": o rodapé mostra a fase mais alta no ar, e a 2.5 é anterior a ela.

### 213. 2026-10-21 · ERP 2.5 (1ª rodada, veto do Guardião; degraus decididos pelo Maestro): arredonda-se o TETO, nunca o saldo, em degraus fixos por faixa

**Problema:** o "cabe" arredondado a R$ 100 vazava. O saldo é teto − compras, e as compras o comprador conhece e muda: comparando prévias de edição (cada uma tira um valor gravado diferente) ou lançando e cancelando notas de valores escolhidos, ele achava a fronteira do arredondamento e, dela, o centavo do saldo, do teto e da receita prevista (ataques reproduzidos pelo Guardião: faixa de R$ 8,29 com 15 prévias; centavo exato com 14 lançamentos e cancelamentos).

**Alternativas:** (a) arredondar o saldo em degraus maiores; (b) arredondar o TETO (o único termo que depende da receita) e mostrar teto arredondado − compras; (c) só status, sem número ("cabe com folga / cabe pouco / passou").

**Razão:** (b), com os degraus do Maestro. Quem não tem `dre.ver` recebe o teto arredondado PARA BAIXO (nunca maior que o real), em degraus fixos por faixa do teto: abaixo de R$ 10.000,00, R$ 500,00; de R$ 10.000,00 a menos de R$ 50.000,00, R$ 1.000,00; de R$ 50.000,00 para cima, R$ 5.000,00 (`degrauDoTeto`, `tetoArredondado`). O "cabe" dele = teto arredondado − já comprado; a prévia = teto arredondado − (já comprado − valor gravado da nota em edição) − a nota; o detalhe, idem. Compras e prévias só deslocam um número que já não tem o centavo do teto (teste puro e os dois ataques refeitos no banco: todo caminho devolve R$ 12.000,00 para um teto real de R$ 12.300,00). A rede de quem não vê a receita é a SOMA dos tetos arredondados das lojas, então bate com o "Por loja" (resolve o achado M6: rede 6.500 ≠ 2.300 + 4.100). A tela diz uma vez, no subtítulo do painel, "Pelo teto arredondado para baixo, sem a receita", e a prévia diz que parte dele.

**Hipótese para o Rodolfo (números do Guardião, corrigidos na rodada extra):** o teto continua sendo meta × receita prevista. Com meta de 30 %, quem vê só o limite seguro sabe a receita prevista com erro de ±1 % a ±5 % (teto a partir de R$ 6 mil; ±1,4 % numa loja de R$ 120 mil por mês), e no fim do período a prevista é praticamente a realizada. A escolha do Rodolfo: os degraus, OU a alternativa (c), só "cabe com folga / cabe pouco / passou", sem número (muda só a vista resumida).

**Risco aceito (Guardião, decisão do Maestro):** quem vê o faturamento mas não vê o DRE consegue descobrir a meta do CMV em cerca de 14 dias, comparando a receita que vê com o limite seguro. Aceito: a meta não é dado sensível como a receita; se o Rodolfo não quiser nem isso, a alternativa só status resolve também.

### 214. 2026-10-21 · ERP 2.5 (1ª rodada): dia antes do primeiro lançamento da loja não existe; dia da semana sem amostra conta zero

**Problema:** (1) a loja que abriu no meio do período (05/10) tinha os dias 01 a 04 projetados pela média (receita fantasma de quem ainda não vendia) e contados como "sem lançamento"; (2) o dia da semana sem nenhuma amostra nas 4 semanas (a loja que não abre segunda) entrava pela média geral, inventando receita.

**Razão:** (1) Coerente com `canaisEmFalta` (antes do 1º lançamento não é falta): esses dias não entram no vendido, na projeção, em `diasSemLancamento` nem na frase "faturamento de N dias ainda não foi lançado"; a conta por extenso diz "N dias antes do primeiro lançamento da loja ficaram fora". (2) Decisão do Maestro: projeta ZERO (o lado prudente), com a frase do motivo ("segunda sem venda lançada nas últimas 4 semanas: conta como zero"). Testes: a loja de 05/10 (puro e banco: 4 dias fora, 16 completos, R$ 35.000,00 previstos) e o sábado sem amostra.

### 215. 2026-10-21 · ERP 2.5 (1ª rodada): a loja que vendeu e não tem nota no período nunca aparece como "já comprado R$ 0,00" calado

**Razão:** "cabe o teto inteiro" numa loja que vendeu e não lançou nenhuma nota é quase sempre nota esquecida. Condição: vendeu no período (algum dia com venda lançada) e nenhuma nota com data no período. A tela mostra "sem nota de compra" no lugar de R$ 0,00 no "já comprado" e o aviso "vendeu no período e não tem nota de compra: o que cabe é o teto inteiro, confira se falta lançar nota", também para o comprador (vista resumida: `semNota`) e na linha da rede; a prévia da primeira nota diz que o "antes" é o teto inteiro. O farol do ritmo segue sem cor nesse caso (decisão 211).

### 216. 2026-10-21 · ERP 2.5 (1ª rodada, revisão de UX): a rede diz quem passou, e o "Por loja" fica na primeira dobra

**Razão:** cada nota é de uma loja só; o número da rede somava a sobra de uma loja ao estouro da outra e escondia quem passou. Agora, logo abaixo do número da rede, em `erro`: "<Loja> já passou R$ X: a sobra de outra loja não cobre" (pelo número que a pessoa vê: exato com `dre.ver`, pelo teto arredondado sem). Desenho: o número e o "Por loja" no MESMO painel, lado a lado a partir de 1280 px, e a caixa "Como funciona" recolhida (abre sozinha só com a pergunta da 1ª vez), para a loja que passou ficar na primeira dobra em 1440 × 900; a conta por extenso e o ritmo vão para o painel "Como a conta chega aqui", só de quem vê a receita, com a linha "O farol olha o ritmo das compras até ontem; o número de cima olha o período inteiro". Tabela Corporativo de uma linha por loja (44 px: "R$ 15.603,00" ou "passou R$ 3.216,00" em `erro`); para quem não vê a receita, lista de largura limitada; no celular o nome da loja em linha própria. Na conta, "= passou R$ X" em vez de "−R$". A prévia põe o orçamento logo abaixo de "Itens + frete = …"; "Vale combinar com quem define as metas" só para quem não define; o detalhe de uma nota antiga diz "Hoje, …" (ela não causou sozinha o estouro). Sem meta, quem vê a receita vê a receita prevista e o link para Plano e metas; sem faturamento, o link "Lançar o faturamento" para quem lança. O rodapé que repetia a ajuda saiu. Toque: link dentro de aviso (`[role=status] a`) e o link marcado `ff-toque` ganham 44 px no `pointer: coarse` (`tokens.css`). `textoDoPercentual` e `textoDosPontos` (`dre-campos.ts`) passaram a usar espaço que não quebra ("+7,6 pp" não se parte; vale para o DRE inteiro, testes ajustados). Ajuda `compras-orcamento` v1 → v2 (recolhida; a sobra que não cobre; teto arredondado; os dias fora e o zero).

### 217. 2026-10-21 · ERP 2.5 (rodada extra, revisão de UX): para quem não vê o DRE o número é o "limite seguro", nunca "orçamento"

**Problema (UX, bloqueante):** com o teto arredondado para baixo, a tela do comprador afirmava estouro que não existe (a dona via "cabe R$ 303,00"; o comprador, "Vila da Penha já passou R$ 300,00", no detalhe e na prévia), e falava em "teto", palavra que ele nunca vê definida. Também: rolagem lateral (174 a 334 px) com uma loja sem número (o motivo longo na coluna Teto e o farol sem cor com `whitespace-nowrap`).

**Razão:** só texto e apresentação, sem tocar na conta, nas permissões nem no isolamento. Na vista resumida a palavra é "limite seguro": "cabe R$ X no limite seguro" / "acima do limite seguro em R$ X", tom de ATENÇÃO (nunca erro), e o subtítulo "Valor aproximado, sempre para menos: a conta exata pode ter mais folga e fica com quem vê o DRE." (só quando há número). O mesmo na tela, na prévia ("Com esta nota, fica acima do limite seguro em R$ X"), no aviso do detalhe e na linha da rede ("<Loja> está acima do limite seguro em R$ X"); "orçamento", "passou" e "teto" não aparecem para essa pessoa nos textos do número (teste): o bloco da prévia se chama "Limite seguro de compra", o link do detalhe "Ver o limite seguro" e o "Por loja" diz "o limite também" (o nome da tela, "Orçamento de compra", fica). **Escolha dos centavos:** os valores dessa vista são EXIBIDOS em degraus de R$ 100 para o lado de menos folga (cabe: para baixo; acima: para cima; "cabe menos de R$ 100,00"), em vez de "aprox.": coerente com "sempre para menos" e sem centavos que pareçam exatos (`aproximado`, `fraseDoLimite`; é só exibição, a conta segue a da decisão 213). A ajuda explica em uma frase: "quem não vê o DRE vê o limite seguro, um valor aproximado e sempre para menos" (`compras-orcamento` v3). Tabela: a célula de quem não tem número diz só "sem número", o motivo vai uma vez sob o nome da loja, em 12 px, quebrando linha; o farol sem cor não tem mais `whitespace-nowrap`; o cabeçalho "Receita prevista" virou "Prevista" (o nome inteiro no `title` e para o leitor de tela). Na rede, a loja sem faturamento é nomeada e o link "Lançar o faturamento" segue (os motivos das lojas também acendem a saída); "Como a conta chega aqui" com a rede sem número diz por quê, em vez de um espaço em branco; o aviso "sem número" do detalhe começa pelo nome da loja; a prévia vem para a vista depois de "Conferir o impacto" (`scrollIntoView`, sem animação com `prefers-reduced-motion`). Revisão do Guardião (menor): dia incompleto num dia da semana sem nenhuma amostra completa vale o que foi lançado nele (piso), e a frase passou a "sábado sem dia completo nas últimas 4 semanas: conta só o que já foi lançado" (a anterior, "sem venda lançada", era falsa quando um canal foi lançado).

### 218. 2026-10-21 · ERP 3.2: a lista do dia tem tabela própria (uma por loja e dia); a "lista derivada das ordens" da 0.1 fica superada

**Alternativas:** (a) a lista do dia é derivada das ordens PLANEJADAS da data × saldo, sem tabela (o comentário da 0.1 em `OrdemProducao`); (b) tabelas `ListaProducao` (loja × dia, única) e `ListaProducaoItem` (pré-preparo, quanto, retrato do nome e da unidade, e o lote que a linha virou).

**Razão:** (b). Com (a), montar a lista seria planejar lotes: cada linha já mandaria uma requisição ao estoque e mudar uma quantidade seria cancelar e planejar de novo. O gerente precisa de um rascunho do dia que cruze com o estoque ANTES de virar lote ("o que falta comprar para a produção de amanhã"). A linha guarda o lote (`ordemProducaoId` único): um lote por linha, e o lote não sabe da lista (a 3.1 não muda). Migration aditiva, com `parceiroId`, FKs compostas, CHECKs de nascença, RLS + FORCE + política, gatilhos e o conferidor pós-deploy; o comentário do esquema foi reescrito.

### 219. 2026-10-21 · ERP 3.2: permissão nova `producao.planejar` ("Definir a lista do dia"), fora do operador

**Alternativas:** (a) usar `producao.registrar` para montar a lista; (b) usar uma permissão sem relação (`estoque.ajustar`, `requisicao.atender`); (c) permissão nova `producao.planejar`, por loja.

**Razão:** (c), inevitável: `producao.registrar` é do operador (a cozinha planeja e conclui lotes na 3.1), e o plano diz "gerente/permitido define o que produzir"; com (a) o operador montaria a lista; (b) daria a lista a quem ajusta saldo ou entrega requisição, sem ligação com produzir. Dono e gerente recebem pelo perfil base (que deriva do catálogo); o operador não. `VERSAO_DO_CATALOGO` subiu para 2.

**Correção (rodada 1 dos fiscais, decisão do Maestro):** perfil próprio salvo na v1 com TODAS as permissões da v1 (o "copiado do Dono", o sócio administrador) ganha `producao.planejar`. Sem isso, a permissão nova do Gerente e do Dono base deixava o sócio sem cobri-los (`cobre`): ele não editava, não desativava nem gerava link para eles, e não podia se dar a permissão. Não é escalada (já tinha tudo). A migration `20261030010000_erp_catalogo_v2` grava no banco (só dado; `PerfilAcesso` fica fora do tenant, sem RLS; rodar de novo não muda nada). A regra também está em código (`permissoesNoCatalogoAtual`, pela versão gravada no perfil), para o perfil que o app antigo salvar durante o deploy. Os demais perfis próprios não ganham nada sozinhos: a Equipe avisa "Perfil do catálogo antigo: revise se ele deve definir a lista do dia (o que a loja produz)"; salvar o perfil leva para a v2 (o que foi marcado vale). Perfil salvo na v2 sem a permissão fica sem (foi escolha de quem salvou). Ver a lista continua `producao.ver` (o rótulo da 0.4 já dizia "Ver a produção e a lista do dia"): a cozinha lê. Gerar os lotes também é `producao.planejar` (decisão do gerente); a 3.3 pode abrir "pegar da lista" a quem registra produção.


**Registro (revisão final do Guardião):** a promoção do perfil v1 completo pela migration de dado não gera linha no Histórico do perfil (a migration roda sem o contexto de um parceiro). O motivo e a data ficam aqui: em 21/10/2026, todo perfil próprio que tinha TODAS as permissões do catálogo v1 passou a "Definir a lista do dia".
### 220. 2026-10-21 · ERP 3.2: vai usar = a receita BRUTA arredondada como a requisição do lote; comprar = max(0, vai usar − tem), na unidade do insumo

**Alternativas:** (a) custo/quantidade da ficha em fração exata, arredondada só no total; (b) a mesma conta da requisição (`quantidadesDaFicha`: líquido × fator × quanto ÷ rendimento, um arredondamento por insumo e linha).

**Razão:** (b). O "vai usar" tem de ser o que a requisição do lote vai pedir: quando a linha vira lote, nada muda na tela (provado no banco: a conta antes e depois de gerar é igual). Tudo na unidade base do insumo (kg/g, L/ml, un), com a unidade ao lado; caixa não se converte sem fator: a embalagem padrão aparece só como apoio quando o conteúdo é declarado e diferente de 1 kg/1 L/1 un ("≈ 2 embalagens de 900 ml"). Comprar com a palavra ("falta 500 ml" em vermelho; "dá" em verde): a cor nunca é o único sinal.

### 221. 2026-10-21 · ERP 3.2: pré-preparo dentro da receita: primeiro o que tem, depois o que a lista produz; o que falta entra em cascata

**Alternativas:** (a) sem cascata (o pré-preparo da receita conta como insumo, como na requisição da 1.8); (b) cascata cega até o fundo, ignorando o estoque do pré-preparo; (c) cascata com estoque: o pré-preparo usado vem do saldo dele e do que a própria lista produz; só o que ainda falta entra pela receita dele (ordem topológica das fichas, até o fundo).

**Razão:** (c). (a) esconde a cebola que falta para fazer a base que o molho usa; (b) manda comprar cebola para uma base que já está pronta na câmara. A tela mostra o pré-preparo à parte ("vai usar · tem · na lista · falta produzir") e o botão "Pôr na lista" o transforma em linha (aí a conta passa a vir da linha, com o mesmo total). Círculo forçado no banco não entra em laço (aviso). Hipótese para o Rodolfo: "Pôr na lista" sugere exatamente o que falta, sem lote mínimo nem embalagem fechada (a política de lote do Kairu é do robô do cronograma, fora desta subfase).

### 222. 2026-10-21 · ERP 3.2: sem segunda baixa: a linha que virou lote conta só o que falta sair pela requisição dele

**Alternativas:** (a) a linha conta a receita inteira até o lote ser concluído; (b) a linha em lote conta o que ainda falta SAIR pela requisição (pedido − saído líquido, com a requisição aberta ou em parte); concluído não conta.

**Razão:** (b). O que já saiu está no saldo; com (a) o mesmo cheddar contaria no "tem" (a menos) e no "vai usar" (a mais), e o comprar dobraria. Provado no banco: entregar a requisição do molho baixa uma vez e o "comprar" de todos os insumos fica igual. O insumo que o lote tirou e deixou abaixo de zero continua na conta (vai usar 0, comprar = o buraco), senão o "comprar" sumiria na entrega. Os lotes do mesmo dia planejados fora da lista (Nova produção) aparecem na tela e entram na conta pela mesma regra: a lista do dia mostra a produção do dia inteira.

### 223. 2026-10-21 · ERP 3.2: saldo negativo é alarme e entra na conta; loja sem saldo apurado = frase, nunca "tem 0"

**Alternativas:** (a) travar ou zerar o negativo; (b) negativo como está: comprar = vai usar − (−X), com "abaixo de zero" escrito; (c) sem abertura de estoque, mostrar 0.

**Razão:** (b), como pede o Kairu ("o negativo é o alarme"): o livro abaixo de zero fica à vista no "tem", no resumo ("1 abaixo de zero no livro") e na compra. Hipótese para o Rodolfo: se o negativo for quase sempre nota esquecida, o comprador compra a mais; a alternativa é contar o negativo como zero e só avisar (muda uma linha de `contaDaLista`). (c) foi recusada: loja sem abertura (ou em contagem de abertura) mostra a frase do motivo, sem cascata nem comprar; a lista se monta igual, e gerar os lotes espera o estoque abrir (a requisição baixa do estoque).

### 224. 2026-10-21 · ERP 3.2: idempotência pela versão lida e pelo conteúdo; a linha com lote vivo não muda; ordem das travas período → lista → 3.1

**Alternativas:** (a) chave do envio por formulário (como a Nova produção); (b) versão lida da lista + "o mesmo conteúdo já gravado = já feito" + índice único (loja, dia) + `FOR UPDATE` da lista em toda escrita.

**Razão:** (b). A lista é um documento editável (não um "criar"): duas abas com conteúdos diferentes precisam de conflito com frase, e o duplo clique do mesmo conteúdo precisa voltar "já feito". Criar = `createMany` com `skipDuplicates` e ler `FOR UPDATE` (duas transações juntas criam uma lista). Gerar os lotes: tudo ou nada, a linha travada que já tem lote não vira outro (duas abas: um lote por linha). A linha com lote planejado, em produção ou concluído não muda nem sai (regra e gatilho `ListaProducaoItem_lote_confere`, até por SQL cru); cancelar o lote devolve a linha. Ordem das travas: período (compartilhada) → lista → as da 3.1 dentro de `planejarProducaoNaTx` (e, na correção da rodada 1, cancelar e estornar o lote também travam a lista ANTES do lote: decisão 228). O DIA da lista em período fechado do DRE recusa salvar, pôr e gerar (teste mutante: salvar espera o fechamento ~900 ms). Mutantes conferidos: tirar a trava do período, a versão ou o `FOR UPDATE` derruba os testes.

### 225. 2026-10-21 · ERP 3.2: aba "Lista do dia" é a primeira da área Produção; celular primeiro

**Alternativas:** (a) "Lotes" continua a entrada da área e a lista vira a segunda aba; (b) a lista é a primeira aba (o card da área abre nela).

**Razão:** (b). O dia da cozinha começa pela lista (o que produzir e o que falta), e a 3.3 ("funcionário pega da lista") faz dela a tela central; "Lotes" segue ao lado. Tela: o dia (Ontem · Hoje · Amanhã + outro dia), "O que produzir" (as que viraram lote com a etapa e o link; as abertas no formulário de celular: seletor em largura cheia, quantidade de 48 px com `inputmode=decimal` e a unidade ao lado), "Pré-preparos que entram nas receitas", "Matéria-prima" (tabela Corporativo a partir de 768 px, cartões abaixo; números sem quebra), "Para quem compra" e o histórico. Lado a lado a partir de 1280 px. Provado em 390, 820, 1180 e 1440, claro e escuro, dona, gerente e operador: zero rolagem lateral, zero violação do axe.

### 226. 2026-10-21 · ERP 3.2: a lista não faz pedido; custo estimado só para quem vê custos E define a lista ou compra; orçamento pela vista da 2.5

**Alternativas:** (a) gerar pedido de compra; (b) mostrar o que falta, o custo estimado (para quem vê custos) e o orçamento de compra, com o link para lançar a nota.

**Razão:** (b): pedido automático está fora do plano. Custo = falta × último preço pago (fração exata; insumo sem preço fica de fora e a tela diz qual), montado no servidor só para quem tem `insumos.ver` E (`producao.planejar` OU ver/lançar nota na loja). **Correção (rodada 1, decisão do Maestro):** a primeira versão dava o custo a todo `insumos.ver`, e o operador padrão tem `insumos.ver`: a cozinha via R$ na lista. Agora a cozinha lê só quantidades, e o painel "Para quem compra" só aparece para quem define a lista ou compra. O bloco da ajuda sobre a compra estimada vai só para quem compra (versão 2 da entrada). O orçamento entra por `orcamentoNaNota` (a regra única da 2.5) com a compra estimada somada: quem vê o DRE lê "cabe/passa"; quem não vê lê o limite seguro (decisões 210, 213, 217); quem não vê custos não leva o valor nem para a conta (parte de zero, só o "cabe"). Nenhum número novo depende da receita.

### 227. 2026-10-21 · ERP 3.2: histórico da lista sem R$, ajuda nova, Histórico geral e versão

**Razão:** entidade "Lista do dia" no histórico: Montada (CRIOU), Mudou (ALTEROU, o que entrou, saiu e mudou de quantidade, pela mesma leitura dos itens da ficha), Apagada (EXCLUIU), Lotes gerados (GEROU_LOTES, com os códigos); nenhum valor. O lote diz "da lista". O filtro "Produção" do Histórico geral inclui a lista, e quem não vê produção não recebe nada dela. Ajuda nova: `producao-lista` e `producao-lista-loja` (aula sem R$; blocos por permissão; lock com 55 entradas). `VERSAO_DO_ERP` = "Barney ERP · fase 3.2".

### 228. 2026-10-21 · ERP 3.2 (rodada de correção 1): a linha que volta do lote cancelado nunca some nem vira lote sem ser vista

**Achado (Guardião, I1):** cancelar um lote da lista (3.1) devolvia a linha sem mudar a versão da lista. A aba aberta antes salvava e apagava a linha devolvida (o salvar apaga as linhas em aberto que o formulário não traz), e o "Gerar" dela recriava o lote que alguém tinha acabado de cancelar.

**Alternativas:** (a) só o formulário mandar as linhas em aberto que mostrou; (b) só subir a versão da lista ao cancelar; (c) as duas.

**Razão:** (c). (a) é o pedido do Maestro e protege a tela: o salvar manda `vistas` (as linhas em aberto que a tela mostrou), e linha em aberto que a pessoa não viu é conflito com a frase "Molho cheddar voltou para a lista agora há pouco (o lote X foi cancelado). Confira a lista de novo; nada foi gravado.". O gerar manda `linha` e gera SÓ essas: linha pedida que não está mais na lista é conflito; sem nenhuma, "Nenhum pré-preparo em aberto para virar lote."; sem o campo (uso por código), todas. (b) protege quem chama sem a lista do que viu (o teste do Guardião, outra tela): cancelar e estornar o lote travam a lista ANTES do lote (`travarListaDoLote`, a ordem período → lista → abertura → lote, a mesma do gerar) e sobem a versão no fim; o vínculo linha × lote vivo não muda (gatilho), então a lista lida é a do lote. Sem deadlock: provado com cancelar e salvar ao mesmo tempo. Mutantes: tirar a subida de versão do cancelar ou do estornar, a conferência das vistas ou o filtro das linhas pedidas derruba os testes.

### 229. 2026-10-21 · ERP 3.2 (rodada de correção 1): a lista apagada fica no banco; a versão por loja e dia nunca recomeça

**Achado (Guardião, M1):** salvar a lista vazia apagava a linha da lista; a lista montada de novo nascia na versão 1, e a aba velha (que tinha lido a versão 1 da lista apagada) sobrescrevia a lista nova de outra pessoa.

**Alternativas:** (a) mandar o id da lista junto com a versão; (b) não apagar a linha da lista: apagar = tirar todas as linhas, e a versão segue subindo.

**Razão:** (b). Com a linha da lista guardada, o id de uma loja e dia nunca muda, e (a) não acrescentaria nada: a versão é monótona por loja e dia, e a aba velha sempre tem uma versão menor. O teste do Guardião (sem id) também passa. Lista sem linhas = "Sem lista neste dia." na tela; quem não viu lista (versão vazia) ou viu esta mesma versão vazia monta de novo ("Montada" no histórico, com a versão seguindo); a versão de antes de apagar é conflito ("apagada…"). O histórico da lista apagada continua à vista na própria tela do dia (antes sumia com a linha). O "Gerar" numa lista sem linhas diz "foi apagada".

### 230. 2026-10-21 · ERP 3.2 (rodada de correção 1): B1 e os achados de UX

**B1 (Guardião, bloqueante):** lote do dia planejado FORA da lista (Nova produção) com pré-preparo dentro (o molho especial leva a base) não entrava na cascata: a conta só carregava as fichas das linhas, a base que sai pela requisição do lote ficava "sem ficha", a tela dizia "A ficha dele está desativada" (falso) e sumia o "Pôr na lista". Correção: as fichas e os insumos da conta são lidos até fechar: as fichas das linhas e dos lotes de fora; o que cada ficha usa; a ficha que produz cada pré-preparo que aparece, na receita ou ainda saindo pela requisição de um lote. Provado: o molho especial 4 kg de fora dá a mesma matéria-prima de quando é linha, e o molho da casa (três níveis) também. As receitas só usam pré-preparo por subficha (a escolha de insumos da ficha exclui quem tem ficha que produz), então a ordem topológica pelas subfichas basta.

**UX:** "Pôr na lista" espera, com o motivo ("Salve a lista antes…"), enquanto há mudança por salvar em "O que produzir": ele grava e a tela volta do servidor, apagando o que foi digitado. Depois de salvar, gerar ou pôr na lista, o aviso vem para a vista e recebe o foco (a tela volta na mesma rolagem; sem animação com `prefers-reduced-motion`). Com tudo já em lote, o formulário não abre linha vazia: só "Mais um pré-preparo", com "Salvar" secundário. Menores: a quantidade de quem lê a lista na cor do texto e em negrito; as frases "use vírgula: 2,5 kg" e "maior que zero" (só na lista, `unidades.ts` não mudou); o subtítulo diz "nesta tela" (vale no celular); "Gerar os N lotes" conta as linhas preenchidas enquanto há mudança; no singular, "com a requisição dos insumos" (sem "cada um"); dia fora do prazo com a frase uma vez só (no aviso) e sem "Monte a lista"; a partir de 640 px, pré-preparo, quantidade (estreita), unidade e "Tirar" na mesma fileira; o resumo "N insumos faltam · M abaixo de zero" é um atalho para a matéria-prima logo abaixo do Gerar (até 1280 px, onde a matéria-prima fica embaixo).

### 231. 2026-10-21 · ERP 3.3: "o funcionário" é a pessoa do login; no tablet compartilhado cada um entra com o próprio acesso; o `Colaborador` fica para quem não tem login

**Alternativas:** (a) um `Colaborador` escolhido numa lista no tablet da cozinha (sem login próprio); (b) a pessoa do login (`UsuarioErp`, com o vínculo `AcessoParceiro` e as permissões da 0.4), gravada no lote como `responsavelUsuarioId` (texto, sem FK: a credencial mora fora do tenant) e `responsavelNomeSnapshot`.

**Razão:** (b), pelo que já existe: o `Colaborador` da 0.1 nunca ganhou tela nem uso (nenhuma linha de código o lê), e a 3.1 já grava a pessoa do login em `responsavelUsuarioId` na conclusão. Com (a), quem toca no tablet escolheria qualquer nome — o indicador por pessoa viraria o indicador de quem estava com o tablet, e a permissão (quem pode concluir, quem solta) não teria dono. No tablet compartilhado cada um entra com o próprio acesso (senha ou rosto da 0.3: um aparelho guarda o rosto de várias pessoas); a tela da cozinha diz "Você está como Caio" e tem "Não é você? Trocar de pessoa" (sai e volta ao login). O nível 1 (FlowFoods) não é da cozinha: não pega lote e nunca fica como "quem fez". O `Colaborador` (e `OrdemProducao.responsavelId`, FK para ele) fica reservado para quem trabalha sem login — o freelancer da fase tardia (lido no Notion e no Kairu, `library:controle-freelancers`): quando ele chegar, "quem fez" passa a ser pessoa do login OU colaborador, sem mudar o que a 3.3 gravou. **Hipótese para o Rodolfo:** a cozinha do Valentin's aceita cada um entrar com o próprio acesso no tablet? Se o tablet ficar logado com uma pessoa só, o histórico mente.

### 232. 2026-10-21 · ERP 3.3: pegar é começar; a linha da lista de hoje vira lote na hora em que alguém pega

**Alternativas:** (a) "pegar" como estado novo do lote, antes de começar; (b) pegar = a transição Planejada → Em produção da 3.1, agora com quem pegou e desde quando (`responsavelDesde`, a única coluna nova); o lote Em produção sem ninguém (soltou, ou começou antes da 3.3) também se pega.

**Razão:** (b). Não há segunda produção: é a mesma ordem, a mesma transição e o mesmo histórico (`iniciarProducao` passou a ser `pegarProducao`, com o nome antigo como apelido). A linha da lista de HOJE que ainda não virou lote também se pega: na mesma transação ela vira o lote dela pela regra do "Gerar" (`planejarProducaoNaTx`, com a requisição dos insumos; nada sai do estoque) e o lote já sai com quem pegou (`pegarNaTx`). Isso abre "pegar da lista" a quem registra produção, como a decisão 219 deixou em aberto: a gerência continua decidindo o que entra na lista; a cozinha só transforma em lote o que já está nela. A tela manda a linha que mostrou com a ficha e a quantidade: se a gerência mudou a linha nesse meio-tempo, é conflito ("A gerência mudou Molho cheddar na lista agora há pouco"). Só a lista de hoje: dia que passou é consulta e o de amanhã não é tarefa de hoje.

### 233. 2026-10-21 · ERP 3.3: dois não pegam o mesmo lote; o duplo toque é "já feito"; pegar não mexe no livro nem no DRE

**Razão:** pegar trava a requisição e a ordem (a ordem fixa da 3.1) e lê o dono: a mesma pessoa de novo devolve "já feito"; outra pessoa recebe "Este lote está com Caio (pegou às 09:12). Se for para você fazer, peça para a gerência passar o lote para você."; a versão lida segura a tela velha. Pegar uma linha da lista trava período (compartilhada) → a lista (`FOR UPDATE`) → as da 3.1: duas pessoas na mesma linha dão um lote só (provado em paralelo; tirar o `FOR UPDATE` da lista derruba o teste). Pegar, soltar e passar não tocam no livro do estoque nem no DRE (é quem faz, não o que saiu): valem com o período fechado, como "começar" valia na 3.1; a linha da lista não vira lote em dia de período fechado (é escrita da lista e cria a requisição), e concluir continua recusado. Teste mutante: segurar `travarParaFechar` e ver o pegar da lista esperar e ser recusado.

### 234. 2026-10-21 · ERP 3.3: soltar é de quem pegou ou da gerência; passar para outra pessoa é só da gerência, sempre com motivo

**Razão:** quem pegou e não vai terminar (fim do turno) solta o próprio lote com o motivo; a gerência (`producao.planejar`) solta o de qualquer pessoa. O lote continua Em produção (o começo é fato), sem ninguém, e volta para "Para pegar". Passar é só da gerência, só para o lote Em produção (o planejado ninguém pegou: quem vai fazer pega pela tela), e só para pessoa ATIVA com "registrar produção" naquela loja — a lista vem das credenciais no servidor (`pessoasQueProduzem`), nunca do formulário. A hora de quem recebe começa agora. Histórico do lote: "Pegou" / "Soltou" / "Passou", com "quem faz: Caio → Duda" e o motivo. Pré-escalar um lote planejado para alguém ("a Duda faz o molho amanhã") fica fora: é escala de tarefas, não "pegar".

### 235. 2026-10-21 · ERP 3.3: o lote com outra pessoa só ela ou a gerência conclui ou cancela; quem pegou fica como "quem fez"

**Alternativas:** (a) qualquer um que registra produção conclui qualquer lote (a 3.1); (b) só quem pegou, ou a gerência.

**Razão:** (b). Com (a), o colega fecharia a tarefa do outro e o histórico por pessoa perderia o sentido. A gerência conclui por quem pegou (a pessoa saiu e o lote ficou pronto): quem pegou continua "quem fez" e a gerência fica como "quem concluiu" (o histórico mostra "quem fez: Duda" na conclusão). Lote que ninguém pegou: quem conclui é quem fez (o caminho da 3.1); o nível 1 conclui sem virar "quem fez". O banco não deixa concluir antes de pegar (`OrdemProducao_responsavel_antes_do_fim`) — por isso o teste da 3.1 que conclui com o relógio fixo em 17/10 passou a pegar às 09:00 do mesmo dia (não mudou o que ele prova). O lote concluído ou cancelado não troca de dono (o gatilho da 3.1 compara a linha inteira).

### 236. 2026-10-21 · ERP 3.3: nenhuma permissão nova; histórico para quem vê produção, indicadores para quem define a lista; a cozinha entra pelas Tarefas

**Alternativas:** (a) permissão nova "ver indicadores da equipe" (catálogo v3); (b) as existentes: Tarefas = `producao.registrar`; Histórico = `producao.ver`; Indicadores = `producao.planejar`.

**Razão:** (b). `producao.planejar` já é a permissão da gerência na produção (dono e gerente pelo perfil base; o operador não; um chefe ganha por pessoa) e quem decide o que a cozinha faz é quem conversa com ela sobre o resultado. O histórico mostra quem fez cada lote, o que o quadro da 3.1 já mostrava a toda a cozinha ("concluída por Caio"). Sem catálogo novo, nenhum perfil precisa ser revisto (a herança N1 da 3.2 segue: a versão do catálogo continua passada em todo lugar). A área Produção ganhou três abas (Tarefas, Histórico, Indicadores) e a entrada dela passou a depender do perfil: quem registra produção e não define a lista (a cozinha) entra pelas Tarefas; a gerência continua entrando pela Lista do dia (decisão 225). **Hipótese para o Rodolfo:** a cozinha deve mesmo ver no histórico o que cada colega fez, ou só o próprio?

### 237. 2026-10-21 · ERP 3.3: os indicadores por pessoa são hipótese a validar: retrato com período e amostra, sem nota, sem ranking e sem R$

**Razão:** por pessoa, no período e na loja: lotes concluídos (com produção, sem estornados); quanto produziu de cada ficha (soma do que saiu, soma do planejado e o rendimento delas — o lote grande pesa mais); rendimento médio contra o planejado pela ficha (cada lote pesa igual; os perdidos ficam à parte, com a frase); fora de ±10% (a faixa da 3.1); tempo médio — da hora em que a pessoa pegou, ou em que os insumos acabaram de sair se foi depois (a espera pelo estoque não conta contra a cozinha), até a conclusão; perdidos; cancelados enquanto estavam com ela (o motivo e quem cancelou estão no histórico); estornados. Sempre com a amostra: menos de 5 lotes = "amostra pequena, ainda não diz muito". Ordem alfabética, nenhuma cor por pessoa, nenhuma nota inventada e nenhum R$ (o custo do lote fica no histórico e no lote, para quem vê custos). Sem dado é frase: sem concluído, "sem lote concluído"; sem hora de pegar (lote da 3.1 ou concluído direto), "sem lote pego pelo ERP". **Hipóteses para o Rodolfo validar com o Valentin's:** a régua de 5 lotes; tempo de pegar a concluir (inclui o preparo da bancada, não o fogo); "cancelado com a pessoa" pode punir quem não teve culpa (a gerência que mudou o cardápio) — vale mostrar só os cancelados por ela?

**Ajuste (polimento da 3.3, 21/10/2026, pedido do fiscal de UX):** "Cancelou" conta só o que a PRÓPRIA pessoa cancelou (o nome gravado no cancelamento é o dela). O que a gerência (ou a FlowFoods) cancelou enquanto o lote estava com ela aparece à parte, na frase "N lotes cancelados pela gerência enquanto estavam com a pessoa: não contam para ela". No histórico, o cancelado não tem "quem fez": diz "estava com X" e quem cancelou ("cancelou: Gil Gerente (gerência)" ou "a própria pessoa"). Encerrado sem pessoa da equipe (concluído pela FlowFoods) também fica fora das pessoas, com a nota (decisão 241). A comparação é pelo nome gravado: duas pessoas de mesmo nome na mesma loja confundiriam a conta (hipótese aceita; o histórico do lote tem o autor).

### 238. 2026-10-21 · ERP 3.3: o histórico da produção são os lotes ENCERRADOS do período, pelo dia em que encerraram

**Razão:** concluídos (e perdidos) pelo dia da conclusão; estornados pelo dia em que foram produzidos (a conclusão), com a palavra "Estornado"; cancelados pelo dia do cancelamento. O que está pendente mora nas Tarefas e no quadro de Lotes. Período: Hoje · 7 dias (padrão) · 30 dias, ou de/até (um dia só = o filtro de dia); até 92 dias de uma vez, o fim nunca no futuro, datas trocadas se invertem, sempre com o aviso. Filtros de pessoa e ficha com as opções que aparecem no período. Cada lote: o quê, quanto (produzido de planejado), rendimento ("fora de ±10%" escrito), quem fez e quem concluiu, quando pegou e quando terminou, o tempo e o motivo; o custo do lote só para quem tem `insumos.ver` (o contrato do lote da 3.1: o servidor não manda). Sem lote é a frase, nunca zero.

### 239. 2026-10-21 · ERP 3.3: migration aditiva: uma coluna, quatro CHECKs e dois índices; o resto já existia

**Razão:** `20261031000000_erp_producao_equipe`: `OrdemProducao.responsavelDesde` (nova) e os CHECKs `responsavel_com_pessoa` (dono com pessoa e nome), `responsavel_so_em_producao` (o planejado não tem dono), `responsavel_antes_do_fim` e `responsavel_nome_curto`, em `NOT VALID` + `VALIDATE` em bloco que avisa; índices `(parceiroId, lojaId, concluidaEm)` e `(parceiroId, lojaId, canceladaEm)` para o histórico. `responsavelUsuarioId` (3.1) e `responsavelNomeSnapshot` (0.1) já existiam e o gatilho `OrdemProducao_concluida_imutavel` (3.1) já cobre a coluna nova. Nenhuma tabela nova (portão, RLS e GRANT iguais); nenhum passo lê tabela de tenant. Provada com dado antigo nos três perfis do banco; `erp:conferir-migracao` acusa CHECK ou índice que faltar.

### 240. 2026-10-21 · ERP 3.3: a tela da cozinha tem botões de 56 px e uma ação por cartão; concluir volta para ela

**Razão:** o Kairu ("Da Ficha ao Fornecedor": tela da cozinha com fonte grande, poucos botões, toque generoso, de luva) e o `pass:producao-lotes-e-consumo` (status e ação principal cabendo em 390 × 844). Cartão = o pré-preparo (18 px) e quanto (Gelasio 26), o lote, o atraso (filete vermelho de 3 px + "Xd de atraso", o padrão dos quadros), a situação dos insumos em palavra. "Pegar" é o botão secundário grande (56 px, `classeDeBotaoDaCozinha`); "Concluir" é o primário vermelho, só no cartão "Com você" (é a ação principal daquele cartão; exceção registrada à regra "um primário por tela": numa tela de tarefas, cada cartão tem a sua) e fica desabilitado com o motivo enquanto os insumos não saem. Concluir é a tela da 3.1 (`?de=tarefas` volta para as Tarefas). A gerência solta e passa pelos mesmos cartões. Histórico e Indicadores são telas de escritório: tabela Corporativo a partir de 1280 px e cartões abaixo. `VERSAO_DO_ERP` = "Barney ERP · fase 3.3". Ajuda: seis entradas novas e `producao-lista-loja` v3, `producao-quadro` v2, `producao-lote` v2 e `producao-concluir` v2 (lock com 61 entradas).

### 241. 2026-10-21 · ERP 3.3 (polimento): o nível 1 nunca vira pessoa na leitura; quem recebeu da gerência "recebeu"; passar relê o acesso na gravação

**Razão:** três achados dos fiscais sobre a honestidade dos dados, sem mexer em trava, permissão ou isolamento. (1) Guardião M1: o lote que o nível 1 concluiu na 3.1 tem o login DELE em `responsavelUsuarioId` (a 3.1 gravava quem concluía) e aparecia como pessoa nos Indicadores e no filtro do Histórico. O gatilho do lote concluído não deixa corrigir a linha (e não deve), então a correção é NA LEITURA: `idsDaEquipe` (credenciais) devolve os logins com vínculo com o parceiro, em qualquer situação — quem saiu da equipe continua sendo quem fez —, e `lotesEncerrados` só chama de pessoa quem está nela; o resto é "FlowFoods" no histórico e `daFlowFoods` nos indicadores, fora das pessoas, com a nota. (2) Fiscal de UX: o lote que a gerência passou dizia "pegou 18:14"; quem recebeu não pegou. `passadosPor` lê o histórico do lote (o último "pegou"/"passou"): se foi "passou", o cartão das Tarefas, o quadro e o lote dizem "recebeu 18:14 (passado por Gil Gerente)". A hora continua sendo a do começo do tempo da pessoa. (3) Guardião M2: a lista de quem pode receber era lida antes da transação; agora `passarProducao` recebe também `aindaPode` e o chama DENTRO da gravação, com o lote travado (depois de conferir a versão), relendo das credenciais se a escolhida continua ATIVA, da loja e com "registrar produção" (`aindaProduzNaLoja`). Se não, recusa no campo "Para quem" e nada é gravado. A releitura é por outra conexão (as credenciais vivem fora do tenant): a janela entre ler e gravar cai para a da própria gravação, não some — a mudança de equipe não espera a trava do lote. Fica dito como risco pequeno e aceito. Testes: o lote legado montado com o gatilho desligado só na transação (o que a 3.1 gravava) e a releitura provada sob a trava (outra conexão tenta travar o lote com NOWAIT e não consegue); os dois mutantes (tirar o filtro da equipe; reler antes da transação) derrubam os testes.

### 242. 2026-10-21 · ERP 3.3 (polimento): o Concluir das Tarefas mora debaixo de Tarefas; abas rolam para a atual; formulários da cozinha fecham e somem quando devem

**Razão:** pedidos do fiscal de UX. A aba ativa vem do CAMINHO (`itemAtivo`), não da query: quem chegava ao Concluir pelas Tarefas (`/producao/<loja>/<lote>/concluir?de=tarefas`) via a aba "Lotes" marcada. O Concluir das Tarefas ganhou o endereço `/producao/tarefas/<loja>/<lote>/concluir` (no ERP e no espelho do nível 1), com a MESMA tela e a mesma action; o endereço antigo continua valendo. Abas (componente comum, vale para o ERP todo): ao abrir, a aba atual vem para a vista dentro do trilho — só o trilho rola, sem animação (o salto é instantâneo com ou sem `prefers-reduced-motion`). "Manter" fecha o formulário de soltar e de passar mesmo depois de um erro, e o erro dispensado não volta ao reabrir. Quem perdeu a corrida não vê mais o "Pegar" (tocar de novo só repetiria a recusa): fica a frase de quem pegou e "Ver de novo". Indicadores no celular: valor embaixo do rótulo abaixo de 640 px. Na Delivery (estoque não aberto) e com o período fechado, o aviso aparece uma vez, no alto.


### 243. 2026-10-22 · ERP I.1a: a categoria de insumo é da REDE; o insumo tem UMA; a loja personaliza só a meta (I.2)

**Alternativas:** (a) categoria por loja (cada loja classifica o insumo como quer, com herança da rede); (b) categoria da rede, uma por insumo, e a camada por loja só para meta e uso (`CategoriaNaLoja`, I.2).

**Razão:** (b). Categoria é a natureza do insumo (farinha é Mercearias e secos em qualquer loja); o insumo já é cadastro da rede. Classificar a mesma farinha diferente por loja quebraria o CMV consolidado e a comparação entre lojas. O plano diz "configuração por loja, com herança opcional": isso vale para a META por categoria e a ativação dela, que nascem na I.2 sem tocar no que a I.1a guarda. **Desvio do texto do plano, para o Rodolfo confirmar.** Tabela `CategoriaInsumo` do parceiro (RLS, FK composta); `Insumo.categoriaId`.

### 244. 2026-10-22 · ERP I.1a: "Outros / a classificar" é do sistema: não se renomeia, desativa nem exclui; as outras nove são da casa

**Razão:** é o destino do que o nome não decide e a fila de revisão; sem ela a classificação assistida não teria onde pôr o ambíguo. `sistema = true` com `chave = OUTROS`, travada na regra e no banco (gatilho `CategoriaInsumo_sistema_protegida`, que recusa nome, situação, chave e exclusão, até por SQL cru). As nove padrão (e as que a casa criar) renomeiam, reordenam, desativam (com uso) e excluem (sem uso). Cada padrão tem `chave` estável (`PROTEINA`…): renomear não faz a sugestão perdê-la, e semear de novo não recria a que a casa renomeou. Excluir só sem insumo e sem passagem de insumo por ela no histórico (uma classificação desfeita também conta); com uso, a frase manda desativar. Desativar não apaga: o insumo continua nela, ela sai das opções do cadastro novo.

### 245. 2026-10-22 · ERP I.1a: a sugestão pelo nome é determinística, por dicionário, e a conservação não conta

**Alternativas:** (a) IA externa; (b) dicionário de cozinha em arquivo puro, com teste.

**Razão:** (b): mesma entrada, mesma saída, cada resposta diz de qual palavra veio ou por que não decidiu; sem custo, sem dado saindo do ERP. Regras: palavras de conservação ("congelado", "resfriado", "IQF") nunca decidem (coxa de frango congelada é Proteína); o substantivo que abre o nome manda ("molho de tomate" é molho, "pão de queijo" é pão); frases valem antes de palavras ("batata palha" é Mercearias, "batata" é Hortifruti); Proteína, Laticínios, Panificação e Hortifruti vencem "Congelados e industrializados", que só aparece quando nada mais cabe pela natureza; vários grupos ou nenhum → Outros com o motivo ("Ambíguo: o nome lembra Proteína e Panificação"); tipo Embalagem → Descartáveis. É só sugestão: a pessoa confere e troca, e o servidor refaz a conta para gravar se foi SUGESTAO ou MANUAL (não confia no navegador). Efeito conhecido: "Nuggets de frango" cai em Congelados (o nome que abre manda); a pessoa troca.

### 246. 2026-10-22 · ERP I.1a: `categoriaId` é nulo no banco e obrigatório na regra (criar e editar)

**Razão:** o insumo antigo continua legível e nenhuma migration reprova por dado antigo; a obrigatoriedade é do servidor: insumo novo sem categoria é recusado com a frase no campo (e o formulário fica como estava); editar um insumo sem categoria também a pede (o formulário já abre com a sugestão marcada); editar um que já tem categoria sem mandar o campo a mantém (importação, rotina de preço), mas campo vazio é recusado. Nome, categoria e unidade base são obrigatórios; a unidade deixou de vir marcada em KG (quem nunca escolheu a unidade não "escolheu"). Conservação e custo inicial não viram obrigatórios aqui (I.1b).

### 247. 2026-10-22 · ERP I.1a: a classificação dos insumos antigos é por script e tela, com prévia, lote e reversão; nunca SQL cego, nunca na migration

**Razão:** prévia lista cada insumo, a sugestão, o motivo e o valor em estoque sem gravar nada; aplicar classifica só onde `categoriaId IS NULL`, numa transação, com um registro CLASSIFICOU antes/depois por insumo e o lote no registro e no insumo; rodar de novo muda 0; ambíguo vai para "Outros / a classificar" com `classificacaoMotivo`. Reverter volta a "sem categoria" só os que ainda são do lote: qualquer classificação por pessoa (edição ou lote da fila) tira o insumo do lote (`classificacaoLote` nulo). Nada além da categoria muda (id, nome, preço, unidade, embalagem, saldo, ficha, movimento: provado por retrato antes/depois). O CMV e o DRE de período fechado não leem categoria: nada de fotografia antiga muda. Tela "Classificar insumos" (mesmas regras do script `erp:classificar-insumos`) com a contagem e o valor sem categoria visíveis também na lista de Insumos.

### 248. 2026-10-22 · ERP I.1a: permissão nova `insumos.categorias` (rede inteira); aplicar e desfazer a classificação são dela; classificar insumos continua `insumos.editar`

**Razão:** mudar categoria muda o CMV de todas as lojas (`exigeRede`). Dono tem pelo perfil base; Gerente e Operador não (Gerente entra em `SEM_GERENTE`). Classificar UM insumo, ou vários pela fila, é cadastro de insumo (`insumos.editar`). Catálogo v3 (`VERSAO_DO_CATALOGO` 3) com a migration de dado `20261101010000_erp_catalogo_v3`, no padrão da v2: o perfil próprio "copiado do Dono" da v2 ganha a nova; os parciais não (a Equipe pede para revisar). A aba "Classificar insumos" pede `insumos.editar` E `insumos.ver` (`Tela.tambem`): quem só pode editar não abre a área por causa dela.

### 249. 2026-10-22 · ERP I.1a: sem categoria nova fora de "Outros" quando a padrão sumiu

**Razão:** a sugestão acha a categoria pela chave na casa; se a padrão foi excluída ou está desativada, o insumo vai para "Outros / a classificar" e o motivo diz "a categoria X não está ativa nesta casa". Nada é recriado calado.

### 250. 2026-10-22 · ERP I.1a: as dez padrão nascem por script e UMA vez, na primeira abertura de casa sem categoria; abrir tela nunca recria o que a casa excluiu

**Razão:** migration não lê nem grava dado de tenant (lição da 2.1: o dono com FORCE RLS enxerga 0 linhas). `npm run erp:semear-categorias` semeia todo parceiro ativo; só ele, por ato explícito (`completar`), devolve a padrão que faltar. Telas, ficha e classificação chamam `garantirCategoriasPadrao` sem `completar`: semeia as dez apenas quando a casa não tem categoria nenhuma (como "Outros / a classificar" não se exclui, casa sem nenhuma é casa nunca semeada) e, de resto, só garante "Outros". Corrige o veto do Guardião: a Dona excluía "Bebidas" (sem uso), o Operador abria o formulário e ela voltava, com `CRIOU` no nome dele (sem `insumos.categorias`). Agora o histórico da criação automática sai em nome do "Sistema", nunca de quem abriu a tela. Escolhido em vez de uma marca no parceiro porque "Outros" já é a marca (imutável por regra e gatilho) e a migration segue aditiva e sem dado. Parceiro somente leitura não semeia. Categoria da casa sem chave com o nome de uma padrão é adotada, não duplicada.

### 251. 2026-10-22 · ERP I.1a: nome de insumo único sem diferenciar maiúscula, acento nem espaço, só para o que entra daqui em diante; o que já existe é reportado, não mexido

**Razão:** o índice único não mudou (migration aditiva, nenhuma colisão a quebrar). A regra nova (cadastro e renomeação) compara `lower(translate(nome))` com a mesma tabela de acentos do código (teste confere as duas listas), com trava por parceiro: "Fubá", "fuba" e "FUBÁ" ao mesmo tempo dão um só. Recusa com o link do insumo que existe ("o mesmo nome, escrito de outro jeito") ou do desativado, para reativar. Os pares que já eram parecidos ("Cebola" e "cebola") continuam editáveis; aparecem em Classificar › Nomes parecidos e na prévia do script para a casa juntar ou renomear.

### 252. 2026-10-22 · ERP I.1a: idempotência do cadastro pela chave de envio (`chaveEnvio` + impressão do conteúdo), conferida no servidor

**Razão:** o botão desabilitado não basta (resposta perdida, duas abas). O formulário novo leva um UUID sorteado no servidor a cada abertura; `Insumo.chaveEnvio` é único por parceiro e `hashEnvio` é a impressão do conteúdo. Mesma chave e mesmo conteúdo devolve o insumo que já existe como sucesso (a tela diz "Insumo salvo com sucesso: <nome>" e que foi cadastrado uma vez só). A chave é POR PESSOA: o servidor guarda a impressão de `pessoa|chave`, então a chave de um nunca reconhece nem revela ("já cadastrou X") o envio de outro; mesma chave com conteúdo diferente é recusada ("já cadastrou X e agora chegou com dados diferentes"); chave torta é recusada. Cinco pedidos em paralelo dão um insumo só (trava por parceiro + índice como cinto). Falha de rede no envio volta como "não deu para confirmar" com o formulário intacto; tocar de novo reconcilia em vez de duplicar. Quem chama sem chave (seed, importação) não ganha idempotência, mas continua valendo a regra do nome.

### 253. 2026-10-22 · ERP I.1a: retorno ao salvar anunciado e sem cobrir nada

**Razão:** "Salvando…" vira região viva no formulário e no botão (que já travava); depois do redirect, o detalhe mostra "Insumo salvo com sucesso: <nome>" (criado) ou "Insumo atualizado com sucesso: <nome>" (atualizado), com o nome lido do banco (a URL só escolhe a chave do mapa). A região `role=status` nasce VAZIA e é preenchida depois da montagem, porque região que já nasce com texto não é anunciada pelo leitor de tela. O aviso fica na página (não some, não cobre ação), com "Cadastrar outro insumo" e "Ver todos os insumos". Erro de validação leva o foco ao primeiro campo com problema, na ordem da tela.

### 254. 2026-10-22 · ERP I.1a: o que ficou para a I.1b e a I.2, e o que não tem prompt Kairu

**Razão:** I.1b: conservação sem valor padrão, "Prazo de uso após abertura", custo inicial de referência, marca de referência, tipo MATERIAL, "nome duas vezes" (links `?nome=`/volta e rótulo da embalagem) e o filtro "Conservação". I.2: meta por categoria, `CategoriaNaLoja` e painéis de CMV por categoria. Não há prompt Kairu sobre categoria ou cadastro de insumo: o que foi aproveitado de "Da Ficha ao Fornecedor", "Estoque unificado" e dos pacotes de inventário e CMV está na seção da I.1a de `docs/ERP.md`.

### 255. 2026-10-22 · ERP I.1a: nome na forma composta e sem caracteres invisíveis (insumo e categoria)

**Razão:** "Farínha" decomposto (i + acento combinante) e "Proteína" com um espaço de largura zero passavam por nomes diferentes dos que parecem iguais. `limparTexto` normaliza para NFC e tira largura zero, soft hyphen, marcas de direção, seletores de variação, BOM e controles, antes do `trim`; vale em `nomeObrigatorio` (insumo, embalagem, ficha), no nome da categoria e em `chaveDoNome`. No banco a comparação usa `normalize("nome", NFC)`. Nome só de invisíveis é "nome vazio". Nomes antigos não foram mexidos.

### 256. 2026-10-22 · ERP I.1a: desfazer um lote não tira a categoria do que uma pessoa salvou depois

**Razão:** vale a mão da pessoa, não a da máquina. Salvar o insumo (mesmo sem trocar a categoria), reclassificar à mão ou aceitar a sugestão em lote tira o insumo do lote (`classificacaoLote` = nulo); a categoria e o "como foi classificada" ficam. Desfazer o lote devolve a "sem categoria" só o que ninguém tocou.

### 257. 2026-10-22 · ERP I.1a: "Classificar os N insumos" fica preso à prévia mostrada

**Razão:** entre ver a prévia e clicar, alguém pode cadastrar, classificar ou desativar a categoria. A prévia leva uma impressão (`assinatura`: quais insumos e para qual categoria); o botão a devolve e o servidor recalcula dentro da transação, sob trava. Se mudou, nada é gravado e a tela diz para conferir a prévia de agora. O script (sem prévia a conferir) não manda a impressão.

### 258. 2026-10-22 · ERP I.1a: acabamento da fila e do cadastro em série

**Razão:** "Aceitar a sugestão dos marcados" classifica pelo nome o que o nome decide e deixa na fila o que não decide (ambíguo, ou categoria sugerida não ativa), dizendo quantos ficaram; fica como "sugestão pelo nome, aceita" e sai do lote. "Cadastrar outro insumo" abre o formulário com tipo, unidade e conservação do último (só valores da lista; nome e categoria seguem em branco, porque a categoria depende do nome). Erro de categoria vazia diz "A sugestão era <X>" e oferece "Voltar à sugestão". O aviso de salvo vem antes da caixa "Como funciona" (propriedade `aviso` do cabeçalho). Atualizar diz "Insumo atualizado com sucesso: <nome>". A página Classificar exige `insumos.ver` além de `insumos.editar` (sem ver insumos ninguém vê a área só por poder classificar). A prévia diz "N insumos estão sem categoria, sendo M desativados". O filtro de categoria ocupa a largura toda no celular.

### 259. 2026-10-22 · ERP I.1b: "Insumo que falta: cadastrar" leva o nome, volta para a tela de origem e não perde o que estava preenchido

**Alternativas:** (a) continuar abrindo `/insumos/novo` em branco e sem volta; (b) abrir em outra aba; (c) cadastro rápido dentro da nota (modal); (d) `?nome=` + `?volta=` + guardar o rascunho da tela.

**Razão:** (d). As três telas (nota de compra, ficha, embalagens por canal) escolhem o insumo num `<select>`, então não há nome digitado de onde tirar o `?nome=`: o atalho passa a abrir um campo opcional ("Nome do insumo que falta") e o nome é dito AQUI, uma vez, e chega pronto no cadastro (que ainda sugere a categoria). O `?volta=` é dado de fora, então só vale caminho interno da área de quem está logado (`/erp/...` para a pessoa do parceiro, `/rodolfo/erp/<slug>/...` para o nível 1; endereço completo, `//`, barra invertida, `..` que sai da área, controle e o próprio `/insumos/novo` são ignorados): conferido na página (para não repetir lixo no HTML) e DE NOVO na action (open redirect). Salvou, a action redireciona para a origem com `?insumoCriado=<id>`; a tela de origem lê o NOME do banco (a URL só escolhe um id da lista que ela já tem), mostra "Insumo salvo com sucesso: <nome>", escolhe o insumo na primeira linha vazia (se houver) e tira o parâmetro da barra. O que estava preenchido é guardado em `sessionStorage` ao sair (só no navegador, 20 minutos; a foto da ficha não cabe e a tela avisa) e recuperado na volta, com "Descartar e começar de novo". **A chave é de QUEM fez (veto do Guardião, decisão 269):** `ff-rascunho:<parceiroId>:<usuarioId>:<caminho>`, com os ids vindos do servidor pelo layout (`n1:<id>` no nível 1). Cancelar no cadastro também volta à origem. Erro de validação não redireciona: o formulário fica como estava, com a volta no lugar. Reenvio com a mesma chave devolve o mesmo insumo e também volta (um insumo só).

### 260. 2026-10-22 · ERP I.1b: o nome da embalagem diz a que serve e o nome do insumo não se pede de novo

**Razão:** o "Nome da embalagem" da tela Nova embalagem (que vem logo depois de salvar o insumo) parecia pedir o nome de novo. É um nome legítimo (a outra forma de comprar: "caixa de 5 kg", outra marca) e é único por insumo, então continua; muda o rótulo ("Nome desta embalagem de compra"), o exemplo ("caixa de 5 kg") e a ajuda ("O insumo continua sendo “Farinha de trigo”: este nome só diferencia esta forma de comprar das outras nas notas e no estoque"). Ela só existe na tela da outra embalagem, que se abre pelo botão do detalhe: o cadastro do insumo não a pede, e o aviso de salvo não a oferece. Não foi possível reproduzir um "nome pedido duas vezes" dentro do formulário do insumo (a análise leu o código: o nome é pedido uma vez, e o estado sobrevive a avançar, voltar e errar); as duas causas reais eram os atalhos sem `?nome=` e esse rótulo.

### 261. 2026-10-22 · ERP I.1b: tipo de item ganha "Material de limpeza e uso" (`MATERIAL`, enum aditivo)

**Alternativas:** (a) só Ingrediente e Embalagem; (b) enum com `MATERIAL`; (c) uma tabela de tipos.

**Razão:** (b), valor novo em `InsumoTipo`, rótulo "Material de limpeza e uso" (detergente, luva, pano, saco de lixo; "uso" cobre o que a casa consome sem ser limpeza). O tipo é o PAPEL do item na ficha; categoria é a natureza para o CMV; conservação é onde fica guardado: a tela diz as três coisas lado a lado. Efeitos conferidos no código: **ficha técnica**, o seletor não oferece material e o servidor recusa o item de material ("não entra em ficha técnica"), mesmo mandado à mão (o que já estivesse numa ficha continua); **insumo já usado numa ficha ou na embalagem de um prato não vira material** (a ficha quebraria): recusa no campo "Tipo" com a frase, conferida com a linha travada; **embalagem por canal (1.9)**, só `EMBALAGEM` entra, material nunca; **estoque, compra, contagem, requisição e histórico** tratam material como qualquer insumo; **categoria sugerida** pelo tipo é Limpeza e higienização (a pessoa troca). Pré-preparo segue nascendo só da ficha. Migration aditiva: `ALTER TYPE ... ADD VALUE`, que a própria migration não usa (só vale depois do commit). Nenhum insumo existente muda de tipo (reclassificar tipo é decisão da casa).

### 262. 2026-10-22 · ERP I.1b: a conservação é ESCOLHIDA, obrigatória no cadastro e no editar, sem valor pré-marcado

**Razão:** o defeito real do relato "Conservação aparece como opção" era duplo: o filtro da lista chamava "Todas" de "Conservação", e o formulário abria em Seco e o servidor ASSUMIA Seco quando nada vinha (frango salvo como seco sem ninguém escolher). Agora: o campo é um select "Selecione a conservação" (opção desabilitada, só orientação) com Seco (ambiente), Pista fria, Refrigerado e Congelado (as quatro legítimas, nenhuma removida); o servidor recusa vazio, espaços, "Conservação", "Selecione a conservação" e qualquer valor fora da lista, com a frase no campo, e NADA é gravado; o prazo digitado sem conservação também não escolhe por ela. Editar com o campo ausente (importação, rotina de preço) mantém a gravada; presente e vazio é recusado. "Cadastrar outro insumo" lembra tipo e unidade do último, mas NÃO a conservação (o frango não herda o Seco da farinha). O filtro da lista diz "Todas as conservações" e ganhou "Conservação a confirmar". Rótulo do Seco: "Seco (ambiente)".

### 263. 2026-10-22 · ERP I.1b: "conservação a confirmar" lista os Seco antigos de Proteína, Laticínios e Hortifruti, sem alterar nada

**Alternativas:** (a) reclassificar por regra; (b) só avisar, sem como limpar o aviso; (c) listar e deixar uma PESSOA confirmar.

**Razão:** (c). Até a I.1a o Seco podia ser verdadeiro (batata) ou o padrão assumido (coxa de frango), e o banco não distingue; reinterpretar seria inventar dado. A coluna nova `Insumo.conservacaoConfirmadaEm` (anulável, sem default, migration `20261102010000`) diz "uma pessoa confirmou": o insumo antigo fica nulo; o novo nasce confirmado (a conservação é escolhida); confirmar pelo marcador "Confirmo que a conservação é esta" do editar, ou trocando a conservação, confirma (com um registro `CONFIRMOU` no histórico); salvar o formulário sem olhar o campo NÃO confirma; e há o botão "Confirmar que é seco" no detalhe (`insumos.editar`, não muda conservação, prazo nem custo). "A confirmar" = ativo, não pré-preparo, Seco, sem confirmação, em Proteína, Laticínios ou Hortifruti. Aparece no aviso do alto da lista (com a contagem e o link para o filtro), na coluna da conservação e no detalhe. Hortifruti inclui o Seco verdadeiro de propósito (o plano manda listar): a pessoa confirma com um toque.

### 264. 2026-10-22 · ERP I.1b: "Prazo de uso após abertura" é o campo que já existia, com o nome certo; vencimento e abertura do lote dependem da 3.4

**Razão:** a semântica dos valores gravados já era "depois de aberto ou manipulado" (1.4: o vencimento do fabricante vem no lote), então não há valor a reinterpretar: só o nome da tela mudou (bloco "Conservação e prazo de uso após abertura", coluna "Prazo", ajuda com o texto do plano: "Prazo para consumir o produto depois de abrir a embalagem, conforme orientação do fabricante e procedimento validado da operação. Não é a data de vencimento impressa no lote"), em horas ou dias, por conservação; vazio = "não informado"; nenhum prazo é sugerido nem tem padrão (3 dias é só exemplo de erro de digitação). No histórico do insumo comprado o campo é `prazoAposAbertura` ("prazo de uso após abertura"); as linhas antigas e as do pré-preparo seguem como `validade`. **Dependência registrada, nada simulado:** o modelo `Etiqueta` (`abertoEm`, `validadeEm`, `loteFornecedor`) existe sem nenhuma gravação, e `NotaEntradaItem` não tem lote nem vencimento; "Data de vencimento do lote" no recebimento e "Data/hora de abertura" no controle de lote, com a regra de não prolongar o vencimento original, ficam para a 3.4. O cadastro não guarda data de lote. Pré-preparo segue a ficha.

### 265. 2026-10-22 · ERP I.1b: "Custo inicial de referência", "Custo não informado" e a origem

**Alternativas:** (a) coluna de custo anulável (zero deixa de ser sentinela); (b) manter o 0 como sentinela e mudar a linguagem em toda a tela.

**Razão:** (b), sem migration de dado: `precoEmbalagemCentavos = 0` já é lido como "nenhum custo" por TODA conta (`custoDaEmbalagem` devolve nulo; compras, estoque, ficha, canais, CMV e orçamento passam por ele), e zero digitado é recusado. Muda o que a pessoa lê: o campo é "Custo inicial de referência (R$ por embalagem de compra)", com o texto do plano ("Informe quanto você paga pela embalagem de compra. Esse valor ajuda a calcular o custo do insumo e das fichas antes da primeira compra registrada. Depois, o custo é atualizado pelo último preço de compra."), o exemplo na unidade escolhida (saco de farinha de 5 kg por R$ 25,00 → R$ 5,00/kg, calculado pelas mesmas funções do servidor) e a conta ao vivo; "Ainda não sei o custo" mostra "Custo não informado: as fichas e a margem ficam incompletas até haver um custo inicial de referência ou uma compra lançada". A mesma palavra vale na lista, no detalhe, na prévia da ficha, no histórico e nas frases (`CUSTO_NAO_INFORMADO`). **Origem:** o detalhe diz "Origem: último preço de compra lançado" ou "Origem: custo inicial de referência (nenhuma compra lançada)"; o histórico do insumo chama o valor de "custo inicial de referência" (o preço pago mora nas notas). **O cadastro não cria nota, movimento, saldo, despesa nem conta**: provado por contagem antes/depois. Margem: uma ficha com insumo sem custo é incompleta (`faltaPreco`) e a precificação já não mostra margem confiável para custo incompleto (1.10).

### 266. 2026-10-22 · ERP I.1b: marca de referência é texto informativo, opcional, sem trava e sem relação com fornecedor

**Razão:** o plano rejeitou a trava por marca (21/10). `Insumo.marcaReferencia` (texto de 1 a 80, sem espaços nas pontas, CHECK `NOT VALID` + `VALIDATE`), no cadastro, no detalhe e no histórico ("marca de referência"; tirar a marca também é uma mudança). Nada lê a marca para recusar compra, cotação ou ficha; não há vínculo com `Fornecedor` (marca e fornecedor são coisas diferentes, e a mesma marca vale para vários insumos e parceiros). "Fornecedor homologado" e a marca alternativa na cotação seguem como evolução futura da cotação, que ainda não existe.

### 267. 2026-10-22 · ERP I.1b: o material de limpeza e uso AINDA entra na soma de compras do CMV (efeito conhecido, para o Rodolfo decidir)

**Razão:** o CMV de compra (2.3) soma todas as notas lançadas e o CMV "real" usa a fotografia do estoque de todos os insumos: nenhum dos dois lê tipo nem categoria (a categoria só vira eixo do CMV na I.2). Tirar o material de um lado só desencontraria a conta, e reescrever o cálculo agora mexeria em período já fechado, o que a regra proíbe. Por isso a tela do cadastro AVISA ao escolher o tipo ("as compras dele ainda entram na soma de compras do CMV; a separação por categoria vem depois") e a separação fica registrada como pendência da I.2 (CMV por categoria): material sai do CMV gerencial por tipo ou por categoria, sem reescrever fotografia de período fechado.

### 268. 2026-10-22 · ERP I.1b: acabamentos da I.1a e ajuda contextual

**Razão:** "Ver todos os insumos" no aviso de salvo ganhou forma de botão (secundário, como "Cadastrar outro insumo"); "Aceitar a sugestão dos marcados" diz, antes de clicar, quantos dos marcados estão "sem certeza" e ficam na fila; "Cadastrar outro insumo" deixou de lembrar a conservação (262). Ajuda contextual: `insumos`, `insumo-novo` e `insumo` na versão 3, `insumo-embalagem` na 2 (o lock acompanha); os textos falam em tipo × categoria × conservação, prazo de uso após abertura, custo inicial de referência, marca de referência, o atalho com volta e "conservação a confirmar".

### 269. 2026-10-22 · ERP I.1b (veto do Guardião): o rascunho é de quem o fez e some ao sair

**Razão:** a chave `ff-rascunho:<caminho>` era a mesma para todo mundo no navegador: num tablet compartilhado, a nota que a dona da Alfa deixou pela metade aparecia, por 20 minutos, para a dona da Beta (e para outra pessoa do mesmo parceiro). Agora: (1) a chave leva parceiro e pessoa vindos do servidor (`EscopoDoRascunho` nos dois layouts; sem escopo, a tela não guarda nem recupera nada); (2) todo `ff-rascunho:*` é apagado ao Sair (parceiro e nível 1), ao "Trocar de pessoa" da cozinha e ao abrir a tela de entrar (a do parceiro e a do /rodolfo), para o caso da sessão que expirou; (3) o rascunho guarda a versão lida da ficha, da nota ou das embalagens e, se a tela mudou desde então (outra pessoa salvou), é descartado com o aviso "mudou desde o seu rascunho"; (4) Cancelar e "Voltar" do cadastro que veio de uma nota ou ficha recarregam a página de origem (o roteador guarda a anterior por uns segundos, com a versão velha). Provado no navegador, na mesma aba: dona da Alfa deixa o rascunho, sai, a dona da Beta entra e abre a nota e a ficha sem nada; rascunho plantado com a chave de outra pessoa do mesmo parceiro não volta; o do próprio gerente volta; abrir a tela de entrar apaga tudo; o nível 1 tem a chave `n1` e também some ao sair; ficha alterada por outra pessoa descarta o rascunho. Também: `caminhoDeVolta` recusa `//` no caminho (`/erp//x`, `%2f`); editar insumo antigo só confirma a conservação se a pessoa a trocou ou marcou "Confirmo que a conservação é esta"; os dois avisos laranja da lista viraram um; "sem preço" virou "custo não informado" nas telas de estoque, produção, requisição, ficha e canais (as frases montadas na regra, em ficha, canais, CMV e contagem, ficam como herança).

### 270. 2026-10-22 · ERP I.2a: toda conta ao vivo por categoria usa a categoria DE HOJE do insumo; o período fechado lê a fotografia

**Alternativas:** (a) categoria "da época" gravada em cada nota e movimento; (b) categoria de hoje em todas as parcelas (compras, estoque inicial, estoque final, corte).

**Razão:** (b). Com a categoria da época, o bacon comprado em Laticínios e contado no estoque final já em Proteína gera um consumo fantasma (mais numa categoria, menos na outra): a soma fecha e as categorias mentem. O painel diz, na tela e na ajuda, que reclassificar um insumo muda o período em curso inteiro e que o total não muda (provado na jornada: Pão de Panificação para Mercearias, total R$ 34.250,00 antes e depois). O período FECHADO não recalcula: lê só a fotografia v4 (decisão 283), com a categoria e a meta daquele dia; reclassificar depois não o altera (provado: setembro idêntico, caractere a caractere, depois de reclassificar o Blend). Insumo sem categoria (antigo) cai em "Sem categoria", linha separada de "Outros / a classificar".

### 271. 2026-10-22 · ERP I.2a: `CategoriaNaLoja` guarda só o USO da categoria por loja

**Alternativas:** (a) categoria própria por loja; (b) só marcar se a loja usa (padrão: usa).

**Razão:** (b). A categoria continua uma só na rede (decisão 243), e a natureza do insumo não muda por loja. Categoria que a loja não usa sai do formulário de metas e do painel DAQUELA loja, salvo se tiver valor no período ("não usada nesta loja, mas teve R$ X"): custo nunca some. Gravada junto com as metas da loja, na mesma transação, com histórico ("Categoria na loja").

### 272. 2026-10-22 · ERP I.2a: meta por categoria é um CONJUNTO versionado; a loja segue a rede ou personaliza o conjunto inteiro

**Alternativas:** (a) meta por categoria e por loja, campo a campo, herdando o que falta; (b) conjunto inteiro por escopo (rede ou loja), com vigência.

**Razão:** (b). Misturar meta herdada e própria na mesma tela confunde o dono. `MetaCmvConjunto` (`lojaId` nulo = rede; `segueARede`; `vigenteDesde` = começo do período em curso, como a 2.2b, decisão 149) e `MetaCmvCategoria` (pontos-base inteiros 0 a 10000; FK composta RESTRICT para a categoria). A meta efetiva de um período P numa loja é o último conjunto da loja com `vigenteDesde <= início de P`; sem conjunto ou com `segueARede`, o da rede. Mudar a rede só afeta as lojas que seguem a rede (a tela diz quais) e mudar uma loja não toca outra (provado na jornada: Delivery em 14% de Proteína, rede em 12%, Vila da Penha segue 12%). Gatilhos do banco: só o conjunto mais novo do escopo muda; os anteriores são história. A versão (impressão do estado) barra o salvar de duas pessoas em cima da outra.

### 273. 2026-10-22 · ERP I.2a: a meta TOTAL do painel é a meta do CMV do DRE; base é a receita BRUTA (desvio do texto do plano, para o Rodolfo confirmar)

**Alternativas:** (a) meta total própria do painel; (b) a mesma `DreMeta` da linha `cmv`, gravada na mesma transação; (c) base líquida, como diz o roteiro.

**Razão:** (b) e base bruta. O CMV % do DRE, o farol e o orçamento já usam a receita bruta; duas bases para o mesmo número seriam dois CMVs. Salvar as metas por categoria na rede grava as categorias e a `DreMeta` do CMV juntas, sob a trava `erp-metas:<parceiro>` (uma fonte só: mudar a meta do CMV em "Plano e metas" muda o total do painel e vice-versa). Na I.2a a loja personaliza a DIVISÃO, não o total (total por loja mexe no DRE e no orçamento: I.2b). Pergunta ao Rodolfo: base bruta ou líquida? O roteiro diz "% da receita líquida".

### 274. 2026-10-22 · ERP I.2a: "Usar o modelo de 32%" PREENCHE, não grava; soma diferente do total é aviso, não bloqueio

**Razão:** o botão preenche os dez campos pela `chave` da categoria (Proteína 11, Hortifruti 3, Mercearias 5, Laticínios 4, Congelados 2, Panificação 2, Bebidas 3, Descartáveis 1,5, Limpeza 0,5, Outros 0; total 32) e diz "referência ilustrativa, não limite". Categoria renomeada mantém; categoria da casa sem chave fica vazia; padrão excluída ou desativada não entra e a frase diz ("Bebidas (3%) não existe nesta casa"). Nada é gravado até "Salvar as metas" (provado: 0 linhas depois do toque). Se a soma das categorias difere do total, aparece "Confira a divisão" com a diferença em pontos percentuais e dá para salvar assim (a casa pode ter metas que não fecham de propósito); sem total, sem aviso. Meta 0 em "Outros / a classificar" quer dizer "tudo que cair aqui é fila para classificar", não "sem custo".

### 275. 2026-10-22 · ERP I.2a: a DRE NÃO muda; a linha CMV do DRE é o CMV gerencial, a soma das categorias (corrige a redação da 267)

**Alternativas:** (a) separar limpeza e descartáveis numa linha própria do DRE (visão do contador); (b) o painel abre o CMV do DRE em categorias, sem linha nova.

**Razão:** (b). Cada item de nota cai em UMA categoria e a DRE tem UMA linha de CMV, então não há dupla contagem; a soma das categorias mais as linhas de variação é a linha `cmv` do DRE ao centavo (teste de invariante, e na jornada o painel e a DRE mostram R$ 39.350,00 na rede e R$ 34.250,00 na Vila da Penha). **Corrige a 267:** pelo plano, limpeza e descartáveis ENTRAM no CMV gerencial, com meta própria (0,5% e 1,5% no modelo). Separar essas duas categorias numa linha à parte muda o resultado do CMV, a meta e o orçamento juntos: fica para a I.2c, só se o Rodolfo pedir. Pergunta ao Rodolfo: DRE inalterada (padrão) ou separar limpeza e descartáveis?

### 276. 2026-10-22 · ERP I.2a: a embalagem do custo por canal (1.9) fica fora do painel

**Razão:** a 1.9 é o custo TEÓRICO do prato por canal, para preço e margem; nunca entrou no DRE. "Descartáveis e embalagens" no painel vem só de nota e estoque. Para o futuro CMV teórico, a regra é comparar com Descartáveis, nunca somar. Teste-guarda: o painel e `cmv.ts` não leem `ProdutoEmbalagem`.

### 277. 2026-10-22 · ERP I.2a: pré-preparo tem linha própria, "Pré-preparos (variação do estoque)", sem meta e sem farol

**Alternativas:** (a) transferir a produção para a categoria do nome do pré-preparo; (b) linha própria; o ingrediente consumido fica na categoria do ingrediente.

**Razão:** (b). O queijo do molho é Laticínios, não "Mercearias" pelo nome "molho"; transferir por nome joga o consumo na categoria errada. A linha aparece no painel, vazia, com o texto "Sem meta e sem farol. Entra quando o CMV real for aberto por categoria": o valor dela só nasce com o CMV real por categoria (I.2b). Pergunta ao Rodolfo: pré-preparo em linha própria (padrão) ou distribuído?

### 278. 2026-10-22 · ERP I.2a: transferência entre lojas não existe, e o painel não finge que existe

**Razão:** o termo da fórmula do plano vale 0 e não é mostrado. Quando a transferência nascer, entra como movimento com par loja para loja. O real por loja da 2.3 já distorce sem ela; a rede fica certa.

### 279. 2026-10-22 · ERP I.2a: o painel, o farol e quando a categoria fica "sem cor" (limiar de 2% é hipótese)

**Razão:** painel em `dre/cmv-categorias`: escopo rede ou loja (dentro do alcance) e período; por categoria, meta em %, meta em R$ (meta vezes a receita bruta do escopo, por linha), realizado em R$ e %, desvio e farol. **O desvio tem o sinal da DRE: realizado menos meta** (positivo é custo acima da meta, em pontos percentuais e em R$), não o "-1,30 pp" do cenário da análise, que invertia o sinal. Farol com as faixas de custo da 2.4 (`faixaDoDesvio('MENOR_MELHOR', desvioBp, 'custo')`, as cinco faixas, com a régua e a palavra). **Sem cor** quando o dado não fecha: falta faturamento, "sem o CMV de X", "sem contar", faixas desconhecidas, ou "Outros / a classificar" mais "Sem categoria" passam de 2,00% do CMV do escopo (nenhuma categoria tem cor e o aviso diz "R$ X ainda a classificar (Y% do CMV)", com o atalho para classificar só para quem edita insumos). O 2% é uma hipótese a validar com a casa. Outros e Sem categoria nunca têm farol; categoria com meta e sem compra no período diz "sem compra no período" (nunca zero com cor). "Maiores desvios": até 3 categorias que SAÍRAM da meta (faixa "um pouco pior" ou pior), em ordem do que passaram em R$; quem está "na meta" não entra, e sem ninguém fora o painel diz "Nenhuma categoria saiu da meta neste recorte". Período fechado ou encerrado sem meta (as metas valem a partir da vigência) diz "não havia meta neste período". Pergunta ao Rodolfo: o limiar de 2%.

### 280. 2026-10-22 · ERP I.2a: período encerrado sem o estoque aberto por categoria mostra a "Variação do estoque, ainda não aberta por categoria"

**Razão:** nas lojas e períodos em que o CMV da DRE é o real (estoque inicial mais compras menos estoque final), as categorias do painel saem das compras e a diferença para o real vai numa linha própria, para o total nunca divergir do DRE em silêncio (provado na jornada: setembro, compras R$ 12.200,00 mais variação de R$ 263,00 = R$ 12.463,00 do DRE). No período em curso, uma diferença que o painel não explica aparece como "Diferença que o painel não explica". O real por categoria, que dissolve essa linha, é da I.2b e depende do retrato (decisão 281).

### 281. 2026-10-22 · ERP I.2a: todo fechamento e abertura de estoque NOVOS gravam o retrato por insumo na mesma transação

**Alternativas:** (a) esperar a I.2b e reconstruir; (b) gravar desde já, sem tela.

**Razão:** (b): cada fechamento sem o retrato atrasa o real por categoria em um período. `ContagemRetratoItem` (um por insumo com saldo, quantidade, valor, nulo para insumo sem preço) é gravado antes do UPDATE que fecha a contagem, na transação de `aplicar` do FECHAMENTO do período e na de `concluirAbertura` (a contagem cíclica NÃO grava: é um pedaço do estoque, não o estoque, e `retratoGravadoEm` fica nulo; o banco recusa o retrato dela); o gatilho do banco recusa fechar com Σ valores diferente de `valorTotalCentavos`, e o código recusa antes de tentar (soma igual ao total ao centavo). Só inclusão (UPDATE, DELETE e TRUNCATE recusados, como a fotografia) e só em contagem aberta. `Contagem.retratoGravadoEm` nulo quer dizer "fechado antes da I.2": nunca reconstruído (o preço da época não existe, reconstruir seria inventar). Excluir categoria agora confere meta e retrato; a FK composta impede por SQL também.

### 282. 2026-10-22 · ERP I.2a: permissões e vazamento

**Razão:** ver o painel é `dre.ver` (na loja); editar metas e "categoria na loja" é `metas.editar` com a rede inteira; nenhuma permissão nova, catálogo segue na versão 3. Pergunta ao Rodolfo: só o Dono personaliza a loja (o gerente não). Gerente de uma loja recebe só a loja dele, também por `?rede=1` e `?loja=<outra>` (nada da outra no HTML nem no JSON da página; o Next só ecoa o parâmetro que a pessoa mesma pediu); comprador sem `dre.ver` e operador não abrem o painel; quem só tem `historico.ver` não vê as metas por categoria no Histórico (as entidades do DRE ficam atrás de `dre.ver`); as telas somem do menu e do ⌘K de quem não pode (provado na jornada com dona, gerente, operador e uma pessoa só com histórico). Ajuda contextual com `para: ['dre.ver']` e `['metas.editar']`.

### 283. 2026-10-22 · ERP I.2a: a fotografia do fechamento passa à versão 4 e guarda as categorias por loja

**Razão:** fechar o período grava `versaoDaConta = 4` e `entrada.categorias` (JSON por loja: categoria, nome da época, compra, meta efetiva e de onde veio), sem linha nova na DRE e sem mudar o CHECK de tipo de linha. A leitura filtra pelo alcance (como `lerCmvDaFotografia`, via `jsonb_each`). Fotografia v1 a v3 diz "Não apurado por categoria (fechado antes da I.2)" e nunca é recalculada; reabrir (só a FlowFoods) e fechar de novo gera v4. Setembro fechado na jornada vira v4 e não muda quando se reclassifica um insumo.

### 284. 2026-10-22 · ERP I.2a (veto do Guardião): realizado e meta de uma categoria são comparados sobre o MESMO conjunto de lojas e a MESMA receita

**Alternativas:** (a) manter o realizado de todas as lojas contra a meta só de quem usa a categoria; (b) comparar só quem usa; (c) ratear a compra de quem não usa.

**Razão:** (a) dava desvio em pp e em R$ com sinais opostos e farol errado (provado pelo Guardião: o Bairro marca Bebidas como "não usa" e compra R$ 1.000; a rede mostrava R$ 800,00 ACIMA da meta e "-0,47 pp, na meta"). Agora o realizado, a receita e a meta de uma categoria saem das lojas que a USAM, e o desvio em R$ sai dos centavos (o pp é esse valor sobre a mesma receita), então os dois têm sempre o mesmo sinal (propriedade testada para qualquer combinação de lojas, usos, receitas, compras e metas). Se uma loja que "não usa" a categoria comprou nela (c descartado: não se adivinha a regra da casa), a linha fica SEM cor, sem desvio, com o motivo escrito ("Bairro comprou Bebidas, marcada como não usa") e o valor entra no total: a soma continua sendo o CMV do DRE e custo nunca some.

### 285. 2026-10-22 · ERP I.2a (veto do Guardião): endurecimentos do banco e da ajuda

**Razão:** migration `20261103010000_erp_cmv_categorias_endurecimento` (só função e gatilho, sem SELECT nem DDL de tabela, entra limpa nos três perfis): (1) conjunto de metas por categoria NÃO nasce com vigência anterior à do mais novo do escopo (`MetaCmvConjunto_sem_retroativo`); (2) a contagem não fecha com itens de retrato soltos sem `retratoGravadoEm` (`Contagem_retrato_confere` ganhou a segunda regra). Migration ainda não vista em produção, mas a primeira já estava aplicada nos bancos locais: por isso um arquivo novo, nunca reescrever o aplicado. Ajuda: o único bloco livre de `dre-cmv-categorias` e de `dre-metas-categorias` não traz número, hipótese nem plano; o texto do painel e das metas só vai para quem tem `dre.ver` ou `metas.editar` (as duas entradas subiram para a versão 2). **Herança registrada:** o uso da categoria por loja (`CategoriaNaLoja`) NÃO tem vigência: valer hoje vale para o período em curso e para os períodos encerrados ainda abertos (o fechado lê a fotografia). Se o dono precisar do passado fiel, a I.2b dá vigência ao uso, como as metas têm.

### 286. 2026-10-22 · ERP I.2b: o CMV real por categoria é inicial + entradas − final, aberto por insumo, e só abre quando fecha no real do DRE

**Alternativas:** (a) reconstruir o estoque por categoria pelo livro; (b) usar o retrato por insumo que a I.2a passou a gravar, com o MESMO corte do real da 2.3.

**Razão:** (b). O estoque final de uma categoria é o retrato do fechamento (`ContagemRetratoItem`) mais o que entrou depois do retrato e é do período, menos o que o retrato já trazia do período seguinte: o SQL do corte é um só (`cortesDosFechamentos`, em `cmv.ts`), aberto por categoria; o real do DRE soma as linhas, o real por categoria as usa abertas. O estoque inicial é o final do período anterior (mesma regra) ou, no primeiro período, o retrato da abertura. A categoria é a de HOJE do insumo em todas as parcelas (270). A loja só abre por categoria quando existem os dois retratos E a soma de tudo (categorias, sem categoria e pré-preparos) é o real do DRE ao centavo; qualquer divergência vira "não abriu" com o motivo, nunca um número que não fecha. A loja que não abre fica pelas compras e a diferença para o real do DRE vai na linha de variação do estoque, que agora diz QUAL loja e por quê. No painel da rede, as lojas se misturam (cada uma pelo que tem), a linha final é sempre o CMV do DRE. Propriedade testada com sorteios: Σ das linhas = CMV do DRE para qualquer combinação de lojas, usos, receitas, compras e montantes.

### 287. 2026-10-22 · ERP I.2b: a abertura de antes do retrato é lida pelos movimentos ABERTURA; o fechamento de antes do retrato nunca é reconstruído

**Razão:** a abertura (1.6) gravou um movimento ABERTURA por insumo com o valor da hora, então lê-lo não inventa nada, desde que a soma bata com o `valorTotalCentavos` da contagem ao centavo; se não bater, a loja fica pelas compras. O fechamento antigo guardou só o total: o preço da época não existe e reconstruir seria inventar (281). Consequência prática: o real por categoria de uma loja começa no primeiro período cujos DOIS estoques têm retrato; o período anterior segue com compras e variação.

### 288. 2026-10-22 · ERP I.2b: pré-preparo vai à linha própria em TODAS as parcelas, e a compra × real por categoria compara real menos compra, com o sinal da 2.3

**Razão:** a linha "Pré-preparos (variação do estoque)" ganhou valor: estoque inicial + entradas − estoque final dos insumos de tipo PRE_PREPARO (tipo de hoje). Se a casa comprou um insumo pré-preparo em nota, a compra também vai a essa linha (no painel pelas compras e no real), para o painel e a comparação nunca divergirem por classificação. Valor negativo quer dizer que o estoque dele subiu. Compra × real por categoria: diferença = real − compra, em R$ e em pontos da receita das lojas comparadas, o pp com o sinal do R$ (zero quando arredonda a 0,00; propriedade testada); negativa é compra maior que consumo, o estoque da categoria subiu ("dinheiro parado"); positiva é consumo do que já estava na prateleira. Só entram as lojas com o real aberto; as outras aparecem como "ficaram de fora", com o motivo. A soma das diferenças é a da página do DRE (2.3). Diferença não é perda: o texto não diz "perda" (aproveitado do material de inventário da Kairu).

### 289. 2026-10-22 · ERP I.2b: a evolução lê os últimos 6 períodos pelo mesmo painel de cada um, sem inventar período sem dado

**Alternativas:** (a) uma leitura própria e enxuta por período; (b) reaproveitar o painel (`cmvPorCategoriaNaTx`) em laço dentro de uma transação.

**Razão:** (b): o número de um período aqui é, por construção, o do painel dele (teste compara). O fechado vem da fotografia como está (v4 só compras, v5 com o real; v1 a v3 "não apurado por categoria"); o aberto, ao vivo. Período sem faturamento nem compras fica com "—" e a frase; nunca zero. Para no primeiro dia do ERP. Sem cor (a cor é do painel do período). O número de consultas é o de cada período, NUNCA o de lojas (teste com 1 e 50 lojas). Linha de categoria sem valor em nenhum dos períodos não ocupa lugar.

### 290. 2026-10-22 · ERP I.2b: meta total por loja (resolve a pendência 2.5-(2), salão × delivery) mora no conjunto de metas da loja

**Alternativas:** (a) nova tabela de meta de CMV por loja; (b) coluna `MetaCmvConjunto.metaTotalBp`, só no conjunto da loja que personaliza.

**Razão:** (b), migration aditiva `20261104000000_erp_cmv_real_categorias` (uma coluna nula e um CHECK: 0 a 100 %, só em conjunto de loja que não segue a rede). A meta total própria vale na linha CMV do DRE da loja (ao vivo e fotografada no fechamento), no painel de categorias e no orçamento de compra 2.5 dela; vazio = vale o total da rede (a `DreMeta` da linha CMV, uma fonte só). A REDE segue sempre a meta da rede, e a tela diz quais lojas têm a própria. No orçamento, o teto da rede é a soma dos tetos das lojas e, com metas diferentes, a "meta do CMV" mostrada é a média ponderada pela receita prevista, escrita como "média (cada loja usa a sua)"; o ritmo da rede usa a média ponderada pela receita até ontem. Vigência igual à das outras metas (começo do período em curso); período anterior não muda (provado: setembro segue 32 % na Delivery). Fotografias anteriores guardaram a meta da rede na linha da loja e são lidas como estão.

### 291. 2026-10-22 · ERP I.2b: matriz categoria × loja só na rede, sem cor, e cada coluna fecha no CMV do DRE da loja

**Razão:** com duas ou mais lojas no alcance e a visão da rede (que exige a rede inteira, como o DRE); quem tem uma loja só ou é gerente de uma loja não recebe a vista (nem o JSON: testado por `?rede=1`, `?loja=` e `?vista=matriz`). Cada célula é o valor da loja, o % da receita DELA e a meta da categoria naquela loja; sem cor, porque o farol depende de dado que muda por loja. A linha de variação do estoque entra por loja, para a coluna fechar. Linha sem valor em nenhuma loja não aparece.

### 292. 2026-10-22 · ERP I.2b: desvio relativo (% da própria meta) é só leitura

**Alternativas:** (a) mudar a régua do farol para relativa; (b) mostrar o relativo ao lado do desvio em pontos, sem cor e sem ordem.

**Razão:** (b). As faixas do farol são v1 congeladas, em pontos da receita, iguais para todas as casas; mexer nelas é uma v2 e muda o fechado. Mas 0,20 pp é pouco em Hortifruti e muito em Limpeza (0,70 % contra 0,50 % é 40 % acima da meta e aparece "na meta"). O percentual da meta ("+40,0% da meta") aparece embaixo do desvio, nunca vira cor nem muda a ordem dos maiores desvios, e a ajuda explica. Pergunta ao Rodolfo: quer uma faixa relativa de verdade (v2 do farol)?

### 293. 2026-10-22 · ERP I.2b: a fotografia do fechamento passa à versão 5, com o real por categoria; v4 e anteriores são lidas como estão

**Razão:** `entrada.categorias` ganha a versão 2: por loja e categoria, o inicial, as entradas e o final (o real é a conta); mais o sem categoria, os pré-preparos, a compra de pré-preparo e o motivo de a loja não ter aberto. A leitura valida cada número inteiro; real malformado é descartado inteiro (a loja fica pelas compras). A v4 (categorias versão 1, só compras) lê como estava: sem real, com a variação do estoque; v1 a v3 dizem "não apurado por categoria". A linha da loja na fotografia leva a meta total própria da loja (290). Reclassificar depois não muda nada do fechado.

### 294. 2026-10-22 · ERP I.2b (heranças do Guardião): frases no lugar de erro bruto e a explicação do % da rede

**Razão:** (1) na rede, o % de cada categoria é sobre a receita das lojas que a USAM (284): a frase está no painel e nas metas. (2) salvar metas quando já existe conjunto do escopo com vigência depois do período de agora deixava o erro do gatilho `MetaCmvConjunto_sem_retroativo` chegar à tela; agora a conferência é feita ANTES de qualquer gravação (para não deixar gravação pela metade) e a frase diz o conjunto que existe e desde quando. O banco continua recusando por SQL.

### 295. 2026-10-22 · ERP I.2b: transferência de estoque entre lojas NÃO existe, e o painel diz isso

**Razão:** o termo "transferências recebidas − enviadas" da fórmula do plano vale 0 e não é mostrado (278). Sem transferência, o real por categoria de cada loja não desconta o que ela mandou para outra (quem manda parece consumir mais; quem recebe, menos); o da rede fica certo. A frase está na tela e na ajuda. Quando a transferência nascer, entra como movimento com par loja → loja e o corte a conta.

### 296. 2026-10-22 · ERP I.2b: o uso da categoria por loja (`CategoriaNaLoja`) continua sem vigência

**Razão:** a herança da I.2a dizia que a I.2b daria vigência ao uso "se o dono precisar do passado fiel". Não é preciso: o período fechado lê a fotografia (que guarda o uso da época) e o encerrado ainda aberto lê o uso de hoje, como todas as parcelas "de hoje" (270). Pergunta ao Rodolfo: se o aberto antigo precisar do uso da época, é uma tabela de vigência (aditiva).

### 297. 2026-10-22 · ERP I.2b: as vistas novas moram na MESMA rota (`?vista=`), sem rota nova

**Razão:** compra × real, evolução e por loja são `?vista=compra-real|evolucao|matriz` de `dre/cmv-categorias`: mesma permissão (`dre.ver`), mesma ajuda (`dre-cmv-categorias` v3), mesmo recorte de alcance, e nada novo no menu nem no ⌘K. A URL só ESCOLHE a vista (valor desconhecido cai nas categorias; a matriz pedida sem existir também). A evolução só lê os 6 períodos quando é pedida.

### 298. 2026-10-22 · ERP I.2b: materiais Kairu consultados (regra do plano)

**Razão:** `pass:cmv-fichas-e-margem` e `library:inventario-ciclico`, pelo MCP Kairu (22/10/2026). Aplicado: `null` é desconhecido, nunca zero ("—", "sem consumo no período", "sem faturamento nem compras"); CMV parcial/misto com selo e a origem de cada número; snapshot que não muda com compra mais cara amanhã (fotografia); item não contado não é zero e divergência não é perda comprovada (compra × real não diz "perda"); saldo final bate com o ledger (a soma do retrato é o total fotografado, e a das categorias é o real do DRE); concorrência e idempotência testadas (a fechar × nota da I.2a continua valendo). Deixado para depois: CMV teórico por prato, cobertura por venda, recontagem com duas versões.

### 299. 2026-10-22 · ERP I.2b (vetos da UX e do Guardião): pré-preparos somados, "não fecha" tira a cor, evolução sem período escondido

**Razão:** (1) Guardião: `comprasPorLojaECategoria` agrupa por (loja, categoria, preparo); dois pré-preparos de categorias diferentes chegavam em duas linhas com a mesma chave e o `set` apagava a primeira (painel, compra × real e fotografia saíam errados). Agora soma. Revisados os outros agrupamentos da I.2a/I.2b (retrato, corte, entradas, leitura da fotografia): todos já somavam ou têm chave única; teste com banco com DOIS pré-preparos de categorias diferentes e um insumo sem categoria, em curso, compra × real contra a 2.3 e fotografia (e o mutante que volta ao `set` derruba o teste). (2) A diferença entre o CMV do DRE e a soma do painel só é "variação do estoque" quando uma loja com real no DRE ficou pelas compras e diz qual; qualquer outra vira "Diferença que o painel não explica" e TIRA a cor de todas as categorias (o dado não fecha). (3) A matriz ganha a linha de variação sempre que ALGUMA loja tiver variação diferente de zero (a da rede pode somar zero), para cada coluna fechar no CMV da loja. (4) `insumosAClassificar` é nulo sempre que nada foi lido (fechado ou sem dia apurado). (5) UX: abaixo de 1180 px a evolução é um cartão por categoria com uma linha por período, do mais antigo ao mais novo ("Mai 26 · 4,00% · R$ 4.000,00 · meta 11,00% · −7,00 pp"), nenhum período some; sem dado ou sem valor é "—", nunca R$ 0,00; a explicação longa fica recolhida em "Como ler esta tela"; as vistas cabem em uma linha no celular; "Voltar para o período de agora", "Ver a rede" e "Ver o DRE" voltam a ser links (o botão é só "Metas por categoria"); o selo diz "CMV misto" quando parte das categorias vem do real e parte das compras, com quem é cada parte; o orçamento com o ritmo pior que a meta traz a frase de ação.

### 300. 2026-10-22 · ERP F.1a: o fornecedor evolui na MESMA tabela, sem segundo cadastro; `nome` é o nome fantasia

**Razão:** a prioridade de 21/10 ("evolução do cadastro de fornecedores, preparado para notas fiscais automáticas") pede para preservar ids, histórico, notas e vínculos. Por isso a F.1a só acrescenta colunas a `Fornecedor` (razão social, inscrição estadual, endereço, município, UF, CEP, e-mail, WhatsApp, contato comercial, prazo de pagamento, "sem nota fiscal", situação do cadastro, chave de envio) e uma coluna `cnpj` a `Loja`. Nenhuma tabela nova (portão, RLS e `MODELOS_DE_TENANT` não mudam). O `nome` continua único no parceiro e passa a ser o nome fantasia ("como a casa chama"); o `contato` em texto livre da 1.5 fica como está, só para consulta.

### 301. 2026-10-22 · ERP F.1a: obrigatórios (decisão do Rodolfo de 21/10) e a única exceção, "Compras sem nota fiscal"

**Razão:** nome fantasia, razão social, CNPJ ou CPF (dígitos verificadores), e-mail e WhatsApp com DDD. A exceção é uma só, a chave "Compras sem nota fiscal" (feira, atacarejo): pede nome e WhatsApp; razão social, CNPJ e e-mail passam a opcionais (o documento, se vier, continua conferido) e esse cadastro NUNCA casará com documento fiscal na F.1b. As mesmas obrigações valem ao cadastrar e ao editar, e o banco repete a regra num CHECK (`Fornecedor_completo_tem_o_basico`): "completo" sem o básico não existe nem por SQL cru. Cada falta volta no campo dela, com o resumo e o foco no primeiro problema. Pergunta ao Rodolfo: o fornecedor de feira que TEM CNPJ precisa de e-mail? Hoje precisa, a menos que a casa o marque "sem nota fiscal".

### 302. 2026-10-22 · ERP F.1a: "a completar" só nasce do sistema; todos os fornecedores existentes migram para ele sem perder nada

**Razão:** o cadastro provisório explícito (`situacaoCadastro = A_COMPLETAR`) não tem caminho de tela: o formulário só grava COMPLETO. Ele nasce pela migração (o DEFAULT da coluna, sem UPDATE em massa e sem SELECT sob RLS: ids, notas, embalagens, insumos padrão e histórico ficam intactos) e, na F.1b, pelo emitente desconhecido de uma nota. O "a completar" recebe nota e aparece em listas e no seletor de fornecedores normalmente; o selo mostra o que falta (calculado, não gravado: `faltaNoCadastro`). Editar é completar: o servidor exige tudo também nele, e o filtro "A completar" da lista leva ao trabalho. Nada é inventado: o contato em texto livre NÃO vira WhatsApp, e-mail ou contato comercial (o campo antigo aparece como "Contato (cadastro antigo)").

### 303. 2026-10-22 · ERP F.1a: duplicidade pelo documento fiscal normalizado; filial é outro cadastro; nada se funde

**Razão:** o mesmo CNPJ/CPF (só dígitos, escrito com ou sem máscara) no mesmo parceiro é recusado com o link do que já existe; vale também para o desativado (o link leva a reativar). Índice único parcial `Fornecedor_parceiroId_documento_key` (onde o documento não é nulo) segura a corrida; além dele, um bloqueio por parceiro (`pg_advisory_xact_lock`) faz cadastrar e editar esperarem um ao outro, e o teste dispara cinco cadastros do mesmo CNPJ ao mesmo tempo (um entra). A filial tem outro CNPJ e é gravada; a tela de ambos avisa "mesma empresa, outro estabelecimento" (mesma raiz de oito dígitos) e diz que nada é unido. Nunca se funde por nome nem por CNPJ. O nome repetido (também escrito de outro jeito, sem diferenciar caixa e acento) é recusado com a dica de acrescentar bairro ou cidade; o mesmo nome e o mesmo CNPJ em OUTRO parceiro são aceitos.

### 304. 2026-10-22 · ERP F.1a: migration segura nos 3 perfis; o índice do documento não quebra com duplicado antigo

**Razão:** `20261105000000_erp_fornecedor_cadastro` é só colunas anuláveis (ou com DEFAULT constante), um tipo, CHECKs `NOT VALID` + `VALIDATE` em bloco `BEGIN/EXCEPTION` (aviso, não reprovação) e dois índices. Nenhum passo lê tabela de tenant. O `CREATE UNIQUE INDEX` do documento fica num bloco que captura `unique_violation`: com CNPJ repetido no mesmo parceiro a migration TERMINA, avisa (o PostgreSQL não diz qual é o par ao criar um índice, então o aviso manda rodar o conferidor), o resto fica no lugar. `npm run erp:conferir-migracao` ganhou a lista: pelo portão, parceiro por parceiro, "CNPJ/CPF repetido no parceiro p1: 11.222.333/0001-81 em “A” e “B”", mais os "a completar" e os "documentos a conferir" (estes não mudam o código de saída). Resolver: corrigir o documento de cada um (ou marcar "sem nota fiscal") e rodar o `CREATE UNIQUE INDEX` da migration. Testada nos 3 perfis do banco (superusuário, dono com RLS forçada, dono sem RLS), com e sem repetido.

### 305. 2026-10-22 · ERP F.1a: documento antigo que não passa nos dígitos verificadores é mantido e vira "documento a conferir"

**Razão:** o CNPJ de uma nota antiga pode ter sido digitado errado (a 1.5 só validava na tela). A migration não apaga nem corrige: o CHECK de formato só exige 11 ou 14 dígitos; a validade dos dígitos é regra do servidor. O detalhe mostra o aviso "Documento a conferir"; editar só salva com o CNPJ certo.

### 306. 2026-10-22 · ERP F.1a: inscrição estadual é conferida só no formato

**Razão:** "ISENTO" (ou "isenta") ou de 2 a 14 dígitos, sem pontos. Cada UF tem o seu tamanho e o seu cálculo de dígito verificador; a F.1a NÃO os confere (hipótese registrada: o documento fiscal da F.1b traz a IE do emitente, que é o dado confiável). UF só aceita as 27 siglas; CEP, oito dígitos.

### 307. 2026-10-22 · ERP F.1a: WhatsApp só com DDD que existe; prazo de pagamento é só guardado e começa vazio

**Razão:** o WhatsApp é guardado em dígitos com DDD (10 ou 11), sem o 55; DDD inexistente ou número sem o 9 de celular (11 dígitos) é recusado, e o fixo de 10 dígitos vale (há quem use o WhatsApp Business no fixo). O prazo de pagamento (0 a 180 dias) é guardado e mostrado e não gera vencimento, despesa nem conta a pagar (nulo = "não informado"; sem o 28 por padrão: ausência de dado é achado, não valor).

### 308. 2026-10-22 · ERP F.1a: contatos comerciais NUNCA recebem mensagem automática

**Razão:** cadastrar WhatsApp ou e-mail de um fornecedor não autoriza o sistema a falar com ele. A F.1a não tem nenhum caminho de envio e o teste-guarda `tests/erp-fornecedor.test.ts` varre o código de compras, fornecedores e lojas (regra, telas e actions das duas árvores) atrás de Evolution, `wa.me`, `mailto:`, `fetch(`, provedores de e-mail e de SMS. Os contatos aparecem como texto, não como link de conversa. O formulário diz isso no próprio painel ("o sistema nunca manda mensagem a eles sozinho") e a ajuda também. Qualquer envio futuro precisa de decisão nova, com regra de quem autoriza.

### 309. 2026-10-22 · ERP F.1a: cadastrar fornecedor repetido não duplica (a mesma regra do insumo)

**Razão:** o formulário nasce com uma chave de envio (UUID por abertura); o servidor a guarda por pessoa (hash de pessoa + chave) com a impressão do conteúdo. Mesma chave + mesmo conteúdo = o mesmo fornecedor ("salvo com sucesso", com a nota de que o envio chegou mais de uma vez); mesma chave + conteúdo diferente = recusa; chave de outra pessoa não reconhece o envio. Resposta perdida (conexão caída) volta como "não deu para confirmar", com o formulário preenchido, e tocar de novo não duplica. Editar continua condicional à versão lida (duas abas: a segunda recebe o conflito, com "Recarregar", e o que ela digitou fica na tela).

### 310. 2026-10-22 · ERP F.1a: CNPJ da loja é o destinatário futuro; opcional, validado, não único

**Razão:** `Loja.cnpj` (14 dígitos, dígitos verificadores conferidos) é quem a F.1b usará para decidir a que loja uma nota fiscal pertence. Muda só com `lojas.gerir` (rede inteira; o gerente VÊ e não muda), em "CNPJ da loja" na linha da loja, nas duas árvores, com antes e depois no histórico e condicional ao que a tela leu. Não é único: duas lojas podem operar no mesmo CNPJ (a conferência da F.1b pedirá a loja); quando repete, a confirmação diz qual outra loja usa o mesmo. Em branco remove. Isolamento: a loja de outro parceiro não existe para a sessão ("Loja não encontrada").

### 311. 2026-10-22 · ERP F.1a: "Fornecedor novo: cadastrar" da nota volta para a nota, com o que estava preenchido

**Razão:** o mesmo caminho do "Insumo que falta: cadastrar" (I.1b): `?volta=` só com caminho interno da área do ERP (nunca volta ao próprio cadastro), a nota guarda o que foi digitado antes de sair e, na volta, o fornecedor novo já vem escolhido, com o aviso "Fornecedor salvo com sucesso". O botão diz "Cadastrar e voltar para a nota de compra". A nota continua independente do cadastro estar completo: lança com fornecedor antigo ("a completar") e novo.

### 312. 2026-10-22 · ERP F.1a: referências Kairu consultadas (as da análise da F.1) e o que foi aplicado

**Razão:** a análise da F.1 (22/10/2026) leu, pelo MCP Kairu, `library:sefaz` (inteiro), `library:compras-cotacoes` e `pass:compras-cotacao-comparavel` (cotação: fora do escopo), "Nota Certa" (emissão de nota de venda: fora) e a página "Da Ficha ao Fornecedor". Aplicado na F.1a: identificar o fornecedor pelo documento NORMALIZADO e validado, nunca pelo nome; nada de manifestação nem ação automática sobre o fornecedor ou o documento (vale também para mensagens: 308); "um clique, um pedido" como chave de envio (309); preservar o histórico e a memória do fornecedor (mesma tabela, mesmos ids). Deixado para a F.1b: parser sem entidade externa e com limite de tamanho, dedup pela chave de 44 dígitos, "resumo não é nota completa", memória de código do fornecedor → insumo com auditoria do fator.

### 313. 2026-10-22 · ERP F.1a: perguntas para o Rodolfo (não bloqueiam; o padrão está em negrito)

**Razão:** (1) fornecedor de feira que TEM CNPJ precisa de e-mail? **Sim, a menos que a casa o marque "Compras sem nota fiscal"** (301). (2) O "Cepai" é a SEFAZ? Segue sem resposta: nada da F.1a depende disso, nenhum serviço, endpoint ou credencial foi escolhido ou pedido. (3) O prazo de pagamento deve vir com algum valor? **Não, vazio = não informado** (307). (4) CNPJ repetido num cadastro antigo: **o conferidor lista e a equipe corrige o documento de cada um** (304); a F.1b nunca escolherá sozinha entre dois ativos com o mesmo CNPJ. (5) Nota com mais de 80 itens (limite da digitação) existe na rede? Fica para a F.1b (200 itens na importação).

### 314. 2026-10-22 · ERP F.1b: polimento da F.1a (nove itens dos fiscais)

**Razão:** letra em CNPJ ou WhatsApp é recusada (antes o filtro de dígitos a apagava e a pessoa não via); o CPF aparece mascarado (`***.982.247-**`) na saída do conferidor; o erro de `relatorioDeFornecedores(...)` é logado no `.catch` em vez de engolido; "sem nota" virou "nenhuma nota lançada"; o filtro de fornecedores da lista vê todos (como o das notas); o cadastro que volta para a nota diz "fornecedor" na frase de volta; o filtro "Cadastro" foi alargado; o selo "A completar" tem ajuda (`fornecedores` v3); a volta para a nota avisa quando o CNPJ é de filial; a lista mostra "Documento a conferir". Tudo em commit próprio, antes da F.1b.

### 315. 2026-10-22 · ERP F.1b: três tabelas, todas por parceiro, com RLS forçada e chave composta

**Razão:** `DocumentoFiscal` (a nota recebida: cabeçalho, emitente, destinatário, chave de 44 dígitos, totais, parcelas, situação), `DocumentoFiscalItem` (os itens como o XML os trouxe, mais a escolha da casa) e `VinculoItemFornecedor` (a memória: fornecedor + código do produto em caixa alta + unidade comercial → insumo, embalagem e fator). Cada uma com `parceiroId`, policy da role `erp_tenant`, FORCE RLS e FKs compostas `(parceiroId, id)`; só `SELECT, INSERT, UPDATE` (sem DELETE). Gatilhos: `parceiroId` imutável, conteúdo do documento imutável (só situação, loja, fornecedor e nota mudam), item só muda enquanto o documento aguarda a conferência, chave do vínculo imutável, cancelado não volta. A migration `20261106000000_erp_documento_fiscal` é aditiva, tem o bloco de RLS condicional para os 3 perfis (superusuário, dono com FORCE RLS, dono sem RLS) e nenhum passo lê tabela de tenant. A chave de acesso da nota de compra passa a ser única só entre notas NÃO canceladas (índice parcial `NotaEntrada_chave_ativa_key`, criado antes de o antigo cair): cancelar a nota libera a chave para conciliar de novo. O Prisma não enxerga índice parcial no diff; o conferidor (`erp:conferir-migracao`) enxerga e acusa o índice antigo de volta.

### 316. 2026-10-22 · ERP F.1b: parser de XML que recusa antes de ler, com frase em português

**Razão:** `fast-xml-parser` 5.11.2 (a 4.x tinha aviso no `npm audit`) com `processEntities: false`, `parseTagValue: false` e sem prefixo de namespace. Antes do parser, no texto: tamanho (900 KB, ver 331), arquivo que é zip, PDF ou tem byte nulo, UTF-8 inválido, `<!DOCTYPE`, `<!ENTITY`, instrução `<?` fora da declaração XML, entidade que não seja as cinco do XML ou numérica, nome de tag `__proto__`, número de tags e profundidade. Depois: `nfeProc` versão 4.00, protocolo com cStat 100 ou 150 (qualquer outro código, como o 110 da denegada, é recusado com o código na frase), modelo 55 (NFC-e é recusada), ambiente de produção (tpAmb 1), saída (tpNF 1), finalidade normal (finNFe 1), chave com dígito verificador módulo 11 e coerente com os campos do documento, destinatário com CNPJ de uma loja do parceiro, até 200 itens. Cada recusa é uma frase que diz o que fazer; nada é gravado. Sem DTD e sem entidade externa por construção: não há como o arquivo pedir nada à rede ou ao disco.

### 317. 2026-10-22 · ERP F.1b: a assinatura digital do XML NÃO é verificada (risco aceito)

**Razão:** Conferir o XMLDSig exige o certificado do emitente e uma biblioteca de criptografia fiscal: é a SEFAZ quem diz se a nota existe. A F.1b recebe o arquivo que a casa subiu e confere o que dá para conferir sem segredo (protocolo no próprio XML, chave com dígito verificador, coerência chave × campos, destinatário). Quem sobe um XML adulterado com a mesma chave de uma nota já recebida é recusado (mesmo identificador, outro conteúdo); um XML inventado com chave nova entra na fila, e a pessoa que confere os itens e o total é quem o barra. **Risco aceito e dito na tela.** Nada de credencial, senha, chave ou certificado é pedido ou gravado, e a captação automática (SEFAZ, Cepai, manifestação do destinatário) NÃO existe nesta fase: só upload manual.

### 318. 2026-10-22 · ERP F.1b: dinheiro como texto para centavos, quantidade em milésimos, frete rateado pelo maior resto

**Razão:** Valores do XML são lidos como texto (regex, sem `Number`/ponto flutuante) para centavos; quantidade comercial com até 4 casas vira milésimos, metade para cima na 4ª casa. O valor líquido do item é `vProd − vDesc + vOutro + vSeg + vIPI + vST (+ FCPST)`: o que a casa de fato paga por ele. O frete da nota (`vFrete` do total) vai inteiro e é rateado pelo valor líquido de cada item, o que sobra de centavos indo para o maior resto (o mesmo desempate da nota digitada); o frete por item que o emitente informa é guardado e NÃO usado (para não contar duas vezes). O total é conferido: itens + frete = `vNF`; se não fecha, a tela diz a diferença e não deixa conciliar (a pessoa descarta e pede outra nota ao fornecedor). Exemplo do roteiro: líquidos 14500, 38000 e 2500; frete 791, 2073 e 136; total R$ 580,00.

### 319. 2026-10-22 · ERP F.1b: a memória do item é por fornecedor, código e unidade; mudar uma memória que já existe exige `fornecedores.editar`

**Razão:** O mesmo código vendido em PC e em KG são dois itens (a unidade comercial entra na chave). A escolha vira memória ao salvar ou conciliar; na próxima nota o item já vem ligado, com o aviso "Lembrado deste fornecedor". O fator (quantas embalagens do insumo cabem em uma unidade comercial) vai de 0,001 a 1.000 (milésimos de 1 a 1.000.000) e mostra a conta ao vivo ("2 CX → 20 kg"). **Quem só tem `compras.lancar` cria memória nova, mas trocar uma memória existente (outro insumo, outra embalagem, outro fator) exige `fornecedores.editar`:** a memória vale para as próximas notas de todas as lojas, então não é decisão de quem está só dando entrada. Mudar a memória não mexe em nota já lançada (o passado não muda); o histórico guarda o antes e o depois.

### 320. 2026-10-22 · ERP F.1b: conciliar é uma transação só; "ligar à nota já lançada" não cria nota nem estoque

**Razão:** Conciliar trava o documento (`FOR UPDATE` e versão), grava a escolha de loja e fornecedor, as memórias e os itens, lança a nota de compra pelo MESMO núcleo da 1.5 (`lancarNotaNaTransacao`, origem `IMPORTACAO`, com a chave) e marca o documento `CONCILIADO`: ou tudo, ou nada. Cinco conciliações ao mesmo tempo: uma nota. A nota do XML nunca duplica o estoque: o custo e o razão do estoque seguem as regras da 1.5 e da 1.6 (com o estoque da loja aberto, a entrada vai para o razão só se a data da entrada for igual ou posterior à abertura; por isso a data de entrada é editável e começa na emissão). **Ligar:** se a casa já lançou a nota à mão, o XML se liga a ela e só a chave é gravada na nota existente: nenhum custo, nenhum movimento. Candidata = mesmo número, série igual ou vazia, mesma loja, sem chave, e fornecedor igual ou sem CNPJ. Mesmo fornecedor: conciliar é recusado (só ligar). Fornecedor sem CNPJ: a tela pede para conferir e oferece "Não é essa nota: concilie mesmo assim".

### 321. 2026-10-22 · ERP F.1b: cancelar a nota conciliada devolve o documento à fila; descartar o documento cancela a nota pelo caminho oficial

**Razão:** Cancelar a nota de compra que veio do XML estorna uma vez só (a regra da 1.5) e volta o documento a "Aguardando conferência", com a chave livre (índice parcial): conciliar de novo dá UMA nota ativa. Descartar um documento que aguarda só o marca como descartado, com motivo (3 a 200 caracteres, no histórico, a chave continua guardada para o mesmo arquivo não entrar de novo); descartar um conciliado cancela a nota pelo mesmo caminho do cancelamento, no mesmo ato. Descartado não volta.

### 322. 2026-10-22 · ERP F.1b: o fornecedor que o XML traz e a casa não conhece nasce "a completar"; o ambíguo nunca é escolhido sozinho

**Razão:** Emitente desconhecido: cadastro provisório (`A_COMPLETAR`) com razão, fantasia, CNPJ, inscrição estadual, endereço e UF do XML (e-mail e WhatsApp vazios), com o sufixo do CNPJ no nome se o nome já existir. Recusas com frase: fornecedor desativado com esse CNPJ (reative), fornecedor marcado "Compras sem nota fiscal" com esse CNPJ (ele nunca recebe nota fiscal), emitente com o CNPJ de uma loja do próprio grupo (transferência entre lojas não é nota de compra). Dois fornecedores ativos com o mesmo CNPJ (só onde o índice da F.1a não pôde nascer) ou duas lojas com o mesmo CNPJ: o documento fica sem resolver até a pessoa escolher, e conciliar sem escolher é recusado.

### 323. 2026-10-22 · ERP F.1b: upload pela server action, com a checagem de tamanho antes de ler os bytes (o limite foi para 900 KB: 331)

**Razão:** O arquivo vai por `FormData` para a action (sem rota de API nova e sem mexer no `next.config.js`, que limita a 1 MB por padrão). O cliente barra o arquivo maior antes de enviar (botão desabilitado e a frase na tela) e o servidor confere `file.size` ANTES de `arrayBuffer()`. Uma nota de 200 itens cabe com folga; arquivo maior é quase sempre outra coisa (zip, PDF).

### 324. 2026-10-22 · ERP F.1b: partes do desenho que ficaram diferentes da análise

**Razão:** (a) A situação do item é DERIVADA (ligado ou pendente) em vez de coluna, e não há `FORA_DO_LANCAMENTO`: item sem insumo escolhido não gera nota parcial, o documento só concilia com todos ligados. (b) O vínculo não tem `ativo`: trocar a memória é o histórico, e não há "desligar". (c) Os estados `RECEBIDO`, `ERRO` e a origem `SEFAZ` existem no tipo e ficam reservados (a captação automática é outra fase). (d) Os dois itens do XML que caem no mesmo insumo e na mesma embalagem viram UMA linha na nota (somando); a mesma escolha em dois itens de um código só é recusada com a frase. (e) A nota que veio do XML e a nota ligada não se editam: o caminho é cancelar e conciliar de novo (a edição direta volta ao detalhe com a frase).

### 325. 2026-10-22 · ERP F.1b: perfis e alcance

**Razão:** Ver a lista e o documento: `compras.ver`; receber, conferir e conciliar: `compras.lancar`, só na loja do alcance (o gerente do Delivery não vê nem abre, pelo id, o documento da Penha, e importa o XML do CNPJ da loja dele); descartar: o mesmo; trocar memória existente: `fornecedores.editar`. O operador não tem "Notas recebidas" no menu e, ao digitar a rota, volta ao início com "Essa tela não está no seu acesso". Outro parceiro: 404 no id; o parceiro B recebe a MESMA nota (mesmo CNPJ de loja) sem conflito e sem herdar a memória do A. As duas árvores (`/erp` e `/rodolfo/erp/[slug]`) têm as mesmas telas e actions, esta com `auditLog`.

### 326. 2026-10-22 · ERP F.1b: referências Kairu consultadas e o que foi aplicado

**Razão:** Pelo MCP Kairu, nesta fase: `library:sefaz` (lido inteiro de novo) e buscas por "nota fiscal XML" e "conferência formulário tabela" (design), que não trouxeram material novo; `library:design-estoque-editorial` consta na coleção de design. Da análise da F.1: `library:compras-cotacoes` e `pass:compras-cotacao-comparavel` (cotação: fora), "Nota Certa" (emissão de venda: fora), "Da Ficha ao Fornecedor", e o caso do Spettacolo (notas de entrada). Aplicado: parser sem entidade externa e com limite, deduplicação pela chave de 44 dígitos, "resumo não é nota completa" (a F.1b só recebe a nota completa, com protocolo), nenhuma manifestação nem ação automática, nada de segredo em código ou tela, memória código → insumo com fator auditado e idempotência de "um clique, um pedido". Deixado de fora de propósito: cotação, emissão, captação automática, manifestação.

### 327. 2026-10-22 · ERP F.1b: perguntas para o Rodolfo (não bloqueiam; o padrão está em negrito)

**Razão:** (1) Fornecedor de feira que TEM CNPJ precisa de e-mail? **Sim, salvo "Compras sem nota fiscal"** (301, 313). (2) O "Cepai" é a SEFAZ? **Segue sem resposta; nada da F.1b depende, nenhum serviço ou credencial foi escolhido.** (3) Nota com mais de 200 itens? **Recusada com a frase de dividir**; subir o limite é uma linha (`LIMITES_DO_XML`), mas pede conferir o tempo da tela. (4) Quem troca a memória do fator? **Quem tem `fornecedores.editar`; o gerente que só lança cria a memória e não a troca** (319). (5) A assinatura do XML? **Não é verificada** (317): quando entrar a captação pela SEFAZ, a própria SEFAZ passa a ser a prova. (6) A data de entrada começa na emissão: nota emitida antes da abertura do estoque da loja entra no custo e NÃO no razão (320); **a pessoa pode mudar a data de entrada na conferência.** (7) Nota de transferência entre lojas do próprio grupo: **recusada** (322), até o Rodolfo dizer como quer tratar.

### 328. 2026-10-22 · ERP F.1b (ajustes dos fiscais): a ordem das travas é sempre documento fiscal → nota; deadlock vira a frase de conflito

**Razão:** Descartar um documento conciliado travava documento e depois nota; cancelar a nota travava nota e depois documento: duas pessoas ao mesmo tempo podiam se esperar (deadlock do Postgres, erro 500). `cancelarNotaNaTransacao` agora trava PRIMEIRO o documento ligado (`FOR UPDATE` por `notaEntradaId`, depois da trava compartilhada do período) e só então a nota, a mesma ordem do descarte e da conciliação. Por segurança, `ehDeadlock` (40P01 / P2034) em salvar, conciliar, ligar, descartar e cancelar a nota devolve "Alguém mexeu nesta nota agora há pouco…" com o botão de recarregar, nada gravado. Teste de corrida (seis rodadas de cancelar a nota × descartar o documento ao mesmo tempo): nenhuma recusa vira erro, a nota é estornada uma vez só; sem a trava nova o teste reprova.

### 329. 2026-10-22 · ERP F.1b (ajustes dos fiscais): ligar compara o CNPJ, e com total diferente pede confirmação explícita (no servidor também)

**Razão:** A nota lançada à mão liga ao documento quando o CNPJ do fornecedor dela é o do emitente, mesmo havendo dois cadastros com esse CNPJ (antes exigia o MESMO cadastro e recusava o outro). Quando o total da nota lançada difere do da nota fiscal, "Ligar a esta nota" não liga: abre uma confirmação com a diferença em destaque ("Os valores são diferentes… R$ 520,00 de diferença… NÃO muda o valor dela") e só o botão "Sim, é a mesma nota: ligar" envia. O servidor exige a confirmação (`confirmouDiferenca`) e recusa sem ela com a mesma frase: um envio sem a tela não liga por engano.

### 330. 2026-10-22 · ERP F.1b (ajustes dos fiscais): o navegador recebe só a raiz do CNPJ dos fornecedores

**Razão:** O formulário da nota recebia o documento inteiro de todos os fornecedores só para avisar "mesma empresa, outro estabelecimento". Agora `dadosDoFormularioDeNota` manda `raizCnpj` (os oito primeiros dígitos do CNPJ) e nada para CPF (pessoa física). Teste: o HTML e o dado do formulário não trazem o CNPJ completo.

### 331. 2026-10-22 · ERP F.1b (ajustes dos fiscais): limite do XML em 900 KB (revisa o 1 MB das decisões 316 e 323)

**Razão:** O Next recusa o corpo da requisição acima de 1 MB com uma página de erro, e o arquivo vai junto com o resto do formulário. Com o teto em 900 KB, a frase amigável ("o arquivo tem X KB e o limite é 900 KB") aparece sempre, no navegador e no servidor, antes do teto do Next. Uma NF-e de 200 itens fica na casa das centenas de KB no máximo.

### 332. 2026-10-22 · ERP F.1b (ajustes dos fiscais): "Insumo que falta: cadastrar" por item da conferência, com volta mantendo as escolhas

**Razão:** O mesmo padrão da nota digitada (311): cada item sem insumo tem o atalho; o nome é dito uma vez; o caminho de volta (`?volta=`) leva de volta à conferência; o que estava escolhido (insumo, embalagem e fator de cada item, loja, fornecedor e data de entrada) é guardado só no navegador desta aba e volta com "Recuperamos o que você tinha preenchido"; o insumo novo entra no item que pediu o cadastro e o aviso diz "Insumo salvo com sucesso". Quem não pode cadastrar insumos vê "peça a quem cuida dos insumos". O rascunho de uma versão velha do documento é descartado com aviso.

### 333. 2026-10-22 · ERP F.1b (ajustes dos fiscais): mensagens sem jargão e sem eco do arquivo; XML e chave de acesso explicados

**Razão:** As recusas não trazem mais `DOCTYPE, ENTITY`, `protNFe`, `procNFe`, `indTot` nem "SEFAZ" solta; a nota denegada não repete o código nem o texto de motivo do próprio arquivo ("110: Autorizado…" contradiria a recusa): diz que a nota não está com o uso autorizado e manda conferir com o fornecedor. A tela de importar e a ajuda dizem "o site do governo que autoriza as notas (a SEFAZ)". A lista e a conferência explicam, em uma frase, o que é o arquivo XML da nota (o que o fornecedor manda por e-mail, não o PDF) e a chave de acesso (o número de 44 dígitos que impede a mesma nota de entrar duas vezes). Ajuda: `compras-documentos` e `compras-documento-importar` na versão 2.

### 334. 2026-10-22 · ERP F.1b (ajustes dos fiscais): página de "não achamos" em português nas rotas de Compras

**Razão:** `not-found.tsx` nas duas árvores de Compras (`/erp/compras` e `/rodolfo/erp/[slug]/compras`): dentro do shell, "Não achamos esta nota fiscal." (ou "esta página"), com o botão de volta para a lista; o status continua 404 e a página não diz se a nota existe para outra pessoa, loja ou parceiro. A página de erro global do app não foi mexida.

### 335. 2026-10-22 · ERP F.1b (ajustes dos fiscais): os testes de banco voltam a poder rodar em paralelo

**Razão:** O cenário de dois cadastros com o mesmo CNPJ derrubava o índice `Fornecedor_parceiroId_documento_key` no banco compartilhado. Foi para `tests/erp-documento-fiscal-cnpj-repetido.db.test.ts`, que cria um banco DESCARTÁVEL (as migrations aplicadas como superusuário, sem o índice) e o apaga no fim, como fazem os arquivos `*-migracao`. Nenhum teste da F.1b mexe mais em índice do banco compartilhado: `ERP_DB_TESTE=... npx vitest run` (paralelo) e `--no-file-parallelism` passam no `ff_dev`. Nos bancos de dono (perfis), o paralelo ainda mostra instabilidade antiga de `erp-acesso` e `erp-permissoes` (limite de login por IP, sem relação com a F.1b): ali a convenção continua sendo em sequência.


### 336. 2026-10-22 · ERP L.1: sem migration; a marca de referência já existia (I.1b) e o que faltava era a lista

**Razão:** O pedido de "migration aditiva para a marca" já estava cumprido: `Insumo.marcaReferencia` (texto, até 80, CHECK, histórico) veio na I.1b (266). A L.1 não cria coluna, índice, gatilho nem tabela: a exclusão usa o `DELETE` que o papel `erp_tenant` já tem e as FKs `Restrict` que já existem. Por isso `migrate diff` segue vazio e o `erp:conferir-migracao` não muda. O que se provou foi o `DELETE` pelo papel de tenant nos 3 perfis do banco (superusuário, dono com FORCE RLS, dono sem RLS). Um teste-guarda impede que outro arquivo do app apague `Insumo`, e outro confere no catálogo do Postgres que toda tabela com FK para `Insumo` está nas contas da tela "Remover" (tabela nova com FK reprova até entrar lá).

### 337. 2026-10-22 · ERP L.1: marca de referência continua TEXTO; entra na lista, na busca e num filtro; fornecedor homologado fica fora

**Razão:** Entidade por parceiro (tabela de marcas) custaria migration, tela de gestão e fusão de grafias, sem destravar nada que o Rodolfo pediu ("opcional, sem trava de compra ou cotação, sem homologação automática"). A grafia se resolve na leitura: o filtro "Marca" compara sem diferenciar caixa e lista cada marca uma vez (a grafia mais comum), com a contagem; "Sem marca informada" lista os que não têm; a busca acha pelo nome OU pela marca; a linha mostra "Marca: Camil". Histórico de quem mudou já existia (retrato com `marcaReferencia`). Marca ≠ fornecedor: nada na L.1 liga uma à outra, e o fornecedor homologado continua só como possibilidade futura (a cotação futura recebe a marca alternativa, herança da I.1b).

### 338. 2026-10-22 · ERP L.1: "cadastro incompleto" tem 4 motivos derivados; sem unidade e sem quantidade da embalagem não existem; custo não informado é outro filtro

**Razão:** Os motivos, derivados na leitura (nada é gravado): **sem categoria**; **categoria "Outros / a classificar"** (espera revisão); **conservação a confirmar** (I.1b); e, no pré-preparo, **validade não informada na ficha**. "Sem unidade" não existe porque a coluna é obrigatória (enum NOT NULL), e "sem a quantidade da embalagem" também não, porque o banco tem CHECK maior que zero (a primeira versão tinha esse motivo e o teste de banco mostrou que ele nunca ocorre; saiu). **Custo não informado NÃO é incompleto**: tem o filtro "Só sem custo" e o selo próprio, e a tela diz isso ao lado do filtro. A lista de motivos tem uma só fonte: o filtro do banco (`filtroDoIncompleto`) e a função da linha (`motivosDoCadastro`) saem dela, e um teste confere, insumo a insumo, que o conjunto filtrado é exatamente o dos que têm motivo. Cada linha diz "Cadastro incompleto: Sem categoria · Conservação a confirmar".

### 339. 2026-10-22 · ERP L.1: paginação 10/25/50/100 (padrão 50), validada no servidor, na URL, com dois totais de rótulos diferentes

**Razão:** `por` só vale 10, 25, 50 ou 100; qualquer outra coisa (texto, negativo, 1000, 25,5, lista) cai em 50, no servidor e na leitura da URL. A página fora da faixa é ajustada à última (a remoção de itens não deixa página inexistente); zero resultado é "0 insumos", uma página vazia, Anterior e Próxima desabilitadas. A ordem tem desempate por id (também na ordem por custo, que continua em memória e segue o nome e o id). O rodapé (`PaginacaoNumerada`, reaproveitável) diz "Mostrando 1–25 de 137 insumos · Página 1 de 6", Anterior, números compactos e Próxima, com "Itens por página" como QUATRO LINKS (funcionam sem JavaScript, voltam à página 1 e levam os filtros). No celular os números saem e fica "Página x de y". Acima da tabela: "No cadastro: N insumos (X ativos, Y desativados) · Nesta lista: M" (com "(com os filtros)" quando há filtro); o subtítulo do cabeçalho passou a ser o do cadastro ("… no cadastro"), porque antes ele mostrava só os ativos como se fosse o total. Não existe exportação de insumos hoje; quando existir, cobre todos os filtrados.

### 340. 2026-10-22 · ERP L.1: caneta e lixeira na linha, 44 x 44, com o nome no rótulo; quem não edita, o pré-preparo e o desativado não ganham o que não podem

**Razão:** Coluna "Ações" na tabela e linha própria no cartão (celular, sem link dentro de link), `aria-label="Editar Farinha de trigo"` / `"Remover Farinha de trigo"`, só para quem tem `insumos.editar` e parceiro não bloqueado (o servidor decide de novo em toda action e em toda página). Pré-preparo mostra "Pela ficha" (ele muda junto com a ficha); desativado não tem caneta (reative no detalhe) mas tem lixeira. A tabela ficou mais enxuta para caber com a coluna nova: "Outras embalagens" e "Custo inicial" só a partir de 1280 px (o custo por unidade, que é o que importa, fica sempre), o que também desfez uma rolagem lateral de 4 px a 820 px.

### 341. 2026-10-22 · ERP L.1: remover é uma TELA que mostra os vínculos antes de qualquer coisa; com vínculo só desativa

**Razão:** A lixeira nunca apaga direto: abre "Remover insumo", que lê agora e mostra em frases simples tudo o que usa o insumo: fichas (quantas fichas, não linhas; ficha desativada também conta), embalagem de prato (custo por canal), itens de notas de compra (é de onde vem o histórico de preço pago), itens de notas fiscais por XML, memória de código do fornecedor, saldos, movimentos, itens de contagem, linhas do estoque guardado de abertura/fechamento, requisições, lotes de produção, etiquetas, outras embalagens de compra e mudanças de custo no histórico do insumo (só alteração que mexeu em custo, embalagem ou frete; mudar só o nome não conta). Com qualquer um: só "Desativar" (motivo opcional; tira da lista e da busca; tudo preservado; reativa). Sem nenhum: "Desativar" ou "Excluir de vez". Pré-preparo cai no detalhe. Contagens são do parceiro todo, sem detalhar loja, valor nem nota (o insumo é cadastro da rede).

### 342. 2026-10-22 · ERP L.1: exclusão definitiva só sem vínculo, com confirmação explícita no servidor, conferida de novo na transação com a linha travada

**Razão:** `excluirInsumo`: exige "Entendi que isto apaga o cadastro e não dá para desfazer" (recusa sem a caixa, no servidor também), abre transação, trava a linha com `SELECT … FOR UPDATE`, conta os vínculos DEPOIS da trava e só então apaga e grava `EXCLUIU` no histórico (nome, tipo, categoria, marca, unidade, quem). Quem vincula nesse meio-tempo termina antes (a FK pede `FOR KEY SHARE`) e é visto; quem tenta depois da trava espera e, se a exclusão vence, falha na FK dele. A FK `Restrict` do banco é a última palavra e vira a frase "passou a ter registros ligados agora há pouco; nada foi apagado". Testes com concorrência real: a outra pessoa vincula e segura, a exclusão espera e recusa; a exclusão segura e o vínculo falha limpo; 20 rodadas de excluir × vincular ao mesmo tempo com sempre um vencedor só e nenhum vínculo órfão; duas exclusões simultâneas = uma exclui, a outra ouve "não achou". Na tela, a corrida aparece como "registros ligados a ele (1 etiqueta)" com "Recarregar". Nunca apaga movimento, nunca invalida ficha (o `DELETE` só roda com zero referências). Permissão: `insumos.editar` (a mesma de editar e desativar), porque só passa sem nenhum vínculo; sem permissão nova e sem mexer na versão do catálogo.

### 343. 2026-10-22 · ERP L.1: o retorno à lista leva `de` (filtros, página e tamanho) e `origem=lista`; o aviso vem do banco, não da URL

**Razão:** A caneta abre a edição com `de=<estado da lista>&origem=lista`; salvar volta à LISTA na mesma página, filtros e tamanho, com "Insumo atualizado com sucesso: nome" e os caminhos "Continuar editando" e "Ver o insumo". "Editar" do detalhe volta ao detalhe e guarda `de` (o "Voltar para a lista" e o "Ver todos os insumos" continuam na mesma página); "Novo insumo" e "Cadastrar outro insumo" também levam `de`. `de` é dado de fora: `deSeguro` só devolve os filtros que a lista conhece, reescritos (nada de `//`, esquema, barra invertida, controle) e o destino é sempre a lista do próprio `base`; `feito` e `ref` do aviso são do servidor (uma chave de um mapa fixo e um id), o nome vem do banco (para "excluído", do histórico `EXCLUIU`) e `ref` torto ou de outro parceiro não mostra nada.

### 344. 2026-10-22 · ERP L.1: edição reenviada depois de resposta perdida é sucesso "nada mudou", não "alguém alterou"

**Razão:** Resposta perdida na edição deixava a tela com a versão velha: tocar em salvar de novo batia na versão e dizia "alguém alterou", mesmo com a edição já gravada. Agora, com a versão velha, se o que chegou é EXATAMENTE o que está gravado (mesmo retrato, mesma categoria, sem pedir uma confirmação de conservação que ainda falta), o resultado é "Nada mudou" e nada é gravado de novo; qualquer diferença continua conflito e nada é sobrescrito. No navegador (celular, tablet nos dois sentidos e computador, nos dois temas): a requisição é executada no servidor e a resposta é derrubada; a tela não afirma sucesso nem falha, mantém o formulário, e o segundo envio volta à lista com "Nada mudou em <nome>" e uma linha só no histórico.

### 345. 2026-10-22 · ERP L.1: a busca da lista é literal (`%` e `_` são letras)

**Razão:** O Prisma não escapa os curingas do LIKE em `contains`: buscar `%` trazia o cadastro inteiro. Agora `\`, `%` e `_` são escapados na busca (só acha quem os tem no nome ou na marca). Já existia assim desde a 1.1; achado pelo teste de ataque da L.1.

### 346. 2026-10-22 · ERP L.1: ajuda contextual e contrato de design

**Razão:** `ajuda-textos.ts`: `insumos` e `insumo-novo` foram à versão 4 (filtros que se combinam, "No cadastro" × "Nesta lista", tamanhos, caneta e lixeira, cadastro incompleto, volta da caneta) e nasceu `insumo-remover` (versão 1); lock regravado. O padrão "lista paginada com ações na linha" entrou em `.interface-design/system.md` para as próximas listas (fichas, fornecedores).

### 347. 2026-10-22 · ERP L.1: referências Kairu consultadas e o que foi aplicado

**Razão:** Pelo MCP Kairu: buscas "cadastro de insumos lista paginação filtros" (nenhum prompt), "insumos" (nenhum), e, na coleção design, "estoque" (`library:design-estoque-editorial`, já a referência principal do contrato) e "corporativo" (`library:design-precisao-corporativo` v1.2.0, lido inteiro). Do Corporativo: toolbar de busca e filtros + tabela com linhas de 44 px e rodapé com paginação; "selecionar todas as linhas da página é diferente de todos os resultados" e "exportação reflete escopo e filtros" (viraram a regra de que total do cadastro, total filtrado e quantidade da página têm rótulos diferentes e de que a exportação futura cobre todos os filtrados); "preserve posição e filtros ao voltar do detalhe"; "busca sem resultado: preserve a busca e ofereça limpar filtros"; "todo botão visível executa uma ação válida ou tem indisponibilidade explicada" (a lixeira abre uma tela com os vínculos, e "Pela ficha" explica a ausência); "erro preserva o que foi preenchido, envio com progresso impede duplicação"; "lista extensa: paginar com total e navegação acessível"; alvos de 44 px e `aria-sort`. Do Editorial: separadores delicados e número de tabela sem serifa (já no contrato). Não aplicado: seleção múltipla e ações em lote (fora da L.1), inspetor lateral (o detalhe é página própria).

### 348. 2026-10-22 · ERP L.1: perguntas para o Rodolfo (não bloqueiam; o padrão adotado está em negrito)

**Razão:** (1) Quem pode excluir de vez? **Quem edita insumos (Dono e Gerente), porque só passa sem nenhum registro ligado; sem permissão nova.** (2) Mudar só o nome de um insumo, ou cadastrar e corrigir, conta como "histórico de preço" para impedir a exclusão? **Não; só mudança de custo, embalagem ou frete.** (3) Marca de referência vira lista própria (com nome padronizado) um dia? **Não agora; o filtro agrupa grafias iguais sem diferenciar caixa.** (4) "Cadastro incompleto" deve incluir marca ou prazo de uso não informados? **Não: são opcionais por decisão do Rodolfo.** (5) A lista deve ter exportação? **Não existe hoje; quando existir, cobre todos os filtrados.**


### 349. 2026-10-22 · ERP L.1 (ajustes dos fiscais): um rótulo só, "Nesta lista", com "(com os filtros)" quando há filtro

**Razão:** A tela dizia "Com os filtros" e a ajuda dizia "Nesta lista". Agora é sempre "Nesta lista: N insumos", e com filtro "Nesta lista (com os filtros): N insumos", ao lado de "No cadastro: N". A ajuda já falava em "Nesta lista" e ficou como estava (a versão da ajuda não mudou); decisão 339 e o contrato de design foram alinhados.

### 350. 2026-10-22 · ERP L.1 (ajustes dos fiscais): todo link de insumo com a lista na memória nasce de `comDe` (URLSearchParams)

**Razão:** Os endereços com "de onde vim" eram montados à mão em seis lugares. Agora `comDe(caminho, de, extras)` (em `insumo-campos.ts`) é o único: o valor de `de` (que tem `&` e `=` dentro) vai inteiro codificado como UM parâmetro (`?de=por%3D25%26pagina%3D3&origem=lista`), nunca solto, e volta igual em `searchParams.get('de')`. Teste de ida e volta com busca cheia de símbolos (`&`, `=`, `%`, `+`, `#`, aspas, acento), os quatro endereços (editar, remover, detalhe, novo) e o redirecionamento depois de salvar; no navegador, a conferência dos `href` da lista a 390 px.

### 351. 2026-10-22 · ERP L.1 (ajustes dos fiscais): no celular os filtros ficam num botão "Filtros (n)" e a ajuda nasce recolhida (pelo mecanismo que já existia)

**Razão:** A 390 px a primeira linha da lista aparecia depois da ajuda aberta e de sete filtros. Agora: a busca fica sempre à vista (placeholder "Buscar nome ou marca", que cabe no campo); "Filtros (n)" abre e fecha os selects e as caixas de marcar (abaixo de 640 px; de 640 px para cima o bloco é sempre mostrado), nasce fechado (sem piscar) e o `n` conta os filtros valendo fora a busca; os chips dizem quais são. Os campos seguem no formulário mesmo fechados. A caixa "Como funciona" usa o `recolhida: true` que as telas de contar já usavam (uma linha que abre, sem mexer na versão nem no lock; a pergunta da 1ª vez continua abrindo a caixa). Resultado: a primeira linha da lista já aparece na primeira tela do celular (topo a 732 px de 844, com o aviso de pendências ainda no caminho).

### 352. 2026-10-22 · ERP L.1 (ajustes dos fiscais): o aviso de pendências não termina mais com "· sem saldo" solto

**Razão:** "16 insumos ainda sem categoria definitiva: 13 sem categoria · 3 em Outros / a classificar · sem saldo." deixava o "sem saldo" sem assunto. Agora o valor só entra quando existe ("… · R$ 1.234,56 em estoque nas lojas que você acessa") e, sem valor, a frase termina em "3 em Outros / a classificar." A fila de classificar (coluna por insumo) continua dizendo "sem saldo" na própria linha. Teste do aviso atualizado.

### 353. 2026-10-22 · ERP L.1 (ajustes dos fiscais): ficha técnica com um insumo excluído no mesmo instante responde com frase amigável

**Razão:** A ficha trava os insumos com `FOR SHARE` antes de conferir, então a exclusão (`FOR UPDATE`) espera ou recusa por vínculo; mesmo assim, se o insumo sumiu entre a abertura da tela e o salvar, a ficha dizia "Insumo não encontrado neste cadastro". Agora, quando o histórico guarda `EXCLUIU` para aquele id, a frase é "Este insumo acabou de ser excluído do cadastro. Tire-o da ficha ou escolha outro e salve de novo; nada foi gravado." (no item certo, ao criar e ao editar); id que nunca foi do cadastro ou é de outro parceiro continua com a frase de sempre (não confirma nem nega a existência de nada). Como rede de proteção, uma violação da FK de `FichaItem`/`ProdutoEmbalagem` por insumo também vira essa frase em vez de 500 (o caminho não é alcançável pelo desenho, então não há teste que o force). Testes: excluído antes, de outro parceiro, a corrida de verdade (a ficha espera a trava e vê o insumo sumido), a ficha que vence (a exclusão recusa) e a edição. Compras e notas fiscais por XML seguem com a frase de sempre (fora do pedido).

### 354. 2026-10-22 · ERP L.1 (ajustes dos fiscais): `npm run typecheck` com a mesma memória do build

**Razão:** O `tsc` estoura a heap padrão nesta base, como o build. O script passou a `NODE_OPTIONS=--max-old-space-size=6144 tsc --noEmit`.

### 355. 2026-10-22 · ERP L.2: sem permissão nova; ver e exportar são "ver compras e notas", por loja, e o servidor lê só as lojas do acesso

**Alternativa:** criar "ver relatórios de compras" e "exportar". **Razão:** o relatório só reorganiza o que a nota de compra já mostra a quem tem `compras.ver` (quantidade, valor, frete, fornecedor, nota); uma permissão nova daria a perfil próprio antigo um buraco ou um vazio sem decisão do Rodolfo. Dono e Gerente têm (Gerente só nas lojas dele); Operador não tem `compras.ver`, então a página o leva a uma tela que ele pode, o menu nem mostra os relatórios e a planilha responde 403 sem dado. Loja pedida fora do acesso NUNCA amplia: sobra o que ele pode ver e, se nada sobra, o relatório sai vazio com a frase; o mesmo na planilha (403) e na impressão. O id de uma loja fora do acesso nem sai do servidor para a pessoa (teste no HTML). O nível 1 usa as mesmas telas pelo espelho `/rodolfo/erp/<slug>`.

### 356. 2026-10-22 · ERP L.2: o dia é o do Rio (America/Sao_Paulo) para toda loja; o intervalo é [início, fim) convertido no SQL; fuso por loja fica como pergunta

**Alternativa:** coluna `Loja.fusoHorario`. **Razão:** nenhuma loja do ERP tem fuso próprio e o resto do sistema já conta o dia no Rio (`hojeNoRio`); uma coluna sem tela para mudá-la seria um campo morto. `entradaEm` e `emitidaEm` são datas de calendário (sem fuso); só o instante do lançamento (`lancadaEm`, UTC) é lido no relógio do Rio: o filtro compara com `[meia-noite do Rio do primeiro dia, meia-noite do Rio do dia seguinte)` convertida para UTC (usa o índice) e o dia de agrupar sai de `AT TIME ZONE`. Provado no limite: 02:59:59 UTC de 11/10 é 23:59:59 de 10/10 e 03:00:00 UTC já é 11/10; 02:30 UTC de 01/10 é 23:30 de 30/09 (banco, teste puro e tela).

### 357. 2026-10-22 · ERP L.2: três datas possíveis (entrada, emissão, lançamento), a escolha fica escrita e é a mesma em filtro, total, agrupar por dia, planilha e impressão

**Razão:** "entrada" (padrão) é a data da nota que já põe a compra no período do CMV; "emissão" só existe nas notas que vieram do XML (as digitadas ficam de fora e a tela diz QUANTAS ficaram, no mesmo recorte); "lançamento" é o dia em que alguém lançou, no relógio do Rio. A frase "Data da entrada da nota, de 01/10/2026 a 31/10/2026" é a mesma na tela, no cabeçalho da planilha e na impressão (`fraseDoPeriodo`). Uma expressão SQL só (`DIA`) decide o dia; não há como filtro e total usarem datas diferentes.

### 358. 2026-10-22 · ERP L.2: preço médio é valor ÷ quantidade (ponderado) só das linhas comparáveis; sem base, não calcula; só vale para UM insumo; custo entregue é o segundo número

**Razão:** "comparável" = linha com insumo, unidade gravada, conta embalagens × conteúdo que fecha (até 1 milésimo de diferença) e valor maior que zero. O que não é comparável fica FORA da média, DENTRO do dinheiro e da contagem, e a tela lista os motivos ("a unidade não foi gravada na nota", "o valor da linha é zero (bonificação)", "a conta da embalagem não fecha", "a linha não está ligada a um insumo"); nunca vira R$ 0,00. Média de kg de insumos diferentes não é preço: o preço médio aparece no histórico de um insumo, no resumo agrupado por insumo e quando um insumo está escolhido. "Preço médio ponderado" soma só os itens; "custo médio entregue" soma também o frete atribuído (a distinção pedida entre preço do item e custo entregue). Amostra no teste: 5 kg a R$ 46, 10 kg a R$ 47, 6 kg a R$ 40 e 4 kg a R$ 50 dão R$ 45,62/kg (a média simples daria R$ 45,75). Preço abaixo de 1 centavo por unidade mostra as casas que precisa (R$ 0,0025/un), como no resto do ERP.

### 359. 2026-10-22 · ERP L.2: quantidade nunca soma unidades; cada unidade tem a sua linha; unidade que a nota não gravou aparece como "sem unidade"

**Razão:** kg, L e un ficam em linhas separadas no resumo, nos grupos (uma linha por grupo e unidade), na planilha ("Quantidade em kg", "Quantidade em L", "Quantidade em un") e na impressão. A linha sem unidade entra no dinheiro e fora de toda quantidade, e a planilha diz "não se soma (a nota não gravou a unidade)".

### 360. 2026-10-22 · ERP L.2: valores do lançamento, não do cadastro de hoje

**Razão:** a linha mostra o que a nota guardou: nome do insumo e do fornecedor (snapshot), embalagem original, quantidade de embalagens e conteúdo, quantidade convertida, unidade, valor e frete rateado. Renomear o insumo, trocar a embalagem ou o conteúdo no cadastro não muda uma compra antiga (teste: totais e linhas idênticos antes e depois de mexer no cadastro). Só o RÓTULO do grupo ("Muçarela") usa o nome de hoje, e o filtro por categoria usa a categoria de hoje do insumo (a nota não a guarda); a tela diz isso.

### 361. 2026-10-22 · ERP L.2: nota cancelada fora de todo total e separada; documento fiscal que só aguarda conferência nem é lido como compra; a nota repetida conta uma vez

**Razão:** o motor lê só itens de nota LANÇADA; as canceladas aparecem num aviso com o valor e num modo próprio ("Só notas canceladas", com banner, rotulado e sem somar com nada). A mesma nota cancelada e lançada de novo certa (o índice único deixa) entra uma vez só. `DocumentoFiscal` aguardando conferência não é consultado para compra: a tela só conta quantos aguardam e leva à tela de notas recebidas. O link do documento fiscal aparece na linha da nota que o concilia ou foi ligada a ele (`documentoId`).

### 362. 2026-10-22 · ERP L.2: tudo se soma no banco, com um SQL de fonte só e uma fotografia só (REPEATABLE READ) por tela

**Razão:** resumo, grupos, linhas, canceladas e contagens saem do mesmo trecho SQL (`fonte`, com `Prisma.sql` montado no código e conferido pelo mesmo guarda do portão); os parâmetros são sempre ligados (nenhum texto da URL vira SQL: ids com formato, listas fechadas, datas lidas). Paginação por `LIMIT/OFFSET` no banco com a contagem na mesma consulta; a ordem tem desempate (nenhuma linha repete nem some entre páginas). Como o relatório lê em várias consultas, `transacao(…, { repetivel: true })` (opção nova do portão, REPEATABLE READ) garante "soma das linhas = resumo" mesmo se alguém lança ou cancela uma nota no meio. A RLS continua valendo por baixo (`cliente.sql` roda no papel do tenant).

### 363. 2026-10-22 · ERP L.2: migration aditiva com dois índices (emissão e lançamento por loja)

**Razão:** a base "entrada" já tinha índice (`parceiroId, lojaId, entradaEm`); as outras duas ganharam `(parceiroId, lojaId, emitidaEm)` e `(parceiroId, lojaId, lancadaEm)`, ambos no `schema.prisma` (o `migrate diff` segue vazio). `CREATE INDEX IF NOT EXISTS`, sem tabela, coluna, CHECK, gatilho nem SELECT sob RLS; provada nos 3 perfis do banco com dado antigo e aplicada duas vezes. O conferidor cobra os dois índices quando a migration consta como aplicada (ou quando um deles já existe), e o banco da fase anterior continua limpo. Reverter = `DROP INDEX` dos dois nomes.

### 364. 2026-10-22 · ERP L.2: as telas ficam em Compras, no grupo "Relatórios" do menu, com URL que guarda tudo; a loja do topo só decide quando nenhuma loja foi marcada

**Razão:** `/compras/relatorios/insumo` (histórico de um insumo) e `/compras/relatorios/periodo` (compras do período), nas duas árvores, abas da área Compras. Lojas: caixa de marcar (sem marcar nenhuma = todas as do acesso; com uma só, vira texto). Atalhos de período (hoje, ontem, 7 dias, este mês, mês passado) mais "De/Até"; mês inteiro cabe aí. O histórico do insumo olha 90 dias quando a URL não traz datas; as compras do período, o mês até hoje; o período usado é sempre dito no subtítulo. Procurar pelo nome (sem acento) com um só insumo comprado já escolhe esse insumo. Cada indicador tem o seu "Ver as linhas"; cada grupo e cada fornecedor abre as linhas dele (com o chip "Aberto: …" e o × para voltar); cada linha abre a nota (com `?volta=` do relatório, validado como caminho interno) e, quando há, a nota fiscal (XML). O detalhe do insumo ganha "Ver o histórico de compras" (só com `compras.ver`). No celular e no tablet (< 1024 px) a linha vira cartão; filtros recolhem em "Filtros (n)".

### 365. 2026-10-22 · ERP L.2: a planilha é CSV (ponto e vírgula, vírgula decimal, BOM), com proteção contra fórmula e sem dependência nova

**Alternativa:** XLSX. **Razão:** não há biblioteca de planilha aprovada no projeto e o CSV abre no Excel e no Google Planilhas. Todo texto que começa com `=`, `+`, `-`, `@`, tabulação ou retorno de linha (com ou sem espaço antes) ganha apóstrofo na frente; aspas dobram; quebra de linha dentro de texto vira espaço. Número nunca é texto digitado: sai como o sistema formatou, sem milhar. Duas planilhas: "das compras" (uma linha por item, com data usada, entrada, emissão, lançamento no Rio, loja, fornecedor, nota, chave, insumo, embalagem original, quantidade de embalagens, quantidade convertida, unidade, preço unitário com 4 casas, valor dos itens, frete atribuído, descontos, total, situação, por que está sem base e se há nota fiscal) e "do resumo" (os grupos). O cabeçalho repete período, data usada, lojas e filtros; o rodapé repete os totais da tela (dinheiro somado, quantidade por unidade, canceladas fora). Teto de 50.000 linhas: acima disso a resposta é 413 em frase (nunca corta calada). Resposta com `Cache-Control: no-store` e `nosniff`; sem sessão 401, sem permissão 403, período torto 400. Não registra auditoria de download (pergunta abaixo).

### 366. 2026-10-22 · ERP L.2: o PDF é a página de impressão do navegador, sem dependência: sem menu, tabelas inteiras, até 1.500 linhas

**Razão:** "Imprimir ou salvar em PDF" abre a mesma tela com `imprimir=1`: cabeçalho com período, data usada, lojas e filtros, totais, o resumo inteiro e as linhas inteiras (sem página, com o cabeçalho da tabela se repetindo a cada folha e linha que não parte). Passou de 1.500 linhas, a página diz que não cabe em folha, mantém totais e resumo completos e manda para a planilha (nunca corta calada). O CSS de impressão (`tokens.css`) esconde menu, barra do topo, abas e botões e força papel claro, qualquer que seja o tema.

### 367. 2026-10-22 · ERP L.2: desconto é R$ 0,00 por linha, dito na tela; frete é o rateio já gravado; o total da linha é itens + frete

**Razão:** o sistema ainda não registra desconto por item (o valor de cada item é o que a nota cobra; no XML já vem líquido). A coluna "Total" mostra a composição "itens R$ x + frete R$ y − desc. R$ 0,00"; se alguma nota tiver desconto no cabeçalho, o relatório avisa quantas e que ele não é dividido pelos itens. O frete atribuído é o `freteRateadoCentavos` de cada item (rateio por maior resto, que fecha ao centavo): a soma das linhas é o frete da nota.

### 368. 2026-10-22 · ERP L.2 (extra pedido pelo Maestro): a busca de insumo ignora acento além da caixa, sem extensão nova

**Razão:** o pós-deploy da L.1 achou que "acai" não achava "Polpa de açaí" nem "ype" achava "Ypê". `busca.ts` usa `translate()` do Postgres com as mesmas letras do nome único (`chaveDoNome`), `LIKE` com o padrão escapado (`%`, `_` e `\` continuam letras), por consulta SQL parametrizada que devolve os ids. Vale para a lista de insumos (nome e marca), a busca rápida do topo e a busca dos relatórios. Extensão `unaccent` ficou de fora: exige permissão de criar extensão nos 3 perfis do banco. Fichas e fornecedores seguem só com `contains` insensível a caixa (herança).

### 369. 2026-10-22 · ERP L.2: referências Kairu consultadas e o que foi aplicado

**Razão:** pelo MCP Kairu em 22/10/2026: `library:design-precisao-corporativo` v1.2.0 (lido inteiro) e `pass:compras-cotacao-comparavel` v1.2.0 (lido inteiro); buscas "relatório de compras por insumo fornecedor período", "relatório tabela exportação" (design), "compras" e "relatório" (sem prompt de relatório de compras). Aplicado: "exportação deve refletir escopo e filtros", "toda informação derivada tem unidade, período e origem", "valor ausente não vira zero", "datas seguem o fuso da operação", "nunca carregar milhares de linhas: paginar", "nunca mostrar dado de outra unidade sem permissão", "comparar por unidade e não esconder que o preço unitário não é o custo total" (preço do item × custo entregue), "intervalo [início, fim) no dia operacional America/Sao_Paulo, virada de mês", "null é desconhecido, não zero", "export limitado às lojas autorizadas", "mesma importação duas vezes dá os mesmos totais" (a nota repetida conta uma vez). Fora de propósito: seleção múltipla e inspetor lateral (a linha abre a nota em tela cheia), comparação de fornecedores e períodos (L.3) e consumo (L.4).

### 370. 2026-10-22 · ERP L.2: perguntas para o Rodolfo (não bloqueiam; o padrão adotado está em negrito)

**Razão:** (1) Alguma loja fora do fuso do Rio? **Não: o dia de toda loja é o do Rio; fuso por loja só quando houver loja fora.** (2) O gerente deve poder baixar a planilha? **Sim: quem vê compras da loja baixa a planilha daquela loja.** (3) Registrar quem baixou cada planilha? **Não registra por enquanto; dá para registrar no histórico se a casa quiser.** (4) Precisa de XLSX de verdade? **Não: CSV abre no Excel; XLSX só com biblioteca aprovada.** (5) Desconto por item? **Não existe: o valor do item é o que a nota cobra.** (6) A categoria do relatório deve ser a do dia da compra? **Não: é a de hoje do insumo (a nota não guarda a categoria).** (7) O histórico do insumo deve abrir em 90 dias ou no mês? **90 dias; o período está sempre escrito na tela.**


### 371. 2026-10-22 · ERP L.2 (ajustes dos fiscais): a volta atravessa a nota fiscal (XML); página da URL com teto; a impressão sem landmark repetido; cartões e canceladas mais claros

**Razão:** (1) O link "nota fiscal (XML)" da linha do relatório e o "Abrir a nota fiscal" da nota abrem o documento com `?volta=` (o relatório, ou a nota de compra, que por sua vez guarda a volta ao relatório); a tela do documento (nas duas árvores) lê a volta pelo MESMO `caminhoDeVolta` da nota (só caminho interno da área, até 2.000 caracteres) e diz "Voltar para o relatório de compras" ou "Voltar para a nota de compra"; endereço de fora, `//`, outra casa e `javascript:` são ignorados. O link da nota e o da nota fiscal ficaram em linhas separadas (as áreas de toque de 44 px se atropelavam). (2) `?pagina=` é inteiro de 1 a 1.000.000 (como a lista de insumos; `1e12`, `99999999`, negativo e texto viram a primeira) e a página pedida além da última cai na última DEPOIS de contar os grupos (o rodapé diz "Página 2 de 2", e não "1 de 1"): o 22003 do `OFFSET` acabou. (3) Na impressão, o landmark interno dos totais é "Tabela dos totais". (4) "Ver a linha" no singular; o cartão do preço médio do período oferece "Agrupar por insumo" só quando ainda não está agrupado e, agrupado, diz que o preço de cada insumo está na tabela; o cartão do valor dos itens se chama "Valor dos itens (sem o frete)" e traz o frete atribuído embaixo; nas notas canceladas não há preço médio, custo entregue nem preço por linha ("não é compra"); filtros em 2 colunas de 640 a 1023 px; a "Data usada" tem nomes curtos no seletor (Entrada da nota, Emissão da nota fiscal, Lançamento no sistema) para não cortar a 1180 px; o subtítulo traz "N compras"; ícone próprio (`relatorio`, folha com gráfico) para o grupo e "Compras do período", e o relógio (`historico`) para "Histórico do insumo", distintos do medidor do Orçamento. (5) Os links soltos do detalhe do documento fiscal a 1180 px em toque passam a 44 px.

### 372. 2026-10-23 · ERP L.3 (herança da L.2): a busca sem acento também nas fichas e nos fornecedores, pela mesma conta de `busca.ts`

**Razão:** a L.2 deixou fichas e fornecedores só com `contains` insensível a caixa ("feijao" não achava "Feijão tropeiro"; "ze" não achava "Frios do Zé"). `busca.ts` ganhou `idsDeFichaPelaBusca` (nome) e `idsDeFornecedorPelaBusca` (nome fantasia e razão social), com o mesmo `translate()` do Postgres e o mesmo `LIKE` escapado (`%`, `_` e `\` continuam letras), por consulta SQL parametrizada; quem lista filtra por esses ids. Vale para a lista de fichas, a busca rápida do topo (⌘K, fichas) e a lista de fornecedores (o documento continua por trecho dos dígitos). Sem extensão, sem migration. Texto que não sobra nada para buscar (só pontuação) volta ao `contains` literal de antes.

### 373. 2026-10-23 · ERP L.3 (herança da L.2): os links de texto do detalhe do insumo têm 44 px de área em toque

**Razão:** "nota 4570" (último preço), "Mudar a categoria" e o nome da ficha dentro de frase eram links de 16 a 20 px. Receberam `ff-toque` (a classe que já cresce a área para 44 px em ponteiro de toque sem mudar o desenho nem a altura da linha). Conferido no navegador em 390, 820 e 1180 px com toque.

### 374. 2026-10-23 · ERP L.3: duas telas novas em Compras › Relatórios (Comparar fornecedores, Comparar períodos), uma planilha e uma impressão, no motor da L.2, sem migration

**Razão:** o pedido (Notion, "Comparação de fornecedores e períodos") pede o mesmo recorte da L.2 com duas leituras novas. `compras-comparacao.ts` reaproveita `fonte`, `resolverRecorte`, `gruposDoRecorte`, `canceladasDoRecorte`, `semEmissaoNoRecorte`, `documentosAguardando` e `opcoesDoRelatorio` (nada de segunda conta de preço médio, nada de segunda regra de "sem base"); a conta pura mora em `compras-comparacao-campos.ts` (sem banco, em BigInt) e a planilha em `compras-comparacao-planilha.ts`. O banco agrega (GROUP BY insumo × unidade × fornecedor, uma consulta por lado) e o código soma só células já agregadas; passou de 20.000 células num lado a tela recusa em frase (nunca corta calada). Uma fotografia por tela (`repetivel`), RLS por baixo, `compras.ver` por loja (a mesma `resolverRecorte`): operador sem R$, gerente só nas lojas dele, loja de fora nunca amplia. Os índices da L.2 bastam: **sem migration** (nenhuma coluna, índice, gatilho nem tabela). Rotas nas duas árvores (`/erp/compras/relatorios/comparar-fornecedores`, `.../comparar-periodos`, `.../comparar/exportar?tela=fornecedores|periodos`); as duas telas entram no grupo "Relatórios" do menu, com ícones próprios (`comparar`, `periodos`).

### 375. 2026-10-23 · ERP L.3: a variação do gasto se separa em efeito volume e efeito preço pela forma SIMÉTRICA (ponto médio), em inteiros, sem termo de interação

**Alternativas:** Δgasto = Δq×p0 + q1×Δp (Laspeyres; manda o termo de interação para o preço e muda se A e B trocam de lado) e a forma com o resíduo de interação separado. **Razão:** a forma simétrica fecha exatamente (E + V = G1 − G0), não depende de qual período é a "base" e não deixa um terceiro número difícil de explicar. Por insumo e unidade, com G em centavos e Q em milésimos (P = G ÷ Q): **efeito preço** E = (P1 − P0) × (Q0 + Q1) ÷ 2 = (G1·Q0 − G0·Q1)(Q0 + Q1) ÷ (2·Q0·Q1); **efeito volume** V = G1 − G0 − E = (Q1 − Q0) × (P0 + P1) ÷ 2. A conta é BigInt; E é arredondado UMA vez (metade para longe do zero) e V é o que sobra em inteiros, então qualquer soma de itens fecha ao centavo e trocar A com B troca o sinal de tudo (propriedade testada com 300 cenários sorteados). Exemplo conferido à mão: 10 kg a R$ 10,00 → 15 kg a R$ 9,50: volume +R$ 48,75 e preço −R$ 6,25 (sinais opostos), variação +R$ 42,50. A fórmula está escrita na tela, na planilha e no ERP.md. Nenhum efeito é chamado de "inflação" nem de "economia".

### 376. 2026-10-23 · ERP L.3: a troca de fornecedor é o que SOBRA do efeito preço depois de tirar o preço de quem vendeu nos dois períodos

**Razão:** pedido: "identificar efeito de composição/troca de fornecedor". Dentro do efeito preço do insumo, a parte "do mesmo fornecedor" é a soma, por fornecedor presente nos DOIS lados, do mesmo efeito preço calculado com as quantidades e o custo dele (arredondada uma vez); a **troca de fornecedor** é a diferença (E − mesmo fornecedor). Fornecedor só num lado e mudança de fatia entre fornecedores caem na troca; com um fornecedor só, a troca é zero. Exemplos à mão: 10 kg a R$ 10 do F1 → 10 kg a R$ 12 do F2: preço +R$ 20,00, mesmo fornecedor 0, troca +R$ 20,00; 6 kg do F1 a R$ 10 + 4 kg do F2 a R$ 12 → 8 kg do F1 a R$ 10,50 + 2 kg do F2 a R$ 13: preço +R$ 2,00 = mesmo fornecedor +R$ 6,50 (3,50 + 3,00) + troca −R$ 4,50 (a fatia migrou para o mais barato). É convenção contábil, dita como "o que sobra"; com um insumo só no filtro a tela mostra os fornecedores lado a lado com o efeito de cada um.

### 377. 2026-10-23 · ERP L.3: só se compara o mesmo insumo na mesma unidade; o que só aparece num lado é "entrou" ou "saiu", e percentual com denominador zero é "sem base"

**Razão:** "comparável" é a regra da L.2 (`motivo IS NULL`: insumo ligado, unidade gravada, conversão que fecha, valor > 0). Insumo × unidade só em B (ou só em A, ou em outra unidade nos dois) não tem preço do outro lado: não há como separar preço de volume, então o gasto inteiro vai para "entrou" (+G1) ou "saiu" (−G0), dito com a palavra e a frase "não dá para separar preço de volume"; nunca vira economia nem crescimento. Variação em % só com gasto de A > 0; senão "sem base" (nada comprado em A), e o custo médio de um lado sem compra é "sem base". A conta geral é volume + preço + entrou + saiu = variação, escrita na tela e conferida (se algum dia não fechar, a tela diz). Custo médio e variação do custo só por insumo (kg de coisas diferentes não têm preço só); com um insumo no filtro aparecem nos cartões. Quantidades somam por unidade (kg, L, un nunca num número só).

### 378. 2026-10-23 · ERP L.3: preço do item e custo entregue lado a lado; o "mais barato" é dito nas duas medidas; a diferença é por unidade, nunca "economia"

**Razão:** `pass:compras-cotacao-comparavel` ("o menor preço unitário não é sempre o menor custo total"). Na comparação de fornecedores cada fornecedor × unidade mostra preço do item (valor ÷ quantidade) e custo entregue ((valor + frete atribuído) ÷ quantidade), com o frete e o peso dele (% do preço do item), e dois selos separados ("Mais barato no preço do item", "Mais barato entregue"), porque o frete inverte a ordem (caso testado: Zé R$ 10,00 / R$ 12,00; Laticínios R$ 10,50 / R$ 10,50). A diferença para o mais barato é em R$ por unidade e em % (+R$ 0,50/kg, +5,0%) e nunca vira "você economizaria"; avisos: fornecedor com uma compra só, um fornecedor só (sem com quem comparar), linha sem base fora da disputa (não vira R$ 0,00), última compra de cada um (ignora linha sem base). O frete é o rateio já gravado em cada item (decisão 367); desconto por item segue R$ 0,00. Na comparação de períodos, "Medir o gasto por" escolhe entre custo entregue (padrão) e preço do item, e vale para os dois lados (testado: o mesmo item tem preço do item −R$ 6,25 e custo entregue +R$ 6,25 quando o frete sobe).

### 379. 2026-10-23 · ERP L.3: cobertura incompleta, ausência de base e critérios iguais nos dois lados são ditos ANTES dos números

**Razão:** o período B é o recorte do A com as datas trocadas (mesmas lojas, fornecedor, insumo, categoria, data usada e medida; só um formulário), então os dois lados não têm como divergir. O painel "Antes de ler" (e um link no cartão da variação) lista: períodos de tamanhos diferentes (dias de cada um), períodos que se sobrepõem, período que termina depois de hoje, lado sem compra comparável (A ou B), cobertura incompleta com o dinheiro e as linhas sem base por motivo (e a % do dinheiro que a comparação cobre), notas digitadas sem emissão (base emissão), documentos fiscais aguardando conferência; "Para ler os números" repete o que cada medida e cada efeito querem dizer, canceladas fora (A e B), descontos de cabeçalho. Cada gasto abre as linhas na tela "Compras do período" com o mesmo recorte e `volta` para a comparação (decisão 382); linhas sem base abrem em `so=sembase`.

### 380. 2026-10-23 · ERP L.3: a marca de referência é informação visível; nenhuma marca é barrada; embalagens diferentes entram pela unidade base

**Razão:** pedido: "só comparar especificações compatíveis (mesmo insumo; marca de referência visível, sem bloquear alternativas de marca)". A comparação é sempre de UM insumo (o mesmo cadastro) na mesma unidade base; a marca de referência do cadastro aparece num cartão, dita como "só informação", e a tela avisa que a nota guarda a embalagem e o fornecedor, não a marca que veio (então diferença de preço pode ser também de marca). Cada fornecedor mostra as embalagens compradas (Peça 2 kg, Padrão 1 kg...). Fora de propósito: normalizar marca por fornecedor e travar comparação por marca (exigiria snapshot de marca na nota).

### 381. 2026-10-23 · ERP L.3: a planilha e a impressão da comparação saem do mesmo motor e dizem o mesmo que a tela

**Razão:** CSV com a mesma proteção da L.2 (`;`, vírgula decimal, BOM, apóstrofo antes de `= + - @`, tab e CR, nome de fornecedor e de insumo protegidos), cabeçalho com períodos, data usada, medida, lojas, filtros, a frase efeito preço × volume e a fórmula, uma linha por insumo (ou por fornecedor), os fornecedores lado a lado quando há um insumo só e rodapé com os totais da tela (gasto A e B, variação, volume, preço, mesmo fornecedor, troca, entrou, saiu, "fecha", fora da comparação, canceladas). Preço por unidade com 4 casas por divisão inteira exata; percentual com uma casa. 401 sem sessão (na prática a porta manda para /entrar), 403 sem `compras.ver` ou sem loja do acesso, 400 período torto ou fornecedores sem insumo, 413 acima do teto. Impressão: `imprimir=1` na própria página, papel claro, sem menu, tabelas inteiras, landmarks com nomes únicos ("Totais da comparação", "Comparação por insumo", "Fornecedores de X em kg").

### 382. 2026-10-23 · ERP L.3: a volta atravessa as telas (comparação → compras → nota → XML) e os relatórios da L.2 oferecem as comparações

**Razão:** "Ver as N linhas" abre "Compras do período" com `volta` (só caminho interno da área, até 2.000 caracteres, pelo mesmo `caminhoDeVolta`); a tela mostra "Voltar para a comparação de compras" e todos os links dela carregam a volta; a nota aberta dali volta para o relatório, que volta para a comparação. Volta de fora (`https://`, `//`, outra árvore, `javascript:`) é ignorada. Do histórico de um insumo parte "Comparar os fornecedores deste insumo" e de "Compras do período" parte "Comparar com o período anterior" (mesmo tamanho, B é o período que a pessoa olhava).

### 383. 2026-10-23 · ERP L.3: referências Kairu consultadas e o que foi aplicado

**Razão:** pelo MCP Kairu em 23/10/2026: `pass:compras-cotacao-comparavel` v1.2.0 (lido inteiro) e buscas "comparação de preços variação volume preço período" (todas) e "comparativo antes e depois delta tabela" (design): sem material de comparação de períodos nem de efeito preço × volume (a decomposição é nossa, decisão 375); o design usado é o `library:design-precisao-corporativo` v1.2.0 já lido na L.2. Aplicado do pass: comparar por unidade e não esconder que o menor preço unitário não é o menor custo total (preço do item × custo entregue, decisão 378); "null significa desconhecido: nunca transforme ausência em zero ou faça média entre lojas sem explicar a origem" (sem base, nunca R$ 0,00 nem % sobre zero); "unidade incerta não participa da seleção automática" (linha sem unidade fica fora e é dita); "frete e pedido mínimo são por fornecedor: compare custo total da cesta, sem esconder" (custo entregue); datas pelo dia operacional do Rio com [início, fim) (herdado da L.2); "melhor preço não substitui decisão do comprador" (a tela nunca decide nem fala em economia); "usuário de outra loja recebe 403/404 e nenhum dado em HTML, API, export ou cache" (testado). Fora de propósito: rodadas de cotação, convites, aprovação e envio (não é o escopo da L.3).

### 384. 2026-10-23 · ERP L.3: perguntas para o Rodolfo (não bloqueiam; o padrão adotado está em negrito)

**Razão:** (1) O que comparar por padrão em "Comparar períodos"? **Os últimos 30 dias contra os 30 dias antes (mesmo tamanho); há atalhos para 7 dias, o mês até hoje contra o mesmo trecho do mês passado e mês passado contra retrasado.** (2) Medir o gasto pelo custo entregue ou pelo preço do item? **Custo entregue (padrão), com a troca a um clique; as duas leituras ficam sempre explicadas.** (3) A tela deve dizer quanto "se economizaria" comprando do mais barato? **Não: só a diferença por unidade; projetar economia exige saber quanto cada fornecedor aguenta entregar, e a nota não guarda isso.** (4) A marca comprada deve entrar na comparação? **Não nesta fase: a nota não guarda a marca; vale a marca de referência do cadastro como informação. Guardar a marca na linha da nota é uma decisão de cadastro para uma fase própria.** (5) Fornecedor novo no período (sem histórico) conta como "troca"? **Sim, como troca de fornecedor dentro do efeito preço, e o fornecedor aparece com "não vendeu" no outro período.** (6) O mês inteiro de hoje (ainda em andamento) deve poder ser comparado? **Sim, com o aviso "termina depois de hoje".**

### 385. 2026-10-23 · ERP L.3 (1ª volta da UX e do Guardião): lado sem compra é "sem base", não −100%; linhas sem base abrem; avisos no CSV; fornecedor sem cadastro pelo nome da nota

**Razão:** (1) `resumirItens` ganhou `semCompraA`, `semCompraB` e `entrouDomina`; com um lado sem NENHUMA compra comparável a variação em % é `null` (nunca "−100,0%"), a manchete é "Sem base", os efeitos volume e preço são "—" e "saiu"/"entrou" ficam com o valor. Com os dois lados com compra mas nenhum insumo nos dois, os efeitos também são "—". (2) "Ver as linhas sem base" (aviso de cobertura e cartões A e B) abre "Compras do período" com `so=sembase`, o mesmo recorte e `volta`; lado sem linha nenhuma mostra texto, não link ("Ver as 0 linhas" acabou). (3) Os avisos viraram uma função pura (`avisosDaComparacao`) que a tela e o CSV usam: o CSV traz uma linha `Aviso;...` por aviso, e a gramática do período em andamento distingue "O período B termina" de "Os períodos A e B terminam". (4) Na comparação de períodos, nota sem fornecedor cadastrado agrupa pelo nome guardado na nota (`n:<nome>`), sem nome fica em "-"; a lista de fornecedores da L.2 (`gruposDoRecorte`) segue com "-" (a URL `grupo=` da L.2 só aceita id; fica como herança). (5) `idsDeInsumoPelaBusca` e `idsDeFichaPelaBusca` sem `limite` devolvem todos os que casam (o corte de 5.000 era calado). (6) A busca por nome que acha um insumo só passa a ser resolvida DENTRO da leitura (`insumoDaBusca`), sem ler a comparação inteira duas vezes. (7) Nota curta ("a maior parte é de insumo que só aparece em B") quando o "entrou" passa de metade de uma variação positiva: o que pede para não ler como aumento de preço.

### 386. 2026-10-23 · ERP L.4 (herança da L.3, commit próprio): fornecedor sem cadastro separado pelo nome da nota, comparar períodos sem ruído e área de toque que ganha da linha seguinte

**Razão:** (1) A chave de fornecedor da L.2 agora é a mesma em "Compras do período", na comparação de fornecedores e na de períodos (`FORNECEDOR_DA_LINHA` em `compras-relatorio.ts`): o id do cadastro, ou `n:<nome que a nota guardou>` quando não há cadastro, ou `-` sem nome; o nome mostrado ganha "(sem cadastro)". Escolhi separar pelo nome (e não o rótulo "Sem fornecedor cadastrado (N nomes)") porque assim a comparação mostra QUEM vendeu mais barato, e o link "Ver as linhas" do fornecedor abre só as linhas dele (`grupo=n:<nome>`, validado como texto sem controle). (2) Comparar períodos: "Tirar os filtros" só aparece com filtro; o rodapé de "Por insumo" mostra "Sem compra" (não "B: R$ 0,00") quando o lado não tem compra comparável; com os DOIS lados sem compra comparável há um aviso só (`sem-ambos`) no lugar de dois, e a cobertura 0% diz "nada do que foi comprado entra na conta" (nunca "cobre 0,0%"); "1 compra · nenhum fornecedor com preço comparável" no lugar de "0 fornecedores". (3) Toque: o link de texto com folga invisível (`ff-toque`, link de tabela, de aviso e da trilha) agora é `position: relative; z-index: 1` (a linha seguinte, que vem depois no HTML, pintava por cima e comia os 14 px de baixo: o alvo de 44 px virava ~34), tem `min-width: 44px` (número curto como "0 g" também chega a 44 px de largura) e a linha de tabela tem passo de 44 px no toque (`td` com `height: 44px`), para duas linhas seguidas com link não se pisarem. O link "nota fiscal (XML)" embaixo do número da nota ganhou espaço no toque. **Alternativa:** trocar a folga por caixa real (`inline-flex min-h-11`) em todo link; descartada porque quebra a linha de um parágrafo com link no meio. **Prova:** testes puros e de banco novos; hit-test de toque nas matrizes da L.3 e da L.4.

### 387. 2026-10-23 · ERP L.4: o consumo e a conciliação leem o LIVRO do estoque, no dia em que o movimento entrou no livro (relógio do Rio)

**Razão:** o pedido (Notion, "Consumo e conciliação de estoque") quer saldo inicial, entradas, uso, perdas, devoluções, ajustes e saldo final que concilie. A única fonte que concilia por construção é `MovimentoEstoque` (só INSERT, quantidade e valor com sinal, antes/depois, estorno como espelho). Nada de tabela nova: **sem migration**. A data de um movimento é `ocorridoEm` lido no Rio ([início do 1º dia, início do dia seguinte) em UTC, como a L.2): uma nota de 10/10 lançada em 12/10 entra no estoque em 12/10, e "Compras do período" (L.2) continua pela data da nota (dito na tela, no CSV e na ajuda). Saldo inicial = soma do livro até antes do 1º dia; final = até o fim do último. Quantidade em milésimos da unidade base e dinheiro em centavos, como o livro gravou (nada é reprecificado). Período de até 400 dias; mais que isso a tela pede para encurtar, em frase. **Alternativa:** reconstruir o saldo por `saldoAntes/Depois` do primeiro/último movimento; descartada porque movimentos da mesma transação têm o mesmo instante e a ordem dentro deles não é garantida (a soma não depende de ordem).

### 388. 2026-10-23 · ERP L.4: cada movimento cai numa coluna só (classificação única em SQL); bruto, líquido, cancelamento, estorno e devolução separados

**Razão:** a classificação é um `CASE` só (`consumo-estoque.ts`, `BUCKET`), usado por tela, resumo, movimentos, planilha e impressão: nenhum movimento cai em duas colunas, então a soma das colunas é exatamente final − inicial (sem dupla contagem). Colunas da tela: Compras, Produzido, Uso, Perdas, Devoluções, Estornos, Ajustes (17 caixas por baixo, com origem). **Bruto** = o que foi lançado (nota lançada pela 1ª vez, requisitado); **desfazer** em colunas PRÓPRIAS (devolução de requisição; estornos = nota cancelada, nota corrigida, lote desfeito); **líquido** = bruto + desfazer. Nota cancelada: o estorno do ÚLTIMO lançamento de uma nota `CANCELADA` (versão lida da chave `compra:<nota>:<versão>:<ordem>`). Nota corrigida: o estorno do lançamento antigo e a nova entrada vão juntos, então só a diferença aparece ("corrigida +2 kg"), não uma compra a mais. Devolução: o estorno da baixa e o relançamento do líquido (chave `devolucao:`) vão juntos: requisitado −10, devolvido +3, líquido −7. Requisição de lote (tem `OrdemProducao`) separada da de setor; lote concluído entra como "Produzido" (não é compra) e lote estornado em Estornos. `PRODUCAO_CONSUMO` (reservado, nunca gravado) conta como uso do lote. **Alternativa:** uma coluna "Compras" com bruto e líquido misturados; descartada porque a nota corrigida (estorna e relança) dobraria o bruto.

### 389. 2026-10-23 · ERP L.4: a ponte inicial + movimentos = final é conferida por uma segunda soma, e o livro é conferido com o saldo guardado

**Razão:** o final de cada insumo × loja é lido por soma direta no livro; a ponte (inicial + soma das colunas) é conferida contra ele, e qualquer diferença vira o selo "A conta não fecha" (e o cartão "Conta do livro" diz "Não confere"). O saldo guardado (`SaldoEstoque`, a cópia de consulta) é conferido com a soma de TODO o livro: se diferir, lacuna "Saldo não bate". Por unidade (kg, L e un nunca se somam) o resumo traz a mesma ponte do recorte inteiro, não só da página. Prova: cenário de outubro à mão (cebola: 20 + 80 − 18 − 31,239 + 5 − 0,761 = 55 kg), conferido de novo por SQL independente do motor e com 300 sequências sorteadas.

### 390. 2026-10-23 · ERP L.4: quem vê é `estoque.ver` por loja; R$ só com `compras.ver` em TODAS as lojas do recorte, e o valor nem sai do banco

**Razão:** o pedido: "quem vê estoque da loja; R$ só para quem pode ver custo (operador/cozinha não vê R$)". Verifiquei as permissões vigentes: o operador tem `insumos.ver` ("Ver insumos e custos") e `estoque.ver`, e NÃO tem `compras.ver`; `insumos.ver` não serve de régua (a 3.2 já corrigiu a cozinha vendo R$ por ele). `compras.ver` é a que protege o valor da nota e do frete, que é a maior parte do R$ do livro. Com uma loja do recorte sem `compras.ver`, a tela inteira fica sem R$ (todo-ou-nada: somar R$ de lojas onde se vê e de lojas onde não se vê vazaria a diferença). A própria consulta do livro troca o valor por zero quando o recorte não permite ver R$ (`CASE WHEN verValores THEN valor ELSE 0 END` em `fonteDoConsumo`): o R$ nem sai do banco para a tela, a planilha e a impressão (teste: o maior valor lido pela consulta é zero para o operador; nenhum "(R$)" no CSV dele). *Texto corrigido na rodada do Guardião: antes o valor era lido e zerado no TypeScript.* Loja pedida fora do acesso NUNCA amplia (vazio; 403 na planilha); outro parceiro não existe. **Observação para o Rodolfo:** a tela do estoque da loja (1.6) já mostra "valor do estoque" a quem tem `estoque.ver`, inclusive o operador; não mexi (fora do escopo): é a pergunta 2 da decisão 397.

### 391. 2026-10-23 · ERP L.4: "Uso" é a requisição registrada, não o consumo aferido; o relatório só lê; a diferença da contagem é ajuste

**Razão:** o pedido pede dizer qual dos dois o indicador mede. É **requisição registrada**: o que o estoque entregou (a baixa de insumo é da requisição de produção ou de setor). O **consumo aferido por contagem** continua sendo a conta da 1.8 (Divergências: contado no início + entradas − contado no fim), com link para quem tem `estoque.ajustar`. A diferença de inventário entra como "Sobra/Falta na contagem" dentro de Ajustes e nunca como consumo nem perda presumidos (a tela, a ajuda e o CSV dizem isso). O relatório não grava nada, nem baixa de novo pela venda nem pela geração: teste conta linhas de movimento, saldo (versão), requisição, item atendido, nota, histórico, contagem e ordem antes e depois de tela, planilha, impressão e movimentos.

### 392. 2026-10-23 · ERP L.4: as lacunas que a tela diz, com selo de palavra

**Razão:** por insumo × loja: **sem contagem no período** (nenhuma contagem APLICADA, de `ContagemItem` contado, entrou no livro no período; diz a data da última; contagem que bate não gera movimento, então "contado" vem de `ContagemItem`, não do livro), **saldo negativo** no fim e **ficou negativo** no meio (menor `saldoDepois` do período), **sem origem** (movimento sem nota, requisição, contagem nem lote e, para perda e ajuste, sem motivo escrito), **saldo que não bate** com o livro, **unidade que mudou**, **sem valor** (quantidade e valor zero: insumo sem preço na época; só dito a quem vê R$). Duras (negativo, sem origem, saldo, unidade) entram em "Só o que pede atenção"; "sem contagem" é informativa e tem filtro próprio. Documento fiscal (XML) que só aguarda conferência nunca vira movimento: fica fora e a tela conta quantos aguardam; contagem em andamento (não aplicada) também é avisada. Loja sem a abertura do estoque é dita.

### 393. 2026-10-23 · ERP L.4: transferência entre lojas e perda lançada ainda não existem; o lugar delas está pronto e vazio

**Razão:** o livro não tem tipo de transferência nem tela que grave `PERDA` ou `AJUSTE` (herança da 1.8). Não inventei: o mapa de caixas tem `transf_entrada` e `transf_saida` (sempre zero hoje; no CSV e no linha a linha, com "ainda não existe no sistema") e a ponte diz "Transferências entre lojas: ainda não existe no sistema". Quando existir, a transferência entra numa coluna própria e não conta como compra de fora nem como consumo da rede. Perdas e ajustes manuais têm coluna e movimento prontos. Sem migration, sem enum novo (o enum novo é da fase que criar a transferência).

### 394. 2026-10-23 · ERP L.4: menu Estoque e Movimentações › Relatórios, rotas nas duas árvores e ajuda

**Razão:** escolhi o menu de Estoque (o dado é o livro do estoque; Compras já tem os relatórios de compra) num grupo "Relatórios" com um item: `/estoque/relatorios/consumo` (e `/movimentos`, `/exportar`), no `/erp` e no espelho `/rodolfo/erp/<slug>`. Entrada de ajuda nova `estoque-consumo` (v1; nenhuma entrada existente mudou), `rotuloDaVolta` conhece o relatório, e os testes de navegação ganharam o item. Permissão: `estoque.ver`.

### 395. 2026-10-23 · ERP L.4: cada número abre as linhas; planilha e impressão saem do mesmo motor

**Razão:** cada número da ponte e da tabela é um link para "Movimentos" (a coluna, o saldo inicial ou o final), com `volta`; o linha a linha de um insumo abre uma caixa só (`bucket=`). Os movimentos mostram quando entrou no livro, quantidade com sinal, saldo antes › depois e a origem com link (requisição #N e lote, nota, contagem ou abertura, conforme a permissão da loja). A restrição "só atenção" vale também para os movimentos. Planilha CSV protegida (`;`, vírgula, BOM, apóstrofo antes de `= + - @`, sinal "-" ASCII; a função de reais da L.2 errava o negativo com centavos), com os avisos da tela no cabeçalho e os totais por unidade; também baixa os movimentos de um número (`parte=movimentos`). Tetos: página de 25, 50 ou 100; planilha 50.000 linhas; impressão 1.500; passou, recusa em frase (413), nunca corta calada.

### 396. 2026-10-23 · ERP L.4: referências Kairu consultadas e o que foi aplicado

**Razão:** pelo MCP Kairu em 23/10/2026: `pass:inventario-contagem-divergencias` v1.2.0, `library:inventario-ciclico` v1.0.0 e `pass:cmv-fichas-e-margem` v1.2.0 (lidos inteiros; buscas "estoque", "CMV", "compras", "conciliação"). Aplicado: "item não contado não é zero" (sem contagem é dito, nunca "conferido"); "divergência não prova perda nem desvio" (a falta da contagem é ajuste, sem chamar de perda nem consumo); "saldo final deve bater com o razão" (ponte e saldo guardado); "custo ausente é indisponível, não prejuízo zero" (sem valor é dito, nunca R$ 0,00 como fato); "CMV parcial com a cobertura e o que ficou de fora" (lacunas e avisos antes dos números); "nunca compensar o conflito com baixa silenciosa" (o relatório não grava); dia operacional do Rio com [início, fim); quantidades em inteiros e dinheiro em centavos; "usuário de outra loja recebe 403/404 e nenhum dado em HTML, API, export ou cache" (testado). Design: o contrato do ERP (Kairu Editorial e Corporativo já lidos na UX.9); a busca de design por "tabela conciliação saldo relatório" não achou material novo.

### 397. 2026-10-23 · ERP L.4: perguntas para o Rodolfo (não bloqueiam; o padrão adotado está em negrito)

**Razão:** (1) O consumo do relatório é a requisição registrada ou o aferido por contagem? **Requisição registrada, com o aferido a um clique nas Divergências (1.8); trazer o aferido para esta tela exige contagem nas duas pontas do período.** (2) O operador pode ver o valor do estoque da loja (tela da 1.6)? **Hoje vê; este relatório esconde R$ de quem não tem `compras.ver`. Se o valor do estoque também deve ser escondido do operador, é ajuste pequeno na 1.6.** (3) A data é a do livro ou a da nota? **A do livro (decisão 387).** (4) Lançar perda e ajuste à mão (as colunas já existem vazias)? **Fase própria: pede tela, permissão `estoque.ajustar` e motivo obrigatório.** (5) Transferência entre lojas? **Fase própria; o lugar está pronto (decisão 393).** (6) Quanto tempo sem contagem vira alerta forte? **Hoje só é dito "sem contagem no período"; um prazo (ex.: 30 dias) vira alerta quando você decidir o número.**

### 398. 2026-10-23 · ERP L.4 (rodada do Guardião): relatório pesado roda em transação de relatório (somente leitura, com teto de tempo e com vagas), e o livro é lido uma vez por tela

**Razão:** o Guardião mediu que, com 320 mil movimentos, 20 pedidos juntos esgotavam o pool de conexões (o ERP inteiro travava), o timeout do Prisma não cancelava a consulta no banco, não havia `statement_timeout` e a tela lia o livro três vezes. Ficou assim: (a) `transacao(..., { relatorio: { tetoMs? } })` no portão (`tenant.ts`) abre a transação **somente leitura** no Postgres (`transaction_read_only`) e no portão (escrever dá erro), com **`statement_timeout` de 20 s local à transação** (o Postgres corta a consulta, a conexão volta limpa ao pool e o teto não vaza para a próxima transação) e prazo da transação inteira de 30 s. Passou do teto, o portão devolve `ErroDeRelatorio('tempo')` e a tela, a impressão e a planilha mostram a frase **"O relatório ficou grande demais. Diminua o período ou escolha menos lojas."** (planilha: 413), nunca um 500; a tela do consumo ainda mostra os filtros para a pessoa encurtar. (c) **Vagas por processo:** só 3 relatórios pesados rodam juntos; o 4º em diante espera até 8 s por uma vaga (a vaga é pedida ANTES de abrir a transação, então quem espera não segura conexão) e, sem vaga, recebe **"Há outro relatório grande rodando. Tente em instantes."** (planilha: 503). O pool padrão do Prisma (2 por núcleo + 1) fica com folga para o resto do ERP. A conta é do processo, não do cluster: com mais de um processo o total é a soma das vagas, e o pool de cada um precisa comportá-la. Usado nos relatórios do consumo (L.4) e também nos de compras (L.2 e L.3), onde a mudança era uma opção por chamada e a frase na página e na planilha. (b) **Uma leitura do livro por tela:** `lerConsumo` classifica o livro uma vez (CTE materializada) e dela saem o resumo de tudo, a página e as caixas dela; a página pedida além da última cai na última. Medido com 320 mil movimentos: tela de 1 mês de 8 a 10 s para 1,9 s com o banco aquecido (4,3 s com cache frio); 20 pedidos juntos agora terminam em 8,5 s, sem derrubar as telas leves (maior espera de 100 ms). Os números de cada tela são os mesmos de antes (os 22 testes de banco do consumo seguem passando). (d) O R$ passou a ser zerado **no SQL** (decisão 390 corrigida).

### 399. 2026-10-23 · ERP L.4 (rodada da UX): acabamentos que mudam o jeito de ler

**Razão:** (1) Os links de origem dos movimentos (requisição, lote, contagem, nota) levam `?volta=` para os movimentos de onde a pessoa saiu, e a tela de destino diz "Voltar para os movimentos do consumo" (só vale caminho interno da mesma área; sem volta, o "Voltar" de sempre). (2) **R$ negativo com quantidade positiva** ganha um aviso próprio ("R$ negativo"): o livro valora cada saída pelo custo do dia e cada entrada pelo valor da nota, então baixar antes da nota entrar pode deixar o R$ do saldo negativo com quantidade certa (caso do Alho: baixa de 3 kg a R$ 25 = −R$ 75, nota de 10 kg a R$ 50, saldo de 7 kg a −R$ 25). (3) Zero diz a unidade do insumo ("0 L", "0 kg"), não a menor ("0 ml", "0 g"), e número e unidade ficam juntos na quebra de linha do celular (espaço que não quebra). (4) Na comparação de períodos, o aviso "nenhum dos dois períodos teve compra" não repete o quadro vazio (a planilha segue com a frase). (5) O grupo "Relatórios" aparece no menu de Estoque: o menu só esconde o rótulo de um grupo de um item quando o rótulo repete o nome do item. (6) A linha "Compras: … lançadas, … em cancelamentos e correções de nota = … líquidas / Uso: …" sai também na impressão e na planilha (a mesma conta da tela). (7) Guardião: o grupo `n:<nome da nota>` (fornecedor sem cadastro) aceita e agrupa o nome até 500 caracteres, dos dois lados (URL e SQL cortam no mesmo ponto).


### 400. 2026-10-23 · ERP 3.4: o modelo das etiquetas — a emissão é um retrato imutável; cada impressão é um pedido; o lote do fornecedor e a abertura são fatos

**Razão:** a "Etiqueta" da 0.1 (que nenhum código gravava) vira a EMISSÃO: o retrato do que vai no papel (produto, conservação, quantidade por etiqueta, manipulação ou abertura, validade, vencimento e lote do fornecedor, marca, quem fez/abriu, loja, código, formato, quantas, se mostra a hora, versão do layout, quem emitiu e a regra da validade). Depois de gravada não muda nem some (gatilho). Cada envio é um `EtiquetaImpressao` (sequência 1 = primeira; as outras, reimpressões do MESMO retrato). O item comprado ganha `LoteDeInsumo` (o lote do fornecedor: código, vencimento, fabricação, marca) e `AberturaDeLote` (o fato de abrir uma embalagem, com a validade efetiva), os dois imutáveis. Migration aditiva `20261110000000_erp_etiquetas`: três tabelas de tenant com RLS + FORCE + política (o papel do tenant só lê e cria a abertura; o lote tem UPDATE só para as travas de linha, e o gatilho recusa mudança), FKs compostas, CHECKs de nascença, e os CHECKs novos da "Etiqueta" NOT VALID + VALIDATE que só avisa. *Corrigida na rodada 1 (decisão 420):* o pedido de impressão e a abertura também não somem: além do GRANT, o gatilho recusa DELETE (vale para o dono sem RLS); o pedido ganhou a confirmação "Já imprimi" (decisão 418).

### 401. 2026-10-23 · ERP 3.4: a etiqueta do lote produzido copia a conclusão; reimprimir não recalcula; sem validade sai "não informada"

**Razão:** o lote concluído já fotografou a validade e a conservação (3.1). A etiqueta copia (o banco confere a cópia): manipulação = conclusão, validade, conservação, código do lote e quem fez = a pessoa da equipe que pegou (decisão 241; a FlowFoods nunca assina). Reimprimir usa a emissão: mudar a ficha depois não muda o papel (testado com a ficha indo de 3 para 10 dias). Lote não concluído, cancelado, perdido ou estornado não emite; lote estornado DEPOIS da emissão não imprime mais (a tela e a regra dizem). **Hipótese para o Rodolfo:** lote concluído sem validade (a ficha não dizia) sai com "VALIDADE NÃO INFORMADA" em vez de bloquear (o Kairu bloqueia): o pote já existe na geladeira e sem etiqueta fica pior; a tela avisa e manda completar a ficha. Nunca se inventa prazo. *Corrigida na rodada 1 (decisões 417 e 420):* lote concluído que VENCEU não emite nem reimprime (Zebra, arquivo e papel), para ninguém; e o banco passou a conferir de fato a manipulação (= conclusão) e quem fez (nome e login = o lote), não só validade, conservação e código.

### 402. 2026-10-23 · ERP 3.4: validade efetiva da embalagem aberta = o MENOR entre o fim do dia do vencimento do lote e abertura + prazo depois de aberto

**Razão:** abrir não prolonga o vencimento. O prazo é o do insumo na conservação escolhida, NAQUELA hora (gravado na abertura; mudar o cadastro depois não muda). Sem prazo cadastrado: sem data ("prazo após abertura não informado") mesmo com o vencimento do lote — usar o vencimento como validade depois de aberto seria prolongar. Sem vencimento: vale só o prazo, e a tela pede para conferir a embalagem. Lote vencido não abre ("Este lote venceu em …: não abra"). A regra mora em `validadeDaAbertura` (puro) e no banco (CHECKs `validade_efetiva`, `regra_confere`, `sem_prazo_sem_data`, `lote_no_prazo` e o gatilho que confere o prazo com o insumo e o retrato do lote). *Corrigida na rodada final (decisão 425):* sem prazo, a etiqueta continua sem data de validade, mas a embalagem VENCE com o lote do fornecedor: a partir do fim do dia do vencimento (Rio) não emite, não imprime e o painel diz "venceu: não use".

### 403. 2026-10-23 · ERP 3.4: dias são duração; o vencimento é uma data que vale até o fim do dia no Rio; a hora da abertura é a do servidor

**Razão:** como na 3.1, "3 dias" são 4.320 minutos a partir do instante. O vencimento impresso pelo fornecedor é data de calendário: vale até a meia-noite do dia seguinte no relógio do Rio (sem supor horário de verão). A data e a hora da abertura não se digitam: são as do registro. Etiqueta, tela, ZPL e histórico usam o mesmo relógio (`America/Sao_Paulo`).

### 404. 2026-10-23 · ERP 3.4: abrir e imprimir não mexem em saldo, livro, nota nem custo, e valem com o período fechado

**Razão:** abrir uma embalagem registra QUANDO e POR QUEM; a baixa continua sendo a requisição (1.8) e a contagem (1.7). Registrar o lote na nota não muda a nota (nem estoque, nem custo, nem a versão). Como nada disso é dinheiro nem estoque, o período fechado do DRE não trava etiqueta, abertura nem lote (testado).

### 405. 2026-10-23 · ERP 3.4: permissões — nenhuma nova; "imprimir etiquetas" por loja; o lote na nota é de quem lança nota

**Razão:** `etiquetas.imprimir` já estava no catálogo desde a 0.4 (o operador tem): vê, emite, imprime e abre embalagem NA loja (fora dela, 404). O catálogo segue na versão 3 (só saiu o "em breve"). O nível 1 vê, emite e imprime, mas não abre (quem abre assina a etiqueta). O lote do fornecedor: ver = `compras.ver` na loja da nota; registrar e tirar = `compras.lancar` nela. Na tela de abrir, nota e fornecedor do lote só para quem vê compras naquela loja. Nenhuma tela de etiqueta mostra R$ (a cozinha imprime sem ver custo).

### 406. 2026-10-23 · ERP 3.4: o lote do fornecedor é por nota e insumo, opcional, nunca inventado; lido na embalagem quando a nota não diz

**Razão:** a edição da nota troca as linhas, então o lote mora no par (nota, insumo). No recebimento é preciso o código OU o vencimento (lote sem nada não rastreia); fabricação, marca e o resto são opcionais. O mesmo lote duas vezes no mesmo insumo da nota = "já registrado". Tirar só se ninguém abriu embalagem dele. Na hora de abrir, sem lote na lista, a pessoa lê na embalagem (vira um lote de origem "abertura", sem nota) ou marca "lote não informado" (a etiqueta diz NÃO INFORMADO). Pré-preparo não tem lote de fornecedor: a etiqueta dele é a do lote produzido. Não se guarda vencimento no cadastro do insumo. *Rodada 1 (decisão 421):* pré-preparo lançado numa nota não oferece o formulário (a tela diz a frase) e o registro recusa com ela, em vez do erro cru do banco.

### 407. 2026-10-23 · ERP 3.4: o `rastro` do XML (nLote, dFab, dVal, qLote) é sugestão, nunca lançamento

**Razão:** quando a nota veio do XML (F.1b), a tela "Lote e vencimento" mostra o que o fornecedor declarou por item ligado ao insumo, com "Registrar como no XML" (um toque, confirmado pela pessoa). Nada entra sozinho. `sugeridoPeloXml` só é gravado se o código e o vencimento baterem com o XML guardado (o formulário não decide o que é "do XML"). Rastro de item sem insumo ligado aparece à parte.

### 408. 2026-10-23 · ERP 3.4: o ZPL sai do servidor, de um layout único; 203 dpi por padrão; nada é cortado calado

**Razão:** `montarEtiqueta` (puro) desenha a etiqueta em pontos e serve a prévia em SVG, o papel A4 e o ZPL. 60 × 40 mm = 480 × 320 pontos e 60 × 60 = 480 × 480 a 203 dpi (8 pontos/mm, o comum das Zebra de balcão); 300 dpi é opção por computador (escala 1,5). `^CI28` (UTF-8: acentos ficam) e todo texto em `^FH` com `^`, `~` e `_` em hexadecimal; o texto é normalizado (NFC; quebras viram espaço; controle, largura zero, bidi, emoji e símbolos saem; aspas e travessões viram os simples). Produto em destaque, filete, validade maior; nome grande desce para a fonte mínima legível e, se ainda não couber, o formato é recusado com a frase ("use a 60 × 60"); a marca (opcional) é o que sai primeiro. A versão do layout fica gravada na emissão. *Corrigida na rodada 1 (decisão 421):* 300 dpi deixou de ser outro desenho: é o de 203 ampliado (posições, alturas e larguras ×1,5 arredondadas para baixo), então o que cabe e o que sai a 203 é o mesmo a 300 (nada some calado: antes a marca sumia em 56 casos de 120 mil); a embalagem sem prazo diz um termo só, "PRAZO APÓS ABERTURA NÃO INFORMADO" (versão do layout 2). *Corrigida na rodada final (decisões 427 e 428):* a versão do layout é a 1 (a primeira em produção; as mudanças das rodadas aconteceram antes de qualquer emissão real) e cada emissão é desenhada pela versão gravada nela; o sem prazo sai em duas linhas, "PRAZO APÓS ABERTURA" / "NÃO INFORMADO".

### 409. 2026-10-23 · ERP 3.4: Zebra pelo Browser Print do computador, com o pedido gravado antes; sem ele, arquivo .zpl e papel

**Razão:** o navegador fala direto com o aplicativo local da Zebra (`/default`, `/available`, `/write` em http://localhost:9100, ou https://localhost:9101 quando a página é https — os caminhos da própria biblioteca da Zebra, sem copiá-la para o repositório). Estados na tela: procurando, sem aplicativo, sem impressora, pronta, enviando, enviada, falhou. O pedido é gravado ANTES (preparada) e o resultado depois: "enviada" é que o aplicativo aceitou, nunca "impressa"; sem resposta em 15 s é falha com "pode ter saído"; mandar de novo é um pedido novo, por clique, com o aviso de que pode sair repetida (nunca reenvio automático). Arquivo .zpl e papel A4 ficam "arquivo gerado". A impressora escolhida e a resolução ficam no navegador daquele computador (com try/catch). Depende do Rodolfo: instalar o Browser Print no computador da Zebra, aceitar o domínio e imprimir a etiqueta de teste nos dois rolos. *Corrigida na rodada 1 (decisões 418 e 419):* sem resposta em 15 s não é falha: fica "Sem resultado" (pode ter saído); arquivo e papel não tiram da fila; a etiqueta sai de "Esperando a impressora" quando a Zebra aceita ou quando alguém toca em "Já imprimi"; sem Browser Print a tela diz "Sem Zebra neste aparelho"; os erros comuns da Zebra vêm em palavras.

### 410. 2026-10-23 · ERP 3.4: histórico de impressões sem fingir; totais que separam pedido de etiqueta

**Razão:** por loja e período (Hoje, 7 e 30 dias, de/até) e origem (lote produzido, embalagem aberta): cada pedido com primeira ou reimpressão, cópias, caminho, dpi, resultado (com o erro), quem pediu e quem fez ou abriu; 25 por página. Totais: pedidos, etiquetas (a soma das cópias), enviadas à Zebra, arquivo ou papel, falharam e "sem resultado" (a tela fechou antes de confirmar: pode ou não ter saído). O Histórico do parceiro ganha "Etiqueta", "Lote do fornecedor" e "Embalagem aberta" (Emitiu, Abriu, Registrou, Excluiu) e o filtro "Etiquetas". *Corrigida na rodada 1 (decisão 418):* cada pedido pelo nome do caminho (Zebra, Arquivo, Papel), não "primeira/reimpressão"; o total "Arquivo ou papel" deu lugar a "Já imprimi" (cópias que alguém disse que saíram); "Sem resultado" é a Zebra que não respondeu ou a tela que fechou, sem contar o que foi confirmado.

### 411. 2026-10-23 · ERP 3.4: idempotência e concorrência

**Razão:** emissão, abertura, pedido de impressão e lote da nota levam a chave do envio (gerada no servidor para funcionar sem JavaScript e trocada pelo navegador ao montar; depois de gravar, o formulário recomeça com chave nova): a mesma chave devolve o mesmo registro. O código da etiqueta (E + AAMMDD do Rio + sequência do dia no parceiro, como E261023-0007) nasce sob trava do dia e índice único. A emissão lê o lote com FOR SHARE (o estorno espera ou é esperado); o pedido trava a emissão (FOR UPDATE) para a sequência; o resultado só muda uma vez, de "preparada" (gatilho).

### 412. 2026-10-23 · ERP 3.4: até 50 etiquetas por emissão e 50 cópias por pedido; "quanto em cada" não passa do que saiu

**Razão:** a cozinha porciona um lote grande (um pote por porção): 10 (o limite do Kairu) é pouco. Quantas × quanto em cada ≤ o que saiu do lote (a tela recusa ao vivo e o servidor de novo). Quantidade é opcional (sem ela, a etiqueta sai sem quantidade). **Hipótese para o Rodolfo:** 50 serve?

### 413. 2026-10-23 · ERP 3.4: a área Etiquetas e as pontes

**Razão:** área própria com Imprimir (a loja: fila da impressora, lotes concluídos e embalagens abertas dos últimos 7 dias, busca pelo código do lote), Abrir embalagem, Histórico e Impressora (o Browser Print deste computador, com o passo a passo e a etiqueta de teste fictícia, sem gravar nada). Entrada por loja (uma loja vai direto). O lote concluído na Produção ganha "Imprimir etiqueta"; o detalhe da nota ganha "Lote e vencimento". Prévia proporcional ao papel (SVG; a etiqueta é papel branco também no tema escuro); papel A4 em tamanho real com `@page` só daquela página (o bloco de impressão do ERP não muda; o resto da tela usa `ff-nao-imprime`). `VERSAO_DO_ERP` = "Barney ERP · fase 3.4"; não sobra módulo "em breve". Ajuda nova em cada rota (e "Lote e vencimento" em Compras); "Lote" e "Detalhe da nota" ganharam uma seção.

### 414. 2026-10-23 · ERP 3.4: referências Kairu consultadas e o que foi aplicado

**Razão:** pelo MCP Kairu em 23/10/2026: `library:impressao-etiquetas` v1.0.0 (lido inteiro) e `prompt:b3592b7c-e37b-4b1d-bffb-9053848afe28` ("Da Ficha ao Fornecedor", lido inteiro). Aplicado: abas Imprimir/Histórico/Configurar (aqui Impressora); 60 × 40 e 60 × 60 a 203 dpi; ZPL sanitizado com acentos; prévia e ZPL do mesmo layout; nome longo quebra ou diz o formato maior, nunca trunca; snapshot e reimpressão sem recalcular; estados sem "PRINTED" automático e "arquivo gerado" ≠ impressão; pedido gravado antes do envio, idempotência, reenvio consciente com aviso de duplicação; total de pedidos ≠ total de etiquetas; emissor da sessão e quem manipulou separados; emissão não mexe no estoque; validade no servidor no fuso da loja, dias como duração; isolamento por loja no servidor; teste de etiqueta fictícia; busca pelo número do lote (do prompt da comunidade). Adaptado: sem prazo o Kairu bloqueia a emissão — aqui o lote sem validade sai "não informada" e a embalagem sem prazo "prazo não informado" (decisões 401 e 402, pela regra do coordenador de nunca inventar); cópias até 50 (decisão 412); Browser Print pela API local, sem empacotar o SDK. Fora: logo e CNPJ na etiqueta, hash do payload (o retrato regera o mesmo ZPL, testado), estado "confirmada pelo operador", limite de frequência, data de manipulação retroativa e o rastreio de qual lote de insumo entrou no lote produzido (limitação também do prompt da comunidade). *Rodada 1:* o estado "confirmada pelo operador" entrou ("Já imprimi", decisão 418), a pedido da UX.

### 415. 2026-10-23 · ERP 3.4: perguntas para o Rodolfo (não bloqueiam; o padrão adotado está em negrito)

**Razão:** (1) Lote concluído sem validade: imprimir com "VALIDADE NÃO INFORMADA" ou bloquear até a ficha ter prazo? **Imprime e avisa.** (2) Embalagem aberta sem prazo cadastrado: imprimir "PRAZO NÃO INFORMADO" ou bloquear? **Imprime e avisa.** (3) O vencimento vale até o fim do dia no Rio? **Sim.** (4) Até quantas etiquetas e cópias de uma vez? **50.** (5) Quem abre é quem assina; a FlowFoods (nível 1) não abre — de acordo? **Sim.** (6) Registrar o lote na nota é de quem lança nota (`compras.lancar`), e a cozinha só lê o que está na embalagem na hora de abrir — de acordo? **Sim.** (7) A Zebra do Valentin's é de 203 ou 300 dpi, e quais rolos (60 × 40, 60 × 60)? **203 e os dois**, até o teste físico dizer. (8) A etiqueta deve levar o CNPJ ou o logo da casa? **Não nesta fase.** (9) Quer a confirmação "saiu no papel" depois do envio? **Não nesta fase: "enviada" já diz que é só o aplicativo.** *Rodada 1:* (2) o termo ficou "PRAZO APÓS ABERTURA NÃO INFORMADO" (um só, decisão 423); (9) respondida pela UX: **sim, "Já imprimi"** (decisão 418); (10) nova: lote ou embalagem vencida pode imprimir com a autorização do gerente? **Não: não imprime para ninguém** (decisão 417).

### 416. 2026-10-23 · ERP 3.4: o que a prova achou e fez corrigir

**Razão:** (1) a jornada achou: depois de registrar um lote na nota, a tela voltava para ela mesma com o formulário montado e a chave do envio antiga; o segundo lote virava "já registrado". O formulário passou a ter a chave da leitura como `key` (recomeça vazio e com chave nova). (2) A matriz achou links soltos a 15–20 px com toque ("trocar", "Impressora deste computador", o lote na Produção, "Procurar de novo"): 44 px. (3) Com a RLS forçada, mudar a abertura é recusado pela falta de UPDATE do papel do tenant (antes do gatilho): o teste aceita as duas recusas. (4) Lote que chegou vencido aparece com "Venceu: não abra" na nota. *Corrigida na rodada 1 (decisão 423):* (4) o lote que chegou vencido (vence antes da entrada da nota) diz "Chegou vencido: separe e devolva ao fornecedor"; o que venceu depois segue "Venceu: não abra".

### 417. 2026-10-23 · ERP 3.4 (rodada 1): lote produzido vencido não emite nem reimprime — a mesma regra da embalagem aberta

**Razão:** a UX achou o lote produzido vencido emitindo etiqueta com aviso verde e a Zebra liberada, enquanto a embalagem aberta vencida já dizia "não abra". Agora vale para os dois e para todos (operador, gerente, dona, nível 1): venceu = a validade gravada já passou (`venceu`, `validadeEm <= agora`; o vencimento do lote vale até o fim do dia no Rio, decisão 403). O servidor recusa emitir (lote e embalagem), pedir impressão (Zebra, arquivo e papel), desenhar o papel de um pedido antigo e o "Já imprimi" (`bloqueioDaEmissao`, a mesma frase do lote estornado). A tela diz em vermelho **"Este lote venceu em DD/MM às HH:MM: não use. Separe para descarte e avise a gerência."** (embalagem: "Esta embalagem venceu em DD/MM: …"), sem o formulário de emissão e sem o painel de impressão. No painel da loja, o vencido diz "venceu: não use" em vez de "sem etiqueta ainda" e sai de "Esperando a impressora". **Alternativa descartada:** imprimir com autorização do gerente — etiqueta é para usar o produto; vencido não se usa.

### 418. 2026-10-23 · ERP 3.4 (rodada 1): a fila só se esvazia com a Zebra aceitando ou com "Já imprimi"; arquivo e papel não tiram

**Razão:** a UX achou que abrir a tela do papel ou baixar o .zpl (inclusive no tablet sem Zebra) tirava a etiqueta da fila sem nada ter saído. Agora a etiqueta sai de "Esperando a impressora" quando (a) a Zebra aceita um envio ("Enviada à impressora") ou (b) alguém toca em **"Já imprimi"**, que grava QUEM e QUANDO no último pedido ainda sem resultado (arquivo, papel ou Zebra sem resposta): colunas `confirmadaEm`, `confirmadaPorNome` e `confirmadaPorUsuarioId` em `EtiquetaImpressao` (ajuste da migration da 3.4, que ainda não está na master). Uma vez só (de novo = "já feito"); sem pedido antes = "Peça a impressão primeiro"; não muda o resultado (CHECK `EtiquetaImpressao_confirmacao` + gatilho: confirmar e mudar a situação juntos é recusado; depois de confirmado, a Zebra não grava mais resultado nele). O botão aparece no painel de impressão e na tela do papel (depois de imprimir a folha). Sem o Browser Print no aparelho, a tela diz **"Sem Zebra neste aparelho. A etiqueta fica em “Esperando a impressora”: imprima pelo computador da Zebra"** e oferece arquivo e papel como opção, com "depois que sair, toque em Já imprimi". Os pedidos ganharam nome próprio (**Zebra, Arquivo, Papel**) e o selo diz o que aconteceu: Já imprimi, Enviada à impressora, Falhou, Sem resultado, Arquivo baixado, Papel aberto. O nível 1 também confirma (fica no auditLog, `erp_etiqueta_ja_imprimi`). *Corrigida na rodada final (decisão 426):* o "Já imprimi" lê os pedidos travados (a resposta da Zebra que chega junto termina antes e vira "já feito"); o pedido não nasce confirmado e a confirmação não fica no futuro (gatilho).

### 419. 2026-10-23 · ERP 3.4 (rodada 1): Zebra sem resposta é "Sem resposta", não "Falhou"; os erros comuns da Zebra em palavras de cozinha

**Razão:** sem resposta em 15 s a etiqueta pode ter saído; chamar de falha contradizia o "pode ter saído". O pedido fica "Sem resultado" (a tela não grava FALHOU), o título é **"Sem resposta"** e a pessoa confere o papel: saiu = "Já imprimi"; não saiu = "Mandar de novo (pode sair repetida)". Erro que o aplicativo devolve em inglês vira frase (`traduzirErroDaZebra`): sem papel ("Acabou o rolo de etiquetas"), tampa aberta, fita (ribbon), pausada, cabeça quente, desligada; o que não se reconhece aparece como veio, com "A impressora respondeu:".

### 420. 2026-10-23 · ERP 3.4 (rodada 1, Guardião): o banco confere a cópia inteira e o histórico não some

**Razão:** o Guardião forjou em SQL cru, como o papel do tenant, etiquetas que a decisão 401 dizia impossíveis. O gatilho `Etiqueta_origem_confere` agora compara, na etiqueta do lote, a manipulação com a conclusão e quem fez (nome e login) com o lote, e recusa campos da abertura; na etiqueta do item aberto, o lote do fornecedor, a marca, quem abriu (nome e login) e a quantidade com a abertura, e recusa campos do lote produzido. `AberturaDeLote` e `EtiquetaImpressao` recusam DELETE no gatilho (não só pela falta de GRANT: o dono sem RLS também não apaga). O pedido não troca de id, não conclui antes de ser pedido (CHECK `concluidaEm >= solicitadaEm`) e só muda uma vez (o resultado) mais a confirmação. Migration da 3.4 ajustada no lugar (ainda não está na master); o teste da migration roda de novo nos 3 perfis.

### 421. 2026-10-23 · ERP 3.4 (rodada 1, Guardião): a chave do envio é da loja; 300 dpi do desenho de 203; o lote aceita _ : #; pré-preparo numa nota

**Razão:** (M6) a mesma chave de envio usada na Penha, reenviada pela Delivery, devolvia o id da emissão da Penha: `emissaoDaChave` agora confere a loja (outra loja = recusa, sem o id). (M3) a 300 dpi a marca sumia calada em 56 de 120 mil conteúdos que cabiam a 203: o layout de 300 é o de 203 ampliado com arredondamento para baixo (decisão 408 corrigida); varredura de 3.000 casos nos testes, 0 diferença de campos. (M8) lote do XML com `_`, `:` ou `#` era recusado: o código aceita letras, números, espaço e `. / - _ : # , ( ) +` (o ZPL continua seguro: `_` vai em hexadecimal). (M4) pré-preparo sem ficha lançado numa nota dava erro 500 ao registrar lote: a tela não oferece o formulário e diz "Pré-preparo não tem lote de fornecedor: a etiqueta dele vem do lote produzido"; a regra recusa com a mesma frase.

### 422. 2026-10-23 · ERP 3.4 (rodada 1): papel A4 sem folha em branco, com estilo de impressão só da página do papel

**Razão:** 2 cópias saíam em 2 folhas, a segunda em branco (gasta folha adesiva): a altura mínima da tela (`min-h-dvh` do shell) continuava na impressão. A página do papel leva o seu próprio estilo: `@media print { .ff-app:has(.ff-papel-etiquetas) .min-h-dvh { min-height: 0 } .ff-papel-etiquetas { margin-top: 0 } }` — só vale onde há etiquetas de papel; o bloco de impressão do ERP (`tokens.css`) não mudou.

### 423. 2026-10-23 · ERP 3.4 (rodada 1): acabamentos da UX

**Razão:** (UX 4) na nota, o link "Registrar ou ver os lotes" tem 44 px também no tablet e no computador, e o painel diz quantos lotes já estão registrados. (UX 7) nome que não cabe na 60 × 40: a barra diz **"Não cabe: use 60 × 60"** com o botão "Trocar para 60 × 60" (se nem a 60 × 60 cabe, diz). A barra diz "2 etiquetas de 60 × 40 mm", não "2 × 60 × 40 mm". (UX 8) embalagem sem prazo: um termo só, **"Prazo após abertura não informado"**, no selo, na etiqueta e no "Usar até". (UX 9) as barras de ação de emitir e de abrir ficam presas embaixo até o menu lateral aparecer (900 px), também no tablet em pé; na emissão, no celular e no tablet, o painel de impressão vem antes da prévia. (UX 10) aba Impressora: "Siga os passos abaixo" no celular ("ao lado" no computador), e os passos dizem a licença de rede local do Chrome e aceitar o certificado de https://localhost:9101 na primeira vez. (UX 13) lote que chegou vencido na nota: **"Chegou vencido: separe e devolva ao fornecedor."** (UX 12, "Registrar e emitir" num toque na abertura) **ficou de fora:** a emissão pede o tamanho e quantas, e a tela da abertura já abre com o formulário de emissão e a prévia; juntar as duas mexe no formulário de abrir inteiro, não é pequeno. *Rodada final (decisão 428):* o aviso depois de emitir não promete Zebra ("Etiqueta emitida: ela espera a impressora.").

### 424. 2026-10-23 · ERP 3.4 (rodada 1): o que a prova da rodada achou e fez corrigir

**Razão:** (1) o teste da migration da 3.4 nos 3 perfis plantava uma etiqueta de lote sem a manipulação e sem quem fez: o gatilho novo (decisão 420) recusou, como devia; o teste passou a copiar o lote e ganhou os casos forjados (manipulação, quem fez), o DELETE do pedido e da abertura e o "Já imprimi" uma vez só. (2) A matriz da rodada achou, na nota de compra, o link "Ver o estoque" (da 1.6) com 20 px com toque: 44 px, como o dos lotes. (3) O detector do ataque do Guardião para o papel após o estorno olha só se a função devolve algo; ela devolve o porquê, sem conteúdo nem layout (`conteudo` e `layout` nulos), e a tela não desenha etiqueta — o achado está fechado, o detector é que ficou largo.

### 425. 2026-10-23 · ERP 3.4 (rodada final, Guardião): a embalagem aberta SEM prazo vence junto com o lote do fornecedor

**Razão:** o Guardião abriu cebola em seco (sem prazo após abertura), de um lote que vencia no dia: depois da meia-noite a etiqueta ainda emitia, a Zebra e o papel reimprimiam (com "VENC. LOTE" passado), o "Já imprimi" confirmava e a tela dizia "Prazo após abertura não informado" em alerta, não "venceu". A validade gravada é vazia nesse caso (decisão 402: o vencimento não vira validade depois de aberto), e `venceu` só olhava ela. Agora **`limiteDeUso`** = a validade gravada; sem ela, o fim do dia do vencimento do lote no Rio. Vale em todo caminho: `bloqueioDaEmissao` (Zebra, arquivo, papel novo e antigo, "Já imprimi"), `emitirEtiquetaDaAbertura`, o motivo da tela da abertura (vermelho, sem formulário), a fila (fora) e o selo ("Venceu") e o painel ("venceu: não use"). A etiqueta continua sem data de validade (não se inventa prazo); o que muda é que ela deixa de servir quando o lote vence. Testado com o cenário dele: 1 ms antes do fim do dia emite e imprime; 1 h depois tudo recusa, para operador, dona e nível 1.

### 426. 2026-10-23 · ERP 3.4 (rodada final, Guardião): "Já imprimi" e a resposta da Zebra ao mesmo tempo; a confirmação não nasce pronta nem fica no futuro

**Razão:** com o "Já imprimi" e a resposta da Zebra chegando juntos no mesmo pedido, o Guardião viu erro cru (500) em 14 de 20 rodadas: o "Já imprimi" lia os pedidos sem trava e gravava num pedido que acabara de virar "enviada" (o CHECK `EtiquetaImpressao_confirmacao` recusava, corretamente). Agora os pedidos são lidos com `FOR UPDATE`: quem chega depois espera e vê o resultado (a Zebra aceitou = "já feito"); a gravação só vale para o pedido ainda sem resultado e sem confirmação e, se mesmo assim não gravar, a frase é "A impressora respondeu agora mesmo: veja a etiqueta de novo." (12 rodadas no teste, nunca erro cru, nunca "enviada" e "confirmada" juntas). No gatilho: o pedido não nasce com o "Já imprimi" e a hora do "Já imprimi" não fica no futuro (5 min de folga para o relógio da aplicação).

### 427. 2026-10-23 · ERP 3.4 (rodada final, Guardião): a versão do layout é a 1 e o desenho respeita a versão gravada; código morto fora

**Razão:** a emissão grava `versaoDoLayout`, mas o desenho ignorava o número. Como a migration da 3.4 ainda não está na master, nenhuma emissão real existe: as mudanças das rodadas (sem prazo, 300 dpi) são todas da primeira versão, que fica **1**. `DESENHOS` (etiquetas.ts) liga cada versão ao seu desenho e `desenhoDaEmissao` desenha a emissão pela versão dela (prévia, Zebra, arquivo e papel); versão que o sistema não tem não imprime e diz "emita de novo". Mudar o desenho depois = criar a versão 2 AO LADO da 1. `emissaoParaArquivo` (sem uso) saiu.

### 428. 2026-10-23 · ERP 3.4 (rodada final, UX): o sem prazo em duas linhas; o aviso depois de emitir; os cartões do histórico

**Razão:** (UX 4) na 60 × 40, "PRAZO APÓS ABERTURA NÃO INFORMADO" numa linha encostava na borda com Arial (482 de 480 pontos): a etiqueta quebra o mesmo termo em duas linhas, "PRAZO APÓS ABERTURA" / "NÃO INFORMADO" (a tela segue com o termo inteiro); cada parte tem folga mesmo com a estimativa de largura 10 % maior (teste). (UX 5) a tela não sabe se há Zebra no aparelho quando mostra o aviso: ele passou a dizer "Etiqueta emitida: ela espera a impressora." (UX 6) a 1440 os cartões do histórico cortavam o detalhe: detalhes curtos, quatro por linha, e o cartão novo **"Esperando o Já imprimi"** (etiquetas com arquivo baixado ou papel aberto que ninguém confirmou e que a Zebra não recebeu).

### 430. 2026-10-23 · Ponto 4: o portão do GitHub roda a suíte inteira com um Postgres de serviço; falha segura o deploy

**Alternativas:** (a) manter `npm test` sem banco (os testes de isolamento, RLS, concorrência e migration eram PULADOS — 834 no run 39857676462 — e o portão ficava verde); (b) Postgres de serviço no job `portao`, migrations aplicadas do zero e a suíte inteira com `ERP_DB_TESTE`.

**Razão:** (b). É o que o Ponto 4 aprovou: os testes críticos precisam rodar de verdade antes de publicar. O deploy já dependia do `portao` (`needs: portao`), então falha num teste com banco agora segura a publicação sem mexer em proteção de branch (Ponto 18, recusado — não foi tocado). O resumo do job (`GITHUB_STEP_SUMMARY`) mostra aprovados e pulados; os pulados são as variantes que pedem um dono NÃO superusuário com FORCE RLS (o usuário do serviço é superusuário) e continuam a rodar à mão (docs/ERP.md "Provar o isolamento"): não executado não é aprovado. Custo: o portão passa de ~3 para ~15 minutos (a suíte inteira levou 655 s na simulação local: 136 arquivos, 2.709 testes, 0 falhas). O CI usa Node 22, o mesmo da imagem de produção, e confere que o `psql` existe (sem ele, os testes de migration seriam pulados calados).

### 431. 2026-10-23 · Ponto 20: serviço `migrar` de uma vez só; `web` e `worker` só sobem depois da migration concluída

**Alternativas:** (a) a migration no comando do `web` (como era: o `worker` subia em paralelo, sem esperar, e podia rodar sobre estrutura antiga); (b) um serviço `migrar` (mesma imagem) com `restart: 'no'`, do qual `web` e `worker` dependem com `service_completed_successfully`.

**Razão:** (b). Nenhum processo opera sobre estrutura incompatível. Migration que falha = web e worker não sobem e o site fica FORA até resolver: num deploy com código novo o Compose recria web e worker antes de esperar o `migrar` (conferido no código do Compose v2 pelo revisor). A disponibilidade é a mesma de antes (o `web` ficava reiniciando em laço), mas agora nada roda sobre estrutura pela metade e o motivo fica no log do `migrar`. Para destravar é preciso marcar a tentativa como desfeita (`prisma migrate resolve --rolled-back <nome>`), senão todo `migrate deploy` para com P3009, inclusive o rollback do Dokploy — passo a passo em docs/RUNBOOK.md 1.2. A migration saiu do comando do `web` (uma fonte só). Mesma imagem do `web`: o build é o mesmo (camadas em cache). O conferidor roda com tempo máximo de 120 s, para não pendurar o deploy com o site parado.

### 432. 2026-10-23 · Ponto 15: o conferidor roda sozinho depois da migration, só registra e não bloqueia

**Razão:** o `migrar` roda `npm run erp:conferir-migracao` depois da migration. Pendência em dado antigo (CHECK que ficou `NOT VALID`, índice que faltou) sai no log com a frase "ATENÇÃO: a conferência pós-migration listou pendências"; nada é apagado, convertido ou corrigido sozinho, e o site sobe (o Ponto 15 aprovou conferir e registrar, não reparar nem derrubar). Erro ao conferir (código 2) também não bloqueia: a migration já terminou bem. O que fazer com cada pendência está em docs/RUNBOOK.md.


### 433. 2026-10-24 · Prioridade nº 1 (23/10): ajuda por ponto, em card flutuante, junto do campo — evolução da 0.6, não outro sistema

**Alternativas:** (a) manter o texto didático fixo embaixo dos campos; (b) um card genérico por tela; (c) pontos de ajuda junto de cada campo/seção, abrindo um card flutuante único, com o conteúdo no mesmo registro da 0.6 (`ajuda-textos.ts`, campo `pontos` da entrada da tela).

**Razão:** (c), como Rodolfo pediu: menos texto fixo, ajuda perto do que explica, ler/fechar/reabrir quando quiser. Uma ajuda aberta por vez (abrir outra troca o conteúdo). Abre sozinha na 1ª visita ao contexto e volta a ficar elegível 7 dias depois da última abertura automática (semanal, confirmado em 23/10). **No máximo uma abertura automática por visita à tela**, na ordem em que os pontos aparecem: com cinco pontos elegíveis, cada visita mostra um, sem fila de popups. Não abre sozinha enquanto a caixa "Como funciona" da tela ou a gaveta estão abertas, nem com as dicas desligadas, nem no nível 1. X/Escape dispensa agora; "Não mostrar novamente" corta a abertura automática; o botão do campo abre sempre. Abertura automática não rouba o foco nem rola a página; abertura manual leva o foco ao card, sobe a página se o card cobrir o campo (celular/tablet em pé) e devolve o foco ao botão ao fechar. Card não modal; "Ver passo a passo" só aparece quando há seção correspondente na gaveta; não há botão de vídeo (não existe vídeo). A caixa "Como funciona" por tela continua como estava (decisões 110–113).

### 434. 2026-10-24 · Onde mora o "já viu" dos pontos: coluna `pontos` na preferência da pessoa; o servidor decide o dia

**Razão:** é preferência da PESSOA (decisão 112), não dado do parceiro: coluna aditiva `PreferenciaErp.pontos` (fora do tenant, sem GRANT do `erp_tenant`, só `credenciais.ts` grava), itens `chave.ponto=DIA` ou `chave.ponto=x`, um por ponto, teto de 300 com CHECK no banco, gravação atômica (duas abas não perdem nada). O DIA é o dia corrido no horário de Brasília calculado no servidor (`diaDe`), e o layout manda o mesmo `hoje` para a tela: o relógio do aparelho não decide nada. Lista branca: só ponto que existe no registro. "Não mostrar novamente" não é desfeito por um "visto" de aba antiga. "Mostrar as dicas de novo" (Seu acesso) zera também os pontos. Os pontos ficam FORA do `ajuda.lock.json`: mudar um ponto não faz a caixa da tela voltar com "MUDOU" para quem já tinha fechado — o ponto tem o ciclo semanal dele.

### 435. 2026-10-24 · O que sai da tela e o que fica: indispensável continua à vista

**Razão:** saíram para os pontos as explicações longas de Cadastrar insumo (tipo × categoria × conservação, marca, conservação, prazo após abertura, unidade/embalagem/custo) e de Montar a ficha (prato × pré-preparo, descrição comercial, foto, rendimento, etapas). Ficam na tela: rótulos, obrigatório, unidades, erros, alertas, a linha curta do tipo, a categoria sugerida, os formatos da foto ("JPG, PNG ou WebP.") e "Não é a data de vencimento impressa no lote" — essa distinção foi correção prioritária e não pode depender de abrir ajuda. Componente compartilhado em tela sem o ponto (ex.: Embalagem de compra) mantém o texto antigo (`useTemPonto`). Corrigido no caminho: o texto dizia que lote e abertura "ainda não existem no ERP" — existem desde a 3.4 (recebimento e etiquetas). Um teste reprova `<PontoDeAjuda ponto="...">` sem texto no registro.

### 436. 2026-10-24 · Compose: a imagem do app é construída uma vez por deploy (`web` builda; `migrar` e `worker` reutilizam)

**Razão:** os três serviços tinham `build:` do mesmo Dockerfile. No Docker 29/Compose 5.6 o BuildKit já reaproveitava as camadas (o passo pesado rodava uma vez — testado), então não houve três compilações do Next nem relação com a queda da VPS de 23/10. A mudança garante isso em qualquer versão e deixa uma imagem só por deploy (`flowfoods-web:local`, `pull_policy: never` nos outros dois). Depois do 1º deploy, as três tags antigas ficam presas na última versão: `docker image rm` nelas libera o espaço (docs/RUNBOOK.md).

### 437. 2026-10-24 · N.1: custo médio ponderado por LOJA, prospectivo, ligado loja por loja pela FlowFoods

**Alternativas:** (a) trocar o método de todas as lojas na migration; (b) recalcular o histórico pela média; (c) marco por loja (`Loja.custoMedioDesde`), gravado só quando a FlowFoods liga, valendo dali para a frente.

**Razão:** (c), como a decisão de Rodolfo de 23/10 pede: método prospectivo, períodos fechados intactos. Nada muda em produção até alguém ligar. O marco mora na Loja (o papel `erp_tenant` não lê `ParceiroFlow`). A tela "Custo médio por loja" é só do nível 1 e mostra o impacto antes (valor do livro, valor pela regra antiga, diferença e alertas: valor negativo, resíduo, sem custo, sem referência). Ligar é idempotente, trava a loja (FOR UPDATE), grava a diferença de base (`custoMedioPonteCentavos`) e o antes/depois no histórico. Não existe desligar: o livro só anda para a frente.

### 438. 2026-10-24 · N.1: as regras da média (o que vale cada movimento)

**Razão:** com a loja ligada, `gravarMovimentos` decide o valor e grava o método (`MovimentoEstoque.valorMetodo`): entrada com valor informado = `INFORMADO` (frete elegível já dentro); saída e sobra de contagem = `MEDIA_LOJA`; a saída que leva o saldo inteiro leva o valor inteiro (nada de centavo com quantidade zero) e o excesso além de zero vai pela mesma média; estorno = valor do original (`ESTORNO`), nunca a média de hoje; saldo zerado ou negativo = `REFERENCIA` (o último preço da rede, só como referência). Conta em inteiros (BigInt), metade se afasta do zero, nunca divide por zero. Loja sem marco grava `valorMetodo` nulo e segue exatamente como antes.

### 439. 2026-10-24 · N.1: custo desconhecido não é zero

**Razão:** abertura de insumo sem preço entra com quantidade e SEM valor (`SEM_CUSTO`) e o saldo fica `valorIncompleto`; saídas desse saldo também ficam sem valor; lote de produção com insumo sem custo entra com o valor conhecido e o saldo do pré-preparo fica incompleto. Uma compra com custo não "conserta" sozinha a parte desconhecida; o incompleto só apaga quando a quantidade chega a zero. No fechamento, o retrato do item incompleto é nulo e entra em `itensSemPreco`: o CMV não fica artificialmente baixo.

### 440. 2026-10-24 · N.1: a ficha técnica e a precificação continuam no último preço da rede; o período que atravessa a troca avisa

**Razão:** a decisão de 23/10 manda o último preço da rede ficar como referência para precificar; só estoque, saídas, retratos e CMV real passam à média da loja. O DRE do período em que uma loja ligou mostra um aviso com a loja, o dia da troca e a diferença de base, dizendo que ela não é perda nem ganho de mercadoria (o estoque inicial veio pela regra antiga e o final pela nova). O dia da troca é o de Brasília.

### 441. 2026-10-24 · F4: filtro da lista de fichas pelo farol do CMV num canal, contado no servidor sobre a lista inteira

**Alternativas:** (a) filtrar só a página que já veio (50 linhas); (b) gravar o status do CMV numa coluna; (c) calcular o CMV de todos os pratos que passam nos outros filtros e paginar depois.

**Razão:** (c). O CMV é calculado na hora e nunca gravado (decisões da N.2); uma coluna ficaria velha a cada compra. Filtrar só a página mentiria no total. Um valor só na URL (`cmv=IFOOD-acima`), canal e farol de listas fechadas. Só quem vê preços (`precos.ver`) filtra: para os outros o parâmetro é ignorado no servidor e o seletor nem aparece, para que o farol não vaze pela contagem do que volta. O filtro só traz pratos (pré-preparo não tem preço de venda).

### 442. 2026-10-24 · F4: o item da ficha é escolhido digitando, pelo nome ou pela categoria

**Alternativas:** (a) manter a lista suspensa com todos os insumos em ordem alfabética; (b) um filtro de categoria separado antes da lista; (c) um campo de busca que acha pelo nome ou pela categoria e mostra a lista agrupada por categoria.

**Razão:** (c). Com centenas de insumos a lista suspensa obriga a rolar; digitar "frango" ou "proteína" resolve em uma tecla. Pré-preparos primeiro, depois as categorias na ordem da casa, insumo sem categoria no fim ("Sem categoria"). Sem acento e sem caixa; cada palavra precisa aparecer no nome ou na categoria. Teclado: setas, Enter escolhe, Esc fecha; toque com linhas de 44 px. O valor segue no mesmo campo (`item_insumo`): o servidor, o rascunho e as regras de gravação não mudaram. Até 200 opções na lista, com aviso para digitar mais.

### 443. 2026-10-24 · F4: caneta e lixeira na lista de fichas; a lixeira desativa, nunca apaga

**Alternativas:** (a) só o detalhe (como era); (b) lixeira que exclui de vez quando não há vínculo, como nos insumos (L.1); (c) caneta para a edição que já existia e lixeira que leva a uma tela mostrando onde a ficha é usada e oferece desativar.

**Razão:** (c). O plano proíbe inventar exclusão de ficha sem especificação própria (há produção, estoque e histórico ligados): a lixeira reaproveita a desativação que já existia (`mudarSituacaoFicha`), com o servidor conferindo permissão de novo. A tela de remover lista outras fichas que usam, produtos de venda, produções, listas do dia, requisições e o item de estoque produzido (com saldo). Ficha desativada não mostra caneta: reativa no detalhe. Concluir volta para a lista como estava (só os filtros que a lista conhece sobrevivem) com o aviso "Ficha desativada" e os atalhos "Ver a ficha" e "Ver as desativadas". No celular a caneta e a lixeira ficam fora do link do cartão, empilhadas, com 44 px.

### 444. 2026-10-24 · F4: "Consumo imediato" é uma marcação da ficha, não uma quinta conservação nem um prazo

**Alternativas:** (a) uma quinta opção em conservação; (b) um prazo curto fixo (ex.: 2 horas); (c) uma marcação própria, que só convive com a validade não informada.

**Razão:** (c), como o plano pede ("não deve virar quinta condição física ou duração inventada"). `FichaTecnica.consumoImediato` com CHECK no banco: marcada, nenhuma conservação nem prazo. No formulário, marcar tira da tela os lugares de guarda; enviar as duas coisas é recusado com a frase, sem escolher uma delas sozinho. Planilha sem a coluna mantém o que a ficha tem (como a validade). Detalhe, impressão e lista dizem "Consumo imediato" em vez de "Validade não informada"; o histórico registra a mudança. Produção: o lote concluído fotografa a marca (`OrdemProducao.consumoImediato`, imutável depois de concluído); a lista de lotes diz "Consumo imediato" sem tom de alerta e a etiqueta imprime "NÃO FICA GUARDADO" e "CONSUMO IMEDIATO" no lugar de "CONSERVAÇÃO/VALIDADE NÃO INFORMADA". Lote concluído antes da marcação continua como foi. Migration só aditiva (`20261113000000_erp_consumo_imediato`).

### 445. 2026-10-24 · F4: fotos de apoio na própria ficha; a principal continua sendo a foto de sempre

**Alternativas:** (a) uma tabela nova de fotos (com RLS, permissões e conferência próprias); (b) uma lista na ficha (`FichaTecnica.fotosApoio`, até 8, com legenda e ordem), com a principal seguindo em `fotoArquivo`.

**Razão:** (b). Nada do acervo precisa ser migrado ou reenviado: a foto de hoje já é a principal. A lista na ficha herda a trava de versão da ficha, então duas telas ou um envio atrasado dão conflito, nunca trocam a capa nem devolvem uma escolha antiga (pedido do plano). Regras: foto nova entra como apoio (nada vira capa pela ordem do envio); "Tornar principal" é escolha explícita e a capa antiga fica no lugar, como apoio; tirar a principal exige dizer a substituta ou "ficar sem principal" e nunca apaga as de apoio; o arquivo só sai do disco depois que a gravação fechou. Câmera ("Tirar foto") e galeria, redesenho no navegador e a mesma rota de envio da foto principal. A rota da foto serve a de apoio só se ela estiver na lista da própria ficha (`?apoio=`). Detalhe mostra as de apoio em miniatura; o histórico registra as mudanças. **Fica pendente:** o recorte opcional (o plano o trata como extensão) e as fotos de apoio na impressão.

### 446. 2026-10-24 · F4: categorias num painel ao lado da lista de insumos; trocar a categoria de vários na própria lista; Categorias e Classificar saem do menu

**Alternativas:** (a) manter as abas Insumos, Categorias e Classificar (rejeitado por Rodolfo: reproduz a experiência atual); (b) a lista como lugar único, com as categorias num painel lateral sob demanda e a troca de categoria pelos marcados.

**Razão:** (b), como o plano pede. O botão "Categorias", junto dos filtros, abre o painel por cima da lista: cada categoria com a situação e quantos insumos tem (o número filtra a lista) e, para quem gere categorias (`insumos.categorias`), criar, renomear, reordenar, desativar e excluir só sem uso — os mesmos formulários e regras da tela de Categorias. Cada ação volta para a lista como estava (só os filtros que a lista conhece sobrevivem), com o painel aberto e a frase do feito; fechar (X, Esc ou fora) não mexe em filtro nem página. Na lista, quem edita insumos (`insumos.editar`) marca insumos desta página e vê a barra "Alterar categoria": escolhe o destino, revisa o resumo ("1 em Proteína, 1 em Laticínios → Hortifruti") e confirma; a regra é a mesma da edição em lote da fila (até 200, histórico por insumo, "escolhida por uma pessoa", não mexe no que outra pessoa trocou no mesmo instante). A marcação vale só para a página (dito na barra) e some depois de aplicar. Categorias e Classificar saíram do menu; as páginas continuam no ar (links antigos e a classificação assistida pelo aviso e pelo painel). Não ampliou permissão nenhuma.

### 447. 2026-10-24 · F5 (1ª parte): estado em voo em todo botão que grava; filete de carregamento na navegação; foto de apoio só depois de confirmar

**Razão:** inventário dos botões de envio: os que gravavam sem estado (dicas, reabrir dicas, sair em três lugares, escolher parceiro) passam a usar `BotaoEnviar` ou o novo `EnvioComEstado` (mesmo comportamento para botões fora do design system: desabilita, `aria-busy`, troca o texto). Os demais envios crus são filtros GET (navegação) ou ações otimistas da ajuda, que respondem na hora. Navegação e filtros ganham um filete no topo que só aparece se a troca passar de 150 ms (sem espera artificial), some quando a tela chega e diz "Carregando…" ao leitor de tela; não diz "salvo". A foto de apoio agora mostra a prévia e só é enviada em "Pôr na ficha" (o plano pede envio após confirmação explícita).

### 448. 2026-10-24 · F5 (2ª parte): inventário de responsividade por varredura automática, com os limites ditos

**Razão:** o plano pede inventário com evidência, sem declarar cobertura global por um teste só. Varredura de 220 telas do ERP (nível 1 dentro do parceiro de teste) em 390, 820, 1180 e 1440 px: nenhuma com erro, nenhuma com rolagem lateral da página. Resultado e limites em `docs/UX-INVENTARIO.md` (teto de 220 telas; não mede legibilidade, teclado virtual, zoom nem toque real; teste com pessoas reais pendente).

### 449. 2026-10-24 · Reorganização visual: a explicação da tela deixa de ser texto fixo e vira o card flutuante dos pontos

**Alternativas:** (a) manter a caixa "Como funciona" aberta embaixo do título até a pessoa fechar (0.6); (b) a caixa vira uma linha discreta "Como funciona esta tela" que abre o mesmo card dos pontos, com a regra de 1ª visita e 7 dias.

**Razão:** (b). Decisão de Rodolfo de 24/10: o padrão de pop-ups vale para todo o portal, especialmente o Parceiro Flow, e o texto didático fixo é o que polui. A linha cobre as 89 telas de uma vez. A explicação da tela é o ponto reservado `tela` (id "chave.tela"): abre sozinha na 1ª visita e de novo 7 dias depois enquanto a caixa valer; uma abertura automática por visita, e a da tela vem primeiro (é a primeira na tela). X/Escape/tocar fora dispensa agora; "Não mostrar novamente" é o mesmo "fechar" da caixa por versão do texto (se o texto mudar, volta com "Mudou"). A pergunta da 1ª vez ("manter ou desligar as dicas") vai dentro do card. Sem JavaScript, a linha é um `<details>` que abre ali mesmo, com os mesmos formulários. Nível 1: só a abertura manual. A lista branca do servidor aceita "chave.tela" para toda entrada; nenhum ponto do registro pode se chamar `tela` (lint).

### 450. 2026-10-24 · Véu vermelho clarinho e translúcido com a ajuda aberta; tocar fora fecha

**Razão:** decisão visual de Rodolfo de 24/10. Token `--ff-veu-ajuda` (claro: vermelho da marca a 10%; escuro: 14%), no card e no fundo da gaveta da ajuda (que antes era cinza 55%). O véu é só desenho: não segura clique nem foco, então a página continua usável e o contexto à vista; um clique fora do card (não rolagem) fecha a ajuda e segue para onde foi dado; clicar em outro botão de ajuda troca o conteúdo. Não é sinal de erro. Intensidade conferida em captura nos temas claro e escuro; aparelho real fica para a validação com Rodolfo.

### 451. 2026-10-24 · "Onde é usado" no detalhe do insumo e o alcance no editar

**Razão:** critério 4 da revisão iFood (objeto compartilhado deixa claro onde é usado antes da mudança) e jornada insumo → ficha. O detalhe ganha o painel com as fichas que levam o insumo (quantidade na receita) e os pratos que o usam como embalagem de um canal, cada uma com link; ativas primeiro; até 200 linhas por origem, com o total. Sem custo nem preço (aparece para quem vê fichas, inclusive a cozinha). O editar mostra "Usado em N fichas técnicas: mudar a embalagem ou o custo muda o custo delas ao salvar; o preço de venda escolhido não muda sozinho". Só leitura, no cliente do parceiro (teste de isolamento com banco).

### 452. 2026-10-24 · Um nome por conceito e larguras do tablet

**Razão:** QA-06 e QA-03 do Notion. "Fichas técnicas" em aba, título e ajuda (produto é a ficha que se vende); "Áreas da Rede" também no menu do nível 1. Precificação: a coluna "Últimas alterações" só vai ao lado a partir de 1280 px (a 1024 ela espremia a tabela e as metas). Seletor de visão: "Rede" curto até 1280 px, para não sumir atrás da trilha. Na lista de insumos do celular, Editar e Remover ficam discretos (sem borda, com texto e 44 px de toque). A reorganização do menu em entradas por tarefa fica como proposta em `docs/NAVEGACAO.md`, para validar com operador e gestor antes de mudar.

### 453. 2026-10-24 · Gráficos em SVG próprio, com as regras do guia de visualização e as cores dos canais validadas

**Alternativas:** (a) biblioteca de gráficos (Recharts, Chart.js); (b) componente próprio em SVG, como o farol do DRE.

**Razão:** (b). O ERP não tinha nenhum gráfico (achado da análise da Nina). Uma biblioteca traria peso e um visual que não é o FlowFoods. `GraficoDeColunas` (ui/grafico-colunas.tsx): colunas empilhadas de até 24 px, ponta de cima arredondada, 2 px de vão entre as partes, um eixo só com marcas redondas, legenda com duas séries ou mais, dica ao passar o mouse ou com as setas (todas as séries do dia), e "Ver em tabela" com os mesmos números. Dia sem lançamento não é zero: fica vazio e a falta aparece na base, com a palavra na dica e na tabela. Cores dos canais (Loja, Delivery, iFood) em tokens `--ff-serie-1..3`, ordem fixa, validadas pelo script do guia (faixa de claridade, croma, separação para daltonismo, contraste) no claro (#2563A8, #0E9F6E, #C2410C) e no escuro (#4A86D0, #129C6E, #D9602A). O vermelho da marca não vira cor de série.

### 454. 2026-10-24 · Faturamento por dia, saúde do cardápio e início de trabalho

**Razão:** padrões da Nina aplicados ao que o ERP já calcula, sem conta nova. (1) Faturamento: gráfico do mês por dia e canal, da mesma leitura do calendário (loja ou rede), com o maior dia e os dias com falta no subtítulo. (2) Fichas: painel "Saúde do cardápio" para quem vê preços, na lista sem filtro — por canal, barra dentro / acima / sem dados com as palavras e o atalho para a lista filtrada; à direita, pratos prontos para o preço ("x de y", pronto = CMV calculado em todo canal que o prato vende) e o que falta em passos numerados, na ordem custo → meta → preço. A célula de canal sem CMV passa a dizer só o que falta primeiro (em vez de repetir quatro linhas). (3) Início: faixa de indicadores (faturamento do mês, pratos prontos, lojas com estoque aberto) e "O que precisa de você", cada bloco só com a permissão dele; o operador recebe só o estoque, sem valor em reais (teste com banco).

### 455. 2026-10-24 · Barras horizontais em CMV por categoria, Compras do período e Produção

**Alternativas:** (a) o mesmo gráfico de colunas; (b) barras horizontais com o valor escrito, sem JavaScript.

**Razão:** (b). Categoria e fornecedor têm nome comprido e a pergunta é "quem pesa mais": barra deitada, em ordem, com o nome à esquerda e o valor à direita (no celular, a barra desce para baixo do nome). `BarrasHorizontais` (ui/barras-horizontais.tsx): 14 px, ponta de dado arredondada, uma série (`--ff-serie-1`), resto em cinza, traço de 2 px para a meta com legenda; a tabela de cada tela continua com todos os números. (1) CMV por categoria: realizado × meta em % da receita, da maior para a menor, cada barra leva à linha da tabela; "a classificar" em cinza e sem meta; a cor do farol continua só no farol. (2) Compras do período: para onde foi o dinheiro por fornecedor e por categoria (itens + frete, em R$, a mesma soma dos indicadores; as seis maiores e "outros"), só nas lançadas e só o lado com dois ou mais; cada barra abre as linhas. (3) Produção: rendimento por preparo (produzido ÷ planejado de todos os lotes concluídos, o traço é 100%), em ordem alfabética e sem pessoa, para manter a regra dos indicadores sem ranking (decisão da 3.3).

### 456. 2026-10-24 · Jornada piloto percorrida: rascunho lido uma vez e o insumo criado entra na receita

**Achado:** percorrendo a jornada piloto do roteiro (insumo → onde é usado → ficha nova → "Insumo que falta: cadastrar" → volta → salvar → reabrir → onde é usado → operador) no app local, a ficha voltava vazia depois de cadastrar o insumo. O rascunho era lido e apagado num efeito que o React, no modo estrito do desenvolvimento, roda duas vezes: a segunda rodada achava o armazenamento vazio e sobrescrevia o que a primeira recuperou. Em produção o efeito roda uma vez, mas a leitura não pode depender disso.

**Razão:** (1) `useRascunhoDaTela` guarda num ref o que leu: a leitura e o descarte acontecem uma vez por visita, qualquer que seja o número de rodadas do efeito; vale para ficha, nota e embalagens. (2) `colocarInsumoCriado` (ficha-campos.ts, puro, com teste): o insumo cadastrado a partir da ficha vai para a primeira linha vazia ou, sem linha vazia, para uma linha nova (até o limite de itens); já presente, nada muda; a quantidade fica para a pessoa. Prova: roteiro no navegador a 1440 e 390 com Dona e Operador, passos 1–9 aprovados (nome e itens recuperados, insumo novo na linha 2, ficha salva e reaberta com 2 itens, "Onde é usado" lista a ficha, operador abre a ficha sem R$).

### 457. 2026-10-24 · E4 compras: jornada da nota percorrida; o insumo criado entra na nota como na ficha

**Achado:** percorrendo lançar nota → "Fornecedor novo: cadastrar" → "Insumo que falta: cadastrar" → lançar → Compras do período → Gerente de uma loja, a nota tinha a mesma lacuna da ficha: o insumo criado só entrava se houvesse linha vazia. **Razão:** `colocarInsumoCriado` passa a ser genérico (o campo da linha é parâmetro) e serve à ficha (`escolha`) e à nota (`insumoId`, embalagem padrão); quantidade e valor continuam com a pessoa. O resto da jornada já estava certo e foi comprovado: fornecedor e insumo voltam escolhidos, número, loja e itens recuperados, total errado barrado com a diferença escrita, nota lançada no relatório e no painel "Para onde foi o dinheiro" com a soma batendo; o Gerente só oferece a loja dele, não vê a nota de outra loja nas linhas nem pedindo a loja na URL, e o endereço direto da nota responde 404.

### 458. 2026-10-24 · E4 estoque: jornada percorrida; campo "Solto" mais largo no celular; pergunta do R$ do operador segue aberta

**Prova:** no app local, Dona, Gerente da Vila da Penha e Operador. Abrir o estoque → contagem de abertura (20 itens, números salvos sozinhos e mantidos ao recarregar) → conferir → concluir ("Estoque aberto") → nota lançada na loja entra no saldo (caixa kraft 300 → 400 un, custo atualizado pelo preço novo) → Operador pede a requisição → Gerente entrega e dá baixa (400 → 350 un, "a baixa entrou no livro") → Consumo e conciliação fecha (saldo inicial 0, ajustes +300 da abertura, compras +100, uso −50, saldo final 350), sem R$ para o Operador. A abertura da outra loja foi feita inteira pelo celular (390, toque), sem rolagem lateral.

**Mudança:** no celular, nos itens em kg ou L com embalagem, a coluna "Solto" divide espaço com o seletor kg/g e ficava com uns 50 px; agora tem 1,6 vez a largura de "Fechadas" (88 px a 390). Só layout.

**Não mudou (decisão de negócio):** a tela do estoque da loja mostra custo e valor do saldo a quem tem `estoque.ver`, inclusive o Operador, enquanto o Consumo esconde o R$ de quem não tem `compras.ver`. É a pergunta 2 da decisão 397, ainda sem resposta do Rodolfo; esconder é ajuste pequeno (mesma régua do Consumo) e fica pronto para quando ele decidir.

### 459. 2026-10-24 · O operador não recebe R$ nas telas de estoque (resposta à pergunta 2 da decisão 397)

**Decisão:** Rodolfo delegou ("não me pergunte mais, só siga os planos"); aplicada a regra que o projeto já seguia na produção (3.2), na lista do dia e no Consumo: R$ do estoque só para quem tem `compras.ver` na loja. **Onde:** estoque da loja (cartões "Valor em estoque" e "Na abertura", colunas de custo e valor, valor dos movimentos do livro), visão geral (coluna e total, todo-ou-nada), saldo do insumo por loja, cobertura do período (a barra fica, sem os R$), período (valor do que falta contar, estoque final, tolerância), conferência da abertura e da contagem (diferença em quantidade e "confira", sem R$). Na loja e na visão geral o valor nem é lido no servidor; o teste com banco confere que nenhum valor sai para o operador (nem no JSON da tela) e que a dona continua vendo tudo. O nível 1 vê sempre. Ajuda das duas telas com a frase do valor só para `compras.ver` (versão 2). **Reverter:** trocar a régua nas leituras (`verValores`) e nas páginas; nada no banco muda.


### 460. 2026-10-25 · O operador não recebe R$ na produção nem na requisição do lote (a régua da 459, estendida)

**Decisão:** regra de Rodolfo (24/10: "Operador nunca recebe R$", só com `compras.ver` na loja; "não me pergunte mais, só siga os planos") aplicada à jornada 3. Resolve a pendência (7) da Herança da 3.3: o Operador padrão tem `insumos.ver` ("Ver insumos e custos") e por isso via o custo do lote no Concluir, no lote e no Histórico da produção. **Régua única da produção:** `veCustosDaProducao(alcance, lojaId)` (`producao.ts`) = `insumos.ver` E `compras.ver` na loja; o nível 1 vê sempre. **Onde:** lote (custo, custo por unidade, previsto, o que a diferença custou, valor de cada insumo e do livro), Concluir (custo ao vivo), Histórico da produção (coluna de custo), histórico do lote e da lista (os campos de custo saem pelo `semCustoDaProducao`), lista do dia (compra estimada). **Achado do fiscal, incluído:** a requisição do lote, que o Operador abre pelo lote ("Abrir a requisição"), mostrava o valor de cada saída no livro, e a soma é o custo do lote. `obterRequisicao` passa a seguir a régua do estoque (459): sem `compras.ver` na loja, o custo de referência nem é lido, o valor das saídas sai zerado e `porUnidade` vai `null` (vale também para quem entrega ou devolve sem ver compras: os formulários do navegador não usavam o campo). Histórico geral (`/erp/historico`): o custo do lote só com `insumos.ver` E `compras.ver`. **Mudança de contrato da 226:** a lista do dia aceitava `insumos.ver` com (definir a lista OU ver compras OU lançar nota); agora só `insumos.ver` com `compras.ver` na loja. Dona e Gerente (perfis base) não mudam; perde o estimado só perfil próprio que define a lista ou lança nota sem ver compras. Ajuda: blocos de custo do lote, do Concluir e do Histórico (e o da compra estimada na lista) passam de `insumos.ver` para `compras.ver` (versões: lote 4, concluir 3, histórico da loja 2, lista da loja 4). **Prova:** testes com banco (operador sem valor no dado do servidor e no HTML do lote, do Concluir, do Histórico, da lista e da requisição; gerente e dona com o valor; perfil da rede sem compras sem R$ no histórico geral) e mutantes (voltar a régua para só `insumos.ver` derruba 4 arquivos; o do histórico geral derruba o teste dele). **Reverter:** trocar o corpo de `veCustosDaProducao`, o `verValores` de `obterRequisicao` e o `verCustos` de `/erp/historico`; nada no banco muda.

### 461. 2026-10-25 · E4 produção: jornada percorrida; o cabeçalho a 1024 não passa da tela (botões fixos, trilha cede)

**Prova:** jornada 3 no app local com Dona, Gerente e dois Operadores (lista do dia → gerar → pegar em Tarefas → entregar a requisição do lote → concluir com rendimento, inclusive o motivo fora de ±10% recusado pelo servidor → etiqueta do lote sem nova baixa → histórico → indicadores com rendimento por preparo de dado real), registro em docs/ERP.md (E4 · produção). Matriz de 396 telas (11 × 6 tamanhos × 2 temas × 3 perfis). **Achado:** a 1024 px, com trilha de 6 níveis (etiqueta emitida, lote, requisição), os dois lados do cabeçalho encolhiam juntos e os botões da direita não cabiam: o menu da pessoa passava da tela (2 px com o Operador, até 86 px com a Dona, 17 px a 1180 na etiqueta). O inventário F5 não media 1024. **Mudança (só layout, `Shell.tsx`):** (1) a partir de 1024 px (`lg`) o grupo da direita não encolhe; quem cede é a trilha; (2) os níveis do meio da trilha viram "…" abaixo de 1280 px (antes, 1024), para a trilha ficar "Início › … › pai › tela" no tablet deitado e no notebook pequeno, em vez de "Et… › Im… › Vil…"; (3) a trilha recorta na própria caixa (`overflow-x-clip`): no painel do nível 1 a 1024, com dois seletores, ela fica curta e nunca passa por baixo dos botões; (4) revisão de UX: sem espaço, o nome da tela atual é o último a encolher (os níveis de cima cedem três vezes mais rápido) e o atalho "Ctrl K" ao lado de Buscar só aparece a partir de 1280 px. Matriz reduzida depois dos ajustes (1024 e 1180 × 2 temas × 3 perfis = 132 telas) e o nível 1 a 1024, 1180 e 1440: sem rolagem lateral e sem sobreposição. **Reverter:** tirar `lg:shrink-0`, `overflow-x-clip` e `shrink-[3]`, voltar `xl:` para `lg:` na trilha e no atalho.

### 462. 2026-10-25 · E4 produção, acabamento: o estado escrito onde a cozinha olha, a etiqueta a um toque e as Tarefas que se atualizam

**Fonte:** revisão de UX independente da jornada 3 (decisão 461: aprovado com ressalvas, 7 "deveria"). Regra mais próxima aplicada: "estado legível, não só por cor" e "cada jornada mantém seu estado e possui retorno" (COMEÇAR AQUI, seções 7 e 10). **Mudanças (só tela e retorno; nada de regra de estoque, custo ou permissão nova):** (1) "fora de ±10%" escrito também no lote, em "Feitas hoje" das Tarefas e no quadro de lotes, como no Histórico (lote perdido continua "lote perdido"); (2) no lote, a requisição atendida com o resto encerrado (ou cancelada junto com o lote) mostra "Não saiu" em vez de "Falta" (ninguém vai entregar o resto), como a requisição diz "encerrada com corte"; na cancelada, sem o tom de alerta; (3) na lista do dia, junto do "Gerar os lotes", a frase do que falta para a lista do dia ("Para a lista do dia, falta no estoque: Cebola roxa (4,95 kg); falta produzir: …. Se não chegar a tempo, algum lote pode render menos."), `faltasDaConta` (pura, testada): é a conta do dia inteiro (linhas em aberto e o que os lotes gerados ainda vão tirar), por isso fala do dia e de "algum lote" — o fiscal mostrou que atribuir ao lote a gerar enganava; gerar continua sem comprar nem baixar nada; (4) concluir pelas Tarefas volta com o lote no endereço e a confirmação oferece "Imprimir a etiqueta do lote" (56 px) a quem imprime etiquetas na loja, só para lote desta loja concluído hoje (a página da etiqueta revalida o acesso); a frase "Lote concluído" deixa de falar de custo e não promete validade (a ficha pode não ter; o lote pode ter se perdido): "Lote concluído e registrado na produção. Quanto saiu, o rendimento e a validade estão no lote."; (5) as Tarefas se atualizam sozinhas a cada minuto com a tela visível e ao voltar a ela (não enquanto alguém digita); a confirmação da ação (com o botão da etiqueta) fica na tela, e a atualização só não rola nem tira o foco de novo até ela (`acabouDeAtualizarSozinha`, lido por `LevarParaVista`) — a primeira versão tirava a confirmação do endereço, e o fiscal mostrou que ela sumia antes da hora, a tela pulava até 158 px e o botão da etiqueta desaparecia quando o tablet voltava; (6) a etiqueta do lote diz no alto quando o lote já tem etiqueta, com "Reimprimir" (mais cópias saem pela reimpressão, com a mesma validade; emitir de novo cria outra etiqueta — continua permitido); (7) no quadro de lotes, para quem não define a lista, "Tarefas da cozinha" é a ação principal; (8) filtro do Histórico "Todas" (cortava a 390). Ajuda: `producao-tarefas-loja` v2. **Não feito, de propósito:** barrar a soma das emissões acima do que saiu do lote (é regra de negócio da 3.4; hoje vale por emissão); "etiqueta: falta/emitida" em cada linha de "Feitas hoje" (pede outra leitura por lote); o "…" da trilha como botão no toque. **Reverter:** cada item é uma troca local de tela; nada no banco muda.

### 463. 2026-10-25 · E4: pendências das jornadas 1 e 2 percorridas (XML; contagem com diferença, divergências e fechamento)

**Prova:** registro em docs/ERP.md ("E4 · pendências das jornadas 1 e 2"). Nada mudou no código: a contagem com diferença, a conferência, as divergências, o fechamento do período e a conferência de nota por XML funcionaram como especificado (1.7, 1.8, F.1b), com o Operador lendo só quantidades (459). **Montagem de teste, só no banco local:** para o fechamento abrir hoje (ele abre nos 3 últimos dias do período), uma regra semanal desde 19/10 foi gravada direto no banco da Casa Alfa de teste; pela tela, a regra só vale a partir do próximo período (decisão 144), de propósito. **Observação, sem mudança:** a prévia da conferência mostra o estoque como frase; as quantidades ficam em cada item. **Achado do teste, não do produto:** o ajudante do roteiro que fecha a ajuda clicava no primeiro botão com nome começando por "Fechar" e, na conferência do fechamento, isso era "Fechar o período" (o período foi fechado por esse clique, no botão real); o ajudante passou a mirar só o card da ajuda.

### 464. 2026-10-25 · E4 resultados (jornada 4): cada número do DRE abre o que o forma, no mesmo recorte e na mesma loja

**Fonte:** COMEÇAR AQUI, modelo M4 ("síntese → composição → registros filtrados → documento; explicar filtros herdados, permitir limpar e voltar") e a frente "Resultados e consolidação" ("indicador → composição → origem, com base temporal e cobertura claras"). Regra de trabalho de 24/10: decisão de negócio segue a regra mais próxima já aprovada. **Achado da jornada:** a receita, o CMV e as despesas do DRE batiam com os lançamentos (conferido no app com a planilha de outubro, as notas e as despesas), mas nenhum número abria nada: para saber de onde vinham os R$ 8.100,00 de aluguel de 01/10 a 18/10, a pessoa precisava refazer a conta (18/31 de cada aluguel) fora do sistema; o "Ver as notas" do painel do CMV abria a lista inteira, sem período nem loja.

**Mudança (reaproveita as telas que já existem; nenhuma regra de conta, permissão ou banco nova):**
1. **Despesa → composição → despesa.** O valor de cada linha de despesa do DRE abre a lista de despesas no modo composição (`?linha=&de=&ate=` e `&loja=` na visão de uma loja): cada despesa da linha que cruza o recorte, com o valor inteiro, os dias que caem no recorte e a parte que entra; o rodapé "Soma, o número do DRE". A leitura (`composicaoDaLinha`) usa a MESMA consulta (`escopoDoDre` + `cruzaORecorte`) e a MESMA apropriação (`apropriar`) do DRE: a soma é o número ao centavo, linha a linha, na rede e em cada loja, ao vivo e no fechado (o fechado não muda porque despesa de período fechado não se cria, edita nem remove). A despesa abre o detalhe, que volta para a composição ("Voltar para o que forma o número do DRE", `?volta=` validado por `voltaDoRelatorio`); a composição volta para o DRE na mesma visão e tem "Todas as despesas de <mês>" para limpar. Endereço torto (linha de outro parceiro, data inválida, recorte invertido ou maior que 400 dias) mostra a lista normal.
2. **CMV pelas compras → compras do período → nota.** "Pelas compras (data da nota)" abre o relatório de compras do período (L.2) no mesmo recorte, com volta para o DRE; o relatório soma itens + frete das notas lançadas pela data da nota, a mesma conta do CMV. Na rede, as lojas do DRE vão por extenso no endereço: sem loja marcada, o relatório usaria a loja escolhida no topo e mostraria menos que o número clicado (achado dos dois fiscais, corrigido antes do commit). O painel compra × real troca "Ver as notas" (lista inteira) por "Ver as compras de dd/mm a dd/mm", linha a linha, com a nota de cada uma.
3. **CMV → CMV por categoria → compras da categoria → nota.** O valor do CMV abre o CMV por categoria do período; ali, o valor de cada categoria pelas compras abre o relatório filtrado pela categoria, com volta. Só abre quando o destino soma o mesmo número: período ao vivo (o fechado guarda a categoria da época; o relatório usa a de hoje), nenhuma loja do escopo no real por categoria e nenhuma compra de pré-preparo na categoria (no painel ele vai à linha dos pré-preparos; o relatório o conta na categoria dele — achado do fiscal de código).
4. **Receita → lançamentos do mês.** A receita não vira link (o faturamento é por mês, e o mês não é o recorte); embaixo dela, "Lançamentos de <mês>" (um por mês quando o período cruza meses), na mesma visão.
5. **Importação de faturamento:** "Importar 120 dias"/"120 dias criados" dizia dias onde eram lançamentos (cada linha é loja × canal × dia; a planilha de teste tinha 24 dias): agora "lançamentos".

**Permissões:** a composição segue a lista de despesas (`dre.ver` ou `despesas.lancar`; quem só lança não recebe "Voltar para o DRE"); os links de compras só com `compras.ver`, o de faturamento só com `faturamento.ver`; o Operador padrão não abre nenhuma dessas telas. Ajuda do DRE v9 (seção "De onde vem cada número", cada frase com a permissão do link). **Não feito, de propósito:** link no número da taxa do iFood (é conta, não registro) e no CMV real (o painel compra × real já leva ao estoque de cada loja); "voltar" carregado pelo Editar da despesa; o relatório aceitar "a rede" sem listar as lojas (com mais de 55 lojas o endereço passa do limite da volta; não afeta o Valentin's). **Reverter:** tirar os `abre`/`abreCategoria` das duas telas, o modo composição de `PaginaDasDespesas` e o `voltar` do detalhe; nada no banco muda.

### 465. 2026-10-25 · E4 resultados, acabamento: a composição diz o número, o período e a situação primeiro; o número sublinhado avisa e não desalinha

**Fonte:** revisão de UX independente da jornada 4 (decisão 464: aprovado com ressalvas, 6 "deve" e 8 "deveria"); regra mais próxima: modelo M4 ("contexto primeiro: loja, período, indicador, fonte e cobertura"; "separar realizado, estimativa e incompleto") e a régua de toque de 44 px sem rolagem lateral. **Mudanças (só tela, texto e volta; a conta e as permissões da 464 não mudam):** (1) a composição abre com o número ("R$ 2.700,00 · a soma de 2 despesas") e o painel diz "As 2 despesas que formam R$ 2.700,00", com um exemplo tirado da própria lista ("Aluguel do salão, R$ 9.300,00 em 31 dias, contam 6: R$ 1.800,00"); (2) o subtítulo diz o período pelo nome e até quando ("Rede Completa · Semana de 19/10 a 25/10 · até ontem, 24/10") com o mesmo selo do DRE ("Parcial · até ontem", "Período encerrado", "Período fechado"); recorte digitado que não é o do DRE diz só as datas; (3) a tabela só a partir de 1280 px — a 1024 ela passava 34 px da caixa e escondia "Entra no DRE"; abaixo disso, a lista (nome em até 2 linhas, loja numa linha, "outubro de 2026: R$ 4.650,00, contam 6 de 31 dias" na outra); (4) no toque, o número sublinhado do DRE e do CMV por categoria ganha os 44 px por fora (pseudo-elemento), sem crescer a linha (antes as linhas com link iam de 44 para até 65 px e o valor descia 10 px); (5) a ajuda da composição: ponto "De onde vem este número" na tela de despesas (a rota é a mesma da lista, então a caixa da tela continua a da lista; versão 2); (6) o detalhe da despesa vindo da composição diz "Voltar para Aluguel no DRE" com alvo de 44 px (componente Voltar); (7) textos: "Dias que contam" ("6 de 31"), "Valor da despesa", "Pertence a", rodapé "<linha> no DRE · a soma de tudo acima", rodapé da tela sem "competência" e "rateio"; (8) "O valor sublinhado abre o que forma o número" no subtítulo do resultado do DRE e "abre as compras da categoria" no CMV por categoria, com a frase de quando o valor não abre (contagem de estoque, período fechado, pré-preparo comprado); (9) "Voltar para o DRE" no alto e na linha de onde veio (`#linha-<chave>`); "Todas as despesas de <mês>" mantém a loja (e diz o nome dela) e vira um link por mês quando o período cruza meses; (10) receita: "Faturamento do mês inteiro: outubro de 2026"; ícone do DRE na composição. **Não feito, de propósito:** carregar a volta pelo pagar e pelo editar da despesa (pede mexer nas actions; fica com o "Voltar para as despesas"); trilha "DRE › <linha> no DRE" (a trilha segue a rota); a cor das barras do CMV por categoria e do relatório de compras (fora da fatia, anotado). **Reverter:** cada item é uma troca local de tela ou texto; nada no banco muda.

### 466. 2026-10-25 · E5.1: o painel do nível 1 com os padrões do ERP (primeira fatia: os "deve" da revisão de UX)

**Fonte:** COMEÇAR AQUI, E5 item 1 ("expandir padrões às páginas pertinentes do Parceiro Flow e demais áreas autorizadas, preservando o login adiado"); revisão de UX independente do painel `/rodolfo` (10 "deve", 12 "deveria", 6 sugestões). Regra mais próxima de cada item: nada de código na tela, sem dado não é zero, um botão primário por cabeçalho, sem caixa com borda colorida, sem rolagem lateral. **Conferência antes (E0):** as 13 páginas do painel abrem nos 6 tamanhos e nos dois temas, sem erro, com um título e no máximo um botão principal (matriz de 156 telas). **Achado da régua:** na emulação de celular, quando a página passa da tela o navegador encolhe para caber e o `innerWidth` cresce junto; `scrollWidth − innerWidth` dava zero e escondia a rolagem lateral (foi assim que a do Portal do cliente a 390 passou). A régua dos roteiros passou a ser `scrollWidth − clientWidth`, e uma varredura das telas alcançáveis pelos links refez a medida a 390, 820 e 844×390. **Mudanças:** (1) um mapa só de nomes em português para os status do banco (`src/lib/rodolfo/rotulos.ts`: lead, intenção, lote, mensagem, inscrição) e para o toque ("1ª mensagem (dia 0)"), em Inbox, Leads, Lead 360, Cadência e Hoje — código fora do mapa aparece como veio, nunca some; (2) Cadência: um botão principal por estado (sem lote → "Montar lote de hoje"; aguardando → "Aprovar lote"; aprovado com envios manuais faltando → "Enviar o próximo (3 de 10)"); o envio manual só aparece quando o servidor deixaria sair (`podeEnviar` com `manual`), senão o motivo fica escrito com "Ligar em Config" ou "Conectar em Config"; "Simular o lote (não envia)", "Montar de novo", painel "Lote de hoje", plural certo; (3) Hoje: frases de ação que dá para seguir ("Ligue o disparo em Config. Depois, faça os 10 primeiros envios um a um, em Cadência."), a explicação do bloqueio sem caminho de endereço ("Disparo desligado."), WhatsApp curto ("Fora do ar", não cortava mais a 390) e o detalhe dizendo onde resolver; (4) Config: salvar sem nenhum dia marcado é recusado com a frase no retorno ("Escolha ao menos um dia da semana. Para parar os envios, desligue o disparo.") — antes virava segunda a sexta sem aviso; (5) Visitas: "Na lista" é a contagem de verdade com o filtro da lista (parava em 60) e fixo/sem telefone contam com o mesmo filtro; (6) Métricas: etapa ainda não medida mostra "—", sem barra nem porcentagem; (7) avisos com borda colorida viraram o `Aviso` do ERP (Config, Métricas, Inbox, Lead 360); (8) Inbox: filtro "Sem classificar", vazio que explica o que aparece ali, e o filtro da URL só aceita valores conhecidos; (9) Portal do cliente: sem a linha com o caminho do VPS (causava a rolagem lateral) e a ação que apaga respostas sai do "Limpar dados de teste" para um bloco fechado "Apagar as respostas de <cliente>". **Não feito nesta fatia (fila da E5.1):** "O que precisa de você" no Início, estados vazios com botão, importação de leads em tela própria, trilha e Voltar nos detalhes, Lead 360 com o envio no cabeçalho, Config com a chave geral em painel próprio e os textos sem jargão, módulo "Sistema" dentro de Comercial, Métricas com o período, aba e link no Inbox, alinhamento do pedido manual e o ícone repetido. **Reverter:** cada item é troca local de tela ou texto; a recusa de dias vazios é uma linha na action; nada no banco muda.

### 467. 2026-10-25 · E5.1: Cadência sem botão que some nem lote cancelado que envia; o painel sem código do banco

**Fonte:** revisão de código e segurança independente da fatia 466 (reprovada com 2 bloqueantes e 5 "deveria"); regras mais próximas: decisão 7 (o envio manual pula a janela, nunca as travas), "uma operação, um efeito", "Cancelar o lote de hoje? Nada mais sai." (o que a própria tela promete) e o `modoAprovacao` do plano do Barney ("ele propõe; o Rodolfo aprova; só então sai"). **Achados:** (B1) no aquecimento, depois de cada "Enviar o próximo", a tela redesenhava com o intervalo mínimo (120 s) ainda correndo, o botão saía da tela levando junto a confirmação do envio, e o texto que ficava mandava usar "Enviar agora", um botão que não existia mais; isso nos 10 envios do aquecimento; (B2) com o lote cancelado o botão de envio seguia na tela e enviava de verdade: `dispararProximo` não recusava `CANCELADO` em lugar nenhum, e o worker com "Aprovação: Auto" também esvaziava um lote cancelado; (D1–D5) sem lote, o botão aparecia e o servidor respondia "Nenhum lote"; o texto do aquecimento dizia "Faltam 1 envios" e "Enviar agora"; a Hoje mandava fazer "os 10 primeiros envios" com o número já aquecido; a Inbox com filtro vazio dizia "Nenhuma resposta ainda"; e ainda aparecia código na tela ("toque D0" — o último toque, mostrado como próximo —, CELULAR, WHATSAPP, "OPT_OUT manual", "D0 enviado.", "D0 SIMULADO (dry-run…)", "DISPARO_DESLIGADO: …", "lead(s)", "mensagem(ns)").

**Mudança:**
1. **Servidor (`dispararProximo`).** Lote cancelado não envia por caminho nenhum: botão da Cadência, Lead 360, simulação e worker, com aprovação manual ou automática ("Lote de hoje cancelado. Nada mais sai hoje; para voltar a enviar, monte o lote de novo." — montar de novo volta o lote para "Aguardando aprovação"). Com aprovação manual, o "Enviar o próximo" da Cadência (que pega o próximo da fila) espera a aprovação, como o worker; a simulação (conferir antes de aprovar é o propósito dela) e o envio de um lead escolhido no Lead 360 (quem escolhe o lead aprova aquele envio) seguem valendo antes da aprovação. Antes, qualquer envio manual passava por cima da aprovação.
2. **Cadência (`telaDaCadencia`, pura e testada).** "Enviar o próximo" só com lote que pode enviar (aprovado, enviando, ou aguardando com aprovação automática) e com itens. Espera que passa sozinha (intervalo mínimo, teto da hora): o botão fica, desabilitado, a confirmação do envio anterior continua embaixo, a tela diz "Aguarde. Último envio há 30s; o piso é 120s. Libera em 90 s." e se atualiza sozinha quando a espera acaba (reaproveita o `AtualizarSozinho` da cozinha). Recusa que pede ação (disparo desligado, WhatsApp fora): sem botão, com "Ligar em Config"/"Conectar em Config". Lote cancelado: sem envio nem "Cancelar", com "Lote cancelado. Nada mais sai hoje. Para voltar a enviar, monte o lote de novo." Lote vazio: "Montar de novo" é o principal, sem "Aprovar". Fora da janela com o número aquecido: "Envio automático parado. … O envio um a um continua liberado." Nunca mais de um botão principal (teste percorre 61 combinações).
3. **Textos.** Aquecimento: "Falta 1 envio manual"/"Faltam 3 envios manuais para o número aquecer. Use "Enviar o próximo", em Cadência, um a um." Hoje: com o disparo desligado, o que fazer depois de ligar depende do que falta ("os 10 primeiros envios", "os 3 envios manuais que faltam", "o último envio manual", ou nada); "Próximos envios" diz o próximo toque ("Penha, 2ª mensagem (dia 4)"); o WhatsApp curto vem de `situacaoDaInstancia` (um lugar só). Lead 360: tipo de telefone, canal e motivo da pausa por extenso; a linha do tempo traduz "D0 enviado." na leitura ("1ª mensagem (dia 0) enviada."), sem reescrever o banco. Retorno das ações: "1ª mensagem (dia 0) enviada.", "5 mensagens simuladas. Nada foi enviado.", "1 lead no lote de hoje."; a recusa sai sem o código na frente (`textoDaRecusa`; o log e a auditoria seguem com o código). Inbox com filtro vazio: "Nenhuma resposta em "Interessado"." com "Ver todas as respostas". A ordem do toque vem de `TOQUES` (não mais 0/4/10 escritos à mão).
4. **Sugestões aceitas.** Config: só contam os dias que a tela oferece (um sábado forjado no POST não passa mais pela recusa de dia vazio para virar segunda a sexta sem aviso); Visitas: celular movido à mão mostra o número no cartão ("sem telefone" só para inválido); Portal: o bloco "Apagar as respostas" volta a ter a seta de abrir; RUNBOOK, PENDENCIAS_RODOLFO e RELATORIO com o nome novo do botão.
5. **"Montar lote" quebrava em banco sem modelos de texto (achado do passeio no navegador).** O seed dos modelos padrão usava `upsert` com `categoria` nula numa chave única composta: o Prisma recusa o nulo ("Argument `categoria` must not be null") e a tela mostrava o erro genérico do servidor. Num banco novo (o do piloto, inclusive) o primeiro lote nunca saía. Agora `garantirSeed` procura o modelo padrão daquele toque e canal e só cria o que falta; o texto editado à mão continua valendo. A recusa "Sem template ativo para D0." virou "Nenhum modelo de texto ativo para a 1ª mensagem (dia 0)." e o intervalo diz "Último envio há 30 s; o intervalo mínimo é de 120 s.".
6. **"Montar de novo" não derruba lote aprovado (achado da reconferência, já existia).** O `upsert` de `salvarProposta` gravava "aguardando aprovação" em qualquer lote, e o teste que devia proteger a fila em envio era sempre verdadeiro: aprovar, enviar 1 e "Montar de novo" tirava a aprovação e reescrevia a fila com o worker rodando. Agora repropor só reabre lote que aguarda aprovação ou foi cancelado (UPDATE condicional, seguro se outro aparelho aprovar no meio); aprovado ou enviando fica como está, a ação responde "O lote de hoje já foi aprovado e não muda. Para montar outro, cancele este antes." e a Cadência não mostra "Montar de novo" nesses dois estados.
7. **Casca do ERP (achado da varredura de rolagem lateral, 1.740 telas):** a 820 px, no faturamento do dia, a trilha longa ("Vila da Penha · Delivery · domingo, 25/10/2026") e os botões da direita encolhiam juntos e o menu da pessoa passava 1 a 6 px da tela (18 telas). Desde que a trilha aparece (640 px), os botões da direita não encolhem; quem cede é a trilha (a 466 tinha isso só a partir de 1024).

**Reverter:** (1) tirar as duas recusas novas de `dispararProximo` (volta o envio manual por cima da aprovação e do cancelamento — não recomendado); (2)–(4) troca local de tela, texto ou action; (5) o seed volta ao `upsert` (volta a quebrar); (6) `salvarProposta` volta a gravar "aguardando" em qualquer lote (não recomendado); (7) `sm:shrink-0` volta a `lg:shrink-0` em `Shell.tsx`. Nada no banco muda.

### 468. 2026-10-25 · E5.1, segunda fatia (a): detalhes com trilha e Voltar, importação de leads em tela própria, envio no cabeçalho do Lead 360, textos sem jargão

**Fonte:** revisão de UX do painel `/rodolfo` (decisão 466), itens "deveria" S3, S4, S5, S9, S10, S11 e S12; regras mais próximas: o modelo M3 do ERP para cadastro e importação (tela própria, largura limitada, trilha, Voltar, "Como funciona" em passos), um botão principal por cabeçalho, alvo de 44 px no toque, nada de código nem jargão na tela. **Mudanças (só tela, texto e navegação; nenhuma regra de envio, permissão ou banco):**
1. **Importar leads** sai do rodapé da lista para `/rodolfo/leads/importar`, como as importações do ERP: trilha "Importar leads", "Voltar para Leads", "Como funciona" (exportar e copiar; nome do lote; novos e atualizados sem duplicar; conflito com o Bibi e quem pediu para sair ficam de fora, pelo telefone; nada é enviado na importação). "Importar leads" é o botão principal do cabeçalho da lista. Rótulo "Cole o conteúdo exportado pelo ledsflowfoods" (antes "Linhas da planilha (JSON)" e o nome de um script); o retorno vira frase ("120 linhas lidas: 80 novos, 10 atualizados, 3 recusados por conflito com o Bibi, 1 que pediu para sair e 20 sem celular (em Visita e Instagram).", `resumoDaImportacao`) — fixo e sem telefone entram, sim, como leads de Visita e Instagram, e o "Como funciona" diz isso.
2. **Lista de Leads:** vazio que diz o que fazer ("Nenhum lead ainda." com "Importar leads"; com busca, "Nada para "pizza"." com "Limpar a busca"); status ou canal inventado na URL não chega mais ao banco (o Prisma recusava o valor e a página caía).
3. **Lead 360:** "Enviar agora" é o botão principal do cabeçalho e "Abrir no WhatsApp" o secundário; o painel do fim ("Outras ações") fica com mover para Visita e Instagram, registrar que pediu para sair e excluir; trilha com o nome do lead e "Voltar para Leads" com 44 px no toque; "Histórico" (era "Timeline") com a contagem; o score por extenso ("capacidade, acesso ao dono, território"); textos sem "opt-out"; telefone legível ("(21) 99000-1111", não "5521990001111"); o histórico da importação sem código ("Importado no lote Zona Oeste (novo).", traduzido também na leitura dos eventos antigos).
4. **Portal do cliente:** trilha com o nome do cliente e Voltar do ERP; "Pulados com motivo" no lugar de "Marcados".
5. **Inbox:** o nome do restaurante abre o Lead 360; no responder, "Cancelar" (era "Fechar").
6. **Textos:** "Visita e Instagram" em todo lugar (menu, Início, número de Leads, Lead 360); subtítulo e aviso de Visitas sem slogan nem "D+10"; vazio de Visitas com "Abrir Leads"; Aguardando liberação sem "nascem o parceiro" e com maiúscula em "Nenhum pedido aberto"; pedido manual: "Este cadastro não tem o aceite de dados que o site pede. Use só depois de falar com a pessoa."; retornos das ações sem "worker", "drenar", "Evolution", "opt-out" e "(s)" (aprovar o lote, salvar a Config, responder simulado, excluir, registrar a saída, telefone inválido, conteúdo colado ilegível).
7. **Pedido manual:** a largura vale para a página inteira (o título começava 135 px antes do cartão a 1440). **Aguardando liberação** com ícone próprio ("acesso"), não o do Inbox.

8. **Revisão independente (código e UX): reprovou com 2 bloqueantes, corrigidos antes do commit.** (B1) a busca de texto da lista de Leads casava com todo lead que tem telefone (o filtro de telefone ia vazio para toda busca: "pizzazz" mostrava os 4 leads, e o vazio novo nunca aparecia) — o telefone só entra quando a busca tem dígitos; (B2) os links de texto novos ("Limpar a busca", "Abrir Leads", "Ver todas as respostas" e o nome no Inbox) tinham 20 px no toque — agora 44. "Deveria" também feitos: "Enviar agora" no Lead 360 só aparece quando o servidor deixaria sair, com a mesma ordem de `dispararProximo` (`envioNoLead360`: sem celular, Visita e Instagram, pediu para sair, conflito, já respondeu, fora do lote de hoje, lote cancelado, já recebeu hoje, envio parado) e, quando não, a tela escreve o motivo no painel Cadência; "Abrir no WhatsApp" só para celular; "Mover para Visita e Instagram" some para quem já está lá; o servidor confere o canal na hora do envio (lead movido para Visita depois de montado o lote recebia o WhatsApp do dia, pelo worker ou pelo Lead 360 — contradizia "sai da cadência de WhatsApp"); conflito e quem pediu para sair "entram na lista, mas nunca recebem mensagem" (antes a tela dizia que ficavam de fora, e eles aparecem nos filtros); textos da importação no histórico sem "opt-out" nem "(8 digitos)" (traduzidos também na leitura dos antigos); o formulário de importar limpa depois de importar e oferece "Ver os leads" (um segundo toque duplicaria as linhas sem telefone); a caixa de colar sem exemplo em código; o `.md` do Portal e o aviso com "Pulados com motivo"; RUNBOOK com a tela nova.

**Não feito nesta fatia (fica para a 2b):** "O que precisa de você" no Início, os demais estados vazios, Config (chave geral em painel próprio, textos), "Sistema" dentro de Comercial e Métricas com período. **Reverter:** cada item é troca local de tela ou texto; a tela de importação usa o mesmo formulário e a mesma action; nada no banco muda (os eventos antigos "Opt-out registrado à mão." e "Movido para Visita / Instagram." são traduzidos na leitura).

### 469. 2026-10-25 · E5.1, segunda fatia (b): Início com "O que precisa de você", Regras de envio com a chave geral em painel próprio dentro de Comercial, Métricas com contexto, vazios com o próximo passo

**Fonte:** revisão de UX do painel `/rodolfo` (decisão 466), itens "deveria" S1, S2, S6, S7 e S8 e as sugestões G1, G2 e G4; regras mais próximas: o Início de trabalho do ERP ("pendências e atalhos da pessoa", o mesmo `PainelDoDiaNaTela`), o modelo M4 ("contexto primeiro"), sem dado não é zero, um botão principal por cabeçalho, decisão 7 (a chave geral vence até o envio à mão). **Mudanças (tela, texto e navegação; uma ação nova só para a chave geral; nenhuma regra de envio, permissão ou banco):**
1. **Início** (`/rodolfo`): título "Início" com a data de hoje, os números do dia (enviados de teto, respostas em 24 horas, pedidos aguardando) e "O que precisa de você", na ordem de resolver: WhatsApp desconectado, disparo desligado, base vazia, lote aguardando aprovação, respostas sem classificar, pedidos aguardando (com atraso), cliente que não abriu o formulário — cada um com a ação ("Conectar em Regras de envio", "Importar leads", "Abrir a Cadência", "Abrir o Inbox"…). Dia tranquilo: nenhuma pendência. `pendenciasDoNivel1` é pura e testada; o indicador ganhou o tipo "número" no componente compartilhado. Os módulos continuam embaixo.
2. **Regras de envio** (era "Config"): a chave geral sai do formulário para o painel "Disparo", no topo, com o estado e "Ligar o disparo"/"Desligar o disparo" com confirmação (ações `acaoLigarDisparo`/`acaoDesligarDisparo`, que só mexem na chave); antes era uma caixa de marcar que só valia depois de rolar até "Salvar ajustes", e um POST forjado com `disparoAtivo` não liga mais nada pelo formulário. Largura do editor do ERP; "WhatsApp da prospecção" sem o nome técnico da instância; intervalo em minutos (gravado em segundos); "Pausa automática" no lugar de "Stop-loss"; "aumento gradual" no lugar de "rampa"; "Tetos fixos" sem "Valores no código (regras.ts)"; "Mensagens por lead: 3, nos dias 0, 4 e 10". Toda menção a "Config" nas telas virou "Regras de envio".
3. **Módulo "Sistema" sai** (uma tela só, que só regula a prospecção): "Regras de envio" mora em Comercial › Prospecção, depois de Cadência; o link do menu da pessoa diz "Regras de envio". Atalhos do Ctrl+K: "Importar leads" e "Cadastrar pedido manual" (G1).
4. **Métricas:** subtítulo com a base ("Desde a primeira importação, dd/mm/aaaa · números reais, sem estimativa"); "Por faixa (T1 a T3)"; "aumento gradual ainda não começou"; corte sem dado diz quando aparece; custo de IA sem classificação nenhuma mostra "Nenhuma classificação ainda." em vez de dois R$ 0,00; a nota do funil bate com o "ainda não medido".
5. **Vazios com o próximo passo (S2):** Hoje ("Nenhum lote hoje." com "Montar o lote em Cadência"; sem leads, "Importar leads"; com leads, explica que a 2ª e a 3ª mensagem aparecem depois da 1ª); Inbox com o WhatsApp desconectado ("Nada chega enquanto o WhatsApp da prospecção estiver desconectado." com o link); Aguardando liberação sem pedido nenhum: uma frase só, no lugar de quatro colunas vazias.
6. **Cadência (G4):** o número grande "Aprovação: Manual" (um ajuste, não um número) virou "Manuais restantes"; a aprovação vai no subtítulo. **Seletor do nível 1 (G2):** fora de um parceiro diz "Abrir parceiro" (parecia filtro de leads com "FlowFoods · todos").
7. **Documentos com a ordem certa:** RUNBOOK e PENDENCIAS_RODOLFO mandavam fazer os 10 envios à mão antes de ligar o disparo — o código não deixa (a chave geral desligada recusa até o manual, decisão 7). Agora: parear o QR → ligar o disparo → 10 envios um a um; o automático continua recusando até o 10º.

8. **Revisão independente (código e UX): reprovou com 2 bloqueantes, corrigidos.** (B1) os links de ação de "O que precisa de você" tinham 22 px no toque de 640 px para cima (`sm:min-h-0` escapava da regra de toque; o Início do parceiro usa o mesmo componente e tinha o mesmo defeito) — agora 44 nos dois Inícios; (B2) o procedimento de emergência do RUNBOOK mandava desmarcar uma caixa que não existe mais — agora "Desligar o disparo", num toque. "Deveria" feitos: a pausa automática (3 falhas seguidas ou entrega baixa) é a primeira pendência do Início, com "Ver a saúde do número"; um só botão vermelho em Regras de envio ("Ligar o disparo" secundário, com confirmação; "Desligar" sem confirmação, por ser a ação de segurança); o aviso de WhatsApp desconectado diz onde conectar (painel da Evolution, instância e QR code, RUNBOOK seção 1) e a pendência diz "Ver como conectar"; "Respostas em 24 horas" em "—" com o WhatsApp desconectado (não zero); intervalo antigo em segundos aparece arredondado em meio minuto (um valor como 200 s travava o formulário inteiro); os pedidos do Início usam a mesma contagem do sino (`contarPedidosAbertos`, sem carregar o quadro); a pendência do lote só com aprovação manual; DEPLOY_DOKPLOY e RELATORIO com a ordem certa; links de texto da Cadência e de Hoje com 44 px. Sugestões feitas: "config" acha a tela no Ctrl+K; "ainda não começou o formulário" (o campo só registra resposta, não abertura) com "Abrir o link do cliente"; "Montar o lote de hoje" vira pendência quando tudo está pronto e ainda não há lote.

**Não feito, de propósito:** aviso no próprio campo quando o valor pedido passa do teto (o campo já não aceita acima do máximo e o retorno diz o valor que ficou valendo); cadastrar cliente no Portal pela tela (hoje exige comando no banco, `docs/PORTAL.md` — pendência de produto, registrada no plano); filtros e contagem por bloco no Portal (G3); números de Leads como filtros (G5). **Reverter:** cada item é troca local de tela, texto ou navegação; as duas ações da chave geral gravam o mesmo campo que o formulário gravava; nada no banco muda.

### 470. 2026-10-25 · E5.1, terceira fatia: as telas públicas (site e Portal do cliente) com a mesma régua, sem tema escuro e sem mudar o visual do site no computador

**Fonte:** COMEÇAR AQUI, E5 item 1 ("expandir padrões às páginas pertinentes … e demais áreas autorizadas, preservando exceções de contexto e o login adiado"). **Escopo:** o site (`/`, com o formulário "Comece" de pedido de acesso) e o Portal que o cliente abre (`/portal/<token>`). Ficam de fora o `/entrar` e o primeiro acesso (login adiado) e o que o plano registrou só para análise futura (botões "Sou cliente FlowFoods"/"Equipe FlowFoods" e a troca do link `/rodolfo/login` do cabeçalho, que mexem em acesso). **Conferência (E0):** 2 telas × 6 tamanhos × claro e escuro do sistema = 24 telas, com a régua de rolagem lateral corrigida (`scrollWidth − clientWidth`): nenhuma rolagem lateral; **o Portal dava erro de React #418 em todo carregamento**; o site tinha links do cabeçalho e do rodapé, a caixa de consentimento e "(ver como usamos)" com 16 a 38 px no toque; nenhuma das duas telas tem tema escuro.

**Decisões (regra mais próxima, reversíveis):**
1. **Sem tema escuro no site e no Portal.** Regra mais próxima: o comentário-contrato do site ("o contrato da 1.1 proíbe mudar o visual do /") e a identidade da marca para material do cliente (creme e preto, CLAUDE.md). O tema escuro continua sendo do sistema (ERP e painel). **Reverter:** dar ao Portal os tokens de tema do ERP.
2. **O visual do site no computador não muda.** A área de toque de 44 px entra só em tela de toque (`pointer: coarse`) onde mudaria o desenho (botão "Falar com o Rodolfo", links do rodapé, consentimento, "(ver como usamos)"); no cabeçalho, os links ganham altura de 44 px sem mudar o desenho (o cabeçalho já tem 64 a 72 px).

**Mudanças:**
1. **Portal sem o erro #418:** o gravador de áudio decidia "o navegador grava?" na renderização — falso no servidor (sem `window`), verdadeiro no navegador —, e a tela saía diferente nos dois (o React refazia a página no navegador e acusava o erro). Agora decide depois de montar; enquanto não sabe, não desenha nem o aviso nem o botão. Teste `portal-hidratacao`.
2. **Site com 44 px no toque** (cabeçalho, rodapé, consentimento e "(ver como usamos)"), como acima.
3. **Régua dos roteiros:** elemento fora da tela ou dentro de `aria-hidden` (a armadilha anti-robô do formulário) e a caixa de marcar dentro do rótulo (o alvo é o rótulo) não contam como alvo pequeno.

### 471. 2026-10-25 · Rodolfo libera a mudança do visual do site e do Portal: claro e escuro, vermelho por papel e contraste mínimo, como no sistema

**Fonte:** liberação do Rodolfo em 25/10/2026 ("Liberado para mudança do visual de acordo com o solicitado"): o site e o Portal do cliente passam a seguir o pedido de sempre (identidade FlowFoods, claro e escuro, sem cara de IA, alvo de toque, sem rolagem lateral). **Revoga** os itens 1 e 2 da decisão 470 (sem tema escuro; visual do site no computador intocado) e o comentário-contrato "o contrato da 1.1 proíbe mudar o visual do /". Continua valendo a parte de acesso: login, `/entrar`, primeiro acesso, o link "Entrar" e os botões "Sou cliente"/"Equipe" ficam como estão (adiados).

**Mudanças:**
1. **Claro e escuro pelo sistema** no site e no Portal (`.ff-site`): as cores do site viraram variáveis (`--site-*` em `globals.css`), claras por padrão e escuras quando o aparelho está no escuro, com os mesmos valores do tema escuro do sistema (fundo #0E0D0C, cartão #181715, texto creme). O ERP e o painel continuam com o tema deles e não usam essas cores. As faixas escuras do site (Sinais e Contato) ganharam um token próprio (`bloco`): pretas no claro e um degrau acima do fundo no escuro, sempre com texto creme — inverter faria uma faixa clara no meio da página escura.
2. **Vermelho por papel, como no ERP:** `primary` é o fundo de botão com texto branco (#C41522, 6:1; antes #EA1D2C com branco dava 4,46:1); `realce` é o vermelho de letra pequena (#C41522 no claro, #F5525A no escuro, ≥ 4,5:1; antes #EA1D2C em etiqueta de 11 px dava 3,9:1); `bloco-realce` é o mesmo sobre a faixa escura; `marca` (#EA1D2C, o vermelho da identidade) fica no filete do topo, na logo e em marcação sem texto (ponto da gravação, barra de progresso).
3. **Cinzas legíveis:** o cinza mais claro (`ink-5`) foi de #9A938C (2,7:1 sobre o creme) para #726C66 (4,6:1); no Portal, os textos com 35 a 60% de opacidade (3,1 a 4,4:1) passaram para 70% (7:1 no claro e no escuro).
4. **Sem borda colorida:** os avisos do formulário "Comece" e a caixa da gravação no Portal tinham borda vermelha; agora borda fina neutra (proibido pela identidade: "card com borda colorida").
5. **Fundos brancos fixos viraram `papel`** (campos e cartões), para escurecer junto no tema escuro; botão escuro com hover vermelho passa a texto branco no hover (no escuro, o texto do botão é escuro e ficaria ilegível sobre o vermelho).

6. **Portal do cliente, achados da revisão de UX (9 "deve"), para o cliente não perder resposta nem ficar sem saber se enviou** (`src/lib/portal/tela.ts`, puro e testado): (a) a barra sai dos cartões — um erro em qualquer cartão vence "Tudo salvo" (antes um anexo punha "Tudo salvo" com texto falhando, e uma marcação que falhava deixava "Sem conexão. Tentando de novo…" para sempre, sem tentar); (b) a marcação que falha diz "Não marcou. Toque de novo."; texto recusado pelo servidor (4xx) não repete à toa e diz "texto longo demais" (o campo também não passa de 20 mil caracteres); (c) a confirmação do envio sai inteira, com dia e hora ("Enviado ao Rodolfo em 25/10, às 14:32. O que você mudar continua salvo."), e o botão vira "Avisar de novo" — a 390 px ela saía pela metade; o erro de envio some quando tudo salva; (d) "Enviar áudio" virou "Salvar áudio" (tinha o mesmo nome e a mesma cor do "Enviar" da barra) e o "Enviar" não passa por cima de áudio gravado e não salvo nem de anexo subindo; (e) sem conexão, fechar a aba pergunta antes, e o texto não confirmado fica guardado no aparelho e volta ao reabrir ("Recuperamos uma resposta que você escreveu sem conexão."); o selo diz "Não salvo" enquanto o cartão está em erro (antes "Respondido" ao lado de "Não salvou"); (f) link errado ou antigo, falha ao abrir e endereço inexistente: páginas em português, com o WhatsApp (antes o 404 padrão em inglês). Também: selo em etiqueta de 12 px (com o nome da marcação, "Não tenho"), cantos retos, marcação ativa em preto (o vermelho fica no "Enviar"), borda do campo a 45% (era 1,4:1), placeholder a 60%, barra do pé sólida, "N em branco" leva ao próximo item em branco, "Salva sozinho. Pode fechar e voltar por este link."
7. **Site, da mesma revisão:** 44 px sempre, não só no toque (notebook com tela de toque e iPad com trackpad se apresentam como mouse); cabeçalho sólido com filete fino (sem vidro); campos do "Comece" com borda a 45% (era 2:1); a barra do navegador acompanha o tema; a paleta escura é a mesma do sistema (cartão #161513, faixa #1F1D1B).

8. **Reconferência do revisor de UX: site ok; Portal ok com um ajuste antes de ir ao cliente, feito:** se o envio falhava e o cliente digitava depois, a barra voltava a "Tudo salvo. Pode fechar…" com o formulário nunca enviado — agora "Não enviou. O que você escreveu está salvo; tente enviar de novo em instantes." fica até um envio dar certo (só o "falta salvar" some quando tudo salva). "Deveria" também feitos: a marcação ativa é contorno com fundo leve (o preto cheio fica para "Anexar arquivo", que é ação); o aviso do envio bloqueado é calculado na hora (some ao salvar ou descartar o áudio; durante a gravação diz "Toque em Parar e depois em Salvar áudio"); "em branco" vai ao próximo item abaixo do que está na tela, sem pôr o cursor (o teclado cobria as marcações); a barra do pé baixou de 104 para 80 px em pé e de 88 para 75 deitado, mantendo o alvo de 44 px; o rascunho do aparelho guarda a hora e só volta se for mais novo que a resposta do servidor (um rascunho velho do celular não apaga a resposta dada depois no computador); a foto do topo do site perdeu a faixa branca de 9 px da borda direita (agora 851 × 1280, 41 KB).

**Prova:** matriz de 24 telas (site e Portal × 6 tamanhos × claro e escuro): 0 falhas; auditoria de contraste de cada texto contra o fundo real, claro e escuro, a 390 e 1440: 0 abaixo do mínimo (eram 160 na linha de base, já no claro); comportamento do Portal com a API simulada no navegador (sem conexão, aviso ao sair, rascunho recuperado, marcação que falha, texto recusado, envio e "em branco"): todos ok, banco local intacto. **Achado do roteiro, não do produto:** uma primeira versão do roteiro simulava a API só na primeira aba, e a segunda aba salvou de verdade uma resposta de teste no Portal local; a resposta foi apagada e a data de atividade voltou a vazio no mesmo minuto.

**Reverter:** voltar as cores de `tailwind.config.ts` para os hex fixos e tirar `.ff-site` (o site volta a ser só claro); os valores antigos de cada token estão nesta decisão; o comportamento do Portal volta com `git revert` do commit desta decisão (nada no banco muda).

### 472. 2026-10-25 · E5.1, sugestões G3 e G5 da revisão de UX: respostas do cliente com filtro e contagem por bloco; números de Leads abrem a lista que contam

**Fonte:** as sugestões G3 ("filtros e contagem por bloco no Portal") e G5 ("números de Leads como filtros") da revisão de UX do painel do nível 1, deixadas para depois na decisão 469 ("Não feito, de propósito") e postas como ponto de retomada no Notion. Regra seguida: dado antes de opinião (a reunião de diagnóstico cobra o cliente pelo que falta) e uma régua só (o número que leva a uma lista é o tamanho dela ao abrir).

**Mudanças:**
1. **Respostas do cliente (`/rodolfo/portal/[id]`), contagem por bloco:** cada bloco diz no cabeçalho quantos itens chegaram: "1 de 7 recebidos, 2 pulados" (os pulados só aparecem quando há). A contagem sai do mesmo `calcularProgresso` do formulário, do aviso no WhatsApp e da Situação do topo — a soma dos blocos é a Situação (testado).
2. **Filtro por situação:** acima dos blocos, "Itens do formulário" com Todos, Recebidos, Pulados com motivo e Pendentes, cada um com o total entre parênteses. O filtro vem da URL (`?estado=PENDENTE`), como em Leads e Inbox: o link pode ser guardado e o voltar do navegador funciona. O link desce até a lista (`#itens`), porque o filtro troca os itens, não o topo. Com filtro, o bloco sem nenhum item daquela situação some, mas o bloco que fica mantém a contagem inteira (o "1 de 7" não vira "1 de 1"). Valor inventado na URL mostra tudo. Filtro sem resultado: "Nenhum item pendente." (ou recebido, ou pulado) com "Ver todos os itens". As funções são puras e testadas (`src/lib/portal/painel.ts`).
3. **Leads, números como link:** os quatro cards abrem a lista que contam — Novos, Em cadência e Responderam levam à lista de Leads já filtrada; Visita e Instagram leva à tela Visitas. O card inteiro é o link (como no Início), com o mesmo componente `Metrica`, que ganhou `href` opcional (sem `href`, continua só leitura nas outras telas).
4. **Uma régua para Visita e Instagram:** o card de Leads contava também quem pediu para sair e quem é do Bibi; a tela Visitas não conta. Agora os dois usam a mesma regra (`NA_LISTA_DE_VISITA`, `src/lib/rodolfo/visitas.ts`): o número do card é o "Na lista" ao abrir.

**Não feito, de propósito:** filtro por tipo de marcação (não tenho, não sei, agora não) — a Situação do topo já dá a quebra e o selo de cada item diz qual; marcar o card de Leads como ativo quando o filtro dele está ligado — o filtro em links logo acima já marca, e dois "você está aqui" para a mesma coisa confundem o leitor de tela.

**Prova:** testes novos (`tests/portal-painel-filtro.test.ts`): contagem por bloco e soma igual à Situação, conteúdo vencendo marcação, filtro por situação com a contagem intacta, valor inventado, vazio do filtro, links e totais do filtro, cards de Leads com o destino certo e a régua de Visitas na contagem. Navegador: matriz de 96 telas (respostas do cliente sem filtro, com cada filtro, com valor inventado e com filtro vazio; Leads; Visitas × 6 tamanhos × claro e escuro): 0 falhas (sem rolagem lateral, sem erro, alvo de 44 px no toque); jornada: clicar em "Pendentes" leva a `?estado=PENDENTE#itens` com a lista no topo da tela (46 itens) e os cards "Em cadência" e "Visita e Instagram" abrem a lista certa. Dados de teste: um cliente de teste separado no banco local (o do Valentin's não foi tocado), apagado ao fim.

**Revisão independente:** aprovado, sem "deve". Feitos no commit seguinte: os dois "deveria" (teste que renderiza o card com e sem link — o anterior passava mesmo se o card ignorasse o link — e teste do filtro marcado quando há filtro na URL) e as sugestões de baixo custo: com filtro, cada bloco diz quantos itens mostra ("4 pendentes neste bloco"); plural certo no resumo do topo ("1 recebido, 1 pulado com motivo e 1 pendente", que já existia errado) e no bloco de um item ("0 de 1 recebido"); o parâmetro repetido na URL (`?estado=A&estado=B`) tipado como lista e tratado como "todos"; teste de que a tela Visitas lista e conta com a mesma régua do card. **Não feitos:** títulos dos blocos como `h3` (o `Painel` só gera `h2`; mudar o componente mexe em todas as telas); impedir `href` junto com conteúdo clicável dentro do card (nenhum uso hoje). Processo: a partir da próxima fatia, o commit espera o veredito do revisor.

**Reverter:** `git revert` do commit; nada no banco muda (o filtro é só leitura e a régua de Visitas só muda uma contagem na tela de Leads).

### 473. 2026-10-25 · E5.1, ajustes conhecidos do painel do nível 1 (seção 14 C): fila da Cadência com a régua do disparo, hora real do teto, Regras de envio que recusam em vez de apertar em silêncio

**Fonte:** itens do painel do nível 1 na seção 14 C do Notion ("Ajustes conhecidos, não feitos de propósito"), deixados nas decisões 467 a 469. Regras seguidas: uma regra só para o mesmo fato (o que a tela mostra é o que o servidor faz), sem dado ≠ zero e nada aplicado em silêncio.

**Mudanças:**
1. **Fila da Cadência com a situação de cada lead** (`src/lib/rodolfo/fila.ts`): cada item do lote diz se está "Na fila", "Enviada hoje", "Sem confirmação" (gravada e ainda sem resposta da Evolution), "Não saiu hoje" (falhou), "Texto recusado", "Respondeu", "Pediu para sair", "Conflito (Bibi)", "Visita e Instagram" ou "Sem celular", e abre o Lead 360. A régua é a do `dispararProximo`, que passou a usar a mesma função (`foraDaFilaPeloLead`) para pular quem saiu da fila e a mesma montagem do texto (`textoDoLead`). A tela lê o lote inteiro em três consultas (quem pediu para sair, pelo telefone; as mensagens de hoje, pela chave do envio real; o modelo ativo de cada toque) e, para quem ainda iria, monta o texto e o confere com o mesmo validador do serviço de envio: texto recusado (emoji demais no nome, link encurtado…) não está na fila, porque o serviço o recusa sem gravar e o disparo o pula a cada tentativa. O cabeçalho diz "1 na fila de 5".
2. **Fila terminada:** com itens no lote e ninguém na fila, "Enviar o próximo" some e a tela diz "Fila de hoje terminada. Ninguém mais na fila hoje; o motivo de cada um está na lista. Amanhã tem lote novo." Antes, o botão ficava habilitado e o servidor respondia "Nada elegível no lote de hoje.". Lote aguardando aprovação com fila vazia: "Aprovar" continua possível, mas deixa de ser o botão principal. Lote cancelado continua dizendo "Lote cancelado.". O selo do lote diz "Fila terminada" (no banco ele segue "Enviando").
3. **Teto da hora com a hora real:** "Libera em" passa a ser quando a vaga abre de verdade — com N envios na última hora e teto T, quando o (N − T + 1)º mais antigo completa 60 minutos (`segundosAteVagaNaHora`). Antes eram 10 minutos fixos. O estado do envio passou a ler as horas dos envios da última hora, não só a contagem; sem elas, vale a estimativa antiga.
4. **Regras de envio — campo vazio mantém o gravado:** `salvarConfig` ignora o que veio vazio (antes, um campo vazio apagava o valor e a configuração voltava ao padrão; "Abre às" e "Fecha às" vazios voltavam para 10h e 18h).
5. **Regras de envio — fora da faixa é recusado, com o campo e a faixa, e nada é gravado** (`src/lib/rodolfo/regras-de-envio.ts`): máximo por dia 1 a 30, por hora 1 a 8, "Abre às" 10h a 17h, "Fecha às" 11h a 18h e depois de "Abre às", intervalos de 2 a 60 minutos, máximo não menor que o mínimo (com o valor gravado no lugar do campo vazio). Antes, o servidor apertava em silêncio: teto acima do máximo virava o máximo, janela invertida voltava para as 18h e um intervalo de 600 minutos (um zero a mais) era aceito e parava a fila. **Limite novo:** intervalo de até 60 minutos (acima disso, um dia de janela mal passa de dez envios); a tela já impedia acima do máximo, e agora diz "Até 60 minutos". `apertar` continua sendo a última barreira, na escrita e na leitura.
6. **"Enviados hoje" sem tom de alerta no parcial:** a barra é cinza enquanto o dia anda, verde no teto e de alerta acima dele (teto baixado no meio do dia); parcial não é problema na prospecção. Os outros indicadores com barra (cardápio pronto, lojas com estoque aberto) seguem com alerta no parcial (`parcialEhNormal` só nos envios).
7. **Modelos de texto padrão sem duplicar:** a criação dos modelos que faltam roda sob a trava do banco (`pg_advisory_xact_lock`, como no ERP); dois "Montar lote" ao mesmo tempo esperam um pelo outro. Teste com banco: sem a trava, três ao mesmo tempo duplicaram em 3 de 3 rodadas; com ela, nenhum.

**Não feito, de propósito:** aviso dentro de cada campo (a recusa sai na mensagem do formulário, com o nome do campo; a tela já bloqueia acima do máximo pelo próprio navegador); envio do Lead 360 antes da aprovação (de propósito desde a decisão 467: quem escolhe o lead aprova aquele envio).

**Prova:** testes novos `rodolfo-fila-c1` (régua da fila na ordem do disparo; o lote em três consultas com a chave de hoje; texto recusado, sem confirmação, sem telefone, telefone repetido, lote vazio e toque sem modelo; fila terminada; hora real do teto; campo vazio mantendo o gravado), `rodolfo-fila-disparo` (fila e disparo sobre os mesmos dados: quem está "Na fila" é exatamente quem o disparo manda, o de texto recusado o serviço recusa, e com ninguém na fila o disparo termina em "Nada elegível") e `rodolfo-modelos.db` (trava com banco), e casos novos em `rodolfo-painel-e5` (cada recusa do formulário, sem gravar; campo vazio vai como "sem valor"). Navegador: matriz de 60 telas (Cadência, Regras de envio, Início e as respostas do cliente com filtro × 6 tamanhos × claro e escuro): 0 falhas; jornada no celular com um lote local de 6 leads, cada um numa situação (um deles com emojis no nome, "Texto recusado"): a fila mostra as 6 situações e "1 na fila de 6"; com todos fora, sem "Enviar o próximo", com "Fila de hoje terminada." e o selo "Fila terminada"; intervalo de 600 minutos recusado com "O intervalo máximo vai de 2 a 60 minutos. Nada foi salvo." e o banco igual; "Máximo por dia" vazio manteve 12 com "por hora" mudando para 5; barra de "Enviados hoje" cinza em 2 de 10. Dados de teste: leads e lote marcados `c1-teste` no banco local, apagados ao fim.

**Revisão independente:** reprovada na primeira rodada por um caso real — texto recusado pelo validador aparecia "Na fila" (o serviço recusa sem gravar a chave, e o comentário do código dizia o contrário); com os outros já atendidos, o botão voltaria a habilitar e o servidor diria "Nada elegível". Corrigido como descrito no item 1, com os testes acima. Também feitos: "Sem confirmação" no lugar de "Enviada hoje" para mensagem ainda sem resposta da Evolution; selo "Fila terminada"; barra de alerta acima do teto; "(abre às 14h)" na recusa da janela; "Visita e Instagram" no lugar de "Foi para Visita"; o teste da trava exige que falte modelo antes (senão passaria sem testar nada). Reconferência: aprovado; feitos o texto de "Fila terminada" que vale para todo motivo e o desempate pelo id na escolha do modelo (disparo e fila escolhem o mesmo com dois criados no mesmo instante). Registrado: configuração antiga com intervalo acima de 60 minutos faz o formulário pedir a correção antes de salvar.

**Reverter:** `git revert` do commit. Nada no banco muda de forma (sem migração); a configuração gravada continua válida (o limite de 60 minutos vale só para o que se salva daqui em diante).

### 474. 2026-10-25 · DRE (seção 14 C): a rede no subtítulo ao entrar por "Ver a rede", e pagar ou editar a despesa voltam para a composição

**Fonte:** dois itens de DRE/composição na seção 14 C do Notion (decisões 464–465): "ao entrar por 'Ver a rede' com uma loja escolhida no topo, o subtítulo do DRE ainda mostra a loja do topo" e "pagar e editar a despesa não levam de volta para a composição". Regra seguida: a tela diz o que os números são (sem dado trocado de rótulo) e o caminho de volta não se perde.

**Mudanças:**
1. **Subtítulo da rede** (`rotuloDoEscopo`, `src/lib/erp/visao.ts`): DRE, CMV por categoria e Faturamento do mês dizem a loja aberta ou, sem loja aberta, "Rede Completa". Antes o subtítulo usava o rótulo do seletor do topo: com a Vila da Penha escolhida e "Ver a rede" clicado, os números eram da rede e o subtítulo dizia "Vila da Penha". O gráfico do Faturamento tinha o mesmo erro. No nível 1, o parceiro vem na frente ("Casa Alfa · Rede Completa", "Casa Alfa · Méier"; antes a loja aparecia sem o parceiro). As telas deixaram de receber o rótulo pronto (`contexto`) e recebem só o nome do parceiro no nível 1. A lista de Despesas sem filtro de loja (que mostra as despesas de todas as lojas do acesso) e a composição dizem a rede para quem a alcança, ou as lojas do acesso (`abrangenciaDasDespesas`), com o parceiro no nível 1; "Editar despesa" diz a loja da despesa, como o detalhe (antes as duas diziam a loja escolhida no topo).
2. **Voltar para a composição depois de pagar ou editar:** a despesa aberta pela composição de uma linha do DRE já voltava para ela (decisão 464), mas "Editar", "Marcar como paga", "Desfazer o pagamento" e "Não repete mais" abriam a despesa de novo sem esse caminho, e o "voltar" passava a levar para a lista do mês. Agora o caminho segue no link de editar e num campo escondido dos formulários, e a action devolve para a despesa com o mesmo "voltar". O caminho é conferido de novo no servidor como na página (`voltaDoRelatorio`: só caminho interno da área; no nível 1, só dentro da raiz do parceiro) — um caminho forjado no formulário é ignorado. Remover continua indo para a lista do mês (a despesa deixa de existir e a lista diz que foi removida).
3. **Toque de 44 px nas mesmas telas** (achado da matriz e da revisão desta fatia, anterior a ela): "definir" a meta (farol por canal), o nome da loja no "Por loja" do DRE e do Faturamento (lista do celular e tabela), as setas de mês do Faturamento e da lista de Despesas (40 px, agora 44 no toque como as do DRE, inclusive a seta sem link), "Ver a rede" e "Voltar para este mês" do Faturamento, "Voltar para o período de agora" do DRE, "Voltar para este mês" e "Ver o DRE" das Despesas, o nome da despesa na tabela (área de toque sem mudar a altura da linha), "Ver os períodos" do aviso de período fechado (44 px no toque também acima de 640 px, no tablet) e "Mostrar linhas zeradas" do DRE no celular (40 px). O "Recarregar" de um conflito ao remover a despesa também leva o caminho de volta.

**Não feito, de propósito:** a trilha "Despesas › Aluguel no DRE" (segue a rota, como as outras telas); o relatório de compras com mais de ~55 lojas no endereço (não afeta o Valentin's); taxa do iFood e CMV real sem abrir registros (são conta e painel próprio).

**Revisão independente:** reprovada na primeira rodada por três links abaixo de 44 px no toque nas telas da fatia ("Ver a rede" e "Voltar para este mês" no Faturamento, "Voltar para o período de agora" no DRE — a matriz só tinha visto a rede no período atual); corrigidos, com os "deveria" (subtítulo de editar despesa e da lista de despesas, testes de página que reproduzem o defeito real: loja no topo e `?rede=1`) e as sugestões (seta sem link, "Recarregar" do remover, parceiro na composição). Registrado: o Faturamento de quem não tem loja nenhuma no acesso passaria a dizer "Rede Completa" acima de "Nenhuma loja no seu acesso"; hoje não acontece (a equipe exige ao menos uma loja).

**Prova:** teste novo `erp-dre-volta` (rótulo do escopo; pagar, desfazer, "não repete mais" e editar devolvendo com a volta; caminho de fora da área e de outra raiz ignorado) e casos novos nos testes com banco do DRE (subtítulo da rede, da loja e do nível 1 no HTML; na despesa aberta pela composição, os dois links de editar e os formulários levam a volta, e sem volta nada muda). Navegador, no nível 1 com a Casa Alfa de teste e a Vila da Penha escolhida no topo: DRE, CMV por categoria e Faturamento dizem "Teste · Casa Alfa · Vila da Penha" e, depois de "Ver a rede", "Teste · Casa Alfa · Rede Completa"; da composição do Aluguel, a despesa abre com "Voltar para Aluguel no DRE", e o voltar continua o mesmo depois de editar e salvar, de marcar como paga e de desfazer o pagamento, e leva de volta à composição. Testes de página (com banco): com a Vila da Penha escolhida no topo, DRE, CMV por categoria, Faturamento e a lista de Despesas dizem "Rede Completa" com `?rede=1` (ou sem filtro, na lista); editar diz a loja da despesa com outra loja no topo. Matriz de 108 telas (DRE da rede, de um período anterior com e sem rede, CMV por categoria da rede, Faturamento da rede e de um mês anterior, lista de Despesas, edição da despesa e Tarefas × 6 tamanhos × claro e escuro), com teste de toque real (o ponto 21 px acima e abaixo do centro tem de cair no alvo): 0 falhas depois do item 3. Dados de teste: a despesa "Aluguel do salão" da Casa Alfa local foi salva sem mudança, paga e despaga (fica igual; o histórico dela registra os três passos).

**Reverter:** `git revert` do commit; nada no banco muda.

### 475. 2026-10-25 · Produção e navegação (seção 14 C): "Feitas hoje" diz se o lote já tem etiqueta; o "…" da trilha vira botão no toque

**Fonte:** dois itens de Produção e etiquetas na seção 14 C do Notion (decisão 462): "'etiqueta: falta/emitida' em cada linha de 'Feitas hoje'" e "o '…' da trilha como botão no toque". Regra seguida: estado escrito onde a cozinha olha, não só por cor, e todo alvo de toque com ação (COMEÇAR AQUI, seções 7 e 10).

**Mudanças:**
1. **Etiqueta em "Feitas hoje"** (Tarefas da cozinha): para quem imprime etiquetas na loja (`etiquetas.imprimir`; o nível 1 sempre), cada lote concluído hoje diz "com etiqueta" ou, em atenção e escrito, "sem etiqueta". Só é cobrado o lote que pode receber etiqueta, pela mesma regra da tela de imprimir (`motivoDoLoteSemEtiqueta`, que saiu de `etiquetas.ts` para o módulo puro `etiqueta-campos.ts` e é usada pelas duas): perdido (saiu zero), sem o pré-preparo que entra no estoque e vencido não mostram nada; o que já tem etiqueta diz "com etiqueta". Quem não imprime não vê a marcação. A leitura conta as etiquetas do lote na mesma consulta de "Feitas hoje" (`etiquetaDaFeita`, pura e testada). O código do lote não quebra no meio a 820 px. A linha continua abrindo o lote, onde está "Imprimir a etiqueta".
2. **O "…" da trilha é botão:** abaixo de 1280 px a trilha esconde os níveis acima da tela atrás de "…" — agora também o pai: fica "Início › … › tela atual" (antes "Início › … › pai › tela", e o pai, espremido, encavalava no título no toque, onde o link tem 44 px de largura mínima). Antes o "…" era um texto com dica de mouse (no toque, nada acontecia); agora é um botão (44 px no toque, nome acessível "Níveis acima: …") que abre a lista de todos os níveis acima da tela, cada um com o seu link. O painel abre em posição fixa logo abaixo do botão, sem passar das bordas (`Popover` com `fixo`, `posicaoDoPainelFixo`), porque a trilha recorta o que passa da largura e cortaria um painel comum; fecha ao redimensionar ou girar o tablet.
3. **Foco do teclado só no que aparece na trilha:** o link ou botão que não cabe inteiro na caixa da trilha (o "…" atrás do corte a 1024 no nível 1, com dois seletores) sai do Tab (`tabindex=-1`), medido de novo a cada mudança de tamanho (`ResizeObserver`); o leitor de tela continua lendo a trilha inteira. Antes o Tab parava num nível invisível (já acontecia com o pai encolhido).

**Revisão independente:** reprovada na primeira rodada porque, a 1024 no nível 1, o "…" recebia o foco do teclado sem aparecer; reprovada na segunda porque, no toque, o pai espremido encavalava no título e continuava no Tab, e o `inert` tirava a trilha também do leitor de tela — corrigidos com o pai no "…" abaixo de 1280 px e `tabindex=-1` só no que não cabe (itens 2 e 3). Corrigidos também os "deveria": o painel que ficava no lugar antigo ao girar o tablet (fecha quando a largura muda; a barra do navegador que some ao rolar, que só muda a altura, não fecha), o código do lote que quebrava a 820 (`whitespace-nowrap`), o pai escondido fora da lista do "…" e a falta de teste do shell; e as sugestões: lote vencido ou sem pré-preparo não aparece como "sem etiqueta" (regra única com a tela de imprimir).

**Escolha registrada:** entre 640 e 1279 px o pai fica sempre no "…", mesmo quando caberia (numa trilha curta com espaço sobrando, a área passa a estar a um toque). Medir e mostrar o pai só quando cabe traria de volta o encavalamento no toque; a 1280 px ou mais a trilha aparece inteira.

**Prova:** testes: `etiquetaDaFeita` e `motivoDoLoteSemEtiqueta` (perdido, sem pré-preparo, vencido, sem validade), `posicaoDoPainelFixo` (bordas da tela) e, com banco, "Feitas hoje" contando 0 e depois 1 etiqueta e cobrando só o lote que pode recebê-la; a tela das Tarefas com "sem etiqueta" para quem imprime e sem a marcação para quem não imprime. Navegador, com os 3 lotes concluídos hoje na Vila da Penha de teste: dois "sem etiqueta" e um "com etiqueta", como no banco; o "…" com 44 px a 820 e 1180, painel inteiro na tela, toque no primeiro link leva ao nível; no toque a 820 e 1180 e com mouse a 1180, a trilha mostra "Início › … › Aluguel do salão" sem encavalar, e o Tab vai de "Início" ao "…" e dali ao seletor; a 1024 no nível 1, do "Início" direto ao seletor; a 1440, a trilha inteira; girar de 1180 para 820 com o painel aberto fecha o painel. Matrizes de 108 e de 72 telas (Tarefas, despesa, DRE, Portal): 0 falhas desta fatia. Suíte com banco 2.936 aprovados, 46 pulados, 0 falhas.

**Reverter:** `git revert` do commit; nada no banco muda.

### 476. 2026-10-25 · Engenharia (seção 14 C): a paleta escura não diverge — guarda por teste em vez de juntar os blocos

**Fonte:** pendência de engenharia na seção 14 C do Notion (decisões 470–471): "as cores do tema escuro existem em dois conjuntos com os mesmos valores (`--site-*` no site e no Portal, `--ff-*` no ERP); juntar num só evita que divirjam". Achado ao olhar: são três blocos, porque o ERP repete o escuro (o escolhido pela pessoa e o do sistema). **Escolha:** um teste (`tests/paleta-escura.test.ts`) que compara os blocos — o escuro do sistema no ERP igual ao escolhido, variável por variável, e o site com o mesmo fundo, cartão, faixa, texto e vermelhos do ERP — em vez de reescrever o CSS. **Razão:** o CSS não junta numa regra só um bloco com e outro sem `@media`, e trocar valores por referências entre arquivos pede nova auditoria de contraste nos dois temas, sem ganho na tela; o teste dá a garantia que a pendência pedia (quem muda um bloco tem de mudar os outros). **Também:** `COR.sistema` (cor do módulo "Sistema", que saiu do menu) foi removida, no commit da decisão 475. **Reverter:** apagar o teste.

### 477. 2026-10-25 · Portal do cliente (seção 14 C): cadastrar cliente pela tela, sem comando no banco

**Fonte:** pendência de produto na seção 14 C do Notion (decisões 468–469): "cadastrar cliente no Portal ainda exige comando no banco (`docs/PORTAL.md`)". Regra seguida: o Rodolfo não programa — o que ele faz toda vez que pega um cliente novo não pode depender de SQL.

**Mudanças:**
1. **"Cadastrar cliente" no fim de `/rodolfo/portal`:** nome do cliente, questionário e a confirmação da marca. Cada questionário é de uma marca e cita a marca nas perguntas (o do Valentin's, em 3), então nenhum vem marcado e, ao escolher, a tela pede "Confirmo que este cliente é do Grupo Valentin's" — sem isso, um cliente novo receberia o formulário de outro (achado do revisor). "Cadastrar e gerar o link" cria o cliente e abre a página dele com "<nome> cadastrado. Copie o link abaixo e mande pelo WhatsApp do cliente.", trazido para a vista. A ajuda do nome avisa que é o título que o cliente vê e que não se muda pela tela.
2. **O endereço e o link nascem no servidor** (`src/lib/portal/cadastro.ts`): o endereço sai do nome sem acento nem símbolo ("Bar do Zé & Cia." → `bar-do-ze-cia`), com `-2`, `-3` se já existir — dois cadastros com o mesmo nome ao mesmo tempo não colidem (o banco recusa o repetido e o próximo número é tentado); o link é um código aleatório de 32 caracteres, como os de antes. O formulário é conferido no servidor: nome de 2 a 80 caracteres com letra ou número, sem caractere de controle e sem palavra (entre espaços ou hífens) maior que 24 letras; questionário só da lista (um valor forjado não chega ao banco); a marca confirmada; nome que ainda não existe, sem contar acento, caixa, espaço e apóstrofo ("Grupo Valentin’s", com o apóstrofo curvo que o teclado do celular digita, e "Grupo Valentins" = "Grupo Valentin's"), para não haver dois cartões e dois "Apagar as respostas" iguais. O título do formulário público e o do cabeçalho do painel quebram palavra que não cabe, em vez de passar da tela (contar letras não garante a largura: 24 maiúsculas medem 581 px). O cadastro e o registro de quem cadastrou (`portal_cadastrado`, com o nome) vão na mesma transação. Erro do banco (na leitura dos nomes ou na gravação) devolve "Não deu para cadastrar agora." no formulário, sem trocar a tela por uma página de erro, e vai para o log do servidor. Trocar de questionário desmarca a confirmação.
3. **O questionário continua no código:** um JSON por marca em `src/lib/portal/questionarios/`, com o hash fixado em teste; questionário de outra marca entra pelo repositório (a tela diz isso). `docs/PORTAL.md` trocou o SQL pela tela.

**Não feito, de propósito:** editar ou excluir o cadastro pela tela (apagar respostas já existe; excluir o cliente apagaria o histórico); criar questionário pela tela (o conteúdo vem do Rodolfo e é fixado por hash).

**Revisão independente:** aprovada na segunda rodada; os três "deveria" dela (título que passava da tela com palavra longa em maiúsculas, nome repetido com apóstrofo curvo ou sem apóstrofo, erro do banco sem registro no log) e duas sugestões (leitura dos nomes dentro da proteção de erro; confirmação desmarcada ao trocar de questionário; hífen separando palavras) entraram antes do commit. Reprovada na primeira rodada pelo questionário do Valentin's marcado por padrão para qualquer cliente; corrigido com a escolha sem padrão e a confirmação da marca, junto com os "deveria" (erro do banco sem quebrar a tela, ajuda do nome, palavra longa, teste sem sessão, nome repetido) e as sugestões (a função de cadastro confere o essencial sozinha; cadastro e auditoria na mesma transação, com o nome; apóstrofo fora do endereço; o nome do cliente no aviso; `autoCapitalize`).

**Prova:** testes `portal-cadastro` (endereço a partir do nome; conferência do nome, do questionário, da marca e do nome repetido, com os três apóstrofos; a ação cadastra com endereço livre e link novo, registra quem fez e abre a página; inválido, sem confirmação, repetido ou sem sessão não grava; erro do banco devolve a mensagem) e `portal-cadastro.db` (três cadastros simultâneos com o mesmo nome: três endereços, três links e três registros de auditoria; a função recusa nome sem letra e questionário inexistente). No navegador, a 390 px: apóstrofo curvo e sem apóstrofo barrados como repetido; o nome com 24 maiúsculas cabe no título do painel e do formulário público (390 e 844×390), sem rolagem lateral. Suíte com banco 2.939 aprovados, 46 pulados, 0 falhas; lint, typecheck e portão de conteúdo limpos.

**Reverter:** `git revert` do commit; os clientes já cadastrados continuam valendo (são linhas comuns de `PortalCliente`).

### 478. 2026-10-26 · Relatório de compras (seção 14 C): pedido para a rede sem listar as lojas no endereço

**Fonte:** ajuste conhecido da seção 14 C do Notion (decisões 464–465, "não feito, de propósito" da 465): "o relatório de compras com mais de ~55 lojas passa do limite do endereço de volta (não afeta o Valentin's; caminho: o relatório aceitar 'a rede' sem listar as lojas)". Achado ao olhar: com mais de 100 lojas, o relatório também cortava a lista em 100, calado — o número aberto pelo DRE deixaria de bater com o do DRE.

**Mudanças:**
1. **`?rede=1` no relatório de compras e nas duas comparações:** sem loja marcada, a loja escolhida no topo decide o recorte (como antes); com `rede=1`, valem todas as lojas do acesso — as mesmas que o DRE da rede soma (`filtroDeLojas` do alcance) — e a loja do topo é só dita: "Mostrando todas as suas lojas, não só <loja>, a loja escolhida no topo. Ver só <loja>". Marcar loja vale mais que a rede. A regra mora numa função só (`recorteDaVisao`, em `compras-relatorio-campos.ts`), usada pelo relatório, pelas comparações e pelo teste do DRE. A visão continua só filtrando: `rede=1` nunca amplia o acesso (quem vê duas lojas vê as duas).
2. **O DRE e o CMV por categoria da rede mandam `rede=1`** no lugar das lojas por extenso ("Pelas compras", "Ver as compras de…" e o valor de cada categoria). O endereço não cresce com o número de lojas: a nota aberta do relatório volta para ele com 150 lojas ou com 2.
3. **A rede segue adiante:** os links internos (abas, páginas, "Comparar com o período anterior", "Comparar os fornecedores"), a planilha e a impressão levam `rede=1`; o formulário de filtros a mantém (campo oculto) enquanto nenhuma loja for marcada; "Ver só <loja>" a tira. O aviso "Mostrando só <loja>…" passou a ser um componente só (`NotaDaVisao`) nas três telas.

**Não feito, de propósito:** um selo de filtro "rede" nas fichas de "Valendo" (o aviso já diz e oferece a saída; a caixa de lojas diz "Todas as minhas lojas"); "Limpar filtros" mantém a rede (a abrangência não é filtro: a tela continua dizendo todas as lojas), enquanto "Limpar" do formulário e "Limpar e recomeçar" voltam ao endereço sem filtros e, portanto, à loja do topo (recomeçar é voltar ao padrão). Marcar uma loja e depois tirá-la também volta à loja do topo, com o aviso "Mostrando só…" (como antes, quando as lojas iam por extenso). Num parceiro de loja única, o aviso da rede diria "todas as suas lojas, não só A" com os mesmos números (inofensivo). O corte em 100 lojas para lista marcada à mão continua (ninguém marca 100 caixas; a rede não passa mais por ela).

**Prova:** teste novo `erp-compras-rede` (ler e escrever `rede=1`; loja marcada vale mais; ida e volta pelo endereço; comparação de períodos e "comparar com o anterior" levam a rede; com 150 lojas o relatório da rede cabe na volta e a lista não cabia, e a lista era cortada em 100; a regra da loja do topo nos cinco casos; o aviso e o "Ver só"; o campo oculto do formulário) e `erp-dre-composicao.db` (os links da rede com `rede=1` e sem `loja=`; o total do relatório aberto pelo DRE bate com o DRE com uma loja no topo; a página do relatório e a da comparação de períodos, abertas de verdade com a Vila da Penha no topo, somam a rede e dizem o aviso com `rede=1`, e voltam à loja do topo sem ele — esse caso falha se a regra da página for desfeita). No navegador (Casa Alfa local, Vila da Penha no topo, 390 px): DRE e CMV por categoria da rede sem `loja=` nos links; o relatório abre com as 2 lojas e o aviso; "Ver só Vila da Penha" com 48 px no toque; mudar a data usada mantém a rede; a nota aberta das linhas volta para o relatório da rede; a comparação com o período anterior abre com a rede. Matriz 96 telas (relatório, linhas, histórico do insumo, duas comparações, DRE, CMV por categoria e o relatório sem rede; 6 tamanhos × claro e escuro): 0 falhas. Suíte com banco 2.945 aprovados, 46 pulados, 0 falhas; lint, typecheck e portão de conteúdo limpos.

**Revisão independente:** aprovada na primeira rodada, sem "deve". O "deveria" (a ligação da página com a rede não tinha teste: desfazer a regra na página deixava tudo verde) entrou antes do commit, com o teste das páginas; as sugestões (marcar e desmarcar loja, os dois "limpar", parceiro de loja única) estão registradas acima. O revisor conferiu também a planilha e a impressão com `rede=1` (mesmas lojas e total da tela), a navegação interna inteira levando a rede e o estoque/consumo intacto.

**Reverter:** `git revert` do commit; nada no banco muda. Links antigos com as lojas por extenso continuam funcionando.

### 479. 2026-10-29 · Ajuda em sequência guiada: os cards flutuantes da tela formam um passo a passo que a pessoa avança ou encerra

**Fonte:** decisão vigente de Rodolfo de 25/10/2026 no Notion ("Refinamento prioritário de UX — ajuda dispensável", "Referência aprovada — treinamento contextual em card flutuante"): "todos os pop-ups educativos do portal flutuantes, passando de um ponto ao próximo à medida que a pessoa fecha cada explicação". Substitui, só no que conflita, o X que apenas dispensava o card (decisões de 23 e 24/10) e a proibição genérica de sequência de pop-ups. Vale para o padrão compartilhado (`pontos.tsx`), então chega a todas as telas que já têm pontos.

**Mudanças:**
1. **A sequência:** os pontos visíveis e permitidos da tela, na ordem da página (`ajuda-sequencia.ts`, regras puras), formam os passos. Um card por vez, perto do botão do ponto, com o botão realçado e o véu vermelho clarinho. O X ("Fechar etapa e continuar") e "Continuar" abrem o próximo; no último, viram "Fechar ajuda"/"Concluir" e concluem, sem voltar ao início. "Encerrar ajuda", Escape e tocar fora saem da sequência inteira, sem avançar. Progresso "2 de 5" lido pelo leitor de tela. Sem temporizador, sem tempo mínimo.
2. **Início automático:** a regra da 1ª visita e dos 7 dias decide quando a sequência pode começar sozinha, uma tentativa por visita, comece ou não. Ao começar, todos os passos contam como vistos, num lote só (uma transação). Não começa por cima de quem digita: o botão do 1º ponto e o campo em foco precisam ficar livres do card; senão, a tentativa se gasta. Não começa com o menu ou a gaveta de ajuda abertos. Depois de encerrar, não recomeça na mesma visita. "Não mostrar novamente" tira o ponto da sequência automática; o botão dele continua abrindo.
3. **Ajuda completa e card nunca juntos:** a gaveta "?" (botão do topo, atalho de teclado ou "Ver passo a passo") fecha o card e gasta a tentativa da visita.
4. **Tela e foco:** o card cabe na tela (topo com o X e rodapé com Encerrar/Continuar sempre à vista; só o texto rola); avançar leva o foco ao card e rola só o necessário para o botão ficar acima dele (sem movimento se a pessoa pediu menos movimento); girar o aparelho ou mudar o tamanho da janela reposiciona o card aberto; encerrar devolve o foco a onde a pessoa estava. Se um ponto some ou aparece no meio, o "2 de 5" e o Continuar/Concluir se refazem, sem apontar para o que não está na tela.
5. **Nada muda nos dados:** abrir, avançar e encerrar não gravam, não enviam e não mexem no formulário; a preferência é por pessoa.
6. **Celular de verdade (4ª conferência):** só campo de digitar conta como "alguém digitando" (rádio, caixa de seleção e lista não), então girar o aparelho com o foco num botão de escolha reposiciona o card; o card só se reposiciona quando a largura muda ou o aparelho gira (a barra de endereço recolhendo enquanto a pessoa rola não puxa a página); com alguém digitando, a página sobe só o necessário para o campo continuar à vista, e com teclado virtual o card sobe junto com a parte visível da tela; um aviso discreto ("Role o texto para ver o resto") aparece quando o texto do card rola.
7. **Vistos e foco:** a sequência que começou sozinha marca como vistos os passos que alcança, inclusive os que aparecem no meio (antes, só os da partida); "Encerrar" devolve o foco ao campo em que a pessoa trabalhava com o card aberto.

**Não feito, de propósito:** "Pular etapa" separado do X (o X já avança uma etapa); áudio "Ouvir explicação" (seção própria do plano, ainda não liberada); começar só pelo ponto novo quando só ele está elegível (hoje a sequência começa nele, mostrando "6 de 6"; fica para Rodolfo decidir se é assim). **Hipótese sem prova:** o comportamento com teclado virtual e barra de endereço de um celular real (Android e iPhone) — o navegador de teste só simula mudando a altura da tela; conferir num aparelho.

**Revisão independente:** cinco conferências. A 1ª e a 2ª (de outro revisor) reprovaram, com 9 e 3 achados corrigidos: "visto" gravado passo a passo perdia passos (agora um lote, numa transação); 7 dias reiniciando na volta pela navegação; início antes do alvo à vista; "Desligar" dicas que não encerrava; Escape tirando o foco de quem digita; realce sob a barra do topo; folga que deslocava o menu; leitor de tela sem o "passo 2 de 6"; lista de lojas cortada no celular; alturas reais de celular; conta da folga. A 3ª reprovou: a gaveta aberta na chegada adiava o início, que vinha depois por cima de quem digitava; girar o aparelho escondia o alvo; o atalho "?" não fechava o card; o campo em foco ficava sob o card. A 4ª reprovou: girar com o foco num rádio ou numa caixa não reposicionava, e apontou a barra de endereço puxando a página, os passos novos sem visto e o foco ao encerrar. A 5ª **aprovou**, com duas sugestões atendidas (teto do card ao fechar o teclado; o deslizar da parte visível no iPhone). Confirmação final (19debd7): os ajustes da 5ª fechados, nada novo de "deve" ou "deveria"; 479 aprovada e 480 aprovada sem ressalva.

**Prova:** testes `erp-ajuda-sequencia` (regras puras da sequência e guardas do provedor), `erp-ajuda-pontos.db` (o lote de vistos numa transação) e o restante da ajuda. No navegador (build de produção local), os roteiros das conferências: sequência completa em 1280×800, 390×664 (tema escuro) e 375×553; fluxos de encerrar, Escape, tocar fora, gaveta × card, "Desligar" dicas, rascunho preservado e nenhum insumo criado (16 antes e depois); 7 dias e "nunca" simulados no banco; Dora e Gil no mesmo navegador; Otto sem R$; alvo que some e volta; rotação 820×1180 ↔ 1180×820, 390×664 ↔ 664×390 e 768×1024 ↔ 1024×768 com todos os passos à vista; gaveta na chegada e atalho "?" sem card junto; menu aberto na chegada; campo em foco nunca sob o card (0 de 3 pontos cobertos em 4 telas); "Encerrar" devolvendo o foco ao campo onde ele fica livre (1600 e 1920 px).

**Reverter:** `git revert` dos commits e45c969, af6b68b, b190793, b3ffda7 e 19debd7 (só a parte da 479); preferências gravadas continuam válidas.

### 480. 2026-10-29 · Cadastro de insumo: a explicação de unidade, embalagem e custo sai do corpo e vai para os cards da sequência

**Fonte:** "Complemento educacional — unidade, embalagem e custo" (Rodolfo, 25/10/2026, no Notion) com a interação da 479: a frase de abertura e os exemplos ficam nos cards flutuantes; na página, só rótulos, unidades, obrigatoriedade, erros e avisos essenciais.

**Mudanças:**
1. **Cards novos no cadastro:** o ponto da unidade abre com "Escolha a unidade pelo jeito que você usa o insumo, não pela embalagem em que ele vem." e avisa: "Com a unidade marcada, esta ajuda segue para quanto vem na embalagem e o custo." (frase que vale também no editar com a unidade travada). Pontos novos "Quanto vem na embalagem" e "Custo inicial e frete" junto dos campos. A seção "Entenda com exemplos" (aipim, margarina, refrigerante, dúvida sobre o conteúdo, 1 kg = 1.000 g e 1 L = 1.000 ml) abre pelo "Ver passo a passo".
2. **A sequência chega aos pontos novos:** o ponto declara a região que explica (`alvo`): tocar ou digitar na unidade, no campo "Quanto vem" ou no custo não encerra a sequência, e o Continuar segue para os pontos que apareceram depois da unidade (7 de 8, 8 de 8), que contam como vistos. O card mira o botão e a região juntos e, quando a região não cabe acima dele, encolhe (até o mínimo, com topo e rodapé à vista; o texto rola dentro): no celular em pé e deitado, não cobre os botões da unidade, o campo, a Medida, o custo, "Ainda não sei o custo" nem o frete. Os rótulos do custo e do frete têm altura em rem (a classe de 40 px virava 44 px no toque e mudava a "Outra embalagem").
3. **Ficam na tela:** rótulos, Medida, "(R$ por embalagem de compra)", "(se pagar)", erros, a conta ao vivo e a origem do custo. Sem o ponto para a pessoa, o texto antigo continua. "Outra embalagem" não muda.
4. **R$ por permissão:** os exemplos em dinheiro (aipim, margarina, custo) só para quem vê custo (`compras.ver`), conferido no HTML e nas respostas, não só escondido.

**Não feito, de propósito:** o exemplo do custo segue fixo em kg (o registro de textos é estático; o texto da tela que acompanhava a unidade saiu do corpo por decisão); validação acompanhada com o cliente fundador (operação, com Rodolfo); áudio (seção própria).

**Revisão independente:** a revisão da 480 aprovou com ressalvas: "Quanto vem" e o custo nunca entravam na sequência (escolher a unidade encerrava) e o card cobria os controles que explica; seis sugestões de texto e alinhamento, cinco atendidas. A 4ª conferência reprovou as correções (o frete coberto no celular, a classe de 40 px que virava 44 px no toque e mudava a "Outra embalagem"). A 5ª **aprovou** com um "deveria": no celular deitado o card encolhia até meia linha; atendido com o mínimo de umas três linhas, aceitando o fim da região sob o card nessa posição (troca proposta pelo revisor). Confirmação final (19debd7): os ajustes da 5ª fechados, nada novo de "deve" ou "deveria"; 479 aprovada e 480 aprovada sem ressalva.

**Prova:** teste `erp-ajuda-insumo-480` (shell real; textos fora do corpo com os pontos; texto antigo sem os pontos; "Outra embalagem" igual; ordem dos cards; a conta dos exemplos; sem R$ para perfil sem `compras.ver`; três mutações pegas). No navegador, 70 de 70 conferências das correções (390×664, 375×553, 820×1180, 1280×900, 1024×768: tocar em Quilo não encerra; "Quanto vem" 7 de 8 e "Custo inicial e frete" 8 de 8; o card não cobre unidade, campo, Medida nem custo; tocar fora encerra; o digitado fica; sem rolagem lateral) e 90 de 90 da rodada anterior (perfis com e sem R$, formulário preservado).

**Reverter:** `git revert` de 342c42f e da parte da 480 em b190793, b3ffda7 e 19debd7; versão da entrada `insumo-novo` volta a 4 com o `ajuda.lock.json`.

### 481. 2026-10-29 · INT-1.1: a fundação de dados da Central de Integrações

**Fonte:** PRIORIDADE 004 (H0 e Onda 1 liberadas por Rodolfo em 28/10/2026) e o "Plano de execução — Integração iFood no FlowFoods ERP", seções 3.2 e 3.5. Aceite da fatia: "teste prova que o parceiro A não vê conexões do parceiro B".

**Mudanças (migration aditiva `20261115000000_erp_integracao_fundacao`):**
1. **Globais, só do nível 1 e do serviço:** `IntegracaoApp` (app do provedor por ambiente; guarda o Client ID e só o NOME da variável do cofre, nunca o segredo) e `IntegracaoToken` (cifrado). O papel do tenant não alcança (REVOKE).
2. **De tenant, com RLS forçada e sem DELETE:** `IntegracaoConexao` (a loja do iFood ligada à `Loja` e, se houver, à marca), `IntegracaoConexaoModulo` (o estado de cada módulo numa conexão) e `LiberacaoDeModulo` (decisão 482). Desligar, pausar e bloquear são estados; o histórico fica.
3. **O banco como cinto:** uma loja do iFood ativa num parceiro só, em toda a base (índice único parcial, fora da RLS); TEST só no parceiro de homologação (`ParceiroFlow.homologacaoDeIntegracao`) e PRODUCAO nunca nele; o módulo usa um app do mesmo provedor e ambiente que tem o módulo; a identidade da conexão não muda e a desligada não volta (ligar de novo é linha nova); o app não se apaga. Sem relação Prisma do app (global) para os módulos (tenant): o teste-portão pegou que ela abriria leitura de dado do parceiro pelo cliente do portal.
4. **Serviços** em `src/lib/integracoes/core` (`campos`, `estados`, `apps`, `conexoes`), com histórico do parceiro na mesma transação e mudança de estado otimista (quem chega segundo não sobrescreve). O histórico do parceiro não mostra as entidades da Central até as telas da INT-1.8.
5. **Conferidor pós-deploy** cobra as tabelas, a RLS forçada, o REVOKE das globais, os CHECKs, o índice parcial e os gatilhos.

**Não feito, de propósito:** telas (INT-1.8); a troca de `homologacaoDeIntegracao` com conexão já ligada não é travada pelo banco (só o nível 1 grava; a tela da INT-1.8 vai recusar).

**Revisão independente:** revisão independente de INT-1.1 a 1.3 em duas rodadas e um recheque. Primeira rodada: INT-1.1 **reprovada** por um "deve" (os gatilhos que rodam como dono podiam ser enganados por tabela temporária criada pelo papel do tenant) e INT-1.2 e INT-1.3 aprovadas com onze "deveria" — todos corrigidos na decisão 487. Recheque: as quatro fatias (INT-1.1 a 1.4) **aprovadas**, com quatro "deveria" novos corrigidos na decisão 488. O revisor refez os ataques sem sucesso e rodou 28 + 5 mutações; as que sobreviveram viraram teste.

**Prova:** `integracao-fundacao` (12, sem banco), `integracao-fundacao.db` (7, Postgres: o parceiro B não vê nem muda a conexão do A; a mesma loja do iFood em dois parceiros recusada; TEST fora da homologação recusado; módulo com app errado recusado; mutações do índice e do gatilho pegas) e `integracao-fundacao-migracao.db` (a migration com dado antigo como superusuário, como dono não-superusuário com RLS forçada e como dono sem RLS: nada some, sem aviso, as regras pelo papel do tenant, o conferidor limpo e acusando índice, gatilho, RLS e REVOKE faltando; duas mutações da migration pegas).

**Reverter:** a migration é aditiva; `git revert` de fa1898b tira o código. As tabelas podem ficar (vazias) ou sair com `DROP TABLE` das cinco e `ALTER TABLE "ParceiroFlow" DROP COLUMN "homologacaoDeIntegracao"`.

Fora da integração, no mesmo bloco de trabalho (f0ce242): na suíte completa com banco, três "Montar lote" juntos num banco novo fizeram colidir o upsert da sequência padrão (o upsert do Prisma não é atômico); a sequência e os passos passaram para a mesma transação travada dos modelos de texto da decisão 473.

### 482. 2026-10-29 · A base da liberação de módulos por parceiro, começando pelo módulo Integração

**Fonte:** decisão de Rodolfo de 25/10/2026 ("cada módulo liberado individualmente por Rodolfo para cada Parceiro Flow") e INT-1.1 ("cadeado do módulo Integração").

**Mudanças:** `src/lib/erp/liberacao.ts` com `MODULOS_COM_LIBERACAO = ['integracao']`. Sem registro, o módulo nasce bloqueado. Acesso efetivo = módulo liberado para o parceiro E a permissão da pessoa e da loja. Mudar a liberação trava por parceiro e módulo, é idempotente (repetir não cria registro nem histórico) e grava LIBEROU/BLOQUEOU no histórico do parceiro. Bloquear não apaga dado.

**Não feito, de propósito:** os módulos que já existem não dependem da liberação (o estado inicial deles não foi decidido e esta base não tira nem dá acesso); catálogo com cadeado, pedido do parceiro e central de solicitações ficam para a rodada da liberação.

**Prova:** casos de liberação em `integracao-fundacao` e `integracao-fundacao.db`.

### 483. 2026-10-29 · Os estados de um módulo numa conexão

**Mudanças:** `src/lib/integracoes/core/estados.ts` (puro): NAO_SOLICITADO → SOLICITADO → AUTORIZADO → ATIVO ⇄ PAUSADO; 403 do provedor leva a ERRO_PERMISSAO, que para sem nova tentativa automática (consultar loja não autorizada é infração no iFood). No TEST, a loja de teste já vem autorizada para o app de teste (NAO_SOLICITADO → AUTORIZADO); em PRODUCAO, nunca: toda loja passa pelo pedido e pela aprovação do responsável dela. Só ATIVO sincroniza.

**Prova:** `integracao-fundacao` (transições válidas e inválidas, o atalho só no TEST).

### 484. 2026-10-29 · INT-1.2: cofre e configuração

**Fonte:** plano da integração, seções 3.5 e 3.6; aceite "o boot falha com mensagem clara se faltar variável".

**Mudanças:**
1. **`core/cofre.ts`:** o segredo do app é lido pelo NOME guardado no cadastro; o valor nunca entra no banco, no log nem no erro. Chave de cifragem de 32 bytes (hex ou base64). Token cifrado em AES-256-GCM, com o app como contexto (AAD) e formato versionado `v1`: token copiado de outro app não decifra. Chave geral `INTEGRACAO_IFOOD_ATIVA` (só "true" liga). Base da API só https em `*.ifood.com.br`. `conferirConfiguracao` lista tudo o que falta, sem valor; `exigirConfiguracao` para com mensagem clara.
2. **`core/ambiente.ts`:** o cabeçalho de homologação vai só no TEST e é conferido antes de enviar; PRODUCAO nunca leva.
3. **Compose e Dokploy:** o serviço de segredos gera `integracao_chave_cifragem`; só o worker recebe as variáveis da integração, desligada por padrão. `exportar-segredos.sh`, `.env.example` e `DEPLOY_DOKPLOY.md` atualizados. `npm run integracao:conferir` mostra só nomes e presença.

**Não feito, de propósito:** chamar `exigirConfiguracao` no início do serviço da integração no worker: vem com os jobs (INT-1.6). Até lá, o aceite "o boot falha com mensagem clara" fica **parcial**: o comando da INT-1.4, única chamada ao iFood hoje, começa por ela.

**Revisão independente:** ver 481 e 487 (o cofre lia qualquer variável pelo nome e a chave de cifragem ia também para o web: corrigido na 487).

**Prova:** `integracao-cofre` (10).

### 485. 2026-10-29 · INT-1.3: o cliente iFood

**Fonte:** plano da integração, seções 3 e 4, com o contrato da referência Authentication da skill iFood v3. Aceite: "testes contra servidor simulado; teste 'produção nunca envia o header'".

**Mudanças:**
1. **Token do app (`ifood/auth.ts`):** client_credentials com campos camelCase em form; um token por app, guardado cifrado e em memória, renovado 10 minutos antes de vencer. Uma renovação por vez no processo (mesma promessa para quem pedir junto) e entre processos (trava do banco por app, relendo o guardado depois de pegar a trava). Credencial recusada (400, 401 ou 403 na rota do token) para com erro claro, sem repetir nem trocar de app.
2. **Chamadas (`ifood/http.ts`):** limitador por família de rota a 90% do limite do iFood; 401 renova o token uma vez; 403 e 400 não repetem; 429 respeita Retry-After; 5xx e falha de rede com espera crescente (1 s, 2 s, 4 s… até 30 s) e sorteio; caminho validado; o registro de cada chamada leva método, caminho, status, tentativa, duração e requestId, nunca token, segredo ou corpo.
3. **Armazém no banco (`core/armazem-token.ts`):** `IntegracaoToken` com `pg_advisory_xact_lock` por app.

**Não feito, de propósito:** nenhuma chamada ao iFood. A primeira é a leitura TEST da INT-1.4, por comando no servidor, que depende do segredo do app Teste (C) no Dokploy (INT-0.3, Rodolfo).

**Revisão independente:** ver 481 e 487 (trava sem a transação, tempestade de tokens no 401, validade curta, limitador que estourava no primeiro minuto e cliente que ignorava a chave geral: corrigidos na 487).

**Prova:** `integracao-cliente-ifood` (13: token em cache e single-flight; renovação perto de vencer; credencial recusada sem repetir; 401 renova uma vez; 403 e 400 sem repetir; 429 com Retry-After; 5xx e rede com espera; produção nunca envia o cabeçalho; registro sem segredo) e `integracao-token.db` (dois processos ao mesmo tempo fazem um pedido só; guardado cifrado; invalidar apaga; tirar a trava faz o teste falhar).

### 486. 2026-10-29 · INT-1.4: o comando da primeira leitura oficial no TEST (construído e testado; a execução real depende do segredo e do deploy)

**Fonte:** plano da integração, seção 5 (INT-1.4: "comando de servidor, fora do CI, que autentica com o app Teste (C), lista as lojas e consulta o Analytics na loja de teste") e seção 6 (passo 4); contrato da skill iFood v3 (referências Merchant e Analytics v1 e o percurso do Analytics).

**Mudanças:**
1. **`ifood/leitura-test.ts`:** só o app de TEST (categoria TEST, com Analytics) e só com a chave geral ligada; lista as lojas que o app enxerga (`GET /merchant/v1.0/merchants`) e consulta apenas uma loja dessa lista (consultar loja não autorizada é infração no iFood). Analytics em dois passos: o payload mínimo da skill (diagnostica o acesso) e, só com ele certo, a consulta diária do plano (seção 4), que é a base do contrato da INT-1.5. `POST /analytics/v1.0/merchants/{id}/orders/kpis`, sem `sort`, marcado como leitura repetível. 403 explica o que conferir no Developer.
2. **`ifood/comando-leitura-test.ts` e `npm run integracao:ler-test`:** confere a chave geral e a configuração (`exigirConfiguracao`), acha o app de TEST na Central ou cadastra com o Client ID (público; o segredo fica no cofre), usa o cliente da INT-1.3, grava a evidência num arquivo dentro do worker (sem token nem segredo, conferido antes de gravar) e um registro de auditoria (`integracao.leitura-test`). Um 403 descarta o token guardado. Saída 0, 1 ou 2.
3. **`DEPLOY_DOKPLOY.md`:** como rodar no servidor.

**Não feito, de propósito:** rodar de verdade. Depende de Rodolfo pôr `IFOOD_TEST_CLIENT_SECRET` no Dokploy (INT-0.3), de o código chegar ao servidor (merge e deploy, decisão de Rodolfo) e de `INTEGRACAO_IFOOD_ATIVA=true`. Sem o HTTP 200 oficial registrado, a INT-1.4 continua aberta e a INT-1.5 a 1.7 esperam a resposta real.

**Prova:** `integracao-leitura-test` (9: os pedidos do contrato e o cabeçalho de homologação em toda chamada às APIs e nunca na do token; app que não é de teste recusado antes de chamar; loja fora da lista nunca consultada; duas lojas pedem `--loja`; nenhuma loja; 403 sem seguir adiante; lista em formato inesperado; datas e argumentos) e `integracao-leitura-test.db` (3: recusa antes de chamar; com o Client ID, cadastra, lê, guarda cifrado, grava evidência sem token nem segredo e audita; rodar de novo reaproveita app e token; 403 descarta o token). Duas mutações pegas.

### 487. 2026-10-29 · Central de Integrações: rodada de correção da revisão independente (INT-1.1 a 1.3)

**Fonte:** revisão independente de INT-1.1 a 1.3: INT-1.1 reprovada por um "deve"; INT-1.2 e INT-1.3 aprovadas com "deveria".

**Mudanças (migration aditiva `20261116000000_erp_integracao_endurecimento` e código):**
1. **"deve" — gatilhos enganáveis por tabela temporária:** as três funções que rodam como dono (`erp_integracao_conexao_confere`, `erp_integracao_modulo_confere` e a `erp_exigir_parceiro_ativo` da 0.2) ficam com `search_path = <schema>, pg_temp`. Antes, uma tabela temporária `"ParceiroFlow"` ou `"IntegracaoApp"` criada pelo papel do tenant era lida no lugar da verdadeira e furava as regras de TEST e PRODUCAO. O conferidor pós-deploy cobra o `pg_temp` no fim.
2. **Marca de homologação trocada com conexão ligada:** desligar sempre passa; módulo novo numa conexão que não combina mais com o parceiro é recusado.
3. **Isolamento conferido de verdade:** SQL cru do outro parceiro não enxerga nenhuma das três tabelas de tenant; o tenant não tem DELETE nelas; nas globais, nenhum privilégio. O conferidor passa a cobrar política, ausência de DELETE, política a mais e qualquer privilégio nas globais.
4. **Produção só homologada:** ativar ou retomar módulo em PRODUCAO exige o app HOMOLOGADO (regra e banco); o cliente não chama o iFood com a chave geral desligada nem para app de produção sem homologação (nem o pedido de token).
5. **Módulo e conexão:** módulo só nasce e só ativa em conexão ativa (trava de leitura na linha, contra a corrida com o desligar); desligar pausa os módulos ativos na mesma transação e conta no histórico.
6. **App e cofre:** provedor, ambiente, categoria e Client ID do app não mudam; o nome do segredo é só `IFOOD_<NOME>_CLIENT_SECRET` (cofre, formulário e CHECK): a chave de cifragem ou a URL do banco não podem mais ir ao iFood como segredo; decifrar exige tag de 16 bytes; a base da API só aceita `https://merchant-api.ifood.com.br`; a chave de cifragem só vai para o ambiente do worker.
7. **Token:** ler e gravar dentro da transação da trava (funciona com pool de uma conexão), espera pela trava limitada, pedido inteiro num prazo menor que o da trava (o iFood pedir para esperar mais para com erro claro, sem segurar a trava nem emitir dois tokens), falha do banco vira frase sem detalhe interno; um 401 descarta só o token que levou o 401 (oito chamadas juntas fazem uma renovação, não oito); margem de renovação de 10 minutos ou metade da validade; validade aceita até 24 h.
8. **Chamadas:** limitador por janela deslizante (em nenhum intervalo de 60 s passa mais de 90% do limite); falha de rede ou 5xx só se repete em leitura (GET ou POST de leitura marcado); 429 sempre; redirecionamento recusado e corpo de resposta limitado a 10 MB, com teste contra servidor local; Retry-After só em segundos inteiros ou data HTTP.

**Não feito, de propósito:** a chamada de `exigirConfiguracao` no início do serviço da integração no worker vem com os jobs (INT-1.6): hoje só o comando da INT-1.4 chama o iFood, e ele começa por ela. O aceite "o boot falha com mensagem clara" da INT-1.2 fica registrado como parcial até lá. A troca da marca de homologação com conexão ligada não é travada no banco (só o nível 1 grava; a tela da INT-1.8 vai recusar).

**Revisão independente:** recheque aprovou as quatro fatias; refez o ataque da tabela temporária nas três funções (recusado) e confirmou cada correção com mutação. Quatro "deveria" novos: decisão 488.

**Prova:** `integracao-fundacao.db` (11, com os casos da 487: tabela temporária recusada nos dois gatilhos; outro parceiro sem ver nada por SQL cru; sem DELETE; nenhum privilégio nas globais; marca trocada e desligar; produção só homologada; desligar pausa; app imutável; nome do segredo), `integracao-fundacao-migracao.db` (3 perfis, agora com a migration da 487: `pg_temp` nas três funções, o ataque recusado, desligar com a marca trocada, app imutável, segredo restrito, conferidor acusando o `pg_temp` faltando), `integracao-cliente-ifood` (19), `integracao-token.db` (2, com pool de uma conexão), `integracao-transporte` (4, servidor local), `integracao-cofre`. Mutações pegas: tirar o `pg_temp` (o ataque passa a gravar e o teste falha), voltar ao 401 que apaga qualquer token (9 pedidos de token em vez de 2), ler e gravar fora da transação (o pool de uma conexão trava), seguir redirecionamento.

### 488. 2026-10-29 · Central de Integrações: ajustes do recheque (marca de homologação ao ativar, comando no servidor, D-1, política inteira)

**Fonte:** recheque da revisão independente (INT-1.1 a 1.4 aprovadas, quatro "deveria").

**Mudanças (migration aditiva `20261117000000_erp_integracao_ajustes` e código):**
1. **Marca de homologação ao ativar:** trocada a marca do parceiro, um módulo que já existia também não ativa nem retoma (antes, só o módulo novo era recusado). O `search_path` seguro vai na própria função (`SET search_path FROM CURRENT` com o caminho `<schema>, pg_temp` fechado na sessão da migration). A guarda de sincronização (`podeSincronizar`) passa a exigir o ambiente combinando com a marca e o app pronto (de TEST, ou de produção homologado).
2. **Comando no servidor:** os comandos documentados (`integracao:conferir`, `integracao:ler-test`) carregam os segredos como o worker (`docker compose exec worker sh -c '. ./scripts/exportar-segredos.sh && npm run ...'`); como estavam, falhavam no deploy padrão sem chamar o iFood.
3. **D-1:** a leitura TEST recusa o dia de hoje e datas futuras antes de chamar (intervalo inválido com 400 conta como infração no iFood).
4. **Política inteira:** o conferidor confere também a cláusula de gravação (WITH CHECK) da política, gatilho desligado e o papel do tenant sem CREATE no schema; o teste tenta gravar em nome de outro parceiro nas três tabelas.
5. **Também:** 401 com a trava do token sem responder devolve "não autenticado" com a frase, sem estourar; `mudarModulo` traduz a recusa do banco; o teste do ataque usa os tipos enum (não falha por erro de tipo); testes novos de tag curta, evidência com segredo recusada, consulta do Analytics repetível e chave só no worker.

**Não feito, de propósito:** os módulos do app (`modulos`) continuam editáveis (acrescentar módulo é uso legítimo); app que volta de HOMOLOGADO deixa o módulo ATIVO no banco, mas o cliente bloqueia a chamada e a guarda de sincronização também; limitador por processo (o comando e o worker terão limitadores separados): tratar na INT-1.6.

**Revisão independente:** confirmação final: N1 a N4 fechados, nada novo de "deve" nem de "deveria"; ataque com tabela temporária contra o gatilho novo recusado; 4 mutações no banco e 9 no código, todas pegas.

**Prova:** `integracao-fundacao.db` (11), `integracao-fundacao-migracao.db` (3 perfis, agora com as migrations 487 e 488: `search_path` na própria função, módulo existente que não ativa depois da troca da marca, conferidor acusando gatilho desligado, CREATE no schema e WITH CHECK aberto), `integracao-leitura-test` (11), `integracao-leitura-test.db` (4), `integracao-cliente-ifood` (20), `integracao-cofre`, `integracao-segredos-worker` (3). Mutação pega: voltar a função do módulo à versão da 487 (o módulo passa a ativar e o teste falha).

### 489. 2026-10-29 · Publicação com autorização permanente; leitura TEST pelo GitHub; segredo que combina com o ambiente

**Fonte:** Rodolfo, 29/10/2026: "Pode sempre sem pedir minha permissão" (merge e deploy). Plano: a leitura TEST oficial é um comando manual no servidor, com registro (seção 7), e a sessão do Claude não alcança a VPS.

**Mudanças:**
1. **Publicação:** a versão de trabalho foi para a `master` (avanço rápido `f478efa` → `2d4bdfe`: 81 commits, 9 migrations aditivas), portão verde (lint, tipos, testes com banco, build) e deploy no Dokploy às 09h34 UTC. A autorização ficou escrita no `CLAUDE.md` (seção "Publicação"): merge e deploy sem pedir; segredos, app de produção, homologação, ativação por loja e custo novo continuam com Rodolfo; nunca ler as variáveis do Dokploy pela API.
2. **Leitura TEST sem terminal:** etapa `leitura-ifood-test` no `reerguer-vps` (barney-ops). Um compose de uso único com o docker.sock (o mesmo caminho que recriou o Traefik em 24/10) roda no worker o comando da INT-1.4 com limite de 15 min, mostra só sim/não das variáveis da integração, devolve o resultado no log e é removido no fim, mesmo com o job cancelado. Sem Client ID, usa o do Teste (C). Worker sem o comando (deploy antigo) e tempo esgotado têm mensagem própria.
3. **Segredo × ambiente:** app de teste só com segredo `IFOOD_TEST_..._CLIENT_SECRET`; app de produção nunca com ele. Conferido no cadastro (`lerApp`), na leitura TEST e antes de qualquer pedido de token (`porQueNaoChamar`). Antes, um app de teste cadastrado por engano com `IFOOD_BI_CLIENT_SECRET` pediria token com a credencial de produção pelo caminho do TEST, sem o portão da homologação.

**Revisão independente:** a etapa foi aprovada com ressalvas, sem nada que bloqueasse. Os três "deveria" foram corrigidos: o limite de tempo no worker com espera maior que ele; o erro do npm visível; e a trava segredo × ambiente, que estava fora do diff e virou o item 3. Dos opcionais, entraram: pular a espera se o compose falhar, não seguir sem conferir sobras, minúsculas, Client ID padrão, alvos numa linha só e a remoção garantida.

**Prova:**
- Simulador local da etapa, com Dokploy e docker falsos: recusas de entrada, worker sem o comando (saída 4), chave geral desligada (saída 2) e limite de tempo (124).
- `integracao-fundacao` (cadastro recusa a troca nos dois sentidos; `IFOOD_TESTE_...` continua de produção), `integracao-cliente-ifood` (nada sai, nem o token, nos dois casos trocados) e `integracao-leitura-test` (app de teste com segredo de produção recusado antes de chamar).

**Reverter:** `git revert` do commit; a etapa é só um arquivo de operação. Sem migration.

### 490. 2026-10-29 · INT-1.8, primeira parte: a Central de Integrações do nível 1

**Fonte:** PRIORIDADE 004 (INT-1.1 a INT-1.8 liberadas por Rodolfo em 28/10/2026) e o "Plano de execução — Integração iFood no FlowFoods ERP", seção 3.4. Enquanto a leitura TEST real espera o segredo no painel, a parte da INT-1.8 que não depende de dado: a Central no nível 1. As Integrações do parceiro (tela do nível 2 e 3) ficam para a segunda parte; o Painel iFood e o selo no Faturamento dependem da INT-1.5 a 1.7.

**Mudanças:**
1. **`/rodolfo/integracoes`** (menu Parceiros Flow › Integrações): mostra os apps no iFood, as leituras de teste, os parceiros e o cadastro de app.
   - Por app: Client ID, categoria, homologação, nome da variável do cofre (nunca o segredo) e até quando vale o acesso guardado (só a data; o token não sai do banco).
   - Últimas leituras de teste, lidas do registro do comando da INT-1.4: "Deu certo" ou "Falhou", dia, loja e o código de pedido de cada passo.
   - Parceiros com liberação, marca de testes, lojas ligadas e módulos ativos.
   - Cadastro de app.
2. **`/rodolfo/integracoes/[slug]`**:
   - Liberação do módulo Integração; bloquear pede confirmação.
   - Marca de parceiro de testes; marcar pede a caixa "existe só para testes".
   - Ligar loja do iFood: o ambiente vem da marca do parceiro, nunca do formulário.
   - Preparar módulo e mudar o estado dele pela tabela de estados. "Erro de permissão" não é ação de tela (é do serviço, no 403). Em produção, sem homologação, não aparece "ativar". Depois de um "sem permissão", só o novo pedido de acesso.
   - Desligar loja, com confirmação.
   - Histórico.
   - Parceiro suspenso ou em rascunho só lê: sem formulário, e toda ação recusa com a frase. Sucesso volta com um aviso no topo, que recebe o foco.
3. **Marca de testes numa transação só** (`gravarParceiroFlowConferindo`, em `tenant.ts`), em quatro passos:
   - grava conferindo o valor lido;
   - entra no contexto do parceiro e conta as lojas ligadas;
   - se houver alguma, desfaz tudo;
   - grava no histórico do parceiro (entidade `MarcaDeTestes`, só do nível 1).
   A trava da linha do parceiro faz a ligação de loja esperar, e vice-versa. O revisor provou a corrida das duas ordens; as duas são recusadas.
4. **Nada na Central chama o iFood.** A guarda reprova importar o cliente, o token ou o transporte do iFood (por `from`, `import()` ou `require`) e o armazém do token. Não há "testar conexão": a única chamada continua sendo o comando da leitura TEST.

**Não feito, de propósito:**
- Marcar a homologação do app de produção (chega com a INT-1.9).
- Saúde da sincronização: último D-1, atraso, 403 e 429 (chega com a INT-1.6).
- A tela do parceiro (segunda parte).
- O N+1 da tela global, irrelevante com poucos parceiros. Fica anotado.

**Revisão independente:** duas revisões, uma de tela e uma de engenharia.
- **1ª rodada:** as duas reprovaram pelo mesmo "deve" (a marca de testes gravava em parceiro suspenso). A de tela trouxe mais 1 "deve" (a confirmação de bloquear reaparecia sozinha) e 8 "deveria". A de engenharia trouxe 3 "deveria": histórico da marca, corrida e lacunas de teste.
- **Recheques:** engenharia aprovou, com 25 de 26 mutações pegas. Tela aprovou com ressalvas, com 3 "deveria" de retorno das ações, corrigidos no canal único de aviso.

**Prova:**
- `integracao-central.db` (9): páginas e actions de verdade; suspenso com loja e módulo; rascunho; token guardado que não aparece; corrida marca × ligação; dois cliques; histórico da marca.
- Guardas em `integracao-fundacao`, mais shell, ajuda, tenant, permissões e navegação.
- Navegador, no build de produção local: 3 telas × 6 larguras × 2 temas, sem rolagem lateral, um botão principal por tela, alvos de 44 px e foco no erro e no aviso.

**Reverter:** `git revert` dos commits da Central. Sem migration.

### 491. 2026-10-29 · INT-1.8, segunda parte: as Integrações do parceiro (tela só leitura)

**Fonte:** "Plano de execução — Integração iFood no FlowFoods ERP", seção 3.4: "Integrações do parceiro — Nível 2 e 3 com permissão, só com o módulo liberado: lojas do iFood ligadas às Lojas e marcas, estado por módulo, última sincronização, erros em linguagem simples, pedido de conexão".

**Mudanças:**
1. **`/erp/integracoes`**, aba Integrações em Rede e Equipe. Só leitura: mostra as lojas do iFood ligadas às lojas do alcance da pessoa (o filtro vai na consulta) e o estado de cada módulo em linguagem simples, com o que fazer quando depende da loja.
   - Exemplos de estado: "Esperando a loja aprovar: quem administra a loja no Portal do Parceiro aprova o app da FlowFoods"; "O iFood recusou o acesso".
   - Sem sincronização ainda (INT-1.6), a "última sincronização" vira o aviso de que a busca automática não começou.
   - O pedido de conexão é falar com a FlowFoods pelo WhatsApp, com o assunto já escrito.
   - Não mostra Client ID, app, segredo, estado cru nem ligação desligada.
2. **Permissão `integracao.ver`** (por loja, catálogo 4): só o **Dono** recebe pelo perfil base; os outros perfis recebem como extra ou no perfil próprio.
   - Por que não no Gerente base: quem cuida da equipe com um perfil próprio parcial deixaria de cobrir os Gerentes e não poderia mais editá-los. Ponto levantado pela revisão.
   - Migration `20261118000000_erp_catalogo_v4`, só dado e idempotente: promove só o perfil próprio "copiado do Dono" da v3, como as v2 e v3 faziam. Ninguém ganha o que não tinha.
3. **Aba que depende de módulo liberado:** o campo `modulo` na aba e o parâmetro `liberados` agora **obrigatório** em `modulosDoParceiro` e `navegacaoDoParceiro`. Cada chamada decide; a revisão pegou o hub sem os liberados.
   - O layout (menu, busca, trilha) e o hub "Áreas da Rede" leem `modulosLiberados` do parceiro.
   - O nível 1 vê a aba em todo parceiro. No espelho, `/rodolfo/erp/<parceiro>/integracoes` leva à Central daquele parceiro.
4. **Sem o módulo liberado:** a tela volta ao hub com "O módulo Integração não está liberado para a sua rede. Para usar, fale com a FlowFoods." **Sem a permissão:** volta com o aviso de acesso de sempre.
5. **Leitura em `do-parceiro.ts`:** pelo portão do tenant, sem importar quem grava. A guarda de `integracao-fundacao` agora inclui este arquivo.

**Revisão independente** (engenharia e tela juntas): aprovada com ressalvas, sem falha de segurança.
- 2 "deve" corrigidos: o hub sem a aba e a guarda que não cobria o arquivo de leitura.
- "Deveria" corrigidos: aviso próprio de módulo não liberado; permissão fora do Gerente base; caminho do Portal sem menu exato não confirmado; pedido de conexão com link; asserções do selo de teste e do tom.
- 13 de 19 mutações pegas na rodada.

**Prova:**
- `integracao-parceiro.db` (5). Cobre: sem módulo e sem permissão; Gerente base sem e com extra; Dono vendo só o que é do alcance, sem nada técnico, sem desligada e sem o parceiro B; migration v4 nos três casos e repetida.
- Testes atualizados: `erp-permissoes` (v4 e as versões antigas), `erp-permissoes.db`, `erp-navegacao` (aba com e sem liberação, Gerente com extra, layout, hub e nível 1), `erp-shell`, `erp-ajuda`.
- Navegador, no build local: Dono e Gerente; bloquear na Central faz a aba sumir e a tela cair no aviso; espelho do nível 1; 360 a 1280, claro e escuro, sem rolagem lateral.

**Recheque (outro revisor):** aprovada com ressalvas, sem "deve". Os 5 "deveria" foram fechados depois:
- "Seu acesso" diz "depende de a FlowFoods liberar o módulo" quando o módulo não está liberado.
- A grade da Equipe marca o módulo como "só com o módulo liberado pela FlowFoods".
- O "revise" de perfil antigo não cita permissão de módulo não liberado (`listarPerfis` recebe os liberados).
- Testes novos: selo da loja de teste vindo do banco; liberar e bloquear mudando o que o menu recebe; a rota do espelho; o aviso do hub, que agora traz o WhatsApp.
- As mutações que sobreviveram ao recheque (selo invertido, bloqueio ignorado, espelho apagado, aviso do hub sumido) agora são pegas.

**Reverter:** `git revert` dos commits. A migration é só dado: os perfis promovidos ficam com a permissão a mais, que sem o módulo liberado não abre nada.

### 492. 2026-10-29 · Continuidade Codex: históricos, identidade, retorno e custos restritos

**Fonte:** Notion, COMEÇAR AQUI e Visão C, decisões de 29/10 sobre históricos recolhidos, identidade cromática e Voltar; contrato N.5 de visão operacional/gerencial. Base auditada: `5243e00677bb28f7473982a326f56836831f3f08`. Reaproveitadas 479/480 e INT-1.8 já implementadas, sem refazê-las.

1. **Custos no formulário de ficha:** `fichas.editar` não concede `precos.ver`. As rotas de criação/edição do parceiro retiram custos de insumos, pré-preparos e da ficha NO SERVIDOR antes de enviar props ao cliente. O formulário operacional mantém ingredientes, quantidades, fator, rendimento, preparo, fotos e rascunho. Gerente e nível 1 mantêm os custos. A action real continua calculando a receita no servidor.
2. **Históricos:** `HistoricoRecolhivel` envolve os mesmos registros autorizados, sem nova consulta ou armazenamento. `details/summary` nativos, Ver/Ocultar, teclado e aria-expanded. Fecha na abertura, reentrada, restauração e troca de pessoa/parceiro/visão/objeto; filtros e atualizações da mesma consulta SPA preservam expansão. O contexto compartilhado de leitura não remonta formulários. Alertas/pendências, regra atual/futura e último diagnóstico de leitura TEST ficam visíveis. Inventário: 28 blocos, incluindo os 18 usos de ListaHistorico.
3. **Identidade das áreas:** a paleta COR existente passa ao card, ícone, seletor e menu. Fundos, bordas e sombra tonal são derivados dos tokens; ativo também usa peso, filete e aria-current. A precedência sobre a orientação antiga "cor só no ícone/sombra só em diálogo" é limitada a essas superfícies. Sem mudar liberação ou status.
4. **Retorno:** listas/hubs usam origem confirmada na memória do shell, SOMENTE com pathname exato da navegação atual e no mesmo contexto. Depois, pai autorizado e raiz conhecida; a raiz encerra o retorno com controle inativo explicado. A pilha é consumida para evitar ciclos; nenhum history.back cego. Detalhes conservam o Voltar existente, com controles locais nas lacunas autenticadas. Variantes de impressão e composição mantêm seus contratos. Links de saída de formulários alterados pedem escolha; duas instâncias sujas geram uma confirmação por clique, sem perder proteção se a navegação não completar.
5. **Home sem lançamento:** ausência de faturamento passa como null e aparece como travessão acessível, em vez de R$ 0,00. Um dia registrado como Não vendeu continua sendo zero monetário comprovado. Nenhuma fórmula foi alterada.

**Prova local:** revisão independente de produto/UX e engenharia/dados/segurança; tipos, lint e testes focados. Chrome headless, dados sintéticos: 18 cenários, 18 combinações de rota/largura/tema, sem transbordamento nem erro JavaScript. Jornada real: insumo R$ 10/kg → receita de 200 g = R$ 2; edição para R$ 20/kg → receita R$ 4. Histórico com teclado/filtros/reentrada/troca de visão, retorno sem ciclos e editor sem R$ conferidos.

**Limites de validação:** não declarar suite completa local verde: o Windows apresentou falhas de CRLF nas fixtures, separadores de caminho e argumentos psql; o build local encontrou limites de caminho/permissão em .next. O portão Linux do GitHub continua obrigatório antes do merge/deploy. Testes pulados não são aprovados. QA local não comprova produção; o registro de execução no Notion acompanha commit, CI, deploy e ambiente separadamente. Não houve dispositivo físico, Zebra nem leitor de tela real. O guard cobre links e unload; botão nativo Voltar/router.push e rearmar dirty após submit falho permanecem limites conhecidos.

**Sem mudança de negócio ou infraestrutura:** nenhuma migration nova, ativação de custo médio, chamada real iFood, anúncio, conta ou gasto. Login/setup/primeiro acesso fora do shell permanecem exceções documentadas de navegação, sem mudança de sessão. Reverter por git revert desta entrega; não requer reversão de dados.

### 493. 2026-10-29 · Resumo da Home por loja e proteção após erro de gravação

**Fonte:** Home analítica, H-A14 (a visão selecionada governa a consulta e o aprofundamento), e preservação de alterações da decisão 492. Correção do resumo existente; não conclui H1/H3 nem as seis famílias da Home nova.

1. **Visão antes da leitura:** as duas Homes resolvem a visão no servidor antes de consultar o painel. Faturamento e estoque recebem a interseção da loja selecionada com o alcance autorizado. Loja inválida/fora do alcance, visão vazia e Rede Completa forjada para perfil restrito não consultam as fontes. Sem ampliar permissões ou acesso entre parceiros.
2. **Contexto explícito:** indicadores e pendências declaram a abrangência. O cadastro de cardápio continua compartilhado e recebe “Da rede”. O aprofundamento do faturamento leva mês e loja (ou rede explícita); estoque vai à loja correspondente. Sem lojas ativas, não há fração 0 de 0. Ausência de lançamento continua distinta de zero informado.
3. **Erro não significa salvo:** 19 usos em 18 formulários passam o resultado real da action ao aviso de saída. Uma nova resposta de erro rearma a proteção; a mesma resposta antiga não atrapalha a tentativa seguinte. Sucesso não apaga mudanças feitas durante a requisição. Corrige a limitação pós-erro da decisão 492; botão nativo Voltar e navegação programática continuam fora do contrato de interceptação de links.

**Prova:** revisão independente de engenharia/dados/segurança e UX, sem bloqueantes. 30 testes dirigidos em cinco arquivos, com PostgreSQL real, aprovados; tipos, lint e portão de conteúdo aprovados. Chrome headless local: dois cenários aprovados, sem erro JavaScript. Nome inválido → erro do servidor → cancelar Voltar preserva o valor → corrigir/salvar/reabrir confirma persistência, sem aviso falso. Rede sintética R$ 8.000 → loja B R$ 7.000; link com mês/loja, “Da rede” e larguras 360/1440 sem transbordamento conferidos. Não é validação operacional de produção.

**Integração/publicação:** o PR 3 da decisão 492 foi integrado (`dc2d36d0d24a4e064fb5137477de079b32057254`); o portão Linux da master aprovou 186 arquivos e 3.111 testes, 48 pulados, e build. O Dokploy aceitou o disparo. A comprovação do ambiente servido e o CI desta decisão são registrados separadamente no Notion; aceite de fila de deploy não comprova publicação.

**Sem migration, mudança de fórmula, ativação de custo médio ou chamada comercial/integrada real.** Reverter esta entrega por git revert, sem reversão de dados. Próxima fatia: H1, contrato e estados independentes dos widgets; depois composição por loja com as seis famílias, conforme o plano.

### 494. 2026-10-29 · Estados independentes do resumo e três perfis no CI

**Fonte:** Home analítica aprovada, H1/§5.3, H-A02 e recorte H-A21. Fatia das três fontes existentes, preservando H-A14/decisão 493; não conclui H1 completo ou H3.

1. Faturamento mensal, prontidão do cardápio e abertura de estoque usam leituras independentes. Uma falha conserva números e pendências das fontes saudáveis e recebe mensagem controlada. Rejeição interna, SQL, stack ou nome de tabela não entram no DTO/HTML. Sem autorização não há consulta nem estado serializado da fonte.
2. Ausência, zero informado, erro e parcial são distintos. Parcial do faturamento exige lançamento e falta real; fração de pratos prontos ou lojas abertas é situação operacional, não cobertura parcial. Mês, escopo e momento da consulta ficam explícitos. Cardápio continua Da rede; aprofundamentos conservam contexto.
3. Atualizar resumo solicita refresh manual, com anúncio local, sem polling. Botão persistente fora dos links, aria-disabled e guarda de pendência preservam foco sem executar novamente durante a transição. O painel institucional, sem o contrato opcional, conserva o comportamento anterior.
4. O CI prepara os três perfis no Postgres 16 efêmero antes das migrations. Os donos ff_dono/ff_semrls não têm superusuário, BYPASSRLS, criação administrativa ou replicação; somente ff_dono recebe SET/INHERIT erp_tenant, sem ADMIN. Herança permite a política nos gatilhos SECURITY DEFINER sem eliminar FORCE RLS/contexto. O outro perfil permanece sem associação direta/indireta. Não altera papéis ou migrations de produção.
5. SQL transacional exige marcador, usuário/banco ff, PG16 e public sem tabelas; workflow usa exclusivamente URL local do serviço novo e verifica login TCP dos perfis. Falha interrompe o portão; pipefail e dependência do deploy permanecem. As credenciais são fixtures públicas já usadas pelos testes.

**Prova local:** 44 testes em seis arquivos com PostgreSQL aprovados; 22 testes isolados de estados/contexto/cobertura aprovados, sobrepostos à bateria anterior (não somar). Tipos, lint e conteúdo aprovados. Preflight SQL real em cluster novo comprovou flags/associações, repetição, recusa de marcador inválido e banco populado; autenticação trust local não comprova senha no CI. Revisões independentes de UX/H1 e produto/CI sem bloqueantes.

**Navegador real:** três cenários aprovados em Chrome, com banco e sessão sintéticos: erro/cancelar/corrigir/persistir; Rede R$ 8.000 → loja B R$ 7.000; falha real isolada do faturamento, outras fontes disponíveis, nenhum detalhe interno no HTML, restauração e atualização por Enter recuperando R$ 7.000 com foco no botão. Larguras 360/1440 sem transbordamento. A primeira prova encontrou perda de foco por disabled nativo, corrigida e reconferida. Um erro de cache Windows exigiu diretório de build temporário próprio, sem mudar configuração do produto nem apagar o cache antigo.

**CI e publicação:** devem ser registrados com os resultados reais desta rodada no Notion; testes de rodada anterior não são prova desta. Sem migration de aplicação, fórmula nova, ativação de custeio/iFood ou ação comercial. Reversão por git revert, sem reversão de dados de negócio. Próxima peça: contrato e CMV de uma loja sobre um DreDoPeriodo canônico, preservando calendário, denominador, fotografia e permissões. Seis famílias, composição, gráficos, ajuda e validação com uso real permanecem na fila.

### 495. 2026-10-30 · Produção de hoje na Home, contrato CMV e confirmação da publicação

**Fonte:** Home analítica aprovada, H1/§5.3 e aceites de escopo, calendário, permissão, ausência e erro. Continuidade pequena após a decisão 494, integrada pelo PR 5 com 188 arquivos e 3.185 testes aprovados, nenhum pulado, e build Linux. Não conclui H1/H3 ou as seis famílias.

1. **Produção por loja:** a Home reutiliza `lojasDaListaDoDia` somente com visão de uma loja e `producao.ver` efetiva. Mostra pré-preparos listados hoje e quantos ainda não têm lote ativo. Não representa kg, lotes concluídos ou toda a produção; zero significa nenhum pré-preparo listado. Não chama a lista detalhada, custos, orçamento ou ações de gerar lote. Rede não recebe um consolidado simulado. Falha isolada preserva outras fontes e o retry existente.
2. **Relógio e destino:** um mesmo instante no Rio determina dia da lista, mês e href. Compatibilidade com a data textual interna existente preservada. Link mantém base do parceiro, loja e dia, inclusive na virada de data; leitura não escreve produção/estoque. O operador sem direitos financeiros recebe somente contagens.
3. **CMV puro, ainda sem composição visual:** contrato de widget com seis estados, unidades canônicas, denominador, referência efetiva, cobertura e origem. O adaptador de uma loja projeta um único `DreDoPeriodo` já autorizado, preservando centavos/bp, compra/real, primeiro dia, falta de base, ressalvas e fotografia. Não consulta nem recalcula. Rede/múltiplas lojas não entram nesse piloto, e dados de outras lojas, autoria/justificativa do fechamento e componentes privados não são serializados. Antes de ligar à Home, o chamador deve autorizar a consulta e fornecer período validado também no fallback sem DTO; hoje esse fallback só conserva a loja no link.
4. **Publicação acompanhada:** o fluxo anterior confirmava apenas HTTP de aceitação. O helper faz um único POST e usa marcador de run/tentativa/SHA criado no runner para localizar e fixar o deploymentId no GET específico `deployment.allByCompose`. Saída limitada a IDs/status/datas; sem consulta de env, configurações ou logs do servidor. API tem prioridade se configurada; webhook sozinho informa aceito, não confirmado. HTTPS, origem normalizada, redirects recusados, prazo finito e concorrência sem cancelar deploy em curso. Erro/ambiguidade/timeout não viram sucesso. Título correlaciona tentativa, não prova SHA compilado quando o compose clona uma branch mutável.

**Validação:** 98 testes dirigidos em seis arquivos com PostgreSQL real aprovados, incluindo 36 do CMV e os cenários existentes da lista de produção. Após mock explícito de isolamento, 14 testes H1 repetidos e aprovados (sobreposição). Tipos, lint e conteúdo aprovados; um cast inválido de fixture foi corrigido sem mudar produto. Quatro cenários reais de Chrome aprovados: preservação pós-erro, escopo rede/loja, falha/restauração/foco e operador de produção → lista do mesmo dia → retorno. Telas 360/1440 sem transbordamento, sem custos para o operador e sem escrita nas contagens de listas/itens/lotes. A primeira preparação sintética foi recusada por exigir um perfil válido; fixture corrigida, sem alterar a constraint. Helper validado em 31 testes com HTTP simulado; o resultado Linux/Node 22 e a confirmação real serão registrados no Notion.

**Revisão e limites:** coordenação revisou CMV e Produção; arquitetura revisou Produção independentemente; produto aprovou o helper após corrigir compatibilidade da URL, diagnóstico de timeout e timestamps com fuso explícito. A composição de seis famílias, despesas de competência, calendário livre/subconjunto, gráficos, ajuda e uso real continuam na fila. Sem migration, método de custo ativado, integração iFood real ou ação comercial. Reversão por git revert, sem apagar dados de negócio.

### 496. 2026-10-30 · Compatibilidade do canal de deploy já configurado

**Falha observada:** a master `195d65f` passou em 3.238 testes da aplicação, 31 testes do helper e build, mas o job de deploy da execução 40996821241 terminou com `invalid_config` antes do POST. Não houve disparo dessa entrega. O valor de nenhum segredo foi aberto para diagnosticar.

**Contrato existente:** `barney-ops.yml` documenta `DOKPLOY_URL` como HTTPS ou `http://IP:3000`; o fluxo anterior e `reerguer-vps.sh` normalizam ambos para a origem. A restrição nova a HTTPS era incompatível com esse contrato. O resultado `invalid_config` sozinho não revela o valor em uso; a próxima execução deve validar a correção operacional, sem tratar inferência como leitura de configuração.

**Correção:** aceitar HTTP ou HTTPS somente no endereço explicitamente configurado para API/webhook, sem descobrir host, trocar protocolo, seguir redirect ou repetir POST. API conserva somente a origem; HTTPS conserva validação normal de certificado. Outros protocolos e userinfo continuam recusados. Diagnósticos de configuração são controlados e não imprimem valores, URL, headers, token ou erros brutos. Correlação, timeout, projeção mínima e distinção entre aceite e conclusão permanecem.

Testes mockados, revisão independente, CI e nova tentativa de publicação ficam registrados no mesmo plano Notion. Sem alteração de código de negócio, migration ou dados de clientes. Esta correção restabelece o canal existente; não altera configurações ou segredos da infraestrutura.

### 497. 2026-10-30 · CMV canônico na Home da loja e acompanhamento por ID

**Fonte:** Home analítica aprovada, famílias e contratos de CMV/escopo/calendário. Continuidade da decisão 495: o adaptador puro agora alimenta a interface de uma loja. Fatia parcial de H1/H2; não conclui as seis famílias, gráficos ou H3.

1. **Uma leitura autorizada:** `dre.ver` da loja é conferido antes de uma única `dreDoPeriodo`, com o cliente do parceiro, alcance intersectado e o mesmo hoje do Rio usado pelas outras fontes. Rede, visão ausente/inválida e perfil sem direito não consultam nem recebem CMV. Nenhum fallback para outra loja, rede ou período anterior. As queries internas canônicas do DRE permanecem; uma chamada não significa uma única instrução SQL.
2. **DTO e erro:** `PainelDoDia.cmv` recebe a projeção pura, sem recalcular centavos, bp, denominador ou fonte compra/real. Estados e ressalvas, corte de apuração, origem viva/fotografia, versão e cobertura são preservados. Falha da leitura ou da projeção fica isolada e sanitizada. Sem DTO/período resolvido, o link declara DRE atual da loja; um DTO válido leva sua loja/período exatos. O resumo com apenas CMV conserva atualização manual e horário da consulta, sem prometer fotografia atômica entre fontes.
3. **Apresentação:** bloco com ícone/token DRE, valor, percentual e receita de base, período e apurado até, fonte e avisos essenciais. Ausência não vira zero; valor negativo mantém sinal. Não cria meta/farol, consulta adicional, gráfico decorativo, cálculo financeiro ou direitos de editar. O operador de produção sem `dre.ver` não recebe o bloco. Painel institucional e resumo da rede conservam seus contratos.
4. **Confirmação de publicação:** o PR 7 recuperou o disparo, mas o run 40999949639 perdeu a correlação após observar `running`, retornando `confirmation_missing`. Na [fonte oficial do Dokploy](https://github.com/Dokploy/dokploy/blob/canary/packages/server/src/services/compose.ts#L328-L338), o mesmo deploymentId pode ter o título substituído pela mensagem do commit ao terminar. Isso é evidência do contrato público, não leitura da versão instalada nem prova de sucesso do deploy anterior. O primeiro vínculo continua exigindo marcador único e compose; depois acompanha somente ID fixado e mesmo compose. ID ausente/duplicado/incompatível continua inconclusivo, sem escolher latest ou inferir sucesso pelo título. POST único, prazo, TLS, protocolos configurados e saída mínima permanecem.

**Validação local:** 142 testes dirigidos em nove arquivos com PostgreSQL real aprovados; tipos, lint e conteúdo passaram. Helper integrado: 43 testes HTTP inteiramente simulados aprovados, zero pulados. Revisão independente de arquitetura sobre servidor/UI e de produto sobre acompanhamento de deploy, sem bloqueantes. Testes de autoria são sobrepostos aos integrados, não somados.

**Navegador:** seis cenários Chrome local aprovados com dados/sessões sintéticos: proteção pós-erro; visão rede/loja; falha/restauração de faturamento; CMV da loja B de R$ 1.750 sobre R$ 7.000 = 25%, reconciliado com a linha canônica do DRE e retorno; falha isolada do DRE, fallback atual e recuperação com foco; operador de produção sem CMV/custos e sem escrita. CMV em 360/820/1440 sem transbordamento. A primeira asserção do harness exigia duas casas no DRE, cuja tela vigente usa uma; teste corrigido para a linha exata, sem mudar regra ou interface do DRE, e seis cenários repetidos com sucesso. Uma medição aquecida da fixture pequena acompanha o relatório local; não estima latência de produção.

**Limites:** CI Linux, merge, deploy e saúde pública são evidências separadas, registradas no Notion. Sem QA autenticado de produção/aparelho físico; marcador da tentativa não prova SHA compilado de branch mutável. Despesas de competência, Compras na Home, evolução do faturamento, composição final e uso real continuam na fila. Sem migration, custeio ativado, chamada real iFood ou ação comercial Ads. Reversão por git revert, sem apagar dados de negócio.

### 498. 2026-10-30 · Home analítica da loja: Compras, evolução e composição inicial

**Fonte:** Home aprovada no Notion `406bcec9d19981f58f8cf9c2acba16ad`, composição visual de 27/10 e retomada após o PR 8. A imagem demonstra hierarquia, não autoriza reproduzir números, metas ou indicadores sem contrato. A nova revisão adversa do estado anterior encontrou zero P1/P2 reproduzível em 82 testes; não substitui a revisão desta entrega.

1. **Compras:** leitura estreita com `compras.ver` e uma loja, reaproveitando `resolverRecorte` e `totaisDoRecorte` numa transação de relatório repetível. Base padrão entrada da nota, primeiro dia do mês até hoje no Rio, somente lançadas. Parceiro, loja, status, datas e ausência de filtros extras são revalidados. Total canônico inclui frete rateado uma vez; itens fora do preço médio não desaparecem da soma. Sem fachada completa, opções, linhas ou exportação na Home. Sem notas é ausência; bonificação registrada pode ser zero real. Limite de tempo/ocupação e erro permanecem explícitos, sem conteúdo interno.
2. **Faturamento:** widget e série diária usam a mesma leitura mensal já autorizada. A projeção `serieDoMes` conserva canais, lacunas, zero declarado, dia em aberto e futuro, sem interpolação ou previsão. O detalhe mantém loja e mês. O gráfico reutiliza colunas, teclado e tabela do kit; é a primeira adaptação funcional à evolução desenhada na referência, não a conclusão de todos os gráficos H3.
3. **Estoque e Produção:** projeções dos resultados já lidos. Estoque monetário exige `compras.ver` e `verValores` da fonte; sem isso, somente contagens. Não aberto/em contagem não vira R$ 0. Valor conhecido com itens sem custo é parcial. Produção informa pré-preparos da lista de hoje e os ainda sem lote ativo, não kg, conclusão ou toda a produção. Nenhuma consulta de gravação, novo método de custo ou abertura de estoque.
4. **Composição:** na loja, Visão geral da operação substitui a grade principal: famílias autorizadas em faixa desktop, evolução dominante, CMV canônico lateral, operação e atenção. Cardápio continua secundário Da rede. Rede mantém o resumo/áreas e orienta escolher uma loja; não simula consolidação analítica. Painel institucional N1 conserva o contrato antigo. Ícones/tintas centrais, campos de período por fonte, atualização única e avisos essenciais preservados. Ajuda inicial atualizada com versão/lock.
5. **Ausência e permissões:** Despesas permanece indisponível até definir sua composição de competência; não consulta ou inventa total e só aponta aos lançamentos com direito existente. Widgets omitidos sem autorização. Erro/indisponibilidade da evolução não afirmam falta de lançamentos nem exibem total/série residual. Falha de uma fonte não apaga as demais. As fontes não prometem fotografia atômica global.

**Validação desta entrega:** 220 testes em 12 arquivos aprovados com PostgreSQL real, incluindo três testes novos de Compras (canônico versus Home, datas/frete/canceladas e isolamento). Tipos, lint e portão de conteúdo aprovados. A revisão independente conferiu os 16 arquivos dos pacotes e passou 168 testes de mocks/SSR, incluindo 256 combinações de oito direitos; estes se sobrepõem aos testes de autoria e não são somados. Corrigidos antes da entrega: copy de erro/indisponibilidade que parecia ausência; união de tipos do resultado de Compras; ajuda inicial acima do limite de quatro frases. O ajuste de tipo foi revisto independentemente e não muda execução.

**Navegador:** seis cenários Chrome com banco/sessões sintéticos aprovados: Rede → B → A → B com valores próprios; tabela/teclado distinguem zero declarado, R$ 7.000, lacuna e futuro; Compras R$ 1.700 + R$ 50 de frete = R$ 1.750, nota cancelada de R$ 9.000 excluída, relatório do mesmo recorte e retorno; 360/820/1440 nos temas claro/escuro sem transbordamento; falhas reais isoladas de Faturamento e Compras com recuperação/foco; operador com somente Estoque/Produção, sem valores financeiros ou escrita. A primeira execução encontrou dois erros no harness: locator relativo da linha e proibição indevida de mostrar a cancelada na ressalva do relatório; corrigidos no teste, seis casos repetidos com sucesso. CI/merge/deploy/saúde pública serão registrados no Notion com SHA e execução; aprovação do build não é confirmação de publicação.

**Limites e continuidade:** H2/H3 permanecem parciais. Despesas por competência, metas/farol, composição por categorias, mínimos de estoque, taxa de conclusão, filtro de período comum, consolidação de lojas e uso real exigem suas fontes/contratos e aceites. Sem migration, integração real iFood, custeio ativado ou ação comercial. Demonstração privada Flow Ads é atividade separada, sem código/rota/permissão ou conta de anúncios nesta entrega. Reversão por git revert, sem apagar dados de negócio.

### 499. 2026-10-30 · CMV versus meta e farol canônicos na Home

**Fonte:** Home analítica aprovada, composição CMV versus meta e contrato H1, após a decisão 498. Esta fatia aproveita a comparação já resolvida pelo DRE; não cria configuração de metas ou regra financeira própria.

1. **Mesma leitura:** o adaptador puro projeta apenas a comparação e o farol associados à chave da única linha CMV do `DreDoPeriodo` autorizado. Preserva meta em bp/centavos, desvio textual, origem loja/rede/fotografia, versão das faixas e motivo de ausência de cor. Não consulta configuração atual, recalcula faixa ou enumera outras linhas. Meta zero é distinta de ausência; valores negativos e acima de 100% não são limitados artificialmente.
2. **Fotografia e falha isolada:** fechamento usa seus metadados fotografados mesmo após mudança da meta atual. `farolAntigo` conserva a semântica canônica, sem retirar por conta própria uma cor válida do CMV. Metadado malformado torna somente a comparação indisponível, com aviso controlado, preservando o CMV. Permissão, escopo, calendário, denominador e aprofundamento continuam os da leitura existente.
3. **Interface:** comparação acessível dentro do bloco CMV, com Realizado, Meta, desvio, origem e componente central `Farol`; texto e motivo acompanham a cor. Sem novo controle para editar metas, ação ou direito. Ajuda inicial versionada explica o uso do mesmo DRE para quem tem `dre.ver`. O teste de limite de uso do Farol passou a normalizar caminhos com `path.relative` e separador portátil, preservando a mesma lista de arquivos permitidos no Windows e Linux.

**Validação local:** 200 testes distintos em nove arquivos aprovados (152 da bateria com PostgreSQL, oito do limite de Farol e 40 de ajuda); tipos, lint e conteúdo aprovados. Os três novos testes de banco verificam meta da rede, sobrescrita por loja e fotografia persistida que não muda com a configuração posterior. Revisão independente executou 565 testes, incluindo 453 próprios e matriz de 450 combinações; há sobreposição com os testes de autoria, portanto os totais não são somados. Sem P1/P2 reproduzido.

**Navegador:** oito cenários Chrome com banco/sessões sintéticos aprovados, incluindo seis regressões da Home e dois novos: CMV 25% versus meta 30%, desvio −5 pp, mesma linha/loja/período do DRE e ausência de cor por falta real de faturamento; meta ausente versus meta zero, mantendo CMV e foco após atualizar. Larguras 360/820/1440, temas e isolamento conferidos. A primeira asserção dos casos novos divergiu somente por espaço não separável; o harness foi normalizado, sem mudar produto, e os oito casos foram repetidos com sucesso.

**Integração e limites:** CI, merge, deploy e saúde do ambiente são registrados separadamente no Notion; testes locais não comprovam publicação nem uso operacional. A falha de build da decisão 498 em `next/font` está sendo tratada separadamente, sem disfarçar seu resultado ou ampliar esta fatia. H2/H3 continuam parciais: calendário comum, consolidação de lojas, despesas de competência e demais gráficos dependem dos contratos correspondentes. Sem migration, integração real, gasto, alteração de meta de cliente ou ativação de custeio. Reversão por git revert, sem reversão de dados de negócio.

### 500. 2026-10-30 · Fontes oficiais locais e verificação do build

**Incidente:** o PR 9 passou em 3.337 testes da aplicação e 43 do deploy, mas a primeira tentativa falhou no parser de fontes Google do Next 14.2.35 com `Cannot read properties of null (reading '1')`. O parser exige extensão no fim da URL; a classe do defeito tem correção oficial em [vercel/next.js#100158](https://github.com/vercel/next.js/pull/100158). A resposta CSS daquele runner não foi capturada, portanto não atribuímos uma URL causal exata. A segunda tentativa passou integralmente e permitiu integrar o PR 9; isso não elimina a dependência externa frágil da compilação.

1. **Mesma identidade:** o layout raiz passa a `next/font/local` com Gelasio e Libre Franklin oficiais, mantendo variáveis, famílias, pesos discretos, estilos, display swap, preload e fallback serif/sans. Metadata, marca, Tailwind e HTML restante não mudam. O alcance continua global: site, Portal, acesso e ERP. Não atualiza framework ou dependências.
2. **Proveniência:** três WOFF2 originais de commits upstream fixados, com OFL, copyright e SHA256 junto às fontes. O README diferencia os binários dos TTF Google e do cache Next. Não foram convertidos, extraídos de cache ou baixados durante build. Dez faces CSS compartilham três ativos únicos. Os arquivos somam 225.184 bytes, contra 104.328 na amostra Latin anterior (+120.856 bytes); o aumento foi aceito para remover a busca externa mantendo origem verificável. A proposta inicial TTF de 530.204 bytes foi descartada antes da integração.
3. **Build verificável:** após o build real, o portão exige os três preloads na entrada exata do layout raiz do manifesto Next e compara os SHA256 dos ativos compilados com as fontes versionadas. Caminhos inesperados, manifesto incompatível, ativo ausente ou diferente falham o portão; deploy continua dependente desse portão. O script não acessa rede, configuração ou segredos. A revisão identificou e corrigiu uma primeira guarda que aceitava fontes apenas em outra página, sem comprovar preload global.

**Prova local:** tipos, lint e conteúdo aprovados. Revisão independente confirmou os sete arquivos do pacote, blobs oficiais/OFL, eixos/glifos pt-BR e o loader webpack/PostCSS real em cliente/servidor com rede bloqueada: zero tentativas externas e três URLs únicas. Chrome local aprovou três cenários: site/login cliente/login Rodolfo em 360/1440; Home/Insumo/Ficha nos dois temas e larguras; três WOFF2 HTTP 200 locais, dez faces carregadas e pesos com medidas distintas, sem tentativa Google. A primeira captura do acesso usava sessão autenticada; o harness passou a removê-la e conferir a rota do formulário, repetindo os casos. Revisão visual independente das capturas sem bloqueantes.

**Conferência adicional:** nove fixtures independentes do guard produziram a aceitação/recusa esperada, incluindo layout ausente/incompleto, hash divergente, caminho inseguro e manifesto inválido. Dez comparações offline no Chrome entre as faces discretas e o mesmo binário declarado como faixa variável deram largura e pixels idênticos em cada peso/estilo; os pesos distintos produziram desenhos distintos. Não houve evidência de fonte presa ao peso padrão ou síntese causada pela declaração discreta.

**Limites:** o servidor dev Windows observado não preencheu o manifesto de fontes e não exibiu preloads DOM/HTTP; esse estado não é contado como prova de preload de produção. O guard do CI exige o manifesto real e a saúde publicada confere o HTML depois do deploy. As métricas do fallback calculadas pelo loader local diferem das métricas pré-calculadas Google; não foi prometido CLS idêntico. CI, integração e publicação desta fatia são registrados no Notion separadamente. Sem banco, migration ou dados de cliente. Reverter por git revert desta entrega.

### 501. 2026-10-30 · Usos completos do insumo nas fichas exibidas

**Problema confirmado:** Onde é usado limitava a 200 linhas de receita e embalagem antes de agrupar por ficha. Com 67 fichas e três produtos por ficha (dois vínculos Delivery e um iFood), as 201 linhas podiam perder o iFood da última ficha, embora o total continuasse 67. A correção atende M2 do plano vigente: vínculos diretos completos e contagem honesta na jornada Insumo → Ficha.

1. **Teto por ficha:** seleciona até 200 fichas distintas da união receita direta/embalagem, com total do mesmo filtro. Para cada ficha selecionada, soma integralmente as linhas de receita e reúne canais distintos dos produtos. Fichas ativas têm precedência; nome/id estabilizam a seleção no banco e a ordenação pt-BR da apresentação é preservada. `cortada` só significa que existem fichas não exibidas.
2. **Leitura limitada e consistente:** seleção, contagem, groupBy da receita e DISTINCT ficha/canal usam a mesma transação repetível pelo cliente do parceiro. São quatro consultas de dados, mais o contexto do portão; no vazio, somente duas. Não carrega tabelas inteiras em JavaScript, não faz N+1 e restringe os detalhes aos IDs selecionados. Join de embalagem conserva parceiro explícito e parâmetros. RLS, gates de rota, DTO, unidade líquida e canais vigentes permanecem.
3. **Apresentação e alcance:** singular/plural correto e mensagem de corte que esclarece a completude dos usos das fichas mostradas. Pré-preparo continua identificado; uso indireto via subficha não é inventado como vínculo direto. O painel não inclui custo/preço. A permissão `insumos.ver` já autoriza custo no restante do detalhe; não foi redefinida para satisfazer testes. A ficha sem `precos.ver` continua operacional. Links e retorno pai existentes são mantidos; Voltar da ficha vai à lista de fichas, sem promessa nova de retorno ao insumo.

**Prova:** 78 testes locais em quatro arquivos com PostgreSQL aprovados; três cenários novos de banco cobrem 67×3 vínculos válidos, soma legada, filtro/isolamento A/B, exatamente 200/201 fichas, ativa antes de desativada e composição indireta. Tipos, lint e conteúdo aprovados. Revisão independente de engenharia passou 25 testes, incluindo 13 próprios, com reprodução da falha anterior e limites/falhas adversos; há sobreposição com os locais. Revisão de produto sem P1/P2. O primeiro teste ampliado encontrou uma expectativa antiga de caminho POSIX no Windows: só a asserção foi normalizada por separador, mantendo rejeições de travessia, arquivo inválido e SVG; delta revisto independentemente.

**Navegador:** jornada Chrome sintética aprovada em 360/1440: lista filtrada → detalhe com 67 links/total 67 sem corte → última ficha com Delivery/iFood → ficha sem valores financeiros → retorno seguro; filtro do insumo preservado. Receita legada soma 3,5 unidades; nenhum dado financeiro no painel e nenhum erro JavaScript. A primeira tentativa selecionou a cópia responsiva oculta do link; o locator do harness passou a exigir visibilidade e a jornada foi repetida, sem mudar o produto.

**Publicação e continuidade:** CI, integração e deploy são registrados no Notion, separados da prova local. Sem migration, alteração de receita/custo, estoque, permissão ou dado de cliente. Retorno por git revert sem reversão de dados. Permanecem independentes a validação com operador real e as próximas fatias aprovadas da Home; esta correção não amplia o escopo para dependências transitivas.

### 502. 2026-10-30 · Compras por categoria atual na Home de uma loja

**Fonte:** composição por categorias prevista na Home analítica aprovada. Esta fatia usa a distribuição existente do relatório de Compras; não cria classificação histórica, cálculo de CMV ou consolidação de rede.

1. **Mesmo recorte:** após os gates de `compras.ver`, parceiro e loja única, a transação repetível do KPI lê os totais e `distribuicaoDoRecorte(..., 'categoria', 6)`. Entrada da nota, mês civil até hoje, somente lançadas, itens e frete conservam a fonte canônica. Não usa a fachada completa do relatório nem carrega suas linhas de notas. O link da composição usa o mesmo endereço/filtros do KPI; não inventa um parâmetro `agrupar=categoria` que o relatório não aceita.
2. **Fronteira de falha:** apenas os totais já lidos e autorizados desta requisição podem sobreviver a erro posterior da composição ou encerramento da transação. O tratamento fica fora da transação abortada; sem SAVEPOINT, retry, segunda leitura ou relaxamento do portão do parceiro. Se a fonte falhar antes dos totais, conserva o erro/limite existente. Erros técnicos não entram no DTO. Projeção inválida elimina somente os valores da composição, preservando o indicador.
3. **Valores literais:** o adaptador copia fatias, Outros, total e quantidade da fonte; confere inteiros seguros, chaves distintas, quantidade e soma exata com BigInt, sem nova conta financeira ou percentuais. Preserva a exceção canônica de sete grupos sem Outros; Outros reúne pelo menos dois grupos. Sem categoria pode ser uma fatia ou integrar Outros, conforme a fonte, sem linha zero inventada. Categoria é a atual do cadastro: uma mudança pode redistribuir compras anteriores. Valores negativos são conservados nos testes puros, mas as constraints atuais continuam recusando valor/frete negativo no banco.
4. **Tela e ajuda:** painel de largura inteira após evolução/CMV/operação e antes de atenção, com tokens, Painel, ícone e barras centrais existentes. Mostra loja, período, base e ressalva de classificação atual; tabela acessível permanece disponível. Se houver negativo, usa a tabela com sinais sem barras que o truncariam. Estados de erro/ausência não exibem composição residual. Rede e acesso sem Compras não recebem o painel; atualização existente é preservada. Ajuda inicial v5, seção restrita a `compras.ver`, com lock atualizado.

**Prova local:** 157 testes em oito arquivos aprovados com PostgreSQL real; cinco novos de banco conferem distribuição/relatório/KPI, frete/canceladas e escopo, categoria alterada, ausência/isolamento e recusa de negativos. O caso de falha exige rejeição SQL real Prisma P2010/SQLSTATE 22012 e confirma uma única leitura dos totais, preservação após rollback e recuperação posterior. Tipos, lint e conteúdo aprovados. Revisão independente passou 158 casos, incluindo 64 adversários próprios, uma conferência da ajuda e testes de autoria sobrepostos; não somar as contagens. Abrange distribuidor canônico real, zero/sinais/Outros, corrupção de soma/quantidade, concorrência entre requisições e falha de encerramento.

**Validação de navegador:** cinco cenários Chrome com banco/sessões sintéticos aprovados, sem erro JavaScript. Rede omite composição; A/B usam seus valores; nove categorias fecham R$ 5.300 de itens + R$ 58 de frete = R$ 5.358, com seis fatias e Outros reunindo três categorias. Mudar a classificação atual redistribui R$ 1.750 sem mudar o total e a atualização mantém foco. Link idêntico ao KPI abre o relatório da mesma loja/base/datas e Voltar por teclado retorna à Home. Seis combinações 360/820/1440 e claro/escuro sem transbordamento; operador sem Compras não recebe composição nem dinheiro. Antes da execução final, duas fixtures foram corrigidas para respeitar as constraints de classificação e nome de categoria; o harness também passou a esperar a atualização de contexto e aceitar a omissão canônica de situacao=lancadas na URL. Nenhuma dessas correções mudou produto ou constraints.

**Limites:** sem dado, migration, método de custeio, integração, nova permissão ou ação comercial em produção. Filtro de período comum, despesas por competência, mínimos de estoque, conclusão de produção e consolidação de lojas permanecem dependentes de seus contratos próprios. CI, merge e publicação são registrados no Notion; reversão por git revert, sem apagar dados.

### 503. 2026-10-30 · Pedidos, atendimentos e ticket canônicos na Home

**Fonte:** §5.2.1 da Home analítica aprovada. Os três complementos vêm de `LojaNoMes.total`, da mesma instância mensal autorizada já usada pela receita e pela série. Não há nova consulta, soma ou divisão de ticket; não é média dos tickets de dias/canais.

1. **Contrato próprio:** subobjeto opcional de Faturamento copia pedidos, clientes como atendimentos, ticket em centavos e estado/aviso. Contadores são inteiros seguros não negativos; zero é preservado e ticket sem base continua null. Sem lançamento, nenhum contador zero é inventado. Faltas de canais mantêm parcialidade. Atendimentos informados não representam pessoas únicas. DTO antigo sem complemento continua legível.
2. **Falha isolada e alcance:** leitura/getter incompatível nos campos novos invalida só o complemento e preserva receita, série, cobertura e avisos existentes. Loja, parceiro, permissão `faturamento.ver`, mês civil e corte permanecem os da leitura original. Não enumera outras lojas, não toma o total da rede e não serializa payload ou razão técnica. A UI confere o vínculo com o painel de evolução por loja/mês/endereço, referência/corte, instante, estado e receita antes de mostrar os números.
3. **Apresentação final:** três medidas no painel existente de Faturamento por dia, acima da evolução, em linha no desktop e empilhadas no celular. O card de Faturamento permanece compacto. O primeiro desenho dentro do card passou nos testes funcionais, mas a inspeção visual encontrou altura excessiva na faixa de seis cards e quebra de um algarismo da receita; foi substituído antes do PR. Valores monetários da Home preservam a saída do formatador existente, com tamanho de texto definido no servidor e bloco numérico sem quebra de dígitos/centavos; moeda pode mudar de linha. Sem corte, abreviação ou medição de DOM para formatar dinheiro. Contagens/percentuais não mudam.
4. **Ajuda:** início v6, seção com três blocos sob `faturamento.ver`; as seções de Compras e CMV preservam seus gates independentes. A explicação de Não vendeu delimita um lançamento, sem afirmar que ele zera os demais totais mensais.

**Prova final local:** 148 testes em seis arquivos com PostgreSQL real, tipos, lint e conteúdo aprovados. Quatro novos cenários de banco conferem múltiplos canais com tickets diferentes, precedência de integração somente sintética, ausência/zero/ticket arredondado zero/parcial, parceiro/loja/direito e contexto N1; a projeção não executa consulta após a leitura mensal. Revisão independente de backend e ajuda aprovada; a revisão da UI final passou 101 casos, incluindo 43 adversários próprios e 58 casos de autoria/regressão sobrepostos. Os totais não são somados como cobertura única.

**Chrome:** cinco cenários finais aprovados, banco/sessões sintéticos, zero erro JavaScript. Loja B: R$ 10.000, 75 pedidos, 76 atendimentos e ticket R$ 133,33; não a média simples R$ 350 dos tickets dos canais. Rede/A/B, mês sem lançamento versus Não vendeu, mesma loja/mês e totais no módulo de Faturamento, Voltar por teclado, operador sem financeiro e seis combinações 360/820/1440 claro/escuro conferidos. Verificações de DOM incluem fonte monetária, bloco numérico em uma linha, ausência de transbordamento e card desktop abaixo de 450 px na fixture. Capturas finais foram inspecionadas após reposicionar o complemento; primeira versão preservada apenas como evidência intermediária.

**Limites:** preserva o formatador monetário global e seus limites numéricos preexistentes; os casos de extremo nos testes de apresentação verificam a saída canônica literal, sem prometer precisão aritmética nova. Sem alteração de dados, migration, integração real, fórmula financeira ou ativação de custeio. CI, integração e publicação registrados separadamente no Notion. Retorno por git revert.

### 504. 2026-10-30 · Continuidade da ficha, custo parcial e última foto escolhida

**Problema e entrega:** depois de salvar a receita, a pessoa pode seguir para as embalagens de cada canal e, depois de gravá-las, conferir os preços no detalhe da mesma ficha. Os botões comuns de salvar continuam disponíveis. A prévia identifica o custo ainda parcial, e uma resposta atrasada de foto não substitui a escolha mais recente.

1. **Uma jornada nas rotas existentes:** as actions do parceiro e do nível 1 só continuam depois de resultado confirmado, com os direitos já exigidos para a ficha e a precificação. Erro ou conflito conserva o retorno do formulário. A etapa enviada é um valor conhecido, nunca uma URL; pré-preparo não ganha o atalho de embalagens do prato. Rever a receita preserva a proteção de saída e os rascunhos existentes.
2. **Custo físico honesto por canal:** receita sem preço, embalagem sem preço e linha ainda incompleta são explicitadas. Ausência não vira custo zero completo; nenhuma embalagem mantém apenas o custo conhecido da receita. Delivery próprio e iFood usam suas próprias linhas. A sugestão permanece custo físico dividido pela meta de CMV; taxa do iFood continua fora desse custo e dessa fórmula. Preços escolhidos manualmente não são sobrescritos ao rever rendimento ou embalagens.
3. **Chegada acessível aos preços:** o bloco é nomeado e focável. A navegação real mostrou que o redirect de Server Action do Next 14 podia retirar o fragmento durante Flight. O destino passou a incluir o marcador fixo `etapa=precos`; ao montar, o bloco restaura `#preco-por-canal` e recebe foco, preservando caminho, busca e estado do histórico com `replaceState`. O botão comum não pede esse foco nem acrescenta o marcador.
4. **Foto da última escolha:** uma identidade é criada antes de reduzir a imagem e conferida depois de cada etapa assíncrona. Nova escolha, remoção e desmontagem invalidam a anterior; abort reduz trabalho de transporte, mas não é a garantia de correção. Resposta antiga não muda nome de arquivo, prévia, aviso, campo ou ocupação. O sinal opcional de `enviarFoto` preserva o consumidor existente de fotos de apoio. Armazenamento, autorização e payload continuam iguais.

**Validação:** 148 casos de baseline/regressão e 22 casos novos em quatro arquivos foram conferidos separadamente, sem somar reexecuções da revisão como cobertura adicional. Os novos incluem quatro cenários PostgreSQL da jornada, quatro de apresentação do custo, três de foco e onze de concorrência da foto. Tipos, lint e conteúdo aprovados; revisão independente de domínio, autorização e foto sem novo P1/P2. O teste da resposta A depois de B também foi executado contra a versão anterior e reproduziu A substituindo B.

**Chrome:** seis cenários reais da jornada, com sessões e banco sintéticos, passaram: receita → embalagens → preços em 1440/390 px, reedição e preços manuais, retorno do cadastro auxiliar com rascunho, custo ausente, operador sem valores/URL financeira recusada e seleção A/B sem oferecer C. Três cenários adicionais de foto passaram no componente real: respostas B/A, erro antigo enquanto B envia e remoção durante envio. Esses três interceptam POST/GET em loopback e retiram o sinal de abort no transporte de teste; não salvam o formulário nem comprovam gravação de arquivo no servidor. Ambos os roteiros encerraram sem erro JavaScript.

**Integração:** [PR 15](https://github.com/Flowfoods/flowfoods/pull/15), head `22826ebbac694686c9c5701c9511e200a288d10c`, teve o [gate 41068102244](https://github.com/Flowfoods/flowfoods/actions/runs/41068102244) aprovado. Diante da indisponibilidade do serviço de merge, a coordenação integrou os commits 14 e 15 por merges equivalentes `6a6a525` e `e52b769`, com atualização não forçada e conferida da referência master. Isso registra conteúdo e ancestralidade, sem presumir o evento de fechamento dos PRs. O [pipeline de push 41072614669](https://github.com/Flowfoods/flowfoods/actions/runs/41072614669) foi iniciado; seu resultado e o deploy são registros separados.

**Limites:** nenhuma mudança de schema, motor de custeio, método de estoque ou movimentação foi introduzida. Este recorte não implementa materiais opcionais de produção/expedição para pré-preparos nem identificação automática de custo repetido entre receita e expedição. A navegação foi comprovada em fixtures locais, não como adoção em produção. Abort não assegura que um arquivo já recebido deixe de ser criado; a política de limpeza existente permanece. Retorno por git revert.

### 505. 2026-10-30 · XML aguardando conferência no feed da Home

**Fonte e alcance:** Home aprovada §5.2.12/H-A07. A contagem usa `documentosAguardando` para documentos em `AGUARDANDO_CONFERENCIA` atribuídos à loja autorizada, sem recorte mensal. XML recebido ainda não é compra lançada: não entra no dinheiro de Compras, no estoque nem no CMV.

1. **Reaproveitamento do pacote existente:** os quatro arquivos da rodada 11 foram conferidos por manifesto e integrados; o baseline de `painel-do-dia.ts` era idêntico ao esperado. Leitura e projeção do backend revisado permanecem iguais. A fonte própria é independente no `allSettled`, em transação somente leitura com limites existentes, depois dos gates de parceiro, loja e `compras.ver`. Não existe consulta na Rede, sem direito ou fora do alcance; documento sem loja atribuída fica fora. Loja desativada autorizada conserva seus documentos.
2. **Estados honestos:** zero é contagem conhecida; falha, limite ou incompatibilidade retornam null, nunca zero nem sucesso residual. O DTO opcional leva apenas contagem, loja, referência da fila, hora da consulta, aviso e destino canônico. Uma falha exclusiva de XML preserva KPI, composição e livro de Compras; nenhuma razão SQL ou conteúdo fiscal é serializado.
3. **Feed existente:** contagem positiva acrescenta um item acionável em Pontos de atenção; zero ou indisponibilidade ficam discretos, sem virar tarefa numerada. A UI exige mesma loja, consulta e referência `fila_atual`. Mostra a cobertura de documentos atribuídos à loja e o estado de loja desativada quando aplicável. O link abre a fila de notas recebidas com a loja, sem filtro de mês; a fila é mais ampla e também pode incluir `RECEBIDO`/`ERRO`. Zero aguardando não declara fila vazia. Nenhuma família de indicador ou fórmula foi criada.
4. **Atualização e ajuda:** o botão de atualizar existente consulta as fontes novamente e conserva foco. `consultadoEm` representa consulta, sem afirmar alteração dos documentos ou fotografia simultânea entre transações. Ajuda inicial v7, três blocos de XML sob `compras.ver`, lock `82eec2fd826ebd8c`; os demais gates permanecem independentes.

**Validação local:** 122 casos em sete arquivos aprovados: 24 de backend, 19 novos de UI e 79 regressões. Quatro cenários PostgreSQL adicionais passaram, conferindo situação exata/loja/mês anterior, alcance e loja desativada, aborto SQL real P2010/22012 isolado na fonte e recebimento sem alteração do livro/KPI/composição. A primeira tentativa parou no setup: a fixture antiga tentava inserir itens em cabeçalhos `RECEBIDO`/`ERRO`, contrariando `DocumentoFiscalItem_so_na_conferencia`. Corrigidos somente teste e seed: esses estados começam com cabeçalho sem itens; itens só são inseridos em `AGUARDANDO_CONFERENCIA`. Nenhuma constraint, trigger, transição ou código de produto foi relaxado. A rodada seguinte passou os quatro testes, sem pulados. Tipos, lint e conteúdo aprovados. Revisão independente da UI passou 19/19, sem P1/P2; sua reexecução não é cobertura adicional aos 122. A revisão anterior de backend tinha 55 casos isolados, parcialmente sobrepostos.

**Chrome válido:** seis cenários passaram no checkout Home XML e no banco sintético `ff_browser_xml`, registro `2026-10-30T14-31-10-974Z`: A com dois pendentes incluindo emissão em setembro; B com um pendente e outro documento com erro na fila; C com zero aguardando e dois documentos recebidos/erro. Conferidos 1440/390 px, link e detalhe, retorno com loja preservada, leitor somente de Compras restrito a A/B, operador sem Compras, atualização B de um para dois e foco conservado. Notas lançadas, movimentos e despesas continuaram zero; nenhum erro JavaScript, sessões encerradas e PostgreSQL encerrado normalmente. A primeira tentativa de navegador apontava internamente para outro checkout no harness; não vale como aprovação. O coordenador corrigiu apenas a seleção de checkout/suíte e repetiu estes seis cenários, sem ajuste no produto.

**Limites:** sem captação automática, escrita fiscal, conciliação, nova permissão, filtro de status ou alteração financeira. O estado de falha da fonte foi comprovado no PostgreSQL e na apresentação isolada, não por simular falha HTTP no navegador. Fixtures locais não demonstram deploy ou uso operacional. Esta fatia não conclui a Home analítica nem as integrações iFood. CI/publicação da entrega integrada são registrados separadamente; retorno por git revert.

### 506. 2026-10-30 · Meta de CMV do iFood antes da configuração da taxa

**Problema e regra vigente:** o motor já calculava sugestão e CMV sem a taxa, mas a gravação e o formulário impediam informar a meta do iFood enquanto não existisse a configuração da taxa. A meta passa a ser independente: preço sugerido = custo físico dividido pela meta. Taxa ausente deixa o resultado após os custos informados pendente; não bloqueia custo físico, sugestão ou CMV quando seus próprios dados estão completos. Preço definido pela pessoa continua independente da sugestão.

1. **Estado explícito e compatibilidade:** `CanalConfig.taxaConfigurada`, booleano obrigatório com default true, preserva a interpretação anterior das linhas existentes, inclusive taxa zero. Não há reclassificação pelo valor numérico nem inferência sobre dados inseridos fora do aplicativo. Ausência de linha permanece ausência; uma linha criada apenas pela meta do iFood recebe false. Seus zeros internos não representam taxa conhecida. Um conversor compartilhado entrega null aos consumidores enquanto a taxa estiver pendente. CHECK limita esse estado ao iFood com ambos os números internos zerados. A migration é aditiva e não regrava preços, metas, margens, histórico, versões ou fotografias.
2. **Gravação e auditoria:** configurar 0% explicitamente transforma pendente em configurada e registra a mudança de “não configurada” para “0%”. Repetir os mesmos valores já configurados não duplica histórico. A versão continua sendo o timestamp da linha mesmo quando a taxa é null; versão vazia significa ausência de linha. Meta e taxa compartilham as verificações condicionais existentes, com conflito em gravações concorrentes e unicidade na primeira criação. Remover a meta não apaga a taxa nem converte uma taxa ainda pendente em zero.
3. **Leituras e permissões:** Ficha e DRE usam o mesmo conversor. Venda iFood sem taxa conhecida continua impedindo o fechamento e mantém o valor dessa dedução desconhecido. Fotografias já fechadas não são recalculadas. O formulário libera a meta sem liberar novos direitos; páginas, actions do parceiro e nível 1 conservam os gates de precificação, bloqueios e isolamento. Nenhuma ação desta configuração movimenta estoque.

**Validação local:** 40 testes puros, 87 testes com PostgreSQL em cinco arquivos e três cenários de migration nos perfis superusuário, dono com RLS forçada e dono sem RLS passaram. Cobrem criação da meta antes da taxa, zero explícito e taxa positiva, preço manual, histórico idempotente, fotografia preservada, concorrência, gates, isolamento, defaults e CHECK. O conferidor de migrations verifica tipo, nulabilidade, default e constraint da nova fase; o teste acusa default adulterado e CHECK ausente. Tipos, lint e conteúdo foram conferidos; revisão independente sem novo P1/P2. A primeira rodada da migration falhou na interpretação dos argumentos do psql no Windows; a conexão passou a argumento explícito `-d` após as opções, e os três perfis foram repetidos com sucesso, sem relaxar asserções ou skips.

**Chrome:** dois cenários em 390/1440 px passaram com sessões e banco sintéticos, sem erro JavaScript: meta 25% antes da taxa; custo físico R$ 3,00 sugere R$ 12,00; preço manual R$ 15,00 permanece; resultado pendente passa a R$ 12,00 com taxa explícita zero e a R$ 9,00 com taxa 20%. Configuração zero auditada, estoque sem movimento e recusa de rota sem permissão conferidos. Uma tentativa anterior usava a rota de embalagens onde deveria abrir o detalhe; somente o harness foi corrigido antes da repetição válida. Essas fixtures não comprovam adoção operacional ou configuração real de conta iFood.

**Integração e reversão:** a mudança de produto foi isolada antes de incorporar a base da decisão 505. Aplicar a migration antes do aplicativo novo; somente o novo aplicativo cria linhas pendentes. Depois de existir qualquer linha com `taxaConfigurada=false`, NÃO voltar ao leitor antigo nem remover a coluna: o código anterior trataria essa linha como taxa zero. Conservar schema e leitores compatíveis e corrigir adiante; não apagar metas nem preencher taxas automaticamente para viabilizar rollback. CI, integração e deploy são registrados separadamente. Sem captação de taxas, integração externa, ativação de custeio ou alteração de dados de cliente nesta validação.

### 507. 2026-10-30 · Retorno de Onde é usado à origem no insumo

**Fonte e problema:** diretriz global de Voltar de 29/10, preservando origem interna autorizada, filtros e contexto. A decisão 501 mantinha explicitamente a volta da ficha à lista de fichas. Neste recorte, ao abrir uma ficha por “Onde é usado”, “Voltar para o insumo” retorna ao mesmo detalhe, no painel de usos, com os filtros da lista de insumos preservados.

1. **Origem restrita e autorizada:** o link carrega o detalhe do insumo em `volta`; a página da ficha reutiliza `caminhoDeVolta` e aceita somente o pathname literal de um insumo da mesma área. Não aceita protocolo externo, outra raiz/slug, caminhos codificados ou normalizados, subrotas, lista, cadastro novo ou ficha como destino. A origem exige `insumos.ver` e uma leitura apenas de `id` pelo cliente do parceiro, cujo portão acrescenta o tenant à consulta. Insumo removido, de outro parceiro ou leitura indisponível conserva o retorno habitual à lista de fichas, com seus próprios filtros. O link não concede acesso nem lê valores financeiros.
2. **Contexto sem cadeia de retornos:** somente `de` canônico dos insumos acompanha a volta; anúncios, outras origens e âncoras recebidas são descartados. Parâmetro de origem duplicado ou `de` duplicado na origem é recusado. Os limites existentes de filtros permanecem: acima de 600 caracteres, `deSeguro` descarta os filtros, conservando o destino seguro. A única âncora emitida é `#onde-e-usado`; seu alvo é único, nomeado e focalizável. Não usa histórico arbitrário do navegador nem mantém cadeias que gerem ciclos.
3. **Componentes e direitos existentes:** o mesmo `Voltar` atende parceiro e nível 1, com rótulo próprio apenas quando a origem foi autorizada. Sem origem válida, continua “Voltar para a lista”. A ficha conserva a projeção operacional sem custos para quem não tem `precos.ver`; custo de canal e demais ações seguem os portões existentes. O formulário de preços mantém seu aviso de saída. Ajuda do detalhe do insumo sobe para v5, com a explicação da consulta restrita a quem vê fichas e lock atualizado.

**Validação local:** 155 testes puros e de renderização em oito arquivos passaram após incorporar a base da decisão 506, incluindo 44 novos de retorno e regressões de Onde é usado, navegação, permissões de tenant, ajuda, saída com rascunho e meta do iFood. Tipos, lint e conteúdo aprovados. Revisão independente sem P1/P2 passou 132 testes em quatro suítes; esses casos se sobrepõem aos anteriores e não são somados como cobertura adicional. O nível 1 foi conferido nas páginas reais e na renderização isolada. O cliente Prisma da base integrada foi copiado fisicamente para o checkout de QA, sem alterar o cliente compartilhado.

**Chrome:** quatro cenários passaram na primeira rodada, registro `2026-10-30T15-04-05-395Z`, no checkout combinado `2817150` e banco sintético `ff_browser_retorno`, sem erro JavaScript. Dono em 1440 px e editor em 390 px percorreram lista filtrada → insumo → ficha → insumo → lista usando teclado; filtros, foco em “Onde é usado” e ausência de transbordamento foram conferidos. No dono, cancelar a saída preservou o preço 99 ainda não salvo; aceitar descartou a edição, sem gravar preço ou movimentar estoque. Na ficha do editor sem `precos.ver`, o valor sentinela não saiu em HTML/RSC; isso não redefine `insumos.ver`, que já autoriza custo no detalhe do insumo. Origem externa, outra raiz, outro parceiro e ciclo mantiveram o fallback filtrado; sem `insumos.ver`, a origem e o atalho foram omitidos. Capturas de 1440/390 px foram inspecionadas; sessões sintéticas encerradas e PostgreSQL encerrado normalmente. N1 não foi exercitado nesse navegador.

**Limites e reversão:** a continuidade acrescentada cobre a consulta direta Onde é usado → detalhe da ficha → insumo. Editar, salvar, embalagens, impressão e produção conservam suas jornadas; não foi propagada origem por actions. Esta fatia não altera cálculos, schema, permissões, gravações ou estoque. Seu retorno por git revert preserva a base compatível com a decisão 506; não reverte a migration/leitores da taxa do iFood. Fixtures locais não comprovam implantação, login real nem adoção em produção. CI, integração e deploy são registrados separadamente.

### 509. 2026-10-30 · Composição do faturamento por canal na Home de uma loja

**Fonte e recorte:** Home aprovada §5.2.1 e especificação de execução §1.3. O painel de Faturamento passa a mostrar os valores informados por canal, no mesmo mês civil atual e na mesma loja do indicador e da evolução. Usa barras e tabela do kit existente, sem criar donut, novo painel financeiro ou leitura consolidada da Rede.

1. **Uma fonte, sem consulta adicional:** o campo opcional `composicaoPorCanal` é projetado a partir de `LojaNoMes.porCanal`, `faltasPorCanal`, canais configurados e presença canônica em `serieDoMes.canais`, todos da leitura de `obterMes` já autorizada. A projeção não refaz a precedência de integração sobre registro humano no grão loja × canal × dia, não soma novamente os grãos e não lê pedidos individuais, conferência humana, identificadores da integração ou contadores adicionais. A origem exibida é o Faturamento informado; não afirma conexão, sincronização ou API ativa.
2. **Ausência, zero e cobertura:** o total inicializado de um canal sem lançamento também é zero, portanto o valor só é conhecido quando existe presença canônica, inclusive zero declarado. Canal ausente recebe null e “Sem lançamento”. O conjunto mostrado une canais configurados, com histórico ou com faltas; desligar um canal não esconde valores anteriores. As faltas mantêm a regra existente: dias vencidos ausentes desde o primeiro lançamento, sem cobrar hoje. Estado sem faltas não declara mês encerrado. A composição parcial mantém os valores informados e identifica os dias ausentes em cada canal.
3. **Comparação e percentuais:** os totais e as faltas dos canais são conferidos contra o total e a cobertura da mesma loja. Percentuais são apenas apresentação, arredondados sobre o total informado positivo após essa conferência; não alteram centavos. Ausência não ganha percentual zero. Com total conhecido zero, a tabela conserva os zeros e não desenha barras nem distribuição percentual. As barras existentes comparam valores na escala do maior canal; sua largura não é apresentada como participação no total.
4. **Fronteiras e continuidade:** o servidor mantém `faturamento.ver`, alcance, loja e mês antes da projeção. A UI confere referência, consulta, total, estado e destino contra o widget e a série; valida também presença, linhas, total, faltas e percentuais. DTO antigo sem o campo não acrescenta conteúdo. Incompatibilidade ou erro do novo bloco não retira indicador, evolução ou complementos. O bloco fica no painel existente, com tabela acessível e moeda integral. Conserva o único aprofundamento para o módulo, com mês e loja, nas áreas do parceiro e nível 1; não inventa filtro de canal.

**Validação local:** 188 testes puros e de renderização em oito arquivos passaram, incluindo 50 novos e as regressões da Home, complementos, gráficos e Faturamento. A alteração editorial final do fallback foi repetida nos 23 testes de UI afetados. Tipos, lint e conteúdo aprovados. Revisão independente sem novo P1/P2 repetiu os 50 casos novos; são os mesmos casos, não cobertura adicional. Dois testes PostgreSQL novos e quatro regressões dos complementos passaram pela execução da coordenação, registro `2026-10-30T15-38-57-879Z-flowfoods-home-canais`, com 50 migrations sem pendência e encerramento normal do cluster. Conferidos precedência da integração no grão, zero declarado, parcialidade, canal desativado com histórico, ausência hoje sem falsa falta, total zero, loja sem dados e nenhuma consulta na projeção. A origem INTEGRACAO desses testes é uma fixture sintética no banco, sem API real.

**Chrome:** sete cenários distintos passaram sobre o produto congelado `2e19b6f6b87772252e575cef976a2bcd6b2767db`: seis na rodada `2026-10-30T15-45-18-155Z` e o cenário de permissão/alcance repetido em `2026-10-30T15-48-24-055Z`. Conferidos 1440/390 px, total R$ 400,00 composto por Loja R$ 100,00, Delivery próprio zero declarado e iFood R$ 300,00, sem somar a conferência humana coberta pela integração sintética; parcialidade, detalhe com mês/loja, retorno e foco; lançamento somente hoje com outros canais ausentes sem falsa falta; total zero versus ausência completa; histórico de canal desativado; valores R$ 123.456,78 e R$ 2.000.000,00 dentro das células a 390 px sem sobrepor percentuais; perfil sem Faturamento com DTO/HTML sem valores do bloco e rota recusada; leitor restrito a A/B e troca entre as lojas, sem escrita. Capturas móveis foram inspecionadas. A primeira tentativa do último cenário não aguardava a conclusão da mudança de visão; o harness passou a esperar essa conclusão e somente o caso afetado foi repetido, sem mudança de produto. Ambas as rodadas terminaram sem erro JavaScript, com sessões encerradas e PostgreSQL encerrado normalmente. Nível 1, DTO incompatível e falha isolada foram conferidos por funções/componentes, não por este navegador. Sessões autenticadas e dados são fixtures locais; não comprovam login por senha/passkey, API iFood ou uso em produção. CI, integração e deploy são registrados separadamente.

**Limites e reversão:** sem mudanças de schema, gates, consultas, motores financeiros, escrita operacional ou integração externa. Não acrescenta composição de despesas, margem ou despesas por canal, projeção de vendas, leitura histórica por seleção da Home ou consolidação de rede. A reversão é local aos componentes, projeção e DTO opcional; não desfaz migrations ou leitores financeiros anteriores.

### 510. 2026-11-02 · Impressão da Ficha com escolha explícita de preços e custos

**Fonte e recorte:** decisão de Rodolfo de 31/10/2026, especificação “Escolha explícita de conteúdo financeiro antes de imprimir” (Ficha → versão HTML para impressão e PDF). Reutiliza a impressão N.5 existente nas duas áreas (`/erp/fichas/[id]/imprimir` e `/rodolfo/erp/[slug]/fichas/[id]/imprimir`). Não amplia a relatórios financeiros, Compras ou etiquetas, nem muda o detalhe da ficha.

1. **A página sai sempre sem valores:** as duas rotas leem a ficha com `verPrecos: false` e entregam `fichaNoPapel(fichaNaTela(…, false))`. URL direta, recarga e Ctrl+P na página de impressão imprimem a versão sem preços e custos, inclusive para quem tem `precos.ver`. O número nem sai do servidor nessa resposta.
2. **Só o que o papel usa:** como a tela de impressão passou a ser componente de cliente, `fichaNoPapel` limita o que chega ao navegador: identificação, rendimento, validade, preparo, foto e itens (nome, quantidade, unidade, fator, se é pré-preparo). Histórico, autores, usos em outras fichas, fotos de apoio e composição/custos do pré-preparo não vão. `custo` e `itens[].custo` só existem na versão com valores.
3. **Escolha a cada impressão:** “Imprimir ou salvar em PDF” abre o diálogo nativo do kit com “Sem preços e custos” já marcado e “Com preços e custos”; o foco vai à opção marcada. Imprimir confirma; Cancelar, Escape ou clique no fundo fecham sem chamar `window.print()`. Cada nova abertura recomeça em “Sem”. Sem `precos.ver`, “Com” aparece indisponível com o motivo. Carregando, o botão fica `aria-disabled` (o foco não se perde) e um `role="status"` anuncia; recusa ou falha leva o foco ao alerta.
4. **Valores sob pedido, no servidor:** “Com” chama `acaoImpressaoFinanceira`, que confere `fichas.ver` e `precos.ver` com `recusaDaAcao` e lê pelo portão do parceiro a mesma versão (`atualizadoEm`) que a tela mostra. Versão diferente, id inválido ou ficha de outro parceiro são recusados sem valores. Só leitura: nada é gravado e a escolha não muda preços, cálculos ou permissões.
5. **Uma impressão, um uso:** a máquina de estados pura `impressao-escolha.ts` só imprime depois da resposta. O marcador “impressão desta tela” liga só durante `window.print()` e é consumido no primeiro `beforeprint`; qualquer `beforeprint` seguinte (Ctrl+P, menu) descarta os valores antes de o navegador montar o papel. Se a janela não abrir durante a chamada (bloqueada, desativada ou adiada), os valores são descartados na hora: por segurança, uma impressão que começar depois sai sem eles. `afterprint` também descarta. Abrir de novo nunca fica travado. Resposta de pedido cancelado é ignorada. Há também “Voltar à versão sem valores”.
6. **Papel sem lacunas:** sem valores, somem a coluna Custo, o rodapé “Custo da receita”, o bloco de custo por porção e a seção “Preço e CMV por canal”; identificação, ingredientes, quantidades, fator, rendimento, preparo, foto e validade continuam. Com valores, o documento é o mesmo da N.5, com “resultado após os custos informados”, nunca lucro. No celular, a tabela por canal rola dentro do bloco, sem rolar a página.

**Validação local:** 14 testes puros (máquina de estados e controlador da impressão, inclusive o caso da janela que não abre) e 11 testes PostgreSQL 16 em `erp-ficha-visoes` (4 novos e 2 reescritos): operador sem valores na página e recusado na ação forçada; gerente com página sem valores, ação com valores e três canais; HTML renderizado da tela sem valores da ficha; papel com valores com a área por canal e sem “lucro”; versão antiga, id inexistente, id inválido e ficha de um segundo parceiro recusados; campos do DTO conferidos; nível 1 com página sem valores e a ação do nível 1 devolvendo valores. A escolha do parceiro pelo slug é a de `exigirParceiro` (sessão do /rodolfo), simulada nesses testes: não há prova automática dessa ligação. Ajuda `ficha` na versão 5 com lock regenerado; o texto vale para a página de impressão, não para o Ctrl+P do detalhe.

**Revisão e QA:** revisão independente sem P1; os dois P2 (Ctrl+P depois de uma impressão “Com” sem `afterprint`; texto da ajuda que também valia para o detalhe) foram corrigidos e confirmados no recheque; dos P3, DTO, segundo parceiro, acessibilidade e textos foram corrigidos. Seguem sem teste automático a ligação do componente com o navegador (`useEffect`, `beforeprint`/`afterprint`, `flushSync`; as funções puras são testadas e o QA cobriu o fluxo) e a do slug do nível 1. QA no Chromium (1440 e 390 px, banco local sintético, gerente e operador; roteiro, capturas, PDFs e `resultado.json` guardados fora do repositório, na área de trabalho da sessão, em `qa-b/`) aprovou página e resposta HTTP sem valores, cancelar/Escape/fundo sem impressão, “Sem” e “Com” com uma impressão cada, descarte no `afterprint`, recarga sem valores, PDF sem/com valores conferido por `pdftotext`, operador com opção indisponível e recusado pelo servidor, falha de rede e ficha alterada sem impressão, zero erros de console. O cenário de Ctrl+P sem `afterprint` falhou no commit anterior pelo mesmo motivo do P2 e foi refeito depois da correção.

**Limites e reversão:** sem schema, migração, motor financeiro, escrita ou integração. Não é possível interceptar todo diálogo nativo: o comportamento seguro é a página sem valores por padrão e o descarte no `beforeprint`/`afterprint`. Em navegador que adie a janela de impressão para depois do `window.print()`, “Com” sai sem valores (falha segura); Safari/iOS, Chrome Android e Firefox não foram testados. O Ctrl+P do detalhe da ficha continua com o que a tela mostra, como antes. A reversão é local às duas páginas, ao componente, ao DTO e às duas ações.

### 511. 2026-11-02 · Embalagens por canal com meta, sugestão, preço escolhido e CMV na mesma tela

**Fonte e recorte:** COMEÇAR AQUI → “Retomada Codex — Ficha primeiro, iFood depois”, primeira lacuna elegível (passagem receita/rendimento → adicionais por produto e canal, com resumo C/meta e preço escolhido); especificações “Receita e materiais por canal” e “Final da ficha”. A tela `fichas/[id]/canais` (parceiro e nível 1) já mostrava o custo físico de Delivery próprio e iFood; faltavam, enquanto se ajustam as embalagens, a meta de CMV, a sugestão pela meta, o preço já escolhido e o CMV a esse preço.

1. **Mesma conta, sem fórmula nova:** `conta-das-embalagens.ts` passa as linhas válidas da tela (embalagem, quantidade lida, custo de referência) ao `cmvDoCanal` do detalhe, com a receita salva por porção (`porRendimento`, `faltaPreco`). O custo de referência é o mesmo que o formulário já recebia (`custoDoInsumo`). Como os dois lados usam `cmvDoCanal`, a paridade que os testes provam é a da ENTRADA: custo pelo último preço pago × preço da embalagem ÷ conteúdo, quantidade lida em un e em g sobre kg, e o teste com banco confere a tela contra o detalhe antes e depois de salvar.
2. **Mesma regra de recusa:** a prévia roda o `lerEmbalagens` do servidor sobre as linhas da tela (tipo, ativa, repetida no canal, limite por porção e de linhas; a que já estava gravada no canal continua valendo). Se o servidor recusaria, o bloco não mostra preço sugerido nem farol e diz o que corrigir.
3. **Regras fixas preservadas:** Delivery próprio = receita + embalagens, sem taxa; iFood = receita + embalagens, com a taxa fora do custo físico, da sugestão e do CMV. O resultado P − C − tP não é mostrado nesta tela (fica no passo de preços, com a taxa): o iFood é montado com taxa “não configurada”, então um resultado que escapasse chegaria pendente, nunca P − C; “lucro” não aparece. Sacola é embalagem normal com quantidade por porção e canal.
4. **Só leitura:** o preço escolhido aparece como texto; não há campo de preço nem botão “usar”, e o envio das embalagens continua com os mesmos campos. Salvar embalagens não altera preço manual, snapshots ou estoque (previsto não é uso real).
5. **Verdades visíveis:** linha incompleta não entra como canal “completo”: o bloco pede para completar. Embalagem ou receita sem custo dão “Custo incompleto” e “sem dados” com o motivo, nunca R$ 0,00. Nenhuma embalagem é diferente de custo ausente. Sem meta, sem sugestão; sem preço, sem CMV, com o motivo. Canal não ofertado (N.3) aparece como tal, sem farol, com as embalagens preservadas.
6. **Apresentação:** rótulo “Preço sugerido” e a conta até o “÷”, como no detalhe; o bloco é `aria-live="polite"` porque muda enquanto se digita; o motivo quebra palavras longas.
7. **Permissões:** os valores vêm da conta já lida pela página, que exige `fichas.editar` + `precos.ver`; quem não vê preços não chega à tela. Nenhuma consulta, ação, schema ou permissão nova. DTO sem o campo novo mantém a tela anterior.

**Validação local:** 19 testes puros e de renderização novos (entrada igual à do servidor, matriz 10/12/13 da especificação, sacola 1 e 2 por porção, taxa fora do numerador, custo ausente × nenhuma embalagem, sem meta/sem preço, não ofertado, linha pela metade, embalagem repetida, quantidade acima do limite, desativada já gravada, kg digitado em g, “Custo incompleto” no bloco, campos do envio inalterados, compatibilidade sem o campo) e 1 teste PostgreSQL 16 novo na jornada da ficha: tela com R$ 48,00/R$ 52,00, preços R$ 40,00/R$ 50,00 e CMV 30,0%/26,0% iguais ao detalhe; depois de salvar a sacola 2 por porção, a tela mostra R$ 64,00 e 32,0% e a conta do servidor dá a mesma sugestão e o mesmo CMV (o componente do detalhe não é renderizado nesse teste) sem mudar os preços escolhidos e sem movimento de estoque; perfil sem `precos.ver` recusado. A tela do nível 1 usa o mesmo componente e não foi renderizada em teste próprio. Revisão independente sem P1/P2; os P3 (regra de recusa, taxa do iFood, anúncio, rótulo e testes) entraram neste registro. Ajuda `ficha-embalagens` na versão 2 com lock regenerado.

**Limites e reversão:** não implementa habilitação de canal por quem não muda preços, materiais opcionais de pré-preparo, comestível ligado a canal, gravação coordenada receita + preços nem rateio por pedido (dependem de contrato). A reversão é local ao formulário, à tela e ao módulo da conta; não há dado gravado novo.

### 512. 2026-11-02 · Aviso de embalagem do canal que também está na receita

**Fonte e recorte:** revisão da biblioteca Kairu de 31/10/2026, linha “Ficha e precificação” (“evitar dupla incidência de embalagem”), confrontada com o código: sugestão C/meta, preço manual, regras por canal, sacola configurável, custo ausente pendente, soma em vez de média de percentuais e passado preservado já eram atendidos com testes; vigência/versão, custo por loja, origem do custo por item, aviso de fator em pré-preparo e cenários comparáveis dependem de contrato. O único delta elegível é o aviso abaixo, que a decisão 504 tinha deixado de fora.

1. **Só aviso:** na tela de embalagens por canal, quando uma embalagem do canal também é item direto da receita salva, o painel diz “se for o mesmo uso, o custo entra duas vezes” e que usos diferentes podem ficar. Nada é bloqueado, gravado ou recalculado; o envio do formulário é o mesmo.
2. **Uma função pura:** `embalagensTambemNaReceita` compara os insumos dos itens diretos da receita com as embalagens escolhidas na tela, sem repetir nomes. O que vai dentro de um pré-preparo não entra neste aviso (limite).
3. **Só ids, sem valores:** os ids dos insumos diretos da receita vêm de `ficha.itens`, já lida pela página (que exige `fichas.editar` + `precos.ver`), e passam a ir ao navegador; nenhum valor novo é enviado e o aviso não mostra valores.

**Validação local:** 2 testes puros em `erp-canais` e 2 de renderização: aviso só no canal repetido, com o botão de envio não desativado; sem repetição ou sem a lista, nada. Revisão independente sem P1/P2.

**Limites e reversão:** não detecta embalagem dentro de pré-preparo nem decide se o uso é o mesmo. Reversão local à tela, ao formulário e à função.

### 513. 2026-11-03 · Atalhos dos cards de módulos recolhidos por padrão

**Fonte e recorte:** pedido de Rodolfo de 30/10/2026, especificação única “Opções complementares dos cards de módulos — recolhidas por padrão” (Visão C). Inventário: os cards com lista abaixo do divisor são os do hub do parceiro (`HubDoParceiro`, em `/erp` e `/rodolfo/erp/[slug]`), pelo componente compartilhado `CartaoModulo`; o hub do nível 1 não tem abas. Antes: 0 de 7 cards recolhidos (perfil Dono).

1. **Recolhido por padrão:** a lista de abas da área fica numa região `hidden` controlada por um botão real, “Ver atalhos” / “Ocultar atalhos” (os itens são todos links reais), com nome acessível contextual (“Ver atalhos de Compras e Fornecedores”), `aria-expanded`, `aria-controls`, chevron e alvo de 44 px. Expandir não navega; vários cards abrem de forma independente.
2. **O resto do card não muda:** ícone, título, descrição, cor e entrada principal visíveis e com o mesmo destino; o título continua sendo o link que cobre o card; o botão fica acima dessa camada, sem link dentro de botão ou botão dentro de link. Card sem atalhos ou “Em breve” não ganha botão. Abaixo de 600 px a área continua compacta, sem a lista, como já era.
3. **Estado só da visita:** abrir, recarregar, voltar ou restaurar pelo cache começa recolhido (mesmo padrão do histórico recolhível); troca de contexto da consulta (pessoa, parceiro, loja) ou da lista de atalhos permitidos recolhe e devolve o foco ao botão se ele estava num atalho, inclusive quando o atalho focado já sumiu (o foco é rastreado na região, porque o navegador o joga no body antes do efeito). O fechamento também é feito direto no DOM, para a página entrar no cache do navegador já recolhida. Nada é guardado no navegador. Os links vêm do servidor já filtrados pelas permissões.
4. **Altura natural:** nas seções que têm cards com atalhos, a partir de 600 px, a grade alinha os cards ao topo; abrir um card desloca a linha, mas não estica os vizinhos. Seções sem atalhos (e o celular, onde a lista não aparece) mantêm a altura igual por linha. O espaço vazio ao lado do botão continua levando à área.

**Validação local:** 5 testes novos de renderização (HTML inicial recolhido com a região ligada ao botão, links e destinos preservados, título intacto, nenhum controle aninhado, sem botão quando não há atalhos, grade alinhada ao topo só na seção com atalhos, um botão por card) e 282 testes de navegação, identidade e Home sem regressão. Abrir/fechar, independência entre cards, recolher por contexto, foco e cache do navegador não têm teste automático (o projeto não usa DOM simulado): ficam para o QA no navegador. Revisão independente: o P2 de foco perdido quando o atalho focado some foi corrigido; P3 de grade, cache e área morta aplicados. QA no Chromium (1440, 1024, 600/599 e 390 px; Dono, Gerente, Operador e nível 1) em duas rodadas: 60/60 e 17/17, zero erros de console; conferidos Tab sem atalhos ocultos, abrir sem navegar e sem esticar vizinhos, Enter/Espaço, destinos, recarga/voltar/cache real do navegador, troca de visão, remoção de permissão com foco devolvido ao botão e larguras. Depois da rodada 2, o espaço vazio ao lado dos atalhos abertos também passou a levar à área, e o foco só volta ao botão quando o atalho focado sumiu.

**Limites e reversão:** a lista continua oculta abaixo de 600 px, como antes desta mudança. Sem schema, permissão, rota ou texto de ajuda alterados. Reversão local ao card e ao componente.

### 514. 2026-11-03 · Despesas por competência na Home de uma loja

**Fonte e recorte:** Home analítica aprovada, "Proposta concreta de Despesas", e o marcador da decisão 498 §5 ("Despesas permanece indisponível até definir sua composição de competência"). O card passa a ler o MESMO `DreDoPeriodo` da loja que a Home já lê para o CMV (decisões 497 e 499): o período de apuração corrente do DRE, sem filtro ou intervalo próprio da Home, sem fonte paralela, schema ou consulta financeira nova.

1. **Mesma conta do DRE:** o adaptador puro `despesasDaHome` (`home-despesas.ts`) soma só as linhas lançáveis (`tipo === 'linha'`) dos oito grupos abaixo do CMV: `DESPESA_VARIAVEL`, `PESSOAL`, `OCUPACAO`, `UTILIDADES`, `ADMINISTRATIVA`, `MARKETING`, `OUTRAS` e `FINANCEIRA`. Entram as linhas criadas pela casa e as ocultas que têm valor (é o que `montarDre` já põe no resultado). Ficam fora o CMV e suas duas linhas de detalhe, as deduções da venda (`DEDUCAO`: impostos, taxas de cartão e a taxa do iFood), a receita e os resultados. Subtotal nunca é somado junto com linha.
2. **Conferência, não recálculo:** cada grupo é conferido em inteiro exato contra o subtotal `grupo:X` do próprio DRE; linha sem valor inteiro, chave repetida, subtotal ausente/duplicado ou soma diferente deixam o card indisponível, nunca com um número divergente. A composição exibida é o subtotal de cada grupo, na ordem do DRE.
3. **Estados honestos:** `ate` nulo (nenhum dia apurado) e todas as linhas sem valor são "sem dados", nunca R$ 0,00. Grupo sem lançamento é traço na tabela; zero só aparece quando há lançamento que soma zero. Período em curso é parcial (dia a dia até ontem). Recorrente da loja sem o mês lançado (`faltaLancar` já filtrado pela loja) de um dos oito grupos é parcial, com a contagem e sem descrição ou valor; a recorrente da rede e a de dedução (ex.: DAS) não contam, porque o valor delas não entra no card. Fechado é lido da fotografia que o DRE já carregou, com id, versão e data; ressalva de recorrente desta loja de um dos oito grupos deixa o fechado parcial, sem copiar texto da ressalva; ressalva antiga, gravada sem o grupo, também conta (lado conservador) e a de dedução não. `FECHADO` sem fotografia fica indisponível, sem leitura viva no lugar.
4. **Permissões e escopo no servidor:** com `dre.ver` o card vem do DRE; sem `dre.ver` e com `despesas.lancar` continua o marcador antigo, sem valor e sem sequer olhar a leitura; sem nenhuma das duas o card é omitido. Escopo que não seja exatamente a loja pedida (rede, outra loja, metadados multiloja) omite o card: a despesa da rede (sem loja) nunca vira valor da loja. A Rede Completa continua sem consolidação.
5. **Uma leitura, falha isolada:** `painel-do-dia.ts` passa a mesma `LeituraDoDreParaHome` ao CMV e às Despesas; não há chamada nova a `dreDoPeriodo`. A projeção das despesas tem fronteira própria: falha dela vira estado de erro sanitizado, sem derrubar CMV, Faturamento, Compras, Estoque ou Produção.
6. **Tela:** o card da faixa mostra o total, "No período do DRE · sem CMV e deduções", "DRE até" e o selo. O rótulo não diz "mês" porque o período pode ser quinzenal ou semanal e a despesa de vários dias entra só com os dias do período, e não usa "competência", fora dos textos do DRE desde a decisão 465. O painel "Despesas da loja" (depois da evolução/CMV/operação e antes de Compras por categoria) traz período de apuração, apurado até, o total, a tabela acessível "Despesas por grupo do DRE" com total no rodapé, origem ao vivo ou fotografia (versão e data), cobertura de dias, avisos e "Ver as despesas no DRE da loja", que abre `/dre?loja=…&periodo=<início>` nas áreas do parceiro e do nível 1. Uma guarda estrutural (`gruposLegiveis`) recusa DTO incompatível (grupos fora de ordem, total diferente da soma) e mostra indisponível sem números, no painel e no card da faixa (sem valor e sem selo Parcial). Identidade existente: tokens, `Selo`, ícone/cor já definidos para Despesas, sem gradiente ou emoji. Sem "Conferir este valor", bloco de Atenção ou pendência nova. Ajuda inicial v8, seção "Despesas da loja" só para `dre.ver`, lock `82962b40e9a17630`.

**Validação local (PostgreSQL 16, perfil do CI):** 56 testes novos em três arquivos: 43 puros/orquestração (os oito grupos amarrados a `GRUPOS_DE_DESPESA` sem a dedução e na mesma ordem, linha da casa, linha oculta com valor, exclusão de CMV/deduções/taxa do iFood, negativos com sinal, sete adulterações contra o subtotal, fotografia via `dreDaFotografia`, `faltaLancar` e ressalva de recorrente por grupo, `ate` nulo, escopo rede/outra loja, raiz, marcador sem `dre.ver` e uma única `dreDoPeriodo` no painel), 10 de apresentação e ajuda (inclusive o card da faixa com DTO incompatível), e 3 com banco. Os três casos da revisão (recorrente de dedução, ressalva de dedução e card com DTO incompatível) falharam com a correção retirada e passaram com ela. No banco, a Home da loja com salão em 29/10/2026 mostrou R$ 3.340,00 = aluguel R$ 2.800,00 (R$ 3.100,00 × 28/31) + internet R$ 140,00 + seguro (linha da casa) R$ 120,00 + IPTU oculto R$ 280,00, igual à soma dos oito subtotais do DRE da loja e grupo a grupo; o DAS de R$ 451,61 ficou na dedução. A loja só delivery mostrou R$ 4.516,13 e a rede somou as duas lojas mais os R$ 902,32 da energia sem loja. A internet de 15/09 a 14/10 (R$ 300,00) entrou R$ 160,00 em setembro e R$ 140,00 em outubro; setembro fechou com R$ 660,00, a fotografia repetiu valor e composição, e depois de mudar a despesa para R$ 600,00 direto no banco outubro foi a R$ 280,00 em Utilidades enquanto setembro continuou R$ 660,00. No mesmo banco, o DAS de R$ 450,00 que repete todo mês desde setembro aparece em `faltaLancar` de outubro ao lado do sistema de PDV, e o card conta só o PDV (uma recorrente). Bateria `erp-home*`, `erp-dre*`, `erp-painel*` e `erp-ajuda*` (puros e `.db`): 47 arquivos, 884 testes aprovados, nenhum pulado, saída 0. Tipos, `next lint` inteiro e portão de conteúdo aprovados.

**Limites e reversão:** sem navegador nesta fatia: renderização conferida por SSR e testes, sem QA Chrome em 360/820/1440 nem tema escuro. A Home lê sempre o período que contém hoje e o período em curso não fecha (condição dura), então na prática o card fica parcial (ou sem dados no primeiro dia); a origem fotografia está garantida pelo contrato e comprovada projetando o DRE fechado de setembro, não pelo painel do dia. Sem percentual sobre a receita, comparação com meta, farol, "Conferir este valor" ou filtro de período (fatias futuras). A especificação do dono pedia "Competência" no rótulo; o texto final é "No período do DRE · sem CMV e deduções", pela decisão 465 e pelos períodos que não são mensais, e a ajuda explica sem o termo. Valores negativos só existem nos testes puros: o banco continua recusando despesa menor que R$ 0,01. Sem migration, permissão nova, escrita ou integração. Reversão por git revert, local ao adaptador, ao painel, ao DTO opcional e à ajuda; o marcador antigo volta sozinho.

### 515. 2026-11-03 · Mostrar e ocultar a senha ao entrar e o “Esqueci minha senha” assistido

**Fonte e recorte:** pedido de 03/11/2026 sobre a tela de entrar. O inventário do /entrar (e-mail e senha, rosto, erro neutro, limite de tentativas) mostrou que nenhum campo de senha tinha mostrar/ocultar e que “Esqueceu a senha” era só o WhatsApp, sem dizer que a troca é assistida: o nível 1 ou quem administra a equipe gera um link novo (`gerarNovoLink`: só o hash, 72 h, uso único, derruba as sessões) e a pessoa volta a /entrar?senha=criada. Só interface: credenciais, autenticação, tokens, limite de tentativas, rotas, schema e ajuda ficam como estão.

1. **Um componente, três telas:** `CampoDeSenha` (`src/components/erp/ui/campo-senha.tsx`) no /entrar, nos dois campos do link de senha (`/entrar/primeiro-acesso/[token]`) e no /rodolfo/login, que é o mesmo tipo de formulário. O /rodolfo/setup não entrou.
2. **O botão:** `type="button"` e sem `name` (nunca envia nem vai no envio), `aria-controls` do campo, `aria-pressed`, nome fixo (“Mostrar senha”; no segundo campo, “Mostrar senha repetida”): o estado vai no `aria-pressed`, não no nome, para não dizer duas vezes. Olho e olho cortado do lucide, já usado no ERP, com `aria-hidden`. Alvo de 44 × 44 px dentro do campo, que ganha folga à direita; anel de foco do kit.
3. **O campo:** cada carregamento começa `password`; `autocomplete` (`current-password`/`new-password`), `name`, `required`, `minLength` e `aria-*` não mudam. Visível, vira texto sem verificação ortográfica, maiúscula automática nem corretor (`spellcheck=false`, `autocapitalize=none`, `autocorrect=off`), que poderiam mandar a senha a um serviço de fora ou alterá-la. Ao enviar o formulário, a senha volta a ficar oculta (revisão independente): tablet compartilhado da loja não fica com a senha à mostra depois de um erro, e o gerenciador de senhas volta a reconhecer o campo; o valor enviado não muda.
4. **Valor e cursor:** a senha fica só no campo; o componente não a guarda em estado, não registra e não armazena. O clique com mouse ou dedo não tira o foco do campo. O Chrome leva o cursor ao início quando o tipo muda depois de um clique, e devolver na hora não fica: a posição volta no quadro seguinte.
5. **“Esqueci minha senha” no /entrar:** bloco `EsqueciASenha` diz que a troca é assistida, que a FlowFoods ou quem administra a equipe da empresa no ERP gera um link novo, que não há envio automático por e-mail e que o link vale por 72 horas (lido de `VALIDADE_DO_LINK_MS`) e funciona uma vez só. O pedido sai pelo mesmo WhatsApp de `AjudaDeAcesso`, que não mudou (Seu acesso e o link vencido continuam iguais). A confirmação de /entrar?senha=criada já existia e ficou.
6. **Ajuda contextual:** as rotas da ajuda são do /erp e não cobrem o /entrar; nada foi criado. A aula de Seu acesso (“Senha esquecida: fale com a FlowFoods”) continua verdadeira e não foi mexida, para não reabrir o card de todo mundo.

**Pendências do Rodolfo (não implementadas):**
- **Recuperação por autosserviço:** link de senha pedido pela própria pessoa exige provedor de envio verificado (domínio, SPF/DKIM, custo novo), prazo próprio do token de recuperação (o do convite é 72 h), limite de pedidos por e-mail e por IP, resposta neutra que não revele se o e-mail existe e, talvez, schema (tipo do link). Hoje não há provedor de e-mail.
- **Vídeo de login:** o asset do Drive `1zaDGf9Djo8v6GWP_x3eRiYxitK9p5RSL` traz interface embutida, transição e áudio. Precisa de versão qualificada (sem interface, sem áudio, curta e leve) e de um poster estático antes de entrar em qualquer tela. Nada foi baixado nem usado.
- **As “duas entradas”:** rótulos e destinos (/entrar para os parceiros, /rodolfo/login para a equipe) e se o “Entrar” do site muda.

**Revisão independente:** sem P1/P2; os P3 aplicados foram ocultar ao enviar, o título de um teste e a conferência dos `name` que a action lê. **Validação local:** 7 testes novos de renderização em `erp-entrar-senha` (campo isolado; /entrar com e sem erro; os dois campos do link de senha; /rodolfo/login; o texto do “Esqueci minha senha” com o WhatsApp de sempre e sem promessa de e-mail; a confirmação de senha criada): botão `type="button"`, `aria-pressed="false"`, `aria-controls` do campo, sem `name`; campo `password` com o `autocomplete` certo; um formulário e um único envio por tela; o fonte do componente sem log, armazenamento ou rede. `erp-acesso` (20) e `erp-acesso.db` (15, PostgreSQL 16) seguem passando; suíte sem banco com 2610 passados e 1110 pulados em 223 arquivos; tipos, eslint dos arquivos tocados e portão de conteúdo (820 arquivos) limpos. Chrome headless local (`next dev`, sem login real), /entrar e /rodolfo/login a 1440 × 900 e 390 × 844: botão de 44 × 44 px; “cozinha limpa 10” preservado; cursor na posição 4 depois de mostrar e de ocultar, com o foco no campo; pelo teclado alterna com o foco no botão; zero POST; recarregar volta oculto; capturas sem rolagem horizontal, nos temas claro e escuro. O link de senha não foi aberto no navegador (exige convite no banco): fica coberto pela renderização. Safari/iOS, Firefox e leitores de tela não foram testados.

**Limites e reversão:** sem JavaScript o botão aparece e não faz nada; o campo segue oculto e o login funciona. Se a pessoa enviar com a senha visível, um gerenciador de senhas que só reconheça campo `password` no envio pode não oferecer para salvar (não testado). Reversão: voltar `CampoDeSenha` a `<input type="password">` nas três telas e `EsqueciASenha` a `AjudaDeAcesso` no /entrar.

### 516. 2026-11-03 · Voltar na classificação de insumos e histórico de impressão recolhido

**Fonte e recorte:** Visão C do dono, “botão Voltar em todas as páginas” (retorno seguro, fallback por contexto, visível e consistente, sem loops) e “históricos recolhidos por padrão” (sem ocultar alertas nem pendências operacionais). O inventário anterior achou duas lacunas: `/insumos/classificar` sem Voltar nas duas árvores (só um link “Voltar aos insumos” no rodapé) e o bloco “Pedidos de impressão” da emissão da etiqueta (`/etiquetas/[lojaId]/[etiquetaId]`) aberto, fora do `HistoricoRecolhivel`. Continuam abertas, de propósito: “Contagens da loja” (estoque/período), a fila e os lotes do painel de etiquetas e “Evolução por categoria” no DRE.

1. **Classificar insumos:** `TelaClassificar` (a mesma para parceiro e nível 1) ganha `<Voltar href={base}>Voltar para os insumos</Voltar>` antes do cabeçalho, como as telas irmãs; o link duplicado do rodapé sai e “Ver as categorias” fica. O destino é a `base` que cada página já passa (`/erp/insumos` ou `/rodolfo/erp/<slug>/insumos`): não sai do contexto nem do parceiro. A rota não entrou nas listas do shell, para não haver dois Voltar.
2. **Detalhe do insumo:** o “Voltar para a lista” passou do `Link` com as mesmas classes para o componente `Voltar`; o HTML é o mesmo. Assim o inventário automático reconhece todas as telas pelo mesmo componente.
3. **Inventário automático (`tests/erp-voltar-inventario.test.ts`):** percorre todo `page.tsx` de `src/app/erp/**` e `src/app/rodolfo/(painel)/erp/[slug]/**` e reprova a página que não esteja nas listas do shell (`temVoltarNoShell`, com o segmento dinâmico preenchido) nem renderize `<Voltar` — na própria página ou no componente de tela, seguindo os imports função por função (não arquivo inteiro). Há duas exceções, e cada uma prova o próprio retorno no código: a impressão da ficha (`fichas/[id]/imprimir`, botão “Voltar para a ficha” na barra que não sai no papel) e o espelho de Integrações do nível 1 (só redireciona à Central, decisão 491). O teste também reprova página com os dois Voltar (shell e tela) e exceção que deixou de ser necessária.
4. **Pedidos de impressão:** o bloco vira `PedidosDaEmissao`, dentro de `HistoricoRecolhivel` com chave = endereço da emissão (parceiro ou nível 1 + loja + etiqueta), título e subtítulo de antes e “N registros exibidos”. Chega recolhido; o conteúdo, inclusive o motivo de cada falha (`p.erro`), continua no HTML.
5. **Falha não some:** fora do `<details>`, logo acima, um `Aviso` existente conta pelo mesmo selo da linha (`seloDoPedido`): “1 pedido de impressão falhou”, “2 pedidos de impressão falharam”, “1 pedido de impressão ficou sem resultado”, ou as duas coisas juntas (“1 pedido de impressão falhou e 1 ficou sem resultado.”). Falha em vermelho; só sem resultado, em atenção, com “pode ter saído, confira o papel”. Conta só o que veio depois do último pedido resolvido (a Zebra recebeu ou alguém disse “Já imprimi”), pela sequência: a falha que uma reimpressão enviada já resolveu e a Zebra sem resposta seguida de “Já imprimi” não ficam avisando para sempre (o “Já imprimi” não confirma pedido antigo e o botão some quando a etiqueta sai da fila); uma falha depois do resolvido continua contando. Sem falha e sem pedido sem resposta, nenhum aviso. Etiqueta bloqueada (vencida, lote estornado) também não tem este aviso: não se imprime mais e o aviso do bloqueio já diz o que fazer; o motivo de cada falha continua no histórico.
6. **Teste transversal de históricos:** além do `ListaHistorico` fora do wrapper, agora reprova qualquer elemento com título “Pedidos de impressão” que não seja `HistoricoRecolhivel` (pega este bloco, que não usa `ListaHistorico`).

**Validação local com números reais:** inventário do Voltar: `/erp` com 99 páginas (45 pelo shell, 53 pela tela, 1 exceção) e nível 1 com 100 (44 pelo shell, 54 pela tela, 2 exceções); nenhuma sem retorno e nenhuma com dois. Prova de mutação: tirar o Voltar de `TelaClassificar` reprova 2 testes do inventário, com as duas rotas listadas; trocar o `HistoricoRecolhivel` dos pedidos por `Painel` reprova 2 testes de históricos; esconder o aviso reprova outros 2. Testes: `erp-voltar-inventario` 5/5, `erp-historicos-recolhidos` 10/10 (6 novos: entre eles [enviada, falhou] e [arquivo com “Já imprimi”, Zebra sem resposta] sem aviso, [falhou, enviada] com aviso de 1 falha, ordem pela sequência e etiqueta bloqueada sem aviso) e `erp-etiquetas-telas.db` 12/12 com PostgreSQL 16 local, em que a página de verdade mostra, fora do `<details>` fechado, “1 pedido de impressão ficou sem resultado.” com a Zebra ainda sem resposta, nenhum aviso depois de enviada e do papel aberto, “1 pedido de impressão falhou.” quando a Zebra recusa depois da enviada (motivo “Zebra sem papel” dentro do bloco, “3 registros exibidos”) e nenhum aviso depois da reimpressão enviada, com o motivo ainda no histórico e “4 registros exibidos”. Revisão independente: um P2 (o aviso contava falha já resolvida e nunca sumia) e um P3 (aviso na etiqueta bloqueada), corrigidos em commit próprio; contar tudo de novo ou tirar a regra do bloqueio reprova 1 teste cada.

**Limites e reversão:** sem schema, migração, ação, permissão ou texto de ajuda novo. O inventário é estático: prova que o `<Voltar` está no caminho de renderização, não que ele aparece em todo ramo (um Voltar condicional conta). O aviso dos pedidos conta só os pedidos desta etiqueta; o histórico da loja continua com as métricas “Falharam” e “Sem resultado” fora do bloco, como já estava. Não testado em navegador real nesta fatia. Reversão local a `classificar.tsx`, `detalhe.tsx`, `emissao.tsx` e aos testes, por git revert.

### 517. 2026-11-03 · "Conferir este valor" nas despesas da Home, linha a linha

**Fonte e recorte:** direção aprovada pelo dono para a Home (rodada crítica de 30/10; a retomada de 02/11 lista "Atenção e 'Conferir este valor'"): o número leva à ORIGEM no mesmo recorte de loja e período, com retorno seguro, sem fonte paralela nem recálculo. Antes de implementar, a fatia parou: a composição da decisão 464 é por LINHA do DRE (`/dre/despesas?linha=<id>&de&ate[&loja]`), não por grupo, e não existe composição do total; sem `linha` a rota mostra a lista do mês (mês civil, despesa inteira, com deduções), que não bate com o card. Medido no banco: Ocupação R$ 3.080,00 no card; a composição do Aluguel dá R$ 2.800,00 e a do IPTU R$ 280,00. A coordenação escolheu listar as linhas de cada grupo e conferir por linha, sem filtro nem fórmula nova.

1. **Linhas do grupo:** `GrupoDaComposicaoDespesasHome.linhas` traz as linhas lançáveis do grupo com valor diferente de zero, na ordem do DRE: as mesmas que `conferirGrupos` já soma contra o subtotal `grupo:X` (inclui a linha da casa e a oculta com valor). O valor é o `valorCentavos` do DRE lido; linha sem valor fica fora (o grupo sem lançamento continua com traço).
2. **Link:** `conferir` = `<raiz>/dre/despesas?linha=<linhaId>&de=<início do período>&ate=<último dia apurado>&loja=<loja>&volta=<raiz>`, nas duas áreas (`/erp` e `/rodolfo/erp/<slug>`). Só na leitura ao vivo, com o recorte passado pelo MESMO leitor da rota (`lerRecorteDaComposicao`); id que a rota não aceita fica sem link (nunca um link que cai na lista do mês). Total e grupos não têm link: não há composição deles. Permissão no servidor: o card com valores já exige `dre.ver` na loja, que abre a composição nas duas rotas; quem só lança despesas continua com o marcador, sem linha nem link.
3. **Fotografia sem link:** período fechado mostra as linhas da fotografia, sem "Conferir este valor", e o painel diz por quê ("as despesas que formam cada linha são lidas como estão hoje e podem não bater com a fotografia"). A apresentação também só desenha o link com origem `vivo`.
4. **Guarda:** `gruposLegiveis` passou a exigir, em cada grupo, linhas não repetidas, inteiras, diferentes de zero, somando o grupo, presentes se e só se há lançamento, e `conferir` nulo ou com a forma da composição (caminho interno com `/dre/despesas?linha=`). Fora disso, painel e card da faixa ficam indisponíveis, sem número e sem link.
5. **Volta:** `voltaDaComposicao` (`volta.ts`) aceita SOMENTE a Home exata da área de quem lê (`/erp`, ou `/rodolfo/erp/<slug>` da sessão; rótulo "o início"), sem query e sem `%`. As únicas queries que a Home lê hoje são os avisos "sem acesso"/"sem módulo", que uma volta não pode trazer. Qualquer outro caminho, inclusive interno e legítimo, é recusado. Válida, a composição mostra "Voltar para o início" no lugar de "Voltar para o DRE" e a volta viaja junto (composição → despesa → composição continua voltando à Home). O cookie de visão não é tocado: a Home volta na loja escolhida.
6. **Tela:** na tabela "Despesas por grupo do DRE", abaixo de cada grupo com lançamento, as linhas recuadas em 12 px, com o nome do grupo para o leitor de tela, e "Conferir este valor" (nome acessível "Conferir este valor: Aluguel, R$ 2.800,00", 44 px no toque). Uma frase explica: "Conferir este valor abre as despesas que formam a linha, nesta loja e neste período. Os grupos e o total são a soma dessas linhas." O card da faixa, que já é um link, não ganha link. Ajuda inicial v9, um bloco novo para `dre.ver` (3 frases), lock `4be4259fef4b4191`.

**Revisão independente:** sem P1/P2. Aplicado em commit separado: a primeira versão da volta aceitava qualquer caminho interno da área conferido por `caminhoDeVolta` e excluía a tela de despesas pelo texto do caminho, então `/erp/dre/d%65spesas?…` (a própria composição, codificada) passava como volta; agora só a Home exata, sem `%`. `/erp/dre/d%65spesas?…`, `/erp/%09/x` e `/erp/insumos` falharam com a versão anterior e passam com a nova. Observação registrada: com volta válida, o "Voltar para o DRE" some da composição (o DRE continua pela trilha do topo e pelo menu); mantido assim, a confirmar com o Rodolfo.

**Validação local (PostgreSQL 16, perfil do CI):** 42 casos novos (40 puros e de apresentação, 2 com banco) e os existentes ajustados ao DTO com linhas. No banco da decisão 514 (loja com salão, 01 a 28/10/2026), as linhas do card foram Aluguel R$ 2.800,00 e IPTU oculto R$ 280,00 (Ocupação R$ 3.080,00), Internet e telefone R$ 140,00 e Seguro do ponto (linha da casa) R$ 120,00; cada link aberto como a rota abre deu a mesma soma, para o dono, para o gerente da loja com `dre.ver` e no nível 1. Setembro fechado mostra a internet com R$ 160,00 na fotografia; depois de mudar a despesa para R$ 600,00 direto no banco, a composição ao vivo da mesma linha e recorte dá R$ 320,00, e por isso a fotografia não tem link. Pela página real (Jornada 4, Vila da Penha, 22/10), o link da Home abriu "Aluguel no DRE" com R$ 2.032,26 (3.000 × 21/31), igual à linha do card, com "Voltar para o início" em `/erp` e situação parcial; a volta sobreviveu ao detalhe; doze voltas inválidas (outro site, `//`, outra área, `..`, barra invertida, `/erpx`, a própria composição, a lista de despesas, a composição codificada `/erp/dre/d%65spesas?…`, `/erp/%09/x`, `/erp/insumos` e `/erp?sem-acesso=1`) caíram no "Voltar para o DRE"; no nível 1, `/erp`, outro parceiro e outras telas do próprio parceiro foram recusados. Mutantes: tirar a soma das linhas da guarda, desenhar o link fora da leitura ao vivo e aceitar qualquer volta fizeram os testes falharem. Bateria `erp-home*`, `erp-dre*`, `erp-painel*`, `erp-ajuda*` e as suítes que usam `caminhoDeVolta` (puros e `.db`): 51 arquivos, 999 testes aprovados (988 antes da revisão), nenhum pulado, saída 0. Tipos, `next lint` inteiro e portão de conteúdo aprovados.

**Limites e reversão:** sem navegador nesta fatia: renderização conferida por SSR e testes, sem QA Chrome em 360/820/1440 nem tema escuro; a tabela fica mais longa (uma linha a mais por linha do DRE com valor). A Home lê sempre o período em curso, então na prática o link sempre aparece e o caso fotografia está provado em teste, não no painel do dia. O total e os grupos continuam sem composição própria: um filtro por grupo na composição exigiria decisão nova. A volta da composição só aceita a Home exata da área; outra origem que queira voltar para a composição precisa de decisão própria. Sem migration, schema, permissão nova, escrita ou integração. Reversão por git revert, local ao adaptador, ao painel, à volta da composição e à ajuda.

### 518. 2026-11-03 · Circuito dos pontos de atenção da Home: piloto "lançamentos faltando" do Faturamento

**Fonte e recorte:** direção aprovada pelo dono em 30/10 (Home analítica, "Recomendações novas", item 2): pendência → indicador afetado → ação existente e autorizada na origem → retorno com o contexto → revalidação da fonte → resultado confirmado. Piloto: faltas de Faturamento. Regra crítica: clicar, visitar ou voltar não resolve; só uma leitura válida da fonte tira a pendência, e falha ou resposta incerta não vira sucesso. Sem gestor de tarefas, faixa nova, botão de resolver, score, ranking ou idade inventada. A pendência `faturamento-faltas` já existia (`painel-do-dia.ts`, `obterMes`); a ação existente é o calendário do mês (`/faturamento?mes&loja`) → o dia com falta → `acaoSalvarDia` (`lancarDia`), a mesma do servidor, sem escrita nova. Revisão independente (sem P1) aplicada em commit próprio: um P2 (virada do mês) e oito P3.

1. **Volta para a Home, a mesma regra da 517:** `voltaParaAHome` (`volta.ts`) é a regra da 517 com nome geral; `voltaDaComposicao` continua apontando para ela (a mesma função, sem afrouxar): só a Home exata da área de quem lê (`/erp` ou `/rodolfo/erp/<slug>` da sessão), sem query, sem `%` e uma só (`?volta=/erp&volta=/erp` chega como lista e é recusada). O resultado tem tipo próprio e marcado (`VoltaParaAHome`), e `comVoltaParaAHome` só aceita esse tipo: um `{ href }` montado à mão não compila.
2. **Pendência → origem no mesmo recorte:** o link é `<raiz>/faturamento?mes=<mês>&loja=<loja da visão>&volta=<raiz>` (ou `&rede=1` na Rede Completa), nas duas áreas. O indicador e o estado do faturamento no resumo e o card de Faturamento da Home de uma loja (com a evolução) abrem o mesmo endereço com a mesma volta, para a tela não ter dois Voltar diferentes. O DTO ganha `natureza`, `indicador` e `leitura`; a tela mostra "Indicador afetado: Faturamento de outubro". O cookie de visão não é tocado.
3. **Na origem:** com a volta válida, o mês desenha "Voltar para o início" (componente `Voltar` com `recarregar`: navegação inteira, a Home é lida de novo no servidor, sem a cópia do roteador) e o shell cede o seu Voltar (`temVoltarNoShell`, como no relatório de compras com origem; volta repetida não cede). A volta viaja nos dias do calendário (grade e lista do celular), na troca de mês, em "Voltar para este mês", "Ver a rede", nas lojas da tabela da rede e no botão "Lançar o dia" → `/lancar` (formulário, atalhos Ontem/Hoje, "Voltar para o faturamento" e os redirecionamentos da página, que conferem de novo). No dia: "Voltar para o mês", dias vizinhos, "Voltar sem salvar" e um campo oculto nos formulários de salvar e de remover; a action confere contra a raiz da SUA área (tirada da `base` do servidor, nunca do formulário) e só então a devolve no redirecionamento. Volta inválida: tudo como antes. "Importar planilha" não leva a volta.
4. **Revalidação e resultado:** a Home já era `force-dynamic` nas duas áreas. A pendência sai só quando a leitura daquela consulta conta zero falta (ou muda de número quando conta menos). Leitura que falha (rejeição ou exceção) deixa a pendência **não conferida**: mesma chave, selo "Não conferido", sem número, "Ver o faturamento", "A consulta ao faturamento deste mês falhou. Isso não quer dizer que o mês esteja completo. Use Atualizar resumo para consultar de novo." Antes, a falha fazia a pendência sumir. Sem linha de "resultado confirmado": sem estado no navegador ela apareceria em toda Home completa ou exigiria marcador na URL (a 517 recusa query na Home) e atribuiria causalidade. O resultado confirmado é a própria leitura: a pendência sai e o selo do Faturamento deixa de ser Parcial; "Resumo consultado em" é a hora da consulta.
5. **Mês anterior (P2 da revisão):** falta conta até ontem e a Home lê o mês corrente, então na virada (31/10 → 01/11) as faltas de outubro sumiam sem ninguém lançar, justo no caso mais comum (lançar no dia seguinte). A Home faz uma segunda leitura, do mês civil anterior, com o mesmo alcance e a mesma loja (`obterMes`, a mesma conta do calendário), tira os dias em período FECHADO com a mesma leitura com que `lancarDia` recusa (`datasEmPeriodoFechado`; sem falta, nem consulta o período) e mostra a pendência própria `faturamento-faltas-mes-anterior` ("2 lançamentos faltando em outubro"; em janeiro, "em dezembro de 2025"), com link e volta para aquele mês, depois da do mês corrente. Erro em qualquer parte dessa leitura = "Lançamentos faltando em outubro: não deu para conferir agora", sem número. Bloqueio do parceiro e falta de "lançar faturamento" mudam só o botão ("Ver o faturamento"), como no mês corrente.
6. **A conta e o texto (P3):** a falta é um por canal em cada dia, então o título deixou de dizer "canais": "N lançamentos faltando neste mês", com "Conta um para cada canal que a loja vende, em cada dia que ficou sem lançamento". A mensagem do estado parcial e o aviso do mês ("Cada canal conta um por dia") seguem o mesmo texto; os avisos sem número ("há canais sem lançamento") ficaram.
7. **Completar dados × Resolver operação:** no MESMO painel "O que precisa de você", dois grupos com etiqueta em caixa alta e numeração contínua (`<ol start>`). Completar dados: as duas de faturamento, cardapio-custo e cardapio-preco. Resolver operação: estoque-contagem, estoque-abrir, producao-sem-lote e o XML aguardando conferência. A ordem é a de antes; nenhuma regra de pendência mudou. Subtítulo: "O que falta registrar e o que falta fazer na casa". No ERP a natureza é obrigatória no tipo (`PendenciaDoErp`) e um teste varre cenários de sucesso, erro, sem permissão, rede e nível 1; o painel institucional do nível 1 (`PendenciaDoDia` sem natureza) continua como antes.
8. **Permissão no servidor:** "Lançar o que falta" só com `faturamento.ver` e `faturamento.lancar` na loja da visão (ou na rede) e com o parceiro aceitando escrita (`cliente.somenteLeitura` falso). Quem só vê recebe "Ver o faturamento" e "Lançar é com quem tem “lançar faturamento” nesta loja"; parceiro suspenso/rascunho, "Os lançamentos estão bloqueados agora". Sem `faturamento.ver` nada é lido nem mostrado.
9. **Ajuda inicial v11:** seção "Pontos de atenção": um bloco para todos sobre os dois grupos; três para `faturamento.ver` (a conta por canal e dia e o atalho "na loja escolhida no alto ou na rede", não "da mesma loja"; abrir ou voltar não tira o ponto e o mês anterior aparece à parte; o "não conferido"). Lock `4f45cf9cc37b486c`.

**Validação local (PostgreSQL 16, perfil do CI):** 30 testes nos três arquivos novos (`erp-home-atencao`, 18 puros e de apresentação; `erp-home-atencao-faturamento.db`, 6, e `erp-home-atencao-virada.db`, 5, com banco pelas portas reais: Home, mês, dia, `/lancar` e actions), 1 novo no inventário do Voltar, e 17 existentes ajustados ao contrato novo (volta nos links do faturamento, texto "lançamentos faltando", falha "não conferida", duas leituras por mês: a do corrente alimenta KPI, série, complementos e composição; a do anterior só conta faltas). **Virada no banco:** em 31/10 a Penha (29/10 completo, 30/10 só a loja) mostrou "2 lançamentos faltando neste mês"; com o relógio em 01/11, nenhuma pendência de novembro e "5 lançamentos faltando em outubro" (30/10 e o 31/10 inteiro), link `mes=2026-10&loja=…&volta=%2Ferp`, o mês de outubro com "5 lançamentos faltando neste mês." e "Voltar para o início"; banco inexistente deixou os dois meses "não conferidos"; período fechado em 31/10 baixou para 2 e a action recusou lançar 31/10 com o nome do período; reaberto, 5 de novo; lançar 30/10 pela action levou a 3 e 31/10 a nenhuma, com a volta nos dois redirecionamentos. **Circuito no banco (17/10):** a Vila da Penha com 15/10 sem iFood e 16/10 sem delivery mostrou "2 lançamentos faltando neste mês"; visitar o mês e o dia, salvar com erro, gerente sem "lançar faturamento" (recusado; a Home passa a "Ver o faturamento"), gerente do Méier tentando a Vila da Penha (recusado) e a loja do outro parceiro na URL (ignorada no mês, 404 no dia) deixaram a Home em 2; lançar o iFood pela action levou a 1, o delivery a nenhuma, remover o delivery trouxe 1 de volta. A volta apareceu, renderizada, no mês anterior e no seguinte, em "Voltar para este mês", "Ver a rede", nas duas lojas da tabela da rede (grade e celular), no mesmo dia na grade e na lista do celular, nos dias vizinhos, em "Voltar sem salvar", no campo oculto do salvar e de cada um dos dois "Remover", em "Lançar o dia" e em todo o `/lancar` (uma loja: direto ao dia de hoje com a volta; duas: formulário, atalhos e Voltar; escolher → dia com a volta). Volta repetida e sete voltas inválidas deixaram a tela como antes e o Voltar do shell no lugar. Rede de A: 4 (duas lojas, três canais) → 2; o parceiro B ficou com as dele e nunca apareceu em A. Nível 1: a volta é só `/rodolfo/erp/<slug>`, inclusive no `/lancar` do espelho. **Mutantes:** tirar o "não conferido" (6 testes falham), ignorar a permissão de lançar (3), volta aceitando qualquer caminho interno (14), shell sem ceder (4), action levando a volta sem conferir (2); na revisão, sem a pendência do mês anterior (9), erro do mês anterior sumindo em silêncio (2), período fechado ignorado (3) e shell aceitando volta repetida (2). Bateria `erp-home*`, `erp-painel*`, `erp-faturamento*`, `erp-ajuda*`, `erp-voltar*` e `erp-dre*` (puros e `.db`): 56 arquivos, 1049 testes aprovados, nenhum pulado, saída 0. Suíte inteira com banco: 232 arquivos, 3915 testes, saída 0. Tipos (com `NODE_OPTIONS=--max-old-space-size=6144`), `next lint` inteiro e portão de conteúdo aprovados.

**Limites e reversão:** sem navegador nesta fatia (o QA no Chrome corre à parte): o botão voltar do navegador (que pode mostrar a página guardada, com a hora da consulta antiga), resposta atrasada e navegação interrompida não foram exercitados aqui; nem 360/820/1440 e tema escuro. **Só o mês anterior:** falta de dois ou mais meses atrás não aparece na Home (o calendário e o DRE daquele mês continuam mostrando); fica para decisão própria. A Home faz duas leituras do faturamento (corrente e anterior), mais a do período fechado quando o anterior tem falta. A contagem do mês anterior tira os dias de período fechado; a do mês corrente continua igual ao calendário (fechar um período já exige faturamento sem falta). Só o faturamento ganhou o "não conferido": as outras pendências continuam sumindo se a leitura delas falhar (o card mostra o erro). "Importar planilha" sai do circuito sem a volta (o menu e o shell continuam). Sem migration, schema, permissão nova, escrita nova ou integração. Reversão por git revert dos dois commits, local a `painel-do-dia` (DTO e tela), `home-analitico.ts` (link do card), `volta.ts`, `voltar-navegacao.ts`, telas e páginas do Faturamento (mês, dia, `/lancar`), `executar.ts` e à ajuda.

### 519. 2026-11-03 · Pontos de ajuda no Faturamento: o mês, o dia da loja e "Lançar o dia"

**Fonte e recorte:** prioridade nº 1 da frente de UX (plano canônico no Notion): "Cards por campo/seção, sequência um por vez, saída imediata e reabertura; explicações educativas saem do corpo, mas rótulos, unidades, erros e avisos essenciais ficam", no padrão das decisões 479 (sequência guiada) e 480 (a explicação sai do corpo e vai para os cards). Recorte: as entradas `faturamento` (mês), `faturamento-dia` (dia da loja) e `faturamento-lancar` (escolher loja e data), que não tinham pontos, nas duas áreas (`/erp` e `/rodolfo/erp/<slug>` usam as mesmas telas). É o fluxo que a 518 pôs no centro: a pessoa chega pela pendência "N lançamentos faltando". Sem mudar regra de negócio, rota, permissão, schema nem id. A aula e as seções das três entradas não mudaram: versões e `ajuda.lock.json` iguais (os pontos não entram no hash do lock).

1. **Inventário do corpo.** Mês: saíram "O ticket médio é a conta, não um número lançado." (subtítulo de Por canal), "Falta é canal sem lançamento até ontem; hoje ainda está em aberto." (Dia a dia), "Falta é canal que a loja vende, sem lançamento, até ontem (cada canal em cada dia conta uma)." (Por loja, na rede) e o rodapé "Dias com integração valem o número dela; o que a casa digitou fica como conferência na tela do dia.". Ficaram os rótulos e detalhes das métricas ("venda dos pedidos concluídos", "atendimentos, não pessoas diferentes", "faturamento ÷ pedidos"), "Lançando desde dd/mm/aaaa.", "Nenhum dia lançado ainda: …", "Soma do que cada loja do seu acesso lançou no mês.", o aviso "N lançamentos faltando neste mês." com "Cada canal conta um por dia.", as marcas "falta iFood" e "hoje, em aberto" e o "Somente leitura". Dia: saiu o subtítulo "Para corrigir um número, é só salvar o dia de novo. Remover serve para o que não deveria existir."; ficaram "Faturamento (R$)", "Em branco vale o número de pedidos" (leitor de tela), o apoio ao vivo ("Em branco: continua sem lançamento.", "Não vendeu: grava zero.", o ticket), os selos, "Vale a integração: …" com a conferência, o aviso de período fechado, "Você pode ver este dia.", a loja desativada, a consequência do Remover (completada: "e, se o dia já passou, pode contar como falta" quando a loja está ativa e vende no canal; "Fica valendo o número da integração." quando o canal tem número da integração, que Remover não apaga) e o motivo obrigatório. "Lançar o dia" não tinha texto educativo no corpo: os pontos dizem o que a aula não diz.
2. **Pontos (tela → âncora → título).** Mês: `volta` → ao lado de "Voltar para o início", só com a volta da Home conferida → "Voltar para o início"; `numeros` → cabeçalho de "Por canal" → "Faturamento, pedidos e clientes" (passo a passo: "O que entra no número"); `falta` → cabeçalho de "Dia a dia · <loja>" ou, na rede, de "Por loja" → "O que conta como falta" (passo a passo: "Falta não é zero"); `integracao` → onde ficava o rodapé, só no mês com número de integração → "Integração e o que a casa digitou". Dia: `periodo-fechado` → logo abaixo do aviso, só no dia de período fechado → "Por que este dia não aceita lançamento" (passo a passo: "Dia de período fechado"); `numeros` → cabeçalho do primeiro canal ativo → "Faturamento, pedidos e clientes do canal" (diz tudo o que fica fora do número: taxa de entrega, gorjeta, 10 % de serviço e pedido cancelado, como a decisão 124); `nao-vendeu` → ao lado da caixa "Não vendeu" do primeiro canal ativo → "Não vendeu ou em branco"; `remover` → cabeçalho de "Lançou no dia ou na loja errada?" → "Corrigir ou remover". Lançar o dia: `loja` → rótulo Loja → "Quais lojas aparecem"; `data` → rótulo Data → "Qual dia lançar"; `atalhos` → cabeçalho de Atalhos → "Ontem e hoje". Temas cobertos: falta de quando a loja começou a lançar até ontem, hoje em aberto, um por canal em cada dia, Não vendeu é lançamento com zero, o que entra no número, integração vale sobre a digitação, período fechado só para consulta e o que a volta faz com o aviso do início (abrir, voltar ou só olhar não resolve).
3. **Quem lança × quem só vê (`para`).** O 3º bloco da falta ("Para tirar a falta, abra o dia com falta e lance o canal; se ele não vendeu, marque Não vendeu.") e o ponto inteiro do Remover são de `faturamento.lancar`: quem só vê nem recebe o texto (o layout filtra antes de entregar ao shell). Os outros pontos valem para todos que abrem a tela.
4. **Sem o ponto, o texto de antes.** `PainelComPonto` (novo, em `ponto-de-ajuda.tsx`, para telas do servidor, que não usam `useTemPonto`) troca o subtítulo pelo essencial e põe o botão no cabeçalho só quando o ponto chega à pessoa; `ExplicacaoNoPonto` (já existia) faz o mesmo no rodapé da integração. Fora do shell, ou sem o ponto, volta o texto antigo: nenhum painel fica sem explicação.
5. **Dia só de consulta.** Fieldset desligado desliga todo botão de dentro, então os botões ficam fora dele: o de números no cabeçalho do canal e a linha "Não vendeu" fora do fieldset, com a caixa desligada pela mesma regra (`disabled`) e o canal dito ao leitor de tela ("Não vendeu: Loja"), já que ela saiu do grupo do canal. Nome do campo, envio e o que a tela trava não mudaram. Um botão por ponto, no primeiro canal que a loja vende (um canal desligado só aparece por ter lançamento antigo e fica travado), não um por canal.
6. **Ordem da sequência (479), com a volta por último.** A da página, menos os pontos marcados "por último" (`data-ponto-por-ultimo`, prop `porUltimo` do `PontoDeAjuda`), que vão para o fim: regra pura `ordemDaSequencia` em `ajuda-sequencia.ts`, usada por `visiveisNaOrdem` em `pontos.tsx`. Só a volta do mês é marcada: o botão continua junto do link "Voltar para o início", mas a sequência começa pela tela e termina nela (tela → números → falta → integração → volta). Quem já viu os outros passos entrando direto e chega pela Home pela 1ª vez começa na volta, "4 de 4", e fechar conclui, sem repetir os outros. Nenhuma outra tela tem a marca, então a ordem delas não muda.
7. **Revisão independente (sem P1).** P2-1: a volta como 1º passo repetia tela, números e falta para quem já os tinha visto e falava de sair antes de explicar a tela; virou o último passo (item 6). P2-2: o card do dia, onde se digita, só dizia "sem a taxa de entrega"; agora lista gorjeta, 10 % de serviço e pedido cancelado, num bloco só. P3: a caixa do canal desligado trava sozinha (teste); os botões vão para o primeiro canal ativo; corrigir × remover fica só no card, com a consequência completa no corpo (no recheque: "pode contar", porque a tela não sabe se a loja continua "lançando" sem aquele lançamento, e a integração que fica valendo); o período fechado diz "enquanto o período estiver fechado, o faturamento dessas datas não muda" (não "nada muda"); "nova consulta" como na Home; a falta "depois que a loja começou a lançar" no dia e nos atalhos; `ROTULO_EM_LINHA` em `campos.tsx` no lugar de `ROTULO.replace(…)` em Lançar o dia.

**Validação local (PostgreSQL 16, perfil do CI):** 34 testes novos em três arquivos. `erp-ajuda-faturamento-519` (27, sem banco): registro, ids e seções; os cinco textos que saíram do corpo fora da página com o ponto e de volta sem ele, com o card dizendo o mesmo, nas duas áreas; o que fica no corpo; nenhum bloco de card escrito na tela; as âncoras no shell de `/erp` (dona, com preferência) e de `/rodolfo/erp/<slug>` (nível 1, sem preferência) no mês da loja com volta e integração, no mês da rede, no dia, no dia fechado e em Lançar o dia; a volta antes do título na página e por último na sequência (tela → números → falta → integração → volta), e quem já viu os outros começando nela em "4 de 4"; o card do dia com taxa de entrega, gorjeta, 10 % e cancelado; o primeiro canal desligado (botões no canal ativo, a caixa do desligado travada e a do ativo não, as duas dentro do formulário de salvar, e a consequência do Remover sem prometer falta; com integração valendo, "Fica valendo o número da integração."); botões fora de fieldset e a caixa ainda travada; quem só vê sem o bloco da falta e sem o ponto do Remover. `erp-ajuda-sequencia` (+3: a regra pura `ordemDaSequencia`, a sequência começando pela tela e concluindo na volta, e a guarda de que o provedor e o botão usam a mesma marca). `erp-ajuda-faturamento-519.db` (4, com banco), pelas páginas reais das duas áreas dentro do shell: o mês aberto com `volta` (2 lançamentos faltando, Vila da Penha lançando desde 01/10, a volta com a marca "por último" e só ela), a rede, o dia 16/10, o dia 03/10 num período fechado criado no banco, Lançar o dia com duas lojas e o perfil que só vê. Mutantes: botão do Não vendeu de volta no fieldset (5 testes falham), sem o botão da volta (2), bloco de quem lança sem `para` (2), painel sempre com o texto antigo (4 sem banco e 2 com banco), sem o porquê do período fechado (2), pontos em todos os canais (3), caixa sem `disabled` (2); na revisão, volta sem a marca "por último" (5), `ordemDaSequencia` sem mexer na ordem (6), provedor sem a regra (1), caixa travada só pelo "somente leitura" (2) e pontos no primeiro canal mesmo desligado (2); no recheque, consequência sem olhar a integração (1). Bateria `erp-ajuda*`, `erp-faturamento*`, `erp-home*` e `erp-voltar*` (puros e `.db`): 41 arquivos, 798 testes aprovados (791 antes da revisão), nenhum pulado, saída 0. Suíte inteira com banco: 234 arquivos, 3957 testes, saída 0. Tipos (com `NODE_OPTIONS=--max-old-space-size=6144`), `next lint` inteiro e portão de conteúdo (823 arquivos) aprovados.

**Limites e reversão:** sem navegador nesta fatia: renderização conferida por SSR e testes, sem QA Chrome em 360/820/1440 nem tema escuro, sem a sequência guiada de verdade (abertura automática, "2 de 5", card cobrindo campo no celular, rolagem até o botão do primeiro canal, teclado virtual) e sem leitor de tela real. **Pendência registrada (decidida na coordenação: não agora):** enxugar a aula das três entradas. Ela ficou igual, então o card da tela e alguns pontos se repetem um pouco (o "Não vendeu grava zero" está nos dois; o limite de três anos ficou só na aula); enxugar pede versão nova e faz a caixa voltar com "Mudou" para quem fechou. Decidido na coordenação: a volta é o último passo (item 6) e corrigir × remover fica só no card (o corpo já tem título, motivo obrigatório, botão e consequência). A marca "por último" é nova no padrão compartilhado e vale para qualquer ponto que a use; a ordem da sequência de verdade (no navegador) não foi conferida nesta fatia. Sem migration, schema, permissão nova, rota, escrita ou integração. Reversão por git revert do commit; o lock não muda.

### 520. 2026-11-03 · Pontos de ajuda em "Lançar despesa" e "Despesa": em que linha e em que período a despesa conta

**Fonte e recorte:** a regra aprovada da 519 (frente de UX, plano canônico no Notion): "cards por campo/seção, sequência um por vez, saída imediata e reabertura; explicações educativas saem do corpo, mas rótulos, unidades, erros e avisos essenciais ficam", no padrão das decisões 479 e 480. Recorte: as entradas `dre-despesa-nova` (`dre/despesas/nova`, inclusive "As do mês passado", e `dre/despesas/[id]/editar`) e `dre-despesa` (`dre/despesas/[id]`), que não tinham pontos, nas duas áreas (as mesmas telas: `FormDespesa` e `TelaDaDespesa`). São as despesas que a Home soma por grupo (514) e que o "Conferir este valor" abre (517): a pessoa precisa entender em que linha a despesa cai e em que período ela conta. Sem mudar regra de negócio, rota, permissão, schema, id ou escrita; aula, seções, versões e `ajuda.lock.json` iguais (os pontos não entram no hash).

1. **As regras que a tela aplica, conferidas no código antes de escrever:** a linha decide o grupo do DRE (o seletor agrupa as linhas lançáveis e ativas por `ROTULO_DO_GRUPO`; calculadas e ocultas ficam fora, menos a oculta que a despesa editada já tem); a competência é um dia, um mês ou um período de até 366 dias, que começa até 3 anos atrás e até 12 meses à frente, e o DRE apropria dia a dia, ao centavo, só os dias que caem em cada período (até ontem no período em curso); loja ou rede (a rede só para quem tem a rede inteira, entra só no DRE da rede, sem divisão entre as lojas; loja desativada não recebe despesa nova); "repete todo mês" só no mês inteiro, volta em "Lançar as do mês passado" com o mesmo valor e a lista de despesas e o DRE avisam "Falta lançar" por até 12 meses (a janela de `recorrentesEmFalta`), até alguém lançar ou usar "Não repete mais"; vencimento e pagamento não mudam o DRE ("A pagar" é com vencimento e sem pagamento; o pagamento não aceita data futura); período fechado recusa lançar, remover e mudar valor, competência, linha ou loja, e aceita descrição, vencimento, repetir e pagar; valor de R$ 0,01 a R$ 10 milhões. Não há anexo nem rateio por loja.
2. **Inventário do corpo.** Saíram: o subtítulo de "A que período pertence" ("O DRE conta pela competência: a luz de outubro é de outubro, mesmo paga em novembro."), o de "Conta a pagar" no formulário, menos o "Opcional." ("O vencimento não muda o DRE; ele só põe a despesa no filtro “A pagar”.") e o "Não muda o DRE." da Conta a pagar do detalhe. Ficaram: os rótulos, "Opcional.", a consequência da loja escolhida ("Entra no DRE desta loja e no da rede." / "Despesa da rede entra só no DRE da rede, sem rateio nas lojas.", ao vivo, como o apoio do dia na 519), a conta ao vivo ("R$ 3.100,00 em 31 dias: o DRE apropria cerca de R$ 100,00 por dia."), "Repete todo mês (aluguel, salário, luz)", os erros, o aviso de competência em período fechado com a alternativa, os avisos de período fechado do editar e do detalhe, "Como o DRE conta", os selos do pagamento, "Repete/Repetida em" e a consequência do Remover. "As do mês passado" (mesma rota e mesma entrada) ficou como estava: "Confira o valor de cada uma: o do mês passado é só o ponto de partida." é instrução de ação; ali nenhum ponto do formulário aparece, só o card da tela.
3. **Pontos (tela → âncora → título), seis no total, de 2 a 3 blocos e até 3 frases.** Lançar e editar: `linha` → ao lado do rótulo "Linha do DRE" → "Em que linha do DRE a despesa entra"; `competencia` → cabeçalho de "A que período pertence" → "Em que período a despesa conta"; `repete` → ao lado da caixa "Repete todo mês", fora do rótulo, só com "Um mês" → "Repete todo mês"; `vencimento` → cabeçalho de "Conta a pagar" → "Vencimento e o DRE". Despesa: `como-conta` → cabeçalho de "Despesa" → "Em que linha e em que período ela conta"; `pagamento` → cabeçalho de "Conta a pagar", junto do selo → "Pagamento e o DRE". Temas: a linha decide o grupo; impostos sobre a venda e taxas de cartão em Deduções da venda, que descontam a receita e ficam fora do card de Despesas do início; competência e não pagamento; só os dias do período, até ontem no período em curso; período fechado e a fotografia; loja × rede, sem divisão; a cobrança da que repete e como parar; o filtro A pagar; a data do pagamento. Sequência na ordem da página (tela → linha → competência → repete → vencimento; tela → como conta → pagamento), sem marca "por último". O botão da linha tem a margem negativa do toque em todo tamanho: ao lado de "De qual loja" (duas colunas a partir de 640 px), o de 44 px não pode deixar aquele rótulo mais alto e desalinhar os dois campos.
4. **Quem lança × quem só vê (`para`).** O bloco do card de Despesas do início (na linha e no "como conta") é de `dre.ver`: quem só lança despesa recebe esse card sem total, só o marcador que leva aos lançamentos (`despesasIndisponiveis`, 514), então a explicação da soma não vale para ele e nem chega a ele. "Marque como paga com a data em que o dinheiro saiu…" é de `despesas.lancar`: quem só vê abre a despesa sem os botões de pagar e sem esse bloco. Os outros blocos valem para todos que abrem a tela.
5. **Sem o ponto, o texto de antes.** `PainelComPonto` (519) nos três painéis: fora do shell, ou sem o ponto para a pessoa, o subtítulo antigo volta. Na edição de despesa de período fechado os campos que mudam o DRE continuam travados um a um, sem fieldset desligado, então os quatro botões de ajuda abrem.
6. **Revisão independente e QA no navegador (sem P1), aplicados em commit próprio.** P2: a aula da lista (`dre-despesas`) dizia que A pagar mostra "as vencidas e as que vencem em até 7 dias", mas o filtro é toda despesa com vencimento e sem pagamento, de qualquer mês, pela ordem de vencimento (as vencidas e as de 7 dias são as métricas do alto), e contradizia o card do vencimento; corrigida, versão 2 → 3 e lock regravado. P3: o card `repete` dizia só "o DRE avisa", mas quem só lança despesa não abre o DRE e o aviso também está na lista; agora "a lista de despesas e o DRE avisam Falta lançar, por até 12 meses"; o teste do texto da parada confere "na despesa do último mês lançado"; o teste de quem só vê passou a conferir o que o shell recebe (`ajudaParaATela`), porque o corpo do card nunca é escrito no HTML; a justificativa do `para` do item 4 foi corrigida. Teste novo da aula da lista (`erp-ajuda-despesa-520` passou a 22); mutantes: aula com o texto antigo (1 teste falha), `repete` com o texto antigo (1). Bateria `erp-ajuda*`, `erp-dre*` e `erp-home*` (puros e `.db`): 48 arquivos, 968 testes, saída 0; tipos, `next lint` e portão aprovados.
7. **P3 do QA da 519:** o subtítulo de Atalhos em "Lançar o dia" virou "Ontem e hoje, direto na loja.", a ordem dos links e do card. A conferência "todo botão do código tem texto no registro" (`erp-ajuda-pontos`) passou a ler também `PainelComPonto`, que desenha o botão e não era conferido.

**Validação local (PostgreSQL 16, perfil do CI):** 25 testes novos em dois arquivos. `erp-ajuda-despesa-520` (21, sem banco): registro, ids na ordem da página e versões iguais; os temas de cada card conferidos contra a regra; as quatro frases que saíram do corpo (lançar, editar e detalhe) fora da página com o ponto e de volta sem ele, com o card dizendo o mesmo, nas duas áreas; o que fica no corpo (inclusive a rede, a conta ao vivo e o aviso de competência em período fechado); nenhum bloco de card escrito na tela; as âncoras no shell de `/erp` (dona, com preferência) e de `/rodolfo/erp/<slug>` (nível 1) no lançar, na despesa de um dia ou de um período (sem a caixa e sem o ponto `repete`), no editar de período fechado (selects e valor travados, nenhum fieldset desligado) e no detalhe aberto e fechado (selo junto do botão); quem só lança sem o bloco do início, quem só vê sem o bloco de pagar e sem os botões. `erp-ajuda-despesa-520.db` (4, com banco), pelas páginas reais das duas áreas dentro do shell: lançar na visão da Vila da Penha, "As do mês passado" (só o card da tela), editar o aluguel de outubro (repete todo mês, vencido em 05/10) e a luz de setembro num período fechado criado no banco (aviso, campos travados, ajuda livre), o detalhe dos dois, e os perfis que só lançam e que só veem. No `erp-ajuda-faturamento-519`, o "Lançar o dia" confere "Ontem e hoje" na ordem dos links; `erp-ajuda-pontos` passou de 56 para 66 casos (3 botões novos e os 7 `PainelComPonto`, 4 da 519 e 3 desta). **Mutantes:** o ponto da competência que não chega (11 testes falham), o texto antigo repetido no corpo com o ponto (3), o bloco do início sem `para` (2), o bloco de pagar sem `para` (2), "Não muda o DRE." no corpo com o ponto (2), o botão do `repete` dentro do rótulo da caixa (3; na 1ª rodada passou, porque o teste aceitava a âncora em qualquer lugar depois da caixa, e foi apertado) e o subtítulo antigo dos Atalhos (2). Bateria `erp-ajuda*`, `erp-dre*`, `erp-home*`, `erp-faturamento*` e `erp-voltar*` (puros e `.db`): 54 arquivos, 1061 testes aprovados, nenhum pulado, saída 0. Suíte inteira com banco: 236 arquivos, 3992 testes, saída 0. Tipos (com `NODE_OPTIONS=--max-old-space-size=6144`), `next lint` inteiro e portão de conteúdo (823 arquivos) aprovados.

**Limites e reversão:** sem navegador nesta fatia: renderização conferida por SSR e testes, sem QA Chrome em 360/820/1440 nem tema escuro, sem a sequência guiada de verdade (abertura automática, "2 de 5", card cobrindo o seletor de linha no celular, teclado virtual) e sem leitor de tela real. **Parceiro bloqueado (só consulta):** o formulário inteiro fica num fieldset desligado e os quatro botões de dentro dele ficam desligados, como no cadastro de insumo (480); aceito na revisão (ninguém lança nesse estado); não foi conferido no navegador se a sequência automática ainda abre. **P3 do QA herdados do padrão, pendência do componente comum (`pontos.tsx`), não desta fatia:** a 390 px o card do vencimento cobre o campo inteiro e a página não rola para mostrá-lo; Tab depois do último botão do card salta para "Pular para o conteúdo" em vez de seguir na página. **Pendências registradas (não feitas):** a aula de `dre-despesa-nova` e o card do vencimento se repetem um pouco ("só põe a despesa em A pagar"), como na 519; enxugar pede versão nova e faz a caixa voltar com "Mudou". A seção "Incompleto e falta lançar" do DRE diz que a cobrança da que repete "continua nos meses seguintes" sem citar o limite de 12 meses: não mexida (pede versão nova do DRE). A lista de despesas e "As do mês passado" ficaram sem pontos novos. Sem migration, schema, permissão nova, rota, escrita ou integração. Reversão por git revert dos dois commits; o da revisão volta `dre-despesas` à versão 2 com o lock.

### 521. 2026-11-03 · Card de ajuda no celular: o alvo à vista junto do card e o Tab sem saltar para o topo

**Fonte e recorte:** os dois P3 do QA de navegador das decisões 519 e 520, registrados na 520 como pendência do componente comum (`shell/pontos.tsx`), que valem para todas as telas com pontos: (1) a 390 × 844 o card cobria o que explica e a página não rolava para mostrar (Lançar despesa: "Vencimento e o DRE" cobria o campo "Vence em" inteiro; detalhe da despesa: "Em que linha e em que período ela conta" cobria o painel; Faturamento do dia: "Faturamento, pedidos e clientes do canal" cobria os três campos do 1º canal; Lançar o dia: "Qual dia lançar" cobria parte do campo Data), quando a 480 previa que o ponto "marca o campo" que explica; (2) Tab depois do último botão do card saltava para "Pular para o conteúdo", no topo da página. Sem mudar texto de ajuda, regra de negócio, id, rota, permissão, schema ou escrita; aula, versões e `ajuda.lock.json` iguais.

1. **A causa.** Dos 50 lugares do código que desenham botão de ponto, só 3 têm `data-alvo` (480: unidade, conteúdo e custo do insumo). Nos outros, o componente só garantia o BOTÃO acima do card; o campo ou painel que ele explica, logo abaixo do botão, ficava sob o card, e numa tela que termina ali (o "Conta a pagar" é o último painel) não havia como rolar mais.
2. **A região sem `data-alvo`, pela posição do botão** (regra pura `regiaoPelaPosicao` em `ajuda-posicao.ts`; o navegador só entrega a tag de cada nível e, quando a regra pede, o que há dentro dele): no cabeçalho de um painel (`header` dentro de `section`), o painel; na legenda de um grupo (`legend` dentro de `fieldset`), o grupo; junto do rótulo de um campo, o primeiro nível (até o 3º acima do botão) que tem campo de verdade (`ehCampo`: `input` que não é escondido, `select`, `textarea`) — se os campos dele vêm todos DEPOIS do botão (o rótulo e o "?" em cima, o campo embaixo) e ele não junta vários (é ou contém painel, formulário, tabela ou lista, ou tem outro ponto dentro); bater num bloco antes disso = nenhuma, vale só o botão, como antes (o card da tela, o farol e a leitura do DRE, os textos com rótulo, a caixa "Repete todo mês" e "Não vendeu", a frase embaixo das etapas da ficha). Com `data-alvo`, vale a dele (480).
3. **Onde o card fica** (regra pura `posicaoDoCard`; o navegador mede e aplica): o card continua embaixo (largura toda no celular em pé; 380 px à direita no resto) e a página rola só o necessário. Alvo (botão + região) cabe acima do card: card igual. Só cabe com o card menor: o card encolhe até o mínimo de 210 px (o texto rola dentro dele, como na 480). Alvo maior que a tela: fica à vista o começo (até o cabeçalho do painel, a legenda e o botão) acima do card; se ele já está à vista, a página não se mexe; se cabe, o topo do alvo vai para logo abaixo da barra do topo; se nem o começo cabe, o botão termina logo acima do card — o botão nunca sai da tela nem fica sob o card. No computador e no tablet conta só o que cai na coluna do card (linhas de texto e campos visíveis da região, sem o que está num "abrir" fechado): o campo à esquerda do painel não faz a página rolar porque o card está à direita. Teclado virtual: a altura útil desconta o teclado, como antes. Rolagem animada só sem `prefers-reduced-motion` (com "reduzir movimento", salta), como antes.
4. **Rolar com o card aberto.** Ao abrir, o fim do conteúdo ganha uma folga da altura do card (a variável que a 479 já usava para tela curta), então qualquer parte da página, inclusive o último campo e a barra de salvar, sobe acima do card rolando à mão; nada trava a rolagem. Ao fechar a ajuda, sai a parte da folga abaixo da tela; a que ficou à vista sai aos poucos na rolagem seguinte (`folgaQueFica`: a cada quadro de rolagem, sai o que desceu para baixo da tela), sem salto. Essa escuta da rolagem só apara a folga: rolar continua não fechando, não avançando e não abrindo nada.
5. **Foco.** O card segue `role="dialog"` com `aria-modal="false"` (não modal, como sempre declarou): a página não fica `inert` nem `aria-hidden`, o leitor de tela continua lendo o resto e o toque continua livre. O foco não fica preso no card: Tab depois do último botão e Shift+Tab antes do primeiro (inclusive do título, que recebe o foco ao abrir) levam o foco ao botão do ponto, junto do campo explicado (regra pura `proximoFocoNoCard`, com a ordem da página em `antesEDepois`); dali a pessoa segue a página e faz o que o card pede (480). Só sem esse botão o Tab circula no card: desligado (`:disabled`, que pega também o botão dentro de um grupo desligado, como o formulário do parceiro bloqueado, sem o atributo), fora da página, ou que não pegou o foco (conferido depois de focar; a tecla nunca fica parada). Acionar o botão do ponto (Enter ou toque) com o mesmo card já aberto leva o foco ao título do card, sem recomeçar a sequência nem mudar o passo. Com o foco num campo da página (abertura automática, que não rouba o foco), o Tab é o da página. Escape fecha e devolve o foco ao botão do ponto (já existia). Texto do card que não cabe (card encolhido) entra no Tab como região com nome ("Texto da ajuda: <título>"), para rolar pelo teclado.
6. **Mudança de comportamento: tocar no próprio alvo não encerra.** Como a 480 já fazia com o `data-alvo`, tocar no que o card deixou à vista é fazer o que ele pede: a sequência segue aberta e "Continuar" leva ao próximo ponto. Na região do `data-alvo` e na do rótulo (o campo com o rótulo), vale a região toda; na de um painel inteiro (cabeçalho) ou de um grupo (legenda), só campo, botão, link ou rótulo (`toqueMantemAberto`, `tocouEmControle`): o texto e o fundo do painel fecham, como tocar fora. Tocar fora continua encerrando, sem avançar.
7. **Revisão independente (sem P1), aplicada em commit próprio.** P2-1: na Ficha técnica › Modo de preparo, o "?" de "Etapa em branco não é gravada", embaixo da lista de etapas, fazia a regra do rótulo subir até o bloco com todas as etapas (a lista não contava como "junta vários"); com 7 etapas a 390, a página rolava para a 1ª etapa e o botão ia para fora da tela (1052–1096 numa janela de 844), card a 210 px; também a 1440. Agora o botão tem de vir antes do campo, `ol`/`ul` juntam vários e, no começo que não cabe, o botão termina logo acima do card (item 3). P2-2: o Tab circular prendia o foco num card não modal (quem dá Tab no fim da página entrava e ficava preso, e o "faça o que o card pede e depois Continuar" da 480 não andava pelo teclado); virou o item 5. P3: o teste do começo em tela baixa aceitava o começo 18 px sob o card (corrigido, com testes do botão acima do card no caminho do começo, do começo longe do topo do alvo e uma varredura de 1.728 combinações de posição, tamanho, janela e card); as contas da ordem da página, da folga e do que é campo viraram funções puras testadas (antes só guardas de texto); a folga à vista sai na rolagem seguinte (item 4); o texto que rola entra no Tab (item 5); e tocar no alvo não encerra (item 6). **Recheque (sem P1):** P2: com o parceiro bloqueado, o botão do ponto fica num fieldset desligado sem o atributo `disabled`; o Tab na borda do card mandava o foco para ele, o foco não pegava e a tecla ficava parada (no 5265a66, a 390 e a 1440: Tab em "Continuar" ficava em "Continuar"; Shift+Tab do título ficava no título). Agora `:disabled` e a conferência do foco depois de focar (`tabNoCard`), com teste de nós de mentira em que o foco não pega. P3: Enter no botão do ponto com o mesmo card aberto não levava o foco ao card (agora vai ao título, sem mexer no passo); tocar no texto ou no fundo de um painel inteiro mantinha o card aberto (agora fecha; item 6); a varredura passou a cobrir cabeçalho mais alto que o botão e card ao lado do alvo (sem nada na coluna, só o botão, só o fim do alvo).

**Medição no navegador (Chromium/Playwright, `next dev` na porta 3600, banco `ff_qa6` criado pelas migrations, dona com sessão; scripts e capturas antes/depois em `scratchpad/qa-521`).** Abrindo o ponto pelo botão, % do alvo coberto pelo card, antes (master) → depois:

| Tela · ponto · alvo | 390 × 844 | 820 × 1180 | 1440 × 900 |
|---|---|---|---|
| Lançar despesa · vencimento · campo "Vence em" | 100 → 0 | 0 → 0 | 0 → 0 |
| Despesa (detalhe) · como-conta · painel "Despesa" | 76 → 0 | 0 → 0 | 0 → 0 |
| Faturamento do dia · numeros · 3 campos do 1º canal | 100 → 0 | 0 → 0 | 23 → 0 |
| Lançar o dia · data · campo Data | 31 → 0 | 0 → 0 | 0 → 0 |
| Ficha nova, 7 etapas · etapas · o botão (só ele) | 0 → 0 | 0 → 0 | 0 → 0 |

Ficha: no 1º commit desta decisão (antes da revisão) o botão saía da tela a 390 e a 1440 (100 % fora de vista); depois da revisão, à vista acima do card nas três larguras, sem a lista virar região. Nos 12 casos das quatro primeiras telas, depois: o botão nunca fica sob o card; a página rola com o card aberto (antes, Lançar o dia em 820 e 1440 não rolava, sem nada coberto); rolando à mão dá para tirar o alvo de baixo do card (antes, não em Lançar despesa e no detalhe a 390); Tab depois do último botão do card vai ao botão do ponto e, dali, ao campo ("Vence em", por exemplo); Shift+Tab do título vai ao botão do ponto (antes, nos 12, Tab saía para o corpo e depois "Pular para o conteúdo"); a 390, com o card encolhido, o texto do card entra no Tab logo depois do X; Escape logo depois de abrir fecha e põe o foco no botão do ponto. **Varredura** de todos os pontos visíveis de 9 telas (Lançar e editar despesa, detalhe, dois dias do Faturamento, Lançar o dia, o mês, novo insumo e DRE), 108 aberturas nas 3 larguras, alvo medido pelas peças visíveis: casos com parte do alvo sob o card ou fora da tela, master → depois, 17 → 1 a 390 (até 91 % coberto antes), 7 → 0 a 820, 11 → 0 a 1440 (inclui o calendário da falta, 18 % → 0, e o grupo "Prazo de uso após abertura" do insumo, 81 % fora da tela antes). O que sobrou: "Prazo de uso após abertura" a 390, grupo de 529 px maior que o espaço, 66 → 42 % (o começo à vista, como a regra pede). O card encolheu em 7 das 108 (6 a 390, de 446–448 para 357–416 px; a falta a 1440, 419 → 353 px, com "Role o texto para ver o resto"); nenhum ficou abaixo de 210 px. A sequência guiada inteira (tela → … → último) nas quatro telas e três larguras: 48 passos, 0 % coberto em todos, foco no card em todos. A abertura automática (1ª visita) começa igual, sem roubar o foco, e o 2º passo também fica livre. Folga: depois de "Concluir" no fim da página (Atalhos, Conta a pagar, Remover), cada rolagem de 120 px para cima anda exatamente 120 px e a folga à vista some em uma a três rolagens; de volta ao fim, a página tem a altura de antes de abrir. Toque a 390: no campo Data e no rótulo Data, e no campo Faturamento do painel do 1º canal, o card fica aberto; no texto "Último lançamento" do mesmo painel, no "Valor" e no fundo do painel "Despesa", fecha. Parceiro bloqueado (status SUSPENSO, os quatro botões de ponto do formulário desligados pelo fieldset), sequência até "Em que linha do DRE a despesa entra" (2 de 5), a 390 e a 1440: Tab circula no card (X → Não mostrar novamente → Encerrar ajuda → Continuar → X) e Shift+Tab do título vai a "Continuar" (no 5265a66, a tecla ficava parada nos dois). Enter no botão do ponto depois de sair do card pelo Tab: o foco vai ao título, o card continua em "2 de 5" e a página não rola (no 5265a66, o foco ficava no botão). Com movimento, a rolagem anima e para no mesmo lugar; com "reduzir movimento", salta. Celular deitado (844 × 390): igual a antes nos painéis maiores que a tela (detalhe 42 % + 4 % fora → 43 %; canal 38 → 38 %) e melhor na Data (40 → 0 %). Tema escuro a 390: os mesmos números do claro. Zero erro de console e de página em todas as rodadas.

**Validação local (PostgreSQL 16, perfil do CI):** `erp-ajuda-posicao` (43 testes, sem banco): alvo pequeno acima e sob o card, atrás da barra do topo, só cabendo com o card menor, no limite exato e com card mais curto que o mínimo; alvo maior que a tela com o começo à vista, sob o card e acima da tela, tela baixa com cabeçalho alto (card no mínimo, o botão 12 px acima do card), começo longe do topo do alvo (o caso da revisão: rolar −280, não −684), começo longe que cabe, card ao lado e a varredura do botão sempre entre a barra e o card (mais de 20 mil combinações, com cabeçalho mais alto que o botão e card ao lado do alvo); o card ao lado com só uma parte do alvo na coluna; computador e tablet; a conta do teclado virtual; a região pelo cabeçalho, pela legenda e pelo rótulo, o botão depois do campo (etapas, caixa de marcar), os blocos que juntam vários (`ol`, `ul`, tabela, painel, formulário, outro ponto), o campo escondido e a busca que não lê os níveis de cima; o que é campo; a ordem da página com nós de mentira que respondem como o navegador (inclusive o texto que rola contendo botões); o Tab nas bordas indo ao botão do ponto e circulando só sem ele ou quando o foco não pega nele; o toque em controle e o que mantém o card aberto por origem da região; a folga que fica e a garantia de não encurtar a página abaixo do que está à vista; guardas do componente. A guarda da 479 em `erp-ajuda-sequencia` passou a conferir a chamada nova (`posicaoDoCard` com a altura útil sem o teclado) e a única escuta da rolagem da janela (só apara a folga; não fecha, não avança, não abre). Mutantes (1º commit): sem a parte da coluna na rolagem (5 testes falham), começo sem rolar (3), Tab sem voltar (2), cabeçalho sem virar painel (1), card sem encolher (2), card sem `onKeyDown` (1), região só pelo `data-alvo` (1). Mutantes (revisão): começo que não cabe voltando ao topo do alvo (3 testes falham), campo antes do botão aceito (1), `ol`/`ul` fora de "junta vários" (1), antes/depois da ordem da página trocados (2), Tab circulando com o botão do ponto à mão (1), folga em página que não rola (1), folga sem descontar a janela (2), `HIDDEN` em maiúsculas virando campo (1), começo sem o botão (1; na 1ª rodada passou, e ganhou o teste do cabeçalho curto com o botão mais abaixo), texto que rola fora do Tab (1), tocar no alvo pela posição encerrando (1), escuta da rolagem sem aparar (1). Mutantes (recheque): `hasAttribute('disabled')` de volta (1), sem conferir o foco depois de focar (1), painel inteiro mantendo aberto (1), rótulo e resumo fora dos controles (1), mesmo card recomeçando (1), legenda tratada como rótulo (1), link sem `href` contando (1). Bateria `erp-ajuda*`, `erp-faturamento*`, `erp-dre-despesa*`, `erp-home*` e `erp-ficha*` (puros e `.db`): 52 arquivos, 989 testes, saída 0. Tipos (com `NODE_OPTIONS=--max-old-space-size=6144`), `next lint` inteiro e portão de conteúdo aprovados.

**Limites e reversão:** sem aparelho real (iPhone/Android), sem teclado virtual de verdade (só a conta, com a altura útil reduzida; o Chromium da bancada não abre teclado) e sem leitor de tela real (VoiceOver, TalkBack, NVDA): o `aria-modal="false"`, a região do texto que rola e o Tab nas bordas foram conferidos pelo DOM e pelo teclado do Playwright. A região pela posição vale para os 47 pontos sem `data-alvo` de todas as telas; 10 telas foram medidas no navegador (as 9 da varredura e a ficha nova), as outras ficam pela regra e pelos testes (um botão fora dos padrões cai em "só o botão", o comportamento de antes). Painel maior que a tela continua com parte sob o card (o começo à vista); celular deitado, com card de no máximo metade da tela, fica como estava. Tocar dentro do painel inteiro de um ponto de cabeçalho (não só no campo) também não encerra (item 6). Sem migration, schema, permissão nova, rota, texto de ajuda, escrita ou integração. Reversão por git revert dos dois commits.

### 522. 2026-11-03 · Pontos de ajuda em "Lançar nota" e "Detalhe da nota": o que cada campo muda no custo, no estoque e no DRE

**Fonte e recorte:** a regra aprovada da 519 (frente de UX, plano canônico no Notion): "cards por campo/seção, sequência um por vez, saída imediata e reabertura; explicações educativas saem do corpo, mas rótulos, unidades, erros e avisos essenciais ficam", no padrão das decisões 479, 480, 519 e 520 e com o componente comum da 521 (o card não cobre o alvo; a região pela posição do botão). Recorte: as entradas `compra-nova` (`compras/nova` e `compras/[id]/editar`, a mesma `TelaFormNota`/`FormNota`) e `compra` (`compras/[id]`, `TelaDetalheNota`), que não tinham pontos, nas duas áreas (`/erp` e `/rodolfo/erp/<slug>`). Sem mudar regra de negócio, rota, permissão, schema, id ou escrita; aula, seções, versões (4 e 5) e `ajuda.lock.json` iguais (os pontos não entram no hash).

1. **As regras que as telas aplicam, conferidas no código antes de escrever.** Loja: só as lojas em que a pessoa lança (`lojasParaLancar`); loja desativada não recebe nota nova (a da nota editada continua). Data da nota (`entradaEm`; não há "data de entrada" separada, só "Lançada em", o instante): até hoje e até 3 anos atrás; decide a compra mais nova (`compararCompras`: data da nota, na mesma data a lançada por último); põe a nota no período do DRE, no CMV de compra (`comprasPorLoja`, valor + frete rateado das notas LANÇADAS, pela data) e no orçamento de compra da loja; período fechado recusa lançar e recusa editar ou cancelar quando a data antiga ou a nova cai nele. Custo do insumo: o da última nota da REDE (`ultimasCompras` não filtra loja), Σ(valor + frete rateado) ÷ Σ quantidade, e é ele que fichas e preços usam; sem nota, o preço do cadastro; cancelar a que vale volta à anterior. O custo médio por loja (N.1) vale só para o estoque e o CMV real da loja que o ligou e não muda o custo das fichas: os cards não falam dele. Itens: embalagem padrão, as outras embalagens do insumo ou a granel (direto em kg, L ou un); quantidade = embalagens × conteúdo; o valor é o total da linha. Frete: rateado pelo valor de cada item (`ratearFrete`); total = itens + frete, ao centavo, senão a nota não entra. Não há campo de desconto. Estoque: a nota entra quando o estoque da loja já estava aberto quando ela foi lançada e a data não é anterior à abertura (`efeitoDaNota`); editar não muda a hora do lançamento; editar que muda loja, insumo, quantidade ou valor estorna o que entrou e só lança de novo se a nota ainda cumprir a regra (`mesmoEfeito`, `aplicarNotaNoEstoque`), cancelar estorna; nada é apagado. Nota do XML não se edita (já dito no aviso do corpo e na aula); o formulário não faz ponte com Notas recebidas, só o detalhe ("Abrir a nota fiscal").
2. **Inventário do corpo.** Saíram: do cabeçalho de "Lançar nota", "o custo dos insumos passa a ser o desta compra" (fica só o contexto; a frase também era imprecisa: só vale quando a nota é a mais nova); da Data da nota, "É ela que diz qual compra é a mais nova." (fica "A data impressa na nota (dd/mm/aaaa, até <hoje>)."); dos Itens, "O preço por kg, L ou un sai da conta, com o frete rateado." (fica "Valor do item = o total da linha na nota.", que é o que se digita); o apoio do Frete, "Dividido entre os itens pelo valor de cada um; entra no custo." (sai também do `aria-describedby`); do Total do detalhe, "O frete foi dividido entre os itens pelo valor de cada um e entra no custo." (fica a frase do estoque, que diz o que a nota fez); e o subtítulo "Entrada e estorno, nunca apagados" de No estoque. Ficaram: rótulos, "(se tiver)", "Fornecedor que não está na lista: peça…", a linha ao vivo de cada item (quantidade, custo com frete e o de hoje), "Itens: R$ …", a conta ao vivo do total ("… = R$ … · confere com a nota" ou a diferença), os erros, o aviso de período fechado (junto da data no lançar, no topo no editar e no detalhe), "Itens + frete" do Total, a frase do estoque, "vale no custo" e "vale a de <data>", os avisos do XML, da cancelada e do orçamento, a prévia do "Conferir o impacto" e o subtítulo de "Lote e vencimento" (descreve o painel; a aula já tem a seção e a tela de lotes, o ponto `lote`).
3. **Pontos (tela → âncora → título), sete no total, de 2 a 3 blocos e até 3 frases.** Lançar e editar: `loja` → ao lado do rótulo "Loja que recebeu" → "Loja que recebeu"; `data` → ao lado do rótulo "Data da nota" → "O que a data da nota decide"; `itens` → cabeçalho de "Itens" → "Embalagem, quantidade e valor"; `frete` → cabeçalho de "Frete e total" → "Frete e total" (no cabeçalho, e não no rótulo do frete, porque o card fala dos dois campos e da conta: a região é o painel e, a 1440, o card não cobre mais o Total, como cobria com o botão no rótulo). Detalhe: `total` → cabeçalho de "Total da nota" → "Frete, período e CMV de compra"; `custo` → cabeçalho de "Itens" → "Custo por unidade e o que vale"; `estoque` → cabeçalho de "No estoque", junto de "Ver o estoque", só quando a nota mexeu no estoque → "Entrada e estorno no estoque". Sequência na ordem da página (tela → loja → data → itens → frete; tela → total → custo → estoque), sem marca "por último". Os botões de rótulo têm `-my-3` em todo tamanho: Loja ao lado de Fornecedor e Data ao lado do Número a partir de 640 px, e o botão de 44 px do toque não pode desalinhar os campos. Componente novo `TextoComPonto` (`ponto-de-ajuda.tsx`) para texto que não é subtítulo de painel em tela do servidor (o cabeçalho e a frase do Total): com o ponto, o essencial; sem ele, o texto de antes.
4. **Quem lança × quem só vê (`para`) e o R$.** O registro inteiro chega ao shell de todo mundo, filtrado só por `para`: o exemplo em dinheiro dos itens ("3 caixas de 5 kg por R$ 269,70, sem frete, dão R$ 17,98 por kg") é de `compras.ver`, como na 480; quem só lança nota (sem `compras.ver`) e o operador não recebem valor nenhum destes pontos (teste: todo bloco com R$ ou centavos tem `para: ['compras.ver']`). "Editar ou cancelar a nota que vale refaz o custo…" é de `compras.lancar`: quem só vê a nota abre sem Editar e sem Situação e não recebe esse bloco. Os outros blocos valem para todos e não dizem valor.
5. **Sem o ponto, o texto de antes.** Fora do shell, ou sem o ponto para a pessoa, cada frase que saiu volta ao lugar (`useTemPonto` no formulário, `PainelComPonto` em No estoque, `TextoComPonto` no cabeçalho e no Total). No editar de nota de período fechado nada fica desligado (não há fieldset desligado), então os quatro botões abrem.
6. **Revisão independente (sem P1), aplicada em commit próprio.** P2: os cards `loja` e `data` valem também para editar e prometiam "entra no estoque desta loja, se ele já foi aberto", mas `efeitoDaNota` também exige que a nota tenha sido lançada depois da abertura e editar não muda a hora do lançamento (a nota antiga editada para outra loja ou data não entra); os dois passaram a dizer a regra do card `estoque` ("se o estoque já estava aberto quando a nota foi lançada e a data não é anterior à abertura"), e o `data` diz que editar não muda a hora do lançamento. P3: o card `estoque` dizia "a entrada antiga é estornada e entra a nova", mas a edição que põe a data antes da abertura só estorna; agora "a nova só entra se a nota ainda cumprir essa regra". O card `data` passou a dizer que o período fechado também não recebe nota com a data mudada para dentro dele (`editarNota` confere a data de antes e a de depois). Testes: a conta do exemplo sai de `quantidadeDoItem`, `custoDaCompra` e `formatarCusto` (não de constante); a regra do último preço (`ultimaCompraDaLista`), do estoque (`efeitoDaNota`, inclusive a nota lançada antes da abertura com data depois), do estorno (`entradasDaNota`, `mesmoEfeito`) e do rateio (`ratearFrete`) são conferidas ao lado do texto do card; no banco, uma nota mais nova no Méier (estoque não aberto) faz a da Penha dizer "vale a de 16/10/2026" e o Méier "vale no custo" (prova o "de qualquer loja"), e uma nota da Penha editada de 15/10 para 25/09 fica com a entrada e um estorno, sem entrada nova, e com o ponto do estoque. Mutantes da revisão: o card `loja` com a regra antiga (1 teste falha), o `estoque` com "entra a nova" (1), o `data` sem a data mudada para dentro do fechado (1). Bateria da revisão (`erp-ajuda*`, `erp-compra*` e `erp-home*`, puros e `.db`): 47 arquivos, 971 testes aprovados, nenhum pulado, saída 0; tipos, `next lint` e portão aprovados.

**Validação local (PostgreSQL 16, perfil do CI):** 31 testes novos em dois arquivos (28 antes da revisão). `erp-ajuda-compra-522` (26, sem banco): registro, ids na ordem da página, versões e rotas iguais; os temas de cada card conferidos contra a regra (a conta do exemplo, 26.970 ÷ 15 = 1.798); as sete frases que saíram do corpo (lançar, editar e detalhe) fora da página com o ponto e de volta sem ele, com o card dizendo o mesmo, nas duas áreas; o que fica no corpo (a linha do item, a conta do total, o contexto do cabeçalho, o aviso de período fechado junto da data e no topo do editar, a frase do estoque, "vale no custo", "vale a de", XML e cancelada) e o frete sem `aria-describedby` para um apoio que não existe; nenhum bloco de card escrito na tela; as âncoras no shell de `/erp` (dona, com preferência) e de `/rodolfo/erp/<slug>` (nível 1) no lançar, no editar, no detalhe com e sem movimento de estoque e de período fechado; quem só lança sem R$, o operador sem R$, quem só vê sem o bloco de editar/cancelar e sem os botões. `erp-ajuda-compra-522.db` (5, com banco), pelas páginas reais das duas áreas dentro do shell: estoque da Vila da Penha aberto em 01/10, nota de 14/10 (3 caixas de 5 kg + R$ 6,00 de frete, entrou no estoque: "saldo 2 kg para 17 kg") e de 20/09 (antes da abertura, num período fechado criado no banco): lançar na visão da loja, editar as duas (a de setembro com o aviso no topo e a ajuda livre), o detalhe das duas (setembro sem No estoque, com "a data da nota é anterior à abertura"; as duas com "vale a de 16/10/2026", a nota mais nova, do Méier), a do Méier ("vale no custo", estoque não aberto), a editada para antes da abertura (entrada e estorno), e os perfis que só lançam e que só veem. **Mutantes** (cada um falhou testes): exemplo em R$ sem `para` (3), bloco de quem lança sem `para` (3), frase da data de volta no corpo com o ponto (4), apoio do frete sempre no corpo (4), botão da loja dentro do rótulo (3), cabeçalho do lançar sempre com a frase antiga (3), No estoque com o subtítulo antigo (2), Total sem o botão (6). Bateria `erp-ajuda*`, `erp-compra*`, `erp-home*` e `erp-voltar*` (puros e `.db`): 49 arquivos, 998 testes aprovados, nenhum pulado, saída 0. Tipos (com `NODE_OPTIONS=--max-old-space-size=6144`), `next lint` inteiro e portão de conteúdo aprovados.

**Medição no navegador (Chromium/Playwright, `next dev` na porta 3700, banco `ff_qa7` criado pelas migrations, dona com sessão; scripts e capturas em `scratchpad/qa-522`).** Lançar nota, editar a nota com estoque e o detalhe dela, a 390 × 844 (toque) e 1440 × 900, com a abertura automática da 1ª visita seguida pelo "Continuar" até o fim (5 de 5 e 4 de 4) e depois cada ponto pelo próprio botão: 50 aberturas (44 com alvo, fora o card da tela), botão nunca sob o card nem fora da tela, nenhuma rolagem lateral, zero erro de console e de página. Alvo coberto pelo card: 0 % em 41 das 44; 2 % no `itens` do editar a 390, na sequência e pelo botão (o respiro abaixo da linha ao vivo do 1º item; insumo, embalagem, quantidade, valor e a conta à vista); 1 % no `custo` do detalhe a 1440 na sequência (a margem direita do painel Itens; a coluna "Custo por unidade" e o selo à vista). Alvos medidos: o seletor da loja, o campo da data, o cabeçalho e o 1º item dos Itens, os campos Frete e Total com a conta, e os painéis Total e No estoque.

**Limites e reversão:** não testado: o nível 1 no navegador (precisa da sessão da FlowFoods; coberto pelo SSR das duas áreas nos testes), 820 px, tema escuro, celular deitado, aparelho real, teclado virtual, leitor de tela e o Tab nas bordas do card (componente comum da 521, sem mudança aqui). **Parceiro bloqueado (só consulta):** o formulário fica num fieldset desligado e os quatro botões dele também, como na 480 e na 520; não conferido no navegador. **Para o Rodolfo decidir (achados da revisão, fora deste diff):** o formulário de nota mostra o custo de hoje de cada insumo ("hoje R$ 40,00/kg") a quem só lança nota, sem `compras.ver` (`dadosDoFormularioDeNota` devolve o custo sem olhar a permissão), o que fura a régua da decisão 459; e o bloco "Editar ou cancelar a nota que vale…" é filtrado por `compras.lancar` em qualquer loja (o `para` do registro não sabe a loja), então chega a quem lança em outra loja e só vê esta. **Também para o Rodolfo:** o cabeçalho de "Lançar nota" ficou só com o contexto (a frase saiu por ser educativa e imprecisa); "Lote e vencimento" ficou sem ponto e com o subtítulo; os cards não falam do custo médio por loja (N.1), que não muda o custo das fichas; a aula das duas entradas se repete um pouco com os cards (frete dividido, período fechado), e enxugar pede versão nova e faz a caixa voltar com "Mudou". A lista de notas, Notas recebidas e a prévia do "Conferir o impacto" ficaram sem pontos novos. Sem migration, schema, permissão nova, rota, escrita ou integração. Reversão por git revert do commit; o lock não muda.

### 523. 2026-11-04 · Custo de agora no formulário de nota só para quem vê custo de compra (`compras.ver`)

**Fonte e recorte:** achado do QA e da revisão da 522 (fora daquele diff, nos "Para o Rodolfo decidir" dela): Lançar e Editar nota (`compras/nova` e `compras/[id]/editar`, a mesma `TelaFormNota`/`FormNota`, nas duas áreas) mostravam o custo de agora de cada insumo ("hoje R$ 18,78/kg") a quem só lança nota, sem `compras.ver`. Aplicada a régua das 390, 459 e 460: R$ de compra é `compras.ver`; `insumos.ver` não é régua; lançar nota não dá custo; o nível 1 vê sempre. Sem migration, schema, permissão nova, rota, id ou escrita; nenhuma regra de cálculo muda (a prévia não grava; com `compras.ver`, a mesma conta, na mesma ordem). Dois commits: a correção e os ajustes da revisão de segurança (sem P1).

1. **Vazamento confirmado antes de corrigir** (página e action reais, Postgres, perfil próprio `compras.lancar` + `lojas.ver`): `dadosDoFormularioDeNota` devolvia `custo` e `ultimaCompraEm` de todo insumo nas props do `FormNota`, que vão no RSC, inclusive no Lançar, onde a tela ainda não mostra nada (Bacon `{3713/1000}` do cadastro; Cheddar `{939/500}` e "2026-10-16", a data de uma nota do Méier); o Editar mostrava "15 kg · R$ 18,38/kg com frete · hoje R$ 18,78/kg"; e o "Conferir o impacto" devolvia o custo de agora como "antes" ("R$ 18,78/kg → R$ 20,00/kg") e o custo das fichas ("Molho cheddar: R$ 9,39 por kg → R$ 10,00 por kg"). A prévia não estava no pedido; entrou porque é o mesmo valor, a um clique.
2. **Inventário: quem recebia custo de insumo nas telas de nota.** Lançar e Editar: o custo de agora ("· hoje …"), a data da última compra (não exibida, mas enviada), o custo por unidade da linha (conta do navegador sobre o que está no formulário) e a prévia (antes → depois de cada insumo e fichas em cascata, na nota nova e na edição; o `itens[].custo` dela é a conta do que está no formulário; o orçamento já tinha régua própria, `compras.ver` ou `compras.lancar`). **No Editar, o que está no formulário é o valor gravado da nota** (valor de cada item, frete e total, por `valoresDaNota`), e a linha mostra o custo por unidade calculado sobre ele: isso continua indo a quem só lança (ver "Para o Rodolfo decidir", item a). Detalhe da nota ("Custo por unidade", "vale no custo", "vale a de …") e Notas recebidas: as páginas exigem `compras.ver`; nada muda. A prévia da nota recebida passa pela mesma `previaDaNota`.
3. **Régua única no servidor: `veCustoDeCompra(alcance, lojaIds)`** (`compras.ts`). Hoje equivale a `compras.ver`: a permissão vale para o acesso inteiro, e as lojas em jogo já chegam conferidas (`lojasParaLancar` no formulário, `lerNota` na loja da nota, `notaVisivel` na nota editada); a checagem por loja (o todo-ou-nada da 390) fica como defesa para quando houver permissão por loja, sem caso real que a exercite. Formulário: sem a régua, as compras nem são lidas e o insumo vai sem a chave `custo` (o tipo diz: `InsumoDoFormularioDeNota = InsumoDaCompra & ({ custo: CustoExato | null } | { custo?: never })`). Prévia (nota nova e edição): a loja da nota e, na edição, também a de antes; sem a régua, `veCusto: false` com `custos: []`, `fichas: []` e `maisFichas: 0` (tipo discriminado em `PreviaDaNota`), sem ler compras nem a cascata. **A data da última compra saiu para todos** (revisão): nenhuma tela a usava, e ela dizia ao gerente de uma loja só a data de uma nota de outra loja. **O custo de agora é da rede:** vem da nota mais recente de qualquer loja (`ultimasCompras`, `compras-custo.ts`, não filtra loja), então quem vê compras numa loja só recebe um custo que pode ter sido dado por nota de outra loja (o número, sem a nota); é a regra do custo das fichas e do cadastro do insumo, não mudou.
4. **Tela.** A linha do item sem custo de agora fica "15 kg · R$ 18,38/kg com frete" (o "· hoje …" e o "sem custo informado" só quando o campo existe). A prévia sem custo se chama "Prévia: total e estoque" (total, orçamento se a pessoa o vê, estoque), sem a lista e sem "Fichas que mudam junto"; nenhuma frase sobre custo. Quem tem `compras.ver` vê exatamente o de antes.
5. **Frases que prometiam o custo novo para todo insumo, alinhadas à regra** (vale a compra mais recente do insumo pela data da nota, na mesma data a lançada por último, de qualquer loja: `ultimasCompras`, `ultimaCompraDaLista`). Depois de gravar (`estado.ts`, `documentos-estado.ts`; só o detalhe e a nota recebida as mostram, os dois de `compras.ver`): "lançada" → "Nota lançada. Onde ela é a compra mais recente do insumo, o custo dela já vale nas fichas."; "conciliada" → "Nota conciliada: a nota de compra foi lançada. Onde ela é a compra mais recente do insumo, o custo dela já vale nas fichas."; "alterada" ("o custo já acompanha" → "o custo de cada insumo segue a compra mais recente dele"); "cancelada" ("cada insumo voltou…" → "onde era a compra mais recente do insumo, ele voltou à compra anterior (ou ao preço cadastrado)"); "ligada" já era exata. Cabeçalho do Lançar sem o ponto `data` (`paginas.tsx`): "o custo dos insumos passa a ser o desta compra" → "se esta for a compra mais recente do insumo, o custo dele passa a ser o dela". Ajuda: a aula de "Lançar nota" (de todos) dizia que "Conferir o impacto" mostra o que muda de custo; agora "mostra o que a nota faz antes de lançar, sem gravar nada: passar do orçamento de compra da loja é aviso, a nota entra igual." (versão 4 → 5); a aula do detalhe dizia a quem lança "Edite ou cancele com o motivo: o custo e o estoque voltam."; agora "o que a nota pôs no estoque é corrigido por estorno, e o custo só muda nos insumos em que ela é ou era a compra mais recente." (versão 5 → 6). `ajuda.lock.json` regravado; a caixa volta com "Mudou" para quem a tinha fechado.

**Validação local (PostgreSQL 16):** `erp-compra-custo-523.db` (5 testes, com banco), pelas páginas e actions reais das duas áreas: Penha 14/10 (3 caixas por R$ 269,70 + R$ 6,00) e Méier 16/10 (R$ 281,70, a mais nova: custo de agora R$ 18,78/kg), Bacon só com o preço do cadastro (R$ 37,13/kg) e uma ficha com cheddar. Quem só lança e o operador que ganhou `compras.lancar` (tem `insumos.ver`): Lançar e Editar sem `custo`, sem `ultimaCompraEm` e sem "2026-10-16" no JSON do que a página entrega ao `FormNota`, sem "hoje" no HTML, com a linha "15 kg · R$ 18,38/kg com frete" e a conta do total; o "Conferir" da nota nova e o da edição da nota de 14/10 (com `acaoSalvarNota(<id>, …)`) com `veCusto: false`, listas vazias, nada de "18,78", "40,00", ficha, "antes", "depois" ou "vale" na resposta, e "Prévia: total e estoque" no HTML; nada gravado. Quem vê e lança (perfil próprio), a dona e o nível 1: o custo e "hoje R$ 18,78/kg" como antes, sem a data da última compra; a prévia nova com "R$ 18,78/kg → R$ 20,00/kg" e a da edição com "R$ 18,78/kg → R$ 20,40/kg", as duas com a ficha. No espelho do nível 1 também com o alcance de quem só lança (o nível 1 real vê sempre), para provar que a régua é do servidor comum. O detalhe com `feito=lancada` mostra a frase nova e "vale a de 16/10/2026" no item. `erp-compra-custo-523` (9, sem banco): a régua (só lança, operador que lança, vê e lança, dona, nível 1, acessos de uma loja só), a linha do item com e sem o campo, a prévia com e sem custo, as quatro frases e a regra que elas contam, e as duas aulas. `erp-ajuda-compra-522` ajustado às versões 5 e 6 e à frase nova do cabeçalho. **Mutantes** (cada um derrubou testes): régua sempre verdadeira, régua por `insumos.ver`, formulário com o custo de volta, prévia com custo para todos, prévia da edição sempre com custo (`atual || veCustoDeCompra(…)`, da revisão), data da última compra de volta, linha sempre com "hoje", prévia sempre com fichas, título antigo da prévia, frase antiga de lançada e de conciliada, cabeçalho do Lançar com a frase antiga, aula de Lançar com a promessa antiga, aula do detalhe com "o custo e o estoque voltam". **Sobrevive, de propósito:** a régua sem o todo-ou-nada (só `compras.ver`), porque hoje é equivalente (item 3); o teste que a derrubava usava uma loja fora do acesso, caso que não chega à régua, e saiu. Bateria `erp-compra*`, `erp-ajuda*`, `erp-home*`, `erp-estoque*`, `erp-documento-fiscal*` e `erp-orcamento*` (puros e `.db`): 58 arquivos, 1.151 testes, nenhum pulado, saída 0. Tipos (com `NODE_OPTIONS=--max-old-space-size=6144`), `next lint` e portão de conteúdo aprovados.

**Limites e reversão:** não testado: o navegador (sem medição com Playwright nesta fatia; o SSR das duas áreas e o JSON das props cobrem o que sai do servidor), a resposta da action serializada pelo Next de verdade (o teste lê o objeto que a action devolve), a prévia da nota recebida chamada por quem só lança (a página é de `compras.ver`, mas a action aceita `compras.lancar`; passa pela mesma `previaDaNota`, não exercitada por esse caminho). **Para o Rodolfo decidir (fora deste diff):** (a) **o Editar entrega o valor gravado da nota a quem só lança.** Cenário: uma pessoa com "lançar nota" e sem "ver compras" abre `/erp/compras/<id>/editar` de qualquer nota das lojas em que lança, inclusive lançada por outra pessoa (basta o id), e recebe valor de cada item, frete, total e, na linha, o custo por unidade calculado sobre eles. Duas saídas: exigir `compras.ver` para editar e cancelar (quem só lança passa a não corrigir nota; corrigir fica com quem vê compras), ou aceitar que quem lança vê o valor das notas e limitar a edição de quem não tem `compras.ver` às notas que ele mesmo lançou. Não mudei: muda quem pode corrigir nota. (b) **Quem só lança cai em "sem acesso" depois de lançar ou salvar:** a action leva ao detalhe da nota, que exige `compras.ver`; "Voltar para as notas" e "Cancelar" levam à lista, também de `compras.ver`. Falta um destino para quem só lança. (c) **O cadastro do insumo mostra o custo a quem tem `insumos.ver`** ("Ver insumos e custos", regra da 1.5, `lojasComCompras`, com teste próprio): o operador que ganha "lançar nota" continua vendo o custo de referência lá; a 523 fecha o formulário, não o cadastro. (d) O bloco "Editar ou cancelar a nota que vale…" (522) segue filtrado por `compras.lancar` em qualquer loja. Reversão: git revert dos dois commits; nada no banco (o lock da ajuda volta junto).

### 524. 2026-11-11 · Padrão visual aprovado no shell e nos componentes compartilhados; catálogo "Em breve" como apresentação

**Fonte e recorte:** decisão de Rodolfo de 09/11/2026 (padrão visual aprovado depois de experimentar a prévia, incluindo a movimentação das camadas) e pedido de execução de 10/11/2026. Alcance: o shell único (`AppShell`, que serve `/erp` e `/rodolfo`) e o kit compartilhado em `src/components/erp/ui` e `shell`, mais o catálogo dos módulos sem tela. Sem rota nova, permissão, regra de negócio, fórmula, schema, migration, dado ou dependência. Site, landing e Portal do cliente (`.ff-site`, `globals.css`) ficam fora e não mudam; as páginas próprias do `/rodolfo` só recebem o que chega pelo shell. Contrato atualizado em `.interface-design/system.md`.

1. **Tokens num lugar só (`tokens.css`, escopo `.ff-app`).** Claro / escuro: fundo #f5f2eb / #181917; superfície #fffefb / #242521 (também a lateral, a barra do topo e o campo); texto #292b27 / #eeeae0; divisória #e8e7de / #3b3d35; vermelho de destaque, foco e marca #bc382e / #ee8c7e; superfície de destaque #fbebe5 / #3c2926; botão principal #bc382e / #b83d33 com texto #fffdf8; sucesso #42765b / #9bc8aa (fundo #edf4ec / #27372c); atenção #926626 / #e5bb76 (fundo #faf2e1 / #393222). `forte` (#ede9e0 / #2d2d29) e `linha-forte` (texto a 22 % / 20 %) não constam do aprovado: derivam dele na relação que já tinham. Raios nomeados: cartão 16, modal e gaveta 19, popover 13, célula do menu 12, botão 10, campo 9. O Tailwind lê os tokens (`rounded-cartao|modal|popover|nav|botao|campo`, `bg-destaque`, `text-sobre-acao`, `bg-ok-fundo`, `bg-atencao-fundo`).
2. **Dois valores saem do aprovado, só pelo contraste.** Texto secundário no claro: #686a61 no lugar de #74766d (4,12:1 sobre o fundo → 4,91:1; ≥ 4,5:1 também sobre `forte`, `destaque` e os fundos tonais das áreas). Farol vermelho no escuro: #f4656c no lugar de #f5424d (4,24:1 sobre a nova superfície → 5,09:1). As outras cores do farol, as séries dos gráficos e a paleta das áreas não mudaram. Três consequências no kit: o selo fica sobre superfície opaca e só o `cheio` tem tinta, pelos pares aprovados (`ok` a 15 % dava 4,28:1); o botão de perigo, sob o ponteiro, usa a superfície de destaque (a 10 % sobre o fundo dava 4,35:1); o texto de exemplo dos campos usa a cor secundária inteira (a 70 % dava 2,95:1). Regra que fica: palavra de estado solta não vai sobre `forte` (4,36:1 e 4,18:1 no claro); não há uso assim hoje.
3. **Decisão 476 revista no alcance dela.** A 476 obrigava o escuro do site e do Portal a ser igual ao do ERP. A paleta aprovada vale só para o ERP, então o cruzamento deixa de existir: `tests/paleta-escura.test.ts` passa a travar o escuro do site nos 16 valores que ele já tinha (mais o claro), o escuro do ERP nos valores aprovados e, como antes, os dois escuros do ERP iguais entre si. Nenhuma variável do ERP mora em `globals.css`.
4. **Movimento.** Um token de 220 ms e a curva `cubic-bezier(.2,.8,.2,1)`. Modal e popover entram com opacidade + `translateY(-7px) scale(.98)`; a gaveta de detalhes, com opacidade + `translateX(28px)` pela direita (o menu do celular espelha, pela esquerda); o fundo de bloqueio, só com opacidade (`ease`); botões e navegação transicionam cor, fundo e borda. **Fechar é imediato**: não há animação de saída, laço, vai-e-vem nem atraso. `prefers-reduced-motion` zera animação e transição, inclusive no `::backdrop` (que `*` não alcança).
5. **Camadas.** O popover ancorado desliza para caber na tela (`ajusteParaCaber`, 12 px de folga) sem mover o acionador, fecha por Escape e por toque fora (`pointerdown`) e devolve o foco ao botão. Modal e gaveta continuam no `<dialog>` nativo (nome acessível, fundo inerte, Tab contido, Escape, clique no fundo, retorno do foco); abaixo de 600 px a gaveta de detalhes ocupa a largura disponível. Abrir, animar e fechar não chamam o servidor. Não foi criado toast: confirmação e erro continuam na própria tela.
6. **Navegação lateral em grade.** Ícone + nome em duas colunas quando o nome cabe: a coluna mínima é 8,1em e no máximo metade da largura, então a grade cai sozinha para uma coluna se o texto crescer. O nome nunca é cortado nem partido no meio da palavra (quebra em linhas; a célula cresce). Ativo = célula preenchida com contorno na tinta da área + peso 600 + `aria-current`. **A lateral ficou em 232 px, não nos 142 px da referência:** com os nomes reais ("Movimentações" pede 92 px a 12 px/600), 142 px só comportam uma coluna; mantida a largura, o conteúdo das telas não muda de tamanho. Decisão de desenho a confirmar com Rodolfo. Rotas, permissões, grupos que abrem e fecham, menu recolhido (68 px) e gaveta do celular seguem iguais.
7. **Catálogo "Em breve" (18 módulos sem tela).** CRM Time, CRM Clube, Divulgação em TVs, Atendimento com IA, Consultoria de Delivery, Pedidos Próprios, Equipe e RH, Freelancers, Pedidos na Cozinha (KDS), Entregas, Monitoramento por Câmeras, Patrimônio e Dispositivos, Anúncios, Contratos e Royalties, Implantação, Rotinas e Inspeções, Supervisão da Rede e Página da Unidade. `MODULOS_FUTUROS` guarda só nome, finalidade, ícone e o cadeado (CRM Time e CRM Clube): sem rota, permissão, cor de área, fase ou data. É apresentação: mostrar não concede acesso e nenhuma permissão foi criada. **Quem enxerga é decidido num lugar só (`veCatalogoEmBreve`): hoje, só o nível 1.** A regra do plano de 11/11/2026 é que módulo futuro aparece apenas para público autorizado, não a todo perfil; o público do lado do parceiro é decisão do proprietário, ainda em aberto, então as pessoas do parceiro não veem módulo futuro no hub, no menu nem no seletor. Para quem enxerga, o catálogo aparece no hub do parceiro (última seção, depois das áreas e dos indicadores, card neutro e tracejado, com o texto "Não é falta de acesso nem de liberação") e no seletor de áreas (grupo separado e nomeado). Nunca link, botão, foco, busca ⌘K, aba ou consulta. Com uma loja escolhida a Home analítica toma o lugar do hub e o catálogo fica só no seletor, sem empurrar os seis indicadores. Integração não entrou: continua aba de Rede e Equipe sob liberação por parceiro. "Equipe e RH" não é a aba Equipe; "CRM Time" não é a gestão de acessos. O rótulo "Chegam nas próximas fases" e o campo `fase` saíram (prometiam ordem).
8. **Tipografia e superfícies.** h1 da página em Gelasio 29 px/1,2, peso regular (25 px no celular); título de diálogo e gaveta em Gelasio 20 px; título de painel 14 px/600. Barra do topo e lateral na cor da superfície. A assinatura `Marca` foi mantida: não há arquivo de logo oficial no repositório, e a marca textual da prévia não a substitui.

**Validação local (PostgreSQL 16 descartável, dados sintéticos):** no commit de código desta entrega, o portão completo do workflow: `ai:check`, `ai:test`, contrato da confirmação de deploy, lint (0 erros), portão de conteúdo e tipos; banco recriado do zero com os três perfis e as migrations; a suíte inteira com banco e sem paralelismo, em 14 lotes sequenciais com os mesmos arquivos e as mesmas flags (332 arquivos, 5.532 testes, nenhuma falha, nenhum pulado); build de produção e fontes locais. No navegador (Chromium, app local): 178 checagens de interação sem falha (abrir, fechar e reabrir por clique, toque e teclado; Escape; clique e toque fora; Tab e Shift+Tab contidos; fundo inerte; retorno do foco; Voltar e Avançar com os filtros na URL; navegação durante o carregamento; troca de pessoa no mesmo aparelho; 320, 360, 390, 430, 768, 1024 e 1280 px; zoom de 200 % e 400 %; movimento reduzido; barra de rolagem clássica; nível 1 dentro e fora de um parceiro; nenhuma chamada ao servidor ao abrir e fechar camadas nem ao clicar num módulo "Em breve") e auditoria de contraste do texto renderizado em 29 telas e estados nos dois temas, sem texto ativo abaixo de 4,5:1 (o único abaixo é o "Anterior" inativo da paginação, que já era assim). O site ficou idêntico, byte a byte, nas sete capturas. Antes/depois capturados na mesma largura e tema (320, 390, 768, 1280 e 1920 px; claro e escuro).

**Revisão independente:** revisor de contexto novo, só leitura, sobre o diff inteiro: aprovado com ressalvas, sem bloqueante. Corrigidos nesta entrega: o painel do seletor vazava da gaveta do celular (300 px numa gaveta de 300); os cards "Em breve" cortavam nome e finalidade; no nível 1 dentro de um parceiro o catálogo só existia no hub; o catálogo era mostrado a todo perfil (restrito ao nível 1 depois da regra de 11/11); o conteúdo tinha perdido 8 px de respiro que seis barras fixas de formulário compensam; contorno do item ativo abaixo de 3:1; botão de perigo e texto de exemplo abaixo de 4,5:1; `aria-disabled` num item sem papel de controle; leitura "Bloqueado" do cadeado, que contradizia o texto da seção (ficou "Com cadeado").

**Limites e reversão:** não testado em aparelho físico, em Safari/iOS, com leitor de tela real nem com teclado virtual de verdade (a semântica e o foco foram conferidos no Chromium). As telas das áreas ainda trazem raios antigos escritos à mão (14/7/10 px) ao lado dos componentes compartilhados em 16/10/9: propagar é fatia posterior. O significado do cadeado para quem usa (legenda) não está definido. O público do catálogo "Em breve" do lado do parceiro não está definido: até a decisão, só o nível 1 o vê. Reversão: reverter os commits desta entrega devolve tokens, navegação e catálogo ao estado anterior; não há migration nem dado a desfazer.

### 525. 2026-11-12 · Grade de módulos no seletor de áreas (referência visual de 12/11)

**Fonte e recorte:** imagem de referência enviada por Rodolfo em 12/11/2026 (grade compacta de módulos com ícones coloridos, num painel flutuante sob o seletor) e ordem de publicar ao terminar. A imagem é de outro produto: vale como padrão visual; nomes, marcas, módulos e cores dele não entram. Alcance: o conteúdo do seletor de áreas do shell único (`AreasDoSeletor`, que serve `/erp` e `/rodolfo`), uma variante do ícone de módulo e a camada da barra lateral. Sem rota, permissão, regra de negócio, fórmula, schema, migration, dado, dependência, nome de área ou área nova. Contrato atualizado em `.interface-design/system.md`.

1. **A lista vira grade.** O painel do seletor passa de 300 para 620 px na barra do desktop (cobre o conteúdo, como já fazia) e segue na largura da gaveta no celular. Um bloco por área em uso, sem cartão nem borda: ícone, nome e a função curta que cada área já tinha (`resumo`), centralizados. Colunas pela largura do painel (`.ff-grade-modulos`, coluna mínima de 120 px): quatro no desktop, com ou sem barra de rolagem clássica, e duas na gaveta, inclusive a 320 px. Nome e função não são cortados: quebram em linhas e o bloco cresce; com os nomes atuais nenhuma palavra é partida. A mesma fonte de antes (`nav.modulos`), na mesma ordem, com os mesmos destinos; o primeiro bloco continua sendo o início.
2. **Ícone de cor cheia** (`IconeDoModulo`, `variante="cheio"`): a cor da área inteira com o desenho claro (`--ff-sobre-acao`), na grade e no próprio seletor. O desenho fica ≥ 3:1 sobre toda a paleta das áreas (mínimo 4,84:1), nos dois temas: a cor da área não muda com o tema. No escuro o quadrado em si contrasta pouco com o painel (de 2,0:1 a 3,1:1); quem carrega a informação é o desenho e o nome. Cabeçalho de página e cards do hub continuam com o quadrado tonal: propagar é decisão posterior.
3. **Área atual por forma, não só por cor:** bloco preenchido no tom da área, contorno na tinta dela (≥ 3:1), nome em peso 700 e `aria-current`; não clareia sob o ponteiro. A marca de seleção avulsa (✓) saiu. A referência só clareia o fundo; o contorno fica pela regra de contraste do ERP.
4. **Catálogo "Em breve" na mesma grade, em grupo separado e nomeado.** Bloco sem identidade de área, ícone só com contorno tracejado (decisão 524: sem cor de área; o contorno é enfeite, quem diz o estado é o rótulo do grupo e o selo), nome, finalidade e selo; nunca link, botão, foco ou consulta. Continua visível só para o público autorizado (`veCatalogoEmBreve`: nível 1).
5. **Teclado e foco:** setas sem modificador andam pela grade (`vizinhoNaGrade`; com Alt, Ctrl, Cmd ou Shift a tecla é do navegador); o Tab continua passando por todos os blocos com link e nunca para num futuro; o anel de foco fica por dentro do bloco, porque a grade rola e cortaria um anel por fora. Escape fecha e devolve o foco ao seletor; clique fora fecha. **O foco que sai pelo Tab fecha o painel e fica onde foi** (`Popover`, `foraDaCaixa`): sem isso, depois do último bloco o foco seguia para o menu e o conteúdo escondidos por baixo do painel aberto. Vale para todo `Popover` do shell (visão, notificações, conta), onde o efeito era menor. Abrir e fechar não chamam o servidor.
6. **Camada da lateral (`z-30`).** A barra lateral é `sticky`, o que cria um contexto de empilhamento: sem camada própria, o painel (que agora cobre 400 px do conteúdo) ficava por baixo do que a página posiciona depois dela (cards do hub, barras fixas `z-20`, links de tabela no toque), e o clique num bloco coberto caía no item de trás. Com a lista de 300 px a sobreposição era de 80 px e o defeito já existia. A lateral fica acima das barras das telas e abaixo do véu da ajuda (`z-35`) e das camadas de tela cheia (`z-40`), que continuam a cobri-la. Regra travada em teste, que varre telas, kit e páginas: nada que uma tela posiciona passa de `z-20`, salvo as camadas de tela cheia (`fixed inset-0`, `z-40`) e a lista do seletor de item das fichas (`z-30`), que empata com a lateral mas é presa ao campo e fecha por toque fora e pelo foco que sai, então nunca fica aberta junto com a grade.
7. **Altura do painel.** A grade rola por dentro: a altura desconta o que fica acima do painel (≈ 250 px na barra; ≈ 310 px na gaveta, que tem o cabeçalho "Menu" e o contexto em até três linhas), com piso de 200 px.

**Fora desta entrega, por decisão pendente do proprietário:** janela flutuante por módulo (minimizar, expandir, rascunho preservado), que pede decisão de arquitetura sobre como embutir telas com rota própria; nomes curtos do plano no lugar dos nomes atuais das áreas (seriam um segundo vocabulário em produção); entradas sem área no código (Analytics, Configurações); busca, grupos e favoritos dentro do painel (a busca global já existe); público do "Em breve" do lado do parceiro.

**Validação local (PostgreSQL 16 descartável, dados sintéticos):** portão completo local (integridade do piloto, contrato da confirmação de deploy, lint, portão de conteúdo, tipos, três perfis de banco, migrations, suíte inteira com banco sem paralelismo, build e fontes) rodado sobre a árvore do commit final desta entrega; SHA, resultado e ausência de testes pulados ficam no PR. No navegador (Chromium, app local, roteiros de inspeção que não fazem parte do repositório): 1.082 conferências sem falha na grade, com dona, operador e nível 1 (dentro e fora de um parceiro), nos dois temas, a 1440, 1024, 900, 390 e 320 px: painel dentro da tela e da gaveta, colunas, grupos rotulados, nenhum texto cortado nem palavra partida, alvos ≥ 44 px, desenho do ícone ≥ 3:1, textos ≥ 4,5:1, área atual por forma e peso e sem clarear sob o ponteiro, anel de foco por dentro, setas com e sem modificador, Tab, Escape, clique fora, navegação ao escolher, movimento reduzido, menu recolhido e nenhuma chamada ao servidor ao abrir ou fechar. Mais 79 conferências de camada sem falha (nove telas, três larguras, uma delas com toque, até quatro posições de rolagem): todo ponto do painel pertence ao painel. Antes da correção do item 6, esse roteiro acusava blocos cobertos em três situações.

**Revisão independente (revisor de contexto novo, só leitura, sobre o diff inteiro):** a primeira rodada reprovou, com um bloqueante, o painel por baixo de conteúdo posicionado da página (item 6), reproduzido no app local antes da correção, e sete pontos menores, todos tratados: altura do painel na gaveta, anel de foco cortado, realce sob o ponteiro (inclusive a especificidade do menu, restaurada), setas com modificador e sem teste, três frases imprecisas e a identidade de área no bloco "Em breve". A segunda rodada (outro revisor, também de contexto novo) aprovou com ressalvas: os oito pontos resolvidos e três menores novos, tratados nesta entrega: o foco que saía pelo Tab deixava o painel aberto por cima dele (item 5); o teste da camada lia um só arquivo e não pegava o empate da lista das fichas (item 6); e um comentário afirmava mais do que o código.

**Limites e reversão:** não testado em aparelho físico, em Safari/iOS, com leitor de tela real nem com teclado virtual de verdade. A 320 px com barra de rolagem clássica de 15 px a grade cai para uma coluna. Em tela muito baixa (celular deitado) o painel respeita o piso de 200 px e quem rola é a gaveta. Uma palavra maior que a coluna seria partida em vez de vazar (não acontece com os nomes atuais). Na gaveta do celular, Escape fecha a grade e a gaveta juntas (já era assim com a lista). Reversão: reverter os commits desta entrega devolve a lista e a lateral sem camada; não há migration nem dado a desfazer.

### 526. 2026-11-15 · Janela de módulo: piloto no nível 1, área Rede e Equipe

**Fonte e recorte:** etapa seguinte do plano de módulos depois da grade (decisão 525): uma janela compartilhada, por cima da página, com abas, contexto, voltar, minimizar, expandir, fechar e preservação do que foi digitado; autorizada por Rodolfo em 15/11/2026 ("pode seguir com o plano"). O critério do plano para seguir inclui validar no iPhone/Safari, o que este ambiente não faz; por isso o piloto é pequeno e visível só a quem valida: o nível 1, dentro de um parceiro, na área Rede e Equipe (Lojas e marcas, Equipe e Histórico). O `/erp` dos parceiros não muda. Sem rota nova, permissão, regra de negócio, fórmula, schema, migration, dado ou dependência. Contrato em `.interface-design/system.md`.

1. **Como abre.** A navegação suave dentro do parceiro para uma das três telas é interceptada (`src/app/rodolfo/(painel)/erp/[slug]/@janela/(rede)/(.)<tela>`) e a tela aparece numa janela por cima da página em que a pessoa estava, que não sai do lugar. O endereço muda para o da tela; o link direto, a recarga e a abertura em outra aba mostram a tela inteira, como antes. A interceptação reexporta a MESMA página da rota, então as conferências de acesso no servidor são as mesmas. Integrações ficou fora: no nível 1 ela só leva à Central de Integrações, que é outra área. **Quando não abre** (`MolduraDaJanela`, no layout do parceiro): da tela inteira de uma das três telas (link direto, recarga, endereço antigo), seguir para outra delas, ou para a mesma com filtro, carrega a tela inteira do destino — a janela por cima da própria tela repetiria a tela, com os mesmos ids atrás e na frente; e destino de outro parceiro também carrega como tela inteira (a interceptação guardaria o parceiro da página de trás). Links são tratados antes de navegar; uma navegação sem link (a busca) que chegue assim não mostra a janela e recarrega o endereço.
2. **A janela** (`JanelaDeModulo`, `src/lib/erp/janela.ts`): diálogo nativo (fundo inerte, Tab preso, Escape), com a classe do diálogo do kit (entrada de 220 ms, fundo de bloqueio, movimento reduzido). Cabeçalho com o ícone de cor cheia, o nome da janela (texto, não título: o primeiro título dentro dela é o h1 da tela), o contexto do topo (parceiro e rede ou loja) e os botões Voltar, Minimizar, Expandir (nome fixo, com `aria-pressed`) e Fechar (44 px). O nome acessível do diálogo diz a área e a tela ("Rede e Equipe: Equipe"). Abaixo, as abas da área, tiradas do menu (nunca divergem dele), num trilho que rola. Até 1040 px de largura e 88 % da altura; Expandir ocupa a tela; no celular é a tela toda, com ou sem Expandir. O aviso de situação do parceiro (suspenso, em implantação) aparece também dentro da janela, porque as telas contam com ele. Carregando e erro aparecem dentro da janela, sem detalhe do servidor; "Tentar de novo" busca de novo no servidor (`retry`). Erro antes do quadro (ele consulta o parceiro e a visão) aparece como janela pequena por cima da página de trás, com "Tentar de novo" e "Fechar" (`@janela/error.tsx`); antes, subia e trocava a página inteira. A caixa "Como funciona" não aparece na janela: ela e a ajuda do topo são da página de trás. O título da tela fica menor dentro da janela.
3. **Histórico, Voltar e Fechar.** A janela é UMA entrada no histórico do navegador: trocar de aba e seguir link para uma das três telas substituem o endereço. Voltar anda pela pilha do que foi visto na janela (desligado ao abrir; se desliga com o foco nele, o foco vai ao nome da janela). Fechar, Escape e o toque no fundo voltam ao endereço da página de trás pelo histórico, conferindo cada passo no `popstate`; se o histórico não chegar lá em 50 passos ou 1,5 s, a janela vai direto para a página de trás, com os filtros que ela tinha (o último endereço completo fora da janela). O voltar do navegador fecha a janela. Âncora dentro da tela (o "Nova pessoa" da Equipe, abaixo de 1024 px) rola até o alvo e leva o foco a ele, sem entrada no histórico (antes, a entrada da âncora quebrava Fechar e Voltar). Ao fechar, o foco volta a quem abriu, também depois de minimizar e reabrir; se quem abriu sumiu (o menu do celular), vai ao título da página de trás. Ir a qualquer outra tela do parceiro fecha a janela (rotas vazias do espaço da janela). Como a rota vazia cobre toda URL do parceiro, a estrutura de rotas estrita do Next 16 exige página ou `default.tsx` também no conteúdo: o parceiro ganhou um `default.tsx` que responde "não encontrada". Na carga direta (digitado ou recarregado), endereço inexistente continua "não encontrada"; as rotas de arquivo (exportações, fotos) são rotas próprias, mais específicas, e não passam pelo layout. A navegação suave para endereço inexistente mudou (ver Limites).
4. **O que foi digitado.** Na hora de fechar, voltar, trocar de aba, seguir link ou abrir a busca (⌘K, Ctrl K, "/"), a janela confere cada formulário que grava (busca e filtro não contam: formulário GET, `role="search"` ou `data-filtro`): há alteração quando algum campo difere do que a tela desenhou e o formulário não foi enviado assim; enviado e com erro na tela (campo inválido, alerta ou texto de erro), volta a contar. Cada formulário conta sozinho: enviar um não tira a proteção do que foi digitado em outro (antes, qualquer envio tirava a proteção de toda a janela). A pergunta fica dentro da janela ("Continuar editando" ou descartar; na busca, "Abrir a busca mesmo assim", que não descarta nada); continuar, ou Escape na pergunta, devolve o foco a quem pediu (o campo, o botão ou o link). Recarregar ou sair do site pede a confirmação do navegador (`preventDefault` e `returnValue`, o padrão do projeto).
5. **Minimizar** fecha o diálogo sem desmontar nada (o texto, a rolagem e a aba ficam). O botão "Reabrir Rede e Equipe", com um ponto quando havia alteração ao minimizar, fica na barra do topo a partir de 1440 px (com pouco lugar, o nome encolhe até sumir e fica o ícone; o mínimo é o do conteúdo inteiro, com o recuo: 60 px, ou 76 px com o ponto de alteração, e o lugar na barra não encolhe abaixo disso, quem cede é a trilha) e, abaixo disso, numa faixa no alto do conteúdo, no fluxo da página: não cobre botões, barras presas nem cards (a 1024 px, com o menu lateral aberto e os dois seletores, a barra não tem lugar; depois da revisão final, com os dois seletores no tamanho máximo, o botão encostava no seletor de parceiro até 1400 px, e com o mínimo de 44 px o ponto de alteração passava da borda: a barra passou a valer só a partir de 1440 px, com o mínimo do conteúdo inteiro; numa revisão seguinte, com trilha longa e barra de rolagem visível, o lugar ainda encolhia abaixo do botão a partir de 1440 px e passou a ter o mesmo mínimo dele; a barra e a faixa usam a mesma consulta de largura, para não aparecerem juntas em largura fracionária) (antes, ficava no canto, por cima deles; presa abaixo da barra, a faixa cobriria as barras que as telas prendem ali, como a busca da contagem). Com alteração pendente, um link da página de trás e o atalho da busca devolvem a janela e perguntam antes. Um link da página de trás para a tela que a janela já mostra só reabre a janela, com ou sem alteração; sem alteração, um link para outra das três telas reabre a janela nela, substituindo o endereço. Se o navegador fechar o diálogo sozinho (Escape repetido sem outro gesto no meio, regra dele contra prender a pessoa), a janela fica minimizada: nada some nem se perde (antes, ficava invisível com a rota interceptada).
6. **O shell descreve a página de trás.** Com a janela aberta ou minimizada, a trilha, o menu ativo, a ajuda "?" e o Voltar do shell continuam os da página de trás (`useCaminhoDaPagina`: os segmentos do layout do shell seguem o conteúdo, não a janela); o Voltar do shell não guarda a janela como visita. A gaveta do celular fecha ao abrir a janela. A rolagem do fundo trava por CSS (`html:has(.ff-app dialog.ff-janela[open])`), não pelo estilo do body: o `Dialogo` do kit guarda e devolve esse estilo, e a janela abre e fecha junto com a gaveta e a ajuda; a ordem invertida deixava a página sem rolar até recarregar.
7. **Testes.** Os que varrem rotas (ajuda por tela, Voltar em toda página) ignoram só o espaço `@janela` (as páginas dele reexportam rotas que já entram na conta, ou são rotas vazias; outro espaço paralelo entra na conta até ser tratado). O teste da sessão segue a reexportação até a página da rota. O teste da janela cobre as regras puras (endereços, quando vira tela inteira, a página de trás no shell, a pilha do Voltar, o rascunho por formulário), a estrutura do espaço, os limites de erro, o quadro desenhado e o estilo. Onze testes que desenham o shell ganharam `useSelectedLayoutSegments` na simulação da navegação.

**Validação local (PostgreSQL 16 descartável, dados sintéticos):** Portão completo local em 2a1bffc (PostgreSQL 16.15, Node 22.23.4, roteiro que espelha o job "Portão" do `deploy.yml`): ai:check, ai:test, confirmação do deploy, lint (0 erro), portão de conteúdo, tipos, banco recriado com os três perfis e as migrations, testes com banco (356 arquivos, 6.159 testes, sem pulado), build e fontes, tudo verde; o CI do PR também verde em 2a1bffc. Os ajustes depois da 2ª e da 3ª rodada passaram tipos, lint, os testes afetados e o roteiro de navegador; o CI do PR roda o portão completo em cada commit, e o resultado no commit mesclado fica registrado no PR e na página de evidências. No navegador (Chromium, app local, roteiro fora do repositório): 121 conferências sem falha, desktop nos dois temas, tablet a 820, celular deitado a 700 e em pé a 390 e 320 px — abrir pelo menu por cima do hub com uma entrada no histórico; foco no nome da janela; nome do diálogo com a tela, contexto, botões e abas; o primeiro título é o h1 da tela; trilha e Voltar do shell iguais aos da página de trás, aberta e minimizada; abas substituindo o endereço; Voltar pela pilha até desligar, com o foco indo ao nome da janela; voltar do navegador fechando a janela depois de trocar de aba; enviar a marca não tira a proteção do nome de loja digitado; CNPJ recusado pelo servidor continua protegido; Escape duas vezes nunca deixa a janela invisível e o texto fica; minimizar com o botão na barra (alvo de 44 px, sem estourar a barra) e a página rolando; reabrir com o texto; link da página de trás com alteração pergunta; Expandir com `aria-pressed`; Ctrl K com alteração pergunta, confirmar abre a busca por cima e fechar a busca devolve o texto; sem alteração, Ctrl K abre direto; foco de volta ao link depois de minimizar e reabrir; da tela inteira de Lojas, Equipe abre como tela inteira; na tela inteira de Equipe, Perfis não abre janela por cima (nenhum id repetido); recarga mostrando a tela inteira; Escape e fundo fechando; "Nova pessoa" a 820 rolando sem entrada no histórico, Fechar depois dela e foco no título da página; parceiro suspenso com o aviso dentro da janela; `/erp` da dona sem janela; movimento reduzido; no celular, gaveta → janela → Fechar com a página voltando a rolar (o bloqueante da revisão), faixa de reabrir no alto do conteúdo sem sobrepor nada, alvos de 44 px, abas roláveis, sem rolagem lateral; contraste do cabeçalho, das abas, do aviso e do botão de reabrir nos dois temas. Depois da 2ª rodada: "Continuar editando" devolve o foco ao Fechar e Escape na pergunta, ao campo; minimizada, o menu na mesma tela reabre a janela e o menu em outra das três telas reabre nela sem entrada nova no histórico; a 700 px, o botão de reabrir fica na faixa do conteúdo e nada estoura a largura; no celular, a faixa rola com a página. A barra do topo com a janela minimizada, em 768, 820, 900, 960, 1024, 1100, 1180, 1280 e 1440 px, com o menu lateral aberto e recolhido e os dois seletores: 18 combinações sem estouro nem sobreposição; o botão na faixa até 1180 px e na barra a partir de 1280 px, com 78 px ou mais (medição de f372d3b, substituída: ver o ajuste seguinte). Erro forçado no quadro (só no app local, desfeito): a janela pequena de erro aparece por cima do hub e Fechar volta a ele.

**Revisão independente:** primeira rodada (8993ff7 e 844e503): reprovado. Bloqueante: a página parava de rolar depois de gaveta → janela → fechar (corrigido no item 6). Importantes: a âncora "Nova pessoa" quebrava Fechar e Voltar (item 3); a tela inteira de Equipe ou Histórico abria a janela por cima de si mesma, com ids repetidos (item 1); um envio tirava a proteção de toda a janela (item 4); Escape duplo podia fechar o diálogo sem estado (item 5). Menores tratados: contagem de passos (pilha), limite do fechamento, `retry` e erro antes do quadro, shell seguindo o endereço da janela, aviso do parceiro fora da janela, busca contornando a pergunta, foco ao fechar, nome do diálogo e Expandir, título antes do h1, CSS do Expandir no celular, abas que não rolavam, botão de reabrir cobrindo botões, `returnValue`, interceptação entre parceiros, testes por texto e pastas `@` largas, e o registro. Segunda rodada (2a1bffc): aprovado, sem bloqueante nem importante; confirmou as 20 correções. Menores tratados em f510beb: a barra do topo entre 640 e ~730 px; a faixa do celular presa cobrindo a busca da contagem (agora no fluxo); a reserva de Fechar sem os filtros da página de trás; o foco ao dispensar a pergunta; o respiro da janela de erro; o menu na mesma tela com a janela minimizada; o teste do corpo da janela. Registrados nos Limites: a memória do Voltar na carga inteira e as entradas criadas pela busca dentro da janela. Terceira rodada (f510beb): aprovado. Menores tratados no commit seguinte: a barra ainda estourava a 1024 px com o menu lateral aberto e dois seletores (o botão de reabrir só ia para a barra a partir de 1280 px, com 44 px no mínimo, medido em 18 combinações de largura e menu; substituído pelo ajuste seguinte); com a janela minimizada e alteração pendente, o link para a mesma tela perguntava sem motivo (agora só reabre); este registro (o resultado do CI não é afirmado antes de existir). O bloco que o `next dev` acrescenta ao `AGENTS.md` fica fora do commit.

**Limites e reversão:** não testado em Safari/iOS, aparelho físico nem leitor de tela real; a validação no iPhone fica com o proprietário, no nível 1, em produção. O voltar do navegador fecha a janela e, com alteração pendente, descarta sem perguntar (o App Router não oferece como impedir). Minimizada com alteração pendente, a busca aberta pelo botão (não pelo atalho) e a troca de visão navegam sem perguntar. Campo de texto controlado pelo React não entra na conferência (o React iguala o valor desenhado ao atual); as três telas usam campos livres e marcações, que entram. A janela não se arrasta. Na janela não aparecem a caixa "Como funciona" nem a ajuda da tela (são da página de trás). Navegação suave para endereço inexistente do parceiro: a tela atual fica e o endereço muda, sem "não encontrada" até recarregar (efeito da estrutura estrita do Next 16 com o `default.tsx`; só um link quebrado leva a isso, e não há nenhum). A 320 px, "Abrir o menu" e o seletor de parceiro se sobrepõem 2 px, com ou sem janela (anterior a esta mudança). Na tela inteira das três telas, ir para outra delas é carga inteira: a memória do Voltar do shell recomeça ("Voltar para Áreas da Rede" em vez de "Voltar para Lojas e marcas"), e numa navegação sem link (a busca) a janela chega a aparecer um instante antes da recarga. Abrir uma das três telas pela busca com a janela aberta cria entrada nova no histórico: o voltar do navegador leva à tela anterior da janela em vez de fechá-la (Fechar continua voltando à página de trás). Reversão: apagar a pasta `@janela`, a `MolduraDaJanela` e os dois lugares do botão de reabrir no shell devolve a navegação de tela inteira (`useCaminhoDaPagina` devolve o próprio endereço sem janela); não há migration nem dado.

**Ajuste seguinte (16/11/2026, depois do merge):** a revisão final de f372d3b apontou que, com os dois seletores no tamanho máximo, o botão de reabrir na barra ainda podia passar da borda. A correção foi revisada por um novo revisor independente.
- **Primeira rodada (6efc30c): reprovada, sem bloqueante.** Achados:
  - **Importante:** a partir de 1440 px, com trilha média ou longa, com ou sem barra de rolagem, o lugar na barra encolhia abaixo do mínimo do botão, e o botão cobria o seletor de parceiro (28 de 192 casos numa réplica fiel do topo, até 37,7 px com todos os nomes no limite).
  - **Menores:** em largura fracionária, entre 1439 e 1440 px, a barra e a faixa apareciam juntas. O mínimo real, contando o espaçamento do nome vazio, é 60 e 76 px, e não 52 e 68. O registro ainda citava 1280 e 44 px.
- **Correção (129b381):** o lugar na barra tem o mesmo mínimo do botão: 60 px, ou 76 px com o ponto, por `has-[[data-ponto]]`, e quem cede é a trilha. A barra e a faixa usam a mesma consulta, `min-width: 1440px`. O texto foi corrigido.
- **Segunda rodada (129b381): aprovada.** O revisor mediu a réplica do topo, com as classes exatas, em 1.664 casos: de 1280 a 1920 px, menu aberto e recolhido, com e sem rolagem de 15 px, quatro trilhas, quatro conjuntos de nomes, com e sem o ponto. A partir de 1440 px, os 1.152 casos ficaram só na barra, sem cobrir o seletor e com folga mínima de 8 px. Abaixo disso, os 512 casos ficaram só na faixa. Em largura fracionária entre 1439 e 1440 px (escala de 1,25 e 1,1), aparece só a faixa. Observação fora do escopo, anterior a esta mudança: a 1280 px, com o menu aberto e todos os nomes no limite, inclusive o da pessoa, a página estoura 7 px (22 px com rolagem), com ou sem janela.
- **Validação de 129b381** (Chromium, app local, dados sintéticos, roteiros fora do repositório):
  - **Pior caso:** nomes no limite nos dois seletores, trilha longa e barra de rolagem de 15 px, trocados só na página, com e sem o ponto, de 1280 a 1920 px: 32 de 32 sem sobreposição, com ícone e ponto dentro do botão e sem estouro.
  - **Barra do topo:** de 768 a 1920 px, com o menu aberto e recolhido: 26 de 26.
  - **Roteiros completos:** janela, 121 de 121; busca, 31 de 31.
  - **Portão completo local** (PostgreSQL 16.15, Node 22.23.4, roteiro que espelha o job do `deploy.yml`, árvore limpa no início e no fim): testes com banco em 357 arquivos e 6.173 testes, nenhum pulado. Lint, tipos, portão de conteúdo, build e fontes também passaram.
  - **Portão descartado:** o portão anterior (6efc30c) teve uma falha num teste de tempo da integração iFood, área que esta mudança não toca. O teste passou em 3 de 3 execuções isoladas e no CI. Ficou sugerida uma tarefa separada para estabilizá-lo.

### 527. 2026-11-16 · Busca ⌘K com nomes curtos e sinônimos do plano de módulos

**Fonte e recorte:** requisito 5 e critério 3 do plano de módulos (11/11/2026): a busca considera nomes novos e antigos, e cada atalho aponta ao domínio existente correto. Este recorte atende o critério em parte: os módulos sem tela, como CRM Clube, um dos exemplos do critério, ficam para a UX-MOD-4. É a fatia seguinte à janela de módulo (decisão 526), autorizada por Rodolfo em 16/11/2026 ("pode seguir com o plano"). A aplicação da janela a outras áreas (UX-MOD-3) espera a validação no iPhone que o critério da UX-MOD-2 pede; esta fatia não depende dela. Sem rota, tela, permissão, regra, schema, migration, dado ou dependência.

1. **Termos de busca** (`termos` em `ItemNav`, na definição da área e no `inicio` do hub, em `src/lib/erp/modulos.ts` e `src/lib/rodolfo/modulos.ts`): nomes curtos e sinônimos que só servem para achar. Eles não aparecem na tela e não mudam rótulo, rota, menu nem permissão. A área passa os seus termos para todas as suas abas e ações. Só entram nomes com tela:

   | Termo | Tela | Origem |
   |---|---|---|
   | Financeiro, Financeiro e Resultados | Faturamento e DRE | Nome curto da tabela do plano e nome canônico do módulo |
   | Gestão | Rede e Equipe | Tabela do plano |
   | Configurações, Configuração | Lojas e marcas, Integrações e Equipe (no nível 1, também a Central de Integrações) | Tabela do plano: integrações, permissões e configuração da rede, "Integrações e lojas". Não vale para o resto da área. O singular também acha. |
   | iFood, Integração | Integrações (a aba do parceiro e a Central do nível 1) | Exemplo do requisito 5. "Integração" no singular não achava "Integrações". |
   | Analytics | O hub, onde fica a Home analítica | Tabela do plano. "Indicadores" ficou fora: não está na tabela e já é nome de aba (Produção › Indicadores). |

   Nomes que já estavam na tela (Cardápio, Fichas técnicas, Insumos, Compras, Estoque, Produção, Etiquetas, Indicadores) acham o mesmo de antes.
2. **A busca** (`src/lib/erp/busca-local.ts`, puro) monta as telas, as ações e os parceiros a partir do menu de quem busca, como antes. Ignora acento e maiúsculas, com a normalização de antes; espaços repetidos contam como um só, na consulta e no texto (assim um nome de parceiro gravado com espaço duplo continua sendo achado; nenhum texto do menu tem espaço repetido).
   - **Ordem:** primeiro vem o que casa pelo nome ou pelo detalhe (área · função), como sempre, na ordem do menu. Depois vem o que só casa por um termo. Os sinônimos só acrescentam: o primeiro resultado, que é o do Enter, e os que cabiam nos 12 continuam os de antes.
   - **Como o termo casa:** pelo começo de uma palavra dele. "fin" acha Financeiro; "está" não acha Gestão.
   - **Sem termo** digitado, aparecem as telas.
   - **Permissão:** quem não vê a tela no menu não a acha (Operador sem Faturamento e DRE; parceiro sem Integração liberada).
   - **Módulos sem tela:** módulo "Em breve" (CRM Clube, Checklists, Flow Ads, Patrimônio) não vira resultado. Nenhum link falso.
3. **Testes** (`tests/erp-busca-sinonimos.test.ts`, 12 testes depois do ajuste seguinte):
   - **Regressão:** em mais de mil consultas (palavras, começos de palavra e pares de palavras de nomes, detalhes e termos), os resultados de antes vêm primeiro, na mesma ordem. A comparação é com uma cópia fixa da busca de antes, guardada no teste, e não com a função nova. Cobre 7 cenários: Dono, Gerente, Operador, Dono sem Integração liberada, Gerente de uma loja, nível 1 dentro e fora de um parceiro.
   - **Primeiro resultado:** o de Indicadores e o de Resultado não mudam.
   - **Começo de palavra:** o termo casa só pelo começo de uma palavra.
   - **Nomes curtos:** cada um acha as telas certas, sem acento e sem diferença de maiúsculas, nos cenários.
   - **Permissão e futuros:** o Operador e o parceiro sem Integração liberada não acham o que não veem; os módulos sem tela não aparecem.
   - **Espaços repetidos:** um parceiro gravado com espaço duplo é achado com um ou mais espaços, e uma consulta com espaços repetidos acha o mesmo que com um só.

**Validação local (dados sintéticos):**
- **Testes no commit da primeira rodada (a6a7033):**
  - Testes de navegação sem banco: 13 arquivos, 459 testes (`npx vitest run` com os arquivos que tocam a navegação).
  - Testes com banco que tocam a navegação: 5 arquivos, 53 testes (`ERP_DB_TESTE=… npx vitest run --no-file-parallelism`).
  - Tipos, portão de conteúdo e ai:check limpos. Lint sem erro, com as mesmas 64 advertências de antes.
- **No navegador**, com a correção da revisão (Chromium, app local, roteiro fora do repositório): 31 conferências sem falha, com nível 1 no parceiro, a dona e o operador.
  - Financeiro acha só Faturamento e DRE.
  - Gestão acha Rede e Equipe.
  - Configurações acha Lojas e marcas e Equipe, mais Integrações só quando ela está no menu, e nunca Histórico nem Seu acesso.
  - iFood e Integração acham Integrações só quando ela está no menu.
  - Analytics acha o hub.
  - "indicadores" segue abrindo Produção › Indicadores, e "resultado" segue abrindo o DRE.
  - "está" não acha Gestão.
  - CRM Clube não acha nada.
  - Enter abre a tela.
- A correção da revisão também foi verificada pelos testes acima no commit seguinte. O portão completo (o CI do PR e o roteiro local que espelha o job do `deploy.yml`) roda no commit final; o resultado fica no PR e na página de evidências.

**Revisão independente:** primeira rodada (a6a7033): reprovado, sem bloqueante.
- **Importante:** os termos tiravam o primeiro lugar de nomes que já existiam. "indicadores" passava a abrir o hub, "resultado" a abrir Faturamento, e consultas curtas empurravam resultados antigos para fora dos 12. Corrigido no item 2: o que casa pelo nome vem primeiro.
- **Menores tratados:**
  - o termo casava por pedaço do meio da palavra (agora só pelo começo);
  - "Indicadores" não estava na tabela do plano;
  - "Configurações" valia para a área inteira;
  - faltava o singular "Configuração";
  - o registro não estava preciso (critério parcial, "Pessoas", SHA e comandos);
  - testes não provavam o que diziam: laço do Operador vazio, primeiro resultado não conferido, Gerente e nível 1 fora do parceiro ausentes;
  - o comentário de `modulosDoParceiro` estava fora do lugar.

Segunda rodada (c2b270e): aprovado. Em 1.411 consultas comparadas com o código anterior, nenhum primeiro resultado mudou. Ficaram três observações opcionais, tratadas no ajuste seguinte.

**Limites:**
- **Módulos "Em breve":** não aparecem na busca, nem como "em breve"; isso é da UX-MOD-4. Os nomes curtos de módulos futuros (CRM, Checklists, Patrimônio, Dispositivos, Flow Ads) não acham nada. "Delivery" acha a Precificação, que fala de delivery no subtítulo. "Pessoas" acha a aba Equipe pelo subtítulo, como já acontecia; não é o módulo futuro Equipe e RH.
- **Ordem:** dentro de cada grupo (nome e sinônimo) a ordem é a do menu, sem ranqueamento por relevância. Um começo curto que casa com um sinônimo ("fin", "conf") acrescenta telas antes dos insumos do servidor.
- **Não testado** em Safari/iOS nem com leitor de tela.
- **Reversão:** apagar os `termos` e voltar a busca a comparar só nome e detalhe; não há migration nem dado.

**Ajuste seguinte (16/11/2026, depois do merge, no mesmo PR do ajuste da 526):** foram tratadas as três observações opcionais da segunda rodada.
- A regressão passou a comparar com uma cópia fixa da busca de antes.
- Saiu o laço que não podia falhar, porque a função só filtra a lista que recebe.
- O texto passou a citar a junção de espaços.

A revisão independente dessa mudança fez duas rodadas e uma confirmação:
- **Primeira rodada (6efc30c):** apontou que, com a junção só na consulta, um parceiro gravado com espaço duplo ("Bar  do Zé") deixava de ser achado, e pediu uma ressalva no texto. A correção escolhida foi mais forte: os espaços repetidos passaram a contar como um só também no texto. Pediu também pares de palavras na regressão. Os dois entraram em 129b381.
- **Segunda rodada (129b381):** aprovada. Mutantes que invertem nome e detalhe falham com os pares de palavras.
- **Confirmação (0a588fe, só teste e registro):** aprovada. O teste de espaços repetidos, que entrou nesse commit, falha quando o texto, a consulta ou os dois deixam de juntar os espaços. Os três ajustes de texto que ela sugeriu entraram no commit seguinte.

### 528. 2026-11-17 · Farol do CMV de Fichas: uma cor própria e cheia por faixa

**Fonte e recorte:** pedido de Rodolfo em 16/11/2026. Na lista, "Muito favorável", "Favorável" e "Confortável" usavam o mesmo verde. Cada faixa passa a ter uma cor própria e inconfundível, entre vermelho, laranja, azul, amarelo e verde, em tons mais profundos e saturados, com vermelho, laranja e amarelo bem separados. É uma fatia visual, executada enquanto a janela de módulo (decisão 526) espera a validação no iPhone, autorizada por Rodolfo em 17/11/2026 ("continue o plano"). Sem limite, meta, fórmula, preço, filtro, permissão, schema, migration, dado ou dependência.

1. **Faixa e cor:** segue a ordem do farol do sistema (decisão 177), do melhor ao pior:
   - Muito favorável: azul;
   - Favorável: verde;
   - Confortável: amarelo;
   - Atenção: laranja;
   - Crítico: vermelho.

   Rótulos, ordem, intervalos e a classificação (`classificarFarolDeCmv`) não mudam: a cor sai só de `APRESENTACAO_DA_FAIXA`. Sem dados, Não ofertado e Faixas não configuradas continuam no `Selo` neutro.
2. **Selo cheio, igual nos dois temas:** fundo e borda na cor da faixa, com o texto do par:
   - azul #1D4ED8, texto creme #FFFDF8 (6,59:1);
   - verde #15803D, texto creme (4,93:1);
   - amarelo dourado #F2C200, texto #292B27 (8,50:1);
   - laranja #F97316, texto #292B27 (5,10:1);
   - vermelho #B3001B, texto creme (7,04:1).

   O selo leva o próprio contraste e não depende do tema nem da superfície.
3. **Medidas em CIELAB:**
   - croma de 52 ou mais em todas; o verde `ok` de antes tinha 26;
   - distância ΔE76 de 41 ou mais entre qualquer par; em ΔE2000, a menor é 29,6, entre amarelo e laranja. Antes, três faixas tinham distância zero;
   - matiz do vermelho em 33°, do laranja em 55° e do amarelo em 88°.
4. **Onde aparece:**
   - no detalhe da ficha por canal e na projeção das embalagens (`FarolDeCmv`);
   - na prévia dos intervalos das faixas do canal (`IntervalosDoFarol`);
   - na lista (`CmvCompacto`);
   - nos filtros, com uma amostra redonda ao lado do nome, nas opções e nos botões das faixas escolhidas. Caixa e botão continuam neutros. Os estados sem faixa ficam só com o contorno. O selo e a amostra saem do mesmo mapa (`CLASSES_DA_COR`).
5. **Tokens só de Fichas:** `--ff-cmv-*` e `--ff-sobre-cmv-*` ficam num bloco próprio de `tokens.css`, fora dos temas, com as classes no Tailwind.
   - O farol do DRE (`--ff-farol-*`, decisão 177) não muda.
   - O `Selo` genérico não muda: só a forma dele passou para a constante `FORMA_DO_SELO`.
   - Um teste-guarda confere que essas cores só aparecem em `fichas/farol.tsx` e em `tokens.css`. Ele pega o nome da cor e também a classe montada pelo prefixo.
   - Na impressão do navegador, o selo vira a palavra em preto sobre branco. O papel da ficha (`modo="impressao"`) já mostrava só a palavra.
6. **Relação com regras anteriores:**
   - É uma exceção escopada à regra da decisão 177 ("cor só no texto e no glifo; nunca fundo ou borda"), que continua valendo para o farol do DRE.
   - Aqui a cor fica no selo do indicador, sempre com a palavra. Nunca em card, linha, cabeçalho ou botão.
   - Substitui a apresentação anterior das faixas: os tons genéricos `ok`, `alerta` e `erro`, que só exigiam o texto, sem cor própria por faixa. Eles vieram com as cinco faixas, já com o teste 'sem exigir cor exclusiva', no PR #34 (e8c17e2, 06/11/2026).

**Verificação:**
- **Portão completo local em eb7f145:**
  - Ambiente: PostgreSQL 16.15, Node 22.23.4 e um roteiro que espelha o job do `deploy.yml`. A árvore estava limpa no início e no fim.
  - Testes com banco: 357 arquivos e 6.183 testes, nenhum pulado.
  - ai-check, ai-test, lint, tipos, portão de conteúdo, build e fontes também passaram.
- **CI:** verde em eb7f145.
- **Testes focados:** 87 passam depois da correção da revisão.
- **App local com dados sintéticos:** 46 de 46 conferências, nos temas claro e escuro, no desktop (1440 px) e no celular (390 px). Elas cobrem lista, filtros, detalhe, faixas do canal e impressão.
- **Portão de conteúdo:** só varre `src/`. As linhas novas destes documentos foram conferidas à mão.

**Revisão independente:** novo revisor, subagente só de leitura.
- **Primeira rodada (eb7f145): aprovada, sem bloqueante.**
  - O revisor mediu de novo cores e contraste e passou o axe-core em 16 combinações, sem violação.
  - Rodou 20 mutantes: 15 morreram, inclusive voltar uma faixa ao `ok`, pôr a cor no botão e tirar a sobrescrita da impressão.
  - **Achado importante:** a amostra dos filtros vinha de um segundo mapa, e trocar duas cores só nele passava nos testes.
  - **Achados menores:** a guarda dos filtros só olhava a tag de abertura do botão; o fundo do neutro não estava fixado; a guarda de uso não via classe montada pelo prefixo; e o registro misturava métricas. Os demais (contraste contra a superfície, vermelho da marca, borda na impressão, resumo dos filtros, relação com a 177 e verificação desatualizada) estão nos itens 6, "Verificação" e "Limites".
- **Correção no commit seguinte:** um mapa só para selo e amostra, com teste que liga a amostra ao selo em cada faixa; a contagem de todas as cores nos filtros; o fundo do neutro fixado; e a guarda pelo prefixo. Os mutantes sobreviventes agora morrem.
- **Confirmação (1a3ebbc): aprovada.** O revisor rodou 18 mutantes numa cópia isolada e todos morreram: os 5 que sobreviviam, 9 novos (6 contra o mapa único e o neutro, 3 contra a guarda pelo prefixo) e 4 que já morriam. Os 3 ajustes de redação que ele sugeriu entraram no commit seguinte.
- **Confirmação do texto (7e59454):** dois ajustes de fidelidade: a origem do teste antigo, um erro que veio da sugestão anterior do próprio revisor, e a conta dos mutantes. O texto sugerido entrou exatamente como veio no commit seguinte, junto com esta linha. A checagem final fica no PR e na página de evidências.

**Limites:**
- Não testado em Safari/iOS nem com leitor de tela.
- **Daltonismo, simulado em ΔE2000.** A palavra continua no selo. Os pares mais próximos:
  - na deuteranopia, verde e vermelho (8,4) e amarelo e laranja (10,7);
  - na protanopia, verde e laranja (11,0).
- **Decisões do dono, sem bloqueio:**
  - O vermelho do Crítico (#B3001B) fica a 6,5 em ΔE2000 do vermelho da marca e do botão principal (#BC382E). O selo é bem menor que o botão, mas pode lembrá-lo.
  - O Confortável em amarelo pode ser lido como alerta.
  - Contra a superfície, os selos se destacam de forma diferente em cada tema. No escuro: Crítico 2,15:1 e Muito favorável 2,30:1. No claro: amarelo 1,67:1 e laranja 2,78:1. A palavra mantém de 4,93:1 a 8,50:1 sobre o próprio fundo.
  - A associação de cores segue a ordem do farol do sistema. Outra preferência muda só `APRESENTACAO_DA_FAIXA`.
- **Impressão:** o selo colorido perde a borda, que fica branca, e o neutro mantém a sua. Continua legível e monocromático.
- **Filtros aplicados:** os botões do resumo ("Faixa: Loja · Confortável") mostram só o texto.
- **Fora do escopo, anterior a esta mudança:** a 320 px, a lista estoura 1 px por causa do botão "Nova ficha", e a edição estoura 11 px por causa de "Escolher foto" e "Principal".

**Reversão:** reverter os commits desta decisão (ou o merge do PR). Só voltar os tons em `APRESENTACAO_DA_FAIXA` não compila, porque o selo e a amostra dependem da cor. Não há migration nem dado.

### 529. 2026-11-17 · Formulário aberto durante um deploy: o resultado certo deste envio, recarregar e recuperar o Novo insumo

**Fonte e recorte:** incidente INS-SALVAR-CONFIRMACAO, do relato de Rodolfo em 16/11/2026. Ao salvar um Novo insumo em Rede Completa, a tela mostrou "Não deu para confirmar se o envio chegou (a conexão pode ter caído)…". É prioridade alta do plano, autorizada por Rodolfo em 17/11/2026 ("continue com o plano"). Sem regra, permissão, schema, migration, dado, dependência ou infraestrutura.

1. **Causa reproduzida, não comprovada no incidente:**
   - O build de produção não leva a pasta `.next` do build anterior (`.dockerignore`). Por isso, o Next 16 gera uma chave nova em cada build, e ela também é o sal dos identificadores das ações do servidor.
   - Assim, todo deploy troca o identificador de todas as ações. Num teste local, as 269 ações mudaram entre dois builds com chaves diferentes; com a mesma chave, nenhuma mudou.
   - Um formulário aberto antes de um deploy chama uma ação que o servidor novo não conhece. O servidor responde 409 com `x-nextjs-action-not-found` sem executar nada, e o cliente recebe `UnrecognizedActionError`.
2. **Antes:** `useAcaoSegura` tratava qualquer exceção como resultado incerto ("a conexão pode ter caído… toque em salvar de novo").
   - Nesse caso, salvar de novo falhava igual, e recarregar apagava o que foi digitado.
   - Reprodução no app local, em build de produção, com dois builds e banco sintético: deu a mesma tela do relato, e nada foi gravado.
3. **Agora, a ação segura** (`cadastro/anuncio.tsx`):
   - Reconhece o erro (`ehVersaoNova`) pelo nome que o Next dá; um teste com a classe real confere.
   - A frase fala só **deste** envio: "este envio não foi processado. Recarregue a página…". Por isso ela serve também para excluir.
   - Na vida da tela, lembra se algum envio anterior ficou sem confirmação. Se ficou, a frase não diz "nada": com o rascunho, diz que o sistema reconhece o reenvio; sem ele, pede que a pessoa confira antes de repetir.
   - Essa lembrança atravessa a recarga: a tela que nasce de um rascunho com envio incerto já começa incerta, inclusive numa segunda atualização seguida.
   - Falha de rede ou do servidor continua incerta, com a frase de sempre.
4. **"Recarregar a página"** (`cadastro/erros.tsx`):
   - Recarrega em vez de navegar.
   - No toque, o formulário guarda o que está na tela naquele momento, inclusive o que mudou depois do aviso, e o prazo do rascunho é renovado. Só então recarrega sem a pergunta de sair. Sem guardar, a pergunta continua.
   - Se a recarga for interrompida, a pergunta volta em 1,5 s.
   - O alerta vai para o meio da tela e o foco para o botão.
5. **Novo insumo** (`insumos/form-insumo.tsx`):
   - **O rascunho da aba:** guarda os valores, a **chave do envio**, a incerteza e se algum prazo não voltou. O escopo é a pessoa e o parceiro, vindos do servidor.
   - **Recuperação:** o formulário volta com a mesma chave. Assim, o servidor reconhece o reenvio ("criado-repetido"), a proteção de sempre, sem uma segunda deduplicação.
   - **Aviso:**
     - A região que o anuncia ao leitor de tela fica fora do formulário que nasce de novo. Ela existe vazia desde o primeiro desenho, e o mesmo elemento recebe o texto quando o rascunho é lido.
     - Não promete "nada salvo" quando um envio anterior pode ter chegado.
     - Pede para conferir o prazo que não voltou.
   - **"Descartar e começar de novo":** leva o foco ao nome.
   - **Proteção:** o formulário recuperado conta como alteração, então sair pergunta. Cada envio novo descarta o rascunho anterior. O formulário só remonta quando há o que recuperar.
   - **Corrigir depois de recuperar** (`lib/erp/insumos.ts`):
     - Se o envio anterior tinha gravado e a pessoa mudou um campo, o servidor recusa o mesmo envio com outros dados, como antes.
     - Agora a recusa traz o insumo já cadastrado, e a tela mostra "Abrir o insumo que já existe". A chave é por pessoa, então isso só chega a quem cadastrou.
     - A frase manda corrigir nesse insumo e deixa recarregar só para cadastrar outro. Antes, mandava recarregar para cadastrar de novo: a correção se perdia, e o novo cadastro caía no nome repetido.
6. **O que não muda:**
   - a proteção do reenvio (chave por pessoa e hash dos campos), que só ganhou a frase e o link do item 5;
   - o conflito de versão lida;
   - editar insumo, que mostra a frase sem rascunho e pergunta ao recarregar;
   - os outros formulários, que passam a dizer a verdade e oferecer recarregar, mas sem recuperar.

**Verificação:**
- **Portão completo local:** PostgreSQL 16.15, Node 22.23.4 e o roteiro que espelha o `deploy.yml`, com a árvore limpa. Nenhum teste com banco pulado; lint, tipos, build e fontes passaram.
  - d64d0ec: 361 arquivos e 6.240 testes.
  - b328481: 362 arquivos e 6.256 testes.
  - O do commit da segunda correção fica no PR e na página de evidências.
- **CI:** verde em d64d0ec e em b328481.
- **Testes da correção, sem banco:** 133 passam em 8 arquivos. Comando: `npx vitest run` com `erp-acao-segura-versao`, `erp-insumo-recuperado`, `erp-insumo-recuperado-montagem`, `erp-insumo-recuperado-efeitos`, `erp-saida-nao-salva`, `erp-insumo-clareza`, `erp-insumos` e `erp-validade`. Entre eles estão os de integração da fiação e os dos efeitos.
- **Com banco:** 156 passam em 7 arquivos, nenhum pulado. Comando: `ERP_DB_TESTE=… npx vitest run --no-file-parallelism` com `erp-categorias.db`, `erp-fornecedor.db` e os cinco de insumos.
- **Mutantes, só numa cópia exportada do repositório:**
  - primeira correção: os 6 que a revisão achou e 8 novos; os 14 morrem;
  - segunda correção: 24 sobre o código final. São os 13 da segunda revisão, entre eles os cinco dos efeitos, e 11 novos: região do anúncio que nasce com o texto ou remonta com o formulário, incerteza perdida na recarga, recusa sem o insumo existente e frases antigas. Os 24 morrem, nenhum por tempo esgotado.
- **Navegador**, com a resposta real do servidor de outro deploy injetada (409 e `x-nextjs-action-not-found`): 27 de 27 no desktop claro, no celular escuro e no celular claro. Os cenários:
  - versão nova;
  - rede;
  - envio incerto que gravou seguido de versão nova, com reenvio reconhecido e um registro só;
  - duas atualizações seguidas, com a incerteza mantida nas duas recargas;
  - corrigir um campo depois de recuperar, com o link para o insumo que já existe;
  - a região do anúncio: o mesmo elemento, vazio no HTML e fora do formulário, recebe o aviso;
  - edição depois do aviso;
  - rascunho vencido;
  - novo F5;
  - envio que passa depois do aviso;
  - editar.
- **Dois builds de produção, com a primeira versão da correção:** 14 de 14.

**Revisão independente:** novo revisor, subagente só de leitura.
- **Primeira rodada (d64d0ec): reprovada.**
  - **Bloqueante:** se um envio anterior ficou incerto e já tinha gravado, a versão nova dizia "nada foi salvo". Além disso, a recuperação trocava a chave do envio, e só o nome único evitava o duplicado.
  - **Importantes:**
    - recarregava sem pergunta mesmo com edição depois do aviso ou com o rascunho vencido;
    - os testes não provavam a integração: seis mutantes viviam.
  - **Menores:**
    - remontagem em toda abertura;
    - recuperado desprotegido e aviso não anunciado;
    - rascunho que só saía ao ser lido;
    - frase de "salvar" no excluir;
    - alerta fora da tela;
    - prazo inválido que sumia sem aviso;
    - pergunta desligada se a recarga fosse interrompida.
- **Correção (b328481):** tratados como descrito nos itens 3 a 5, menos o anúncio do aviso, que só ficou certo na segunda rodada.
- **Segunda rodada (b328481): aprovada com ressalvas.** O bloqueante e os importantes da primeira foram conferidos no navegador.
  - **Processo, fora do código do PR:** o servidor local de desenvolvimento servia código mutado nas rotas de editar e excluir. O roteiro de mutantes escrevia no próprio repositório e restaurava os arquivos com a data antiga. O repositório, o portão e o CI não foram afetados. Agora os mutantes rodam só numa cópia exportada, nunca durante um portão, e o servidor local foi reiniciado com o cache apagado.
  - **Menores:**
    - a região do anúncio nascia junto com o texto;
    - a incerteza não atravessava a recarga (duas atualizações seguidas);
    - corrigir um campo depois de recuperar levava a um beco sem saída;
    - cinco efeitos sem teste (rolagem e foco do alerta, a marca de alteração do recuperado, o anúncio e o foco ao descartar);
    - um comentário desatualizado;
    - na decisão, a contagem de testes sem o comando e o "anunciado" que não se sustentava.
- **Correção no commit seguinte:** todos tratados, como descrito nos itens 3, 5 e na verificação.
- **Confirmação:** fica no PR e na página de evidências.

**Limites:**
- **Causa do incidente real:** falta procurar "Failed to find Server Action" nos registros de produção no horário do relato e conferir o catálogo. As duas coisas dependem de leitura autorizada de Rodolfo.
- **Evitar a troca a cada deploy:** fixar a chave das ações no build (`NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`). Isso é segredo e infraestrutura, então fica como decisão de Rodolfo.
- A recuperação vale só para o Novo insumo.
- O formulário recuperado é lido uma vez: um segundo F5, se a pessoa confirmar a saída, volta vazio.
- **Efeitos sem DOM de teste:** o projeto não tem um. Os efeitos são testados chamando a função do componente com os ganchos do React trocados por versões que rodam o efeito na hora. O caminho real fica com o roteiro de navegador, que está fora do repositório.
- Não testado em Safari/iOS nem com leitor de tela real.

**Reversão:** reverter os commits desta decisão. Não há migration nem dado.

### 530. 2026-11-18 · Visual da Apple no ERP, fatia A1 (fundação): letra do sistema, barra translúcida e controles

**Fonte e recorte:** pedido de Rodolfo em 18/11/2026 ("Faça o layout com Apple human design") e aprovação do protótipo no mesmo dia ("Execute o plano com visual da Apple"), com as escolhas marcadas: letra do sistema da Apple no texto, títulos em Gelasio, barras translúcidas. O protótipo dizia: "No iPhone e no Mac a letra é a SF do sistema; em outros aparelhos entra a do sistema deles."
- A1 é a fundação. Seguem A2 (menu lateral em lista), A3 (iPhone: barra de abas e título grande), A4 (listas agrupadas e formulários no estilo dos Ajustes) e A5 (folhas).
- Só no ERP (`.ff-app`): site e Portal não mudam.
- A identidade continua: creme, quase preto, o vermelho como acento e Gelasio nos títulos.
- Sem regra, permissão, schema, migration, dado, dependência ou infraestrutura.

**O que esta decisão substitui no ERP:** a Libre Franklin no texto (os títulos seguem em Gelasio); "sem vidro" e "barra superior sem blur" (16/10 e 09/11), só na barra do topo; o botão secundário com borda; o segmentado com trilho de borda; o campo de busca com borda.

1. **Letra do texto** (`--ff-fonte-texto` em `tokens.css`; `sans` em `tailwind.config.ts`):
   - `-apple-system, BlinkMacSystemFont, system-ui`, com a Libre Franklin de reserva. A SF no iPhone, iPad e Mac; nos outros aparelhos, a do sistema deles (Segoe UI no Windows, Roboto no Android).
   - O Chromium trata `-apple-system` e `BlinkMacSystemFont` como a letra do sistema em qualquer plataforma (conferido: aqui, no Linux, vira a Inter); `system-ui` faz o Firefox seguir a mesma regra.
   - Fora do `.ff-app` a variável não existe, e o site continua na Libre Franklin.
2. **Barra do topo translúcida** (`.ff-material`):
   - A superfície a 92 % com borrão (`saturate(180%) blur(20px)`). 92 % é o mínimo para o texto secundário da barra ter 4,5:1 com conteúdo preto ou branco rolando por baixo; a 90 % já cairia (teste).
   - O borrão mora num `::before` por trás do conteúdo. No próprio elemento, `backdrop-filter` faria da barra o bloco de referência dos popovers fixos dela (trilha, visão, conta), e eles sairiam do lugar.
   - Sem suporte ao borrão, ou com a transparência reduzida no aparelho (nos navegadores que informam essa preferência), a barra fica sólida.
   - O próprio elemento não pode ganhar `transform`, `filter`, `will-change`, `contain` nem `content-visibility`, que tiram os painéis do lugar do mesmo jeito. O teste olha a classe inteira, com variante (`lg:`, `supports-[…]:`) e valor arbitrário (`[transform:…]`). Na revisão, `backdrop-blur` no cabeçalho deslocou os painéis 232 px a 1024 px.
   - Sob o ponteiro ou com o menu aberto, os botões da barra ganham um realce. Ali o texto fica na cor do texto: o papel da conta e o atalho da busca, que estavam em `suave` e no texto a 75 %, cairiam para 4,17:1 e 4,34:1 no pior caso.
3. **Controles:**
   - **Segmentado** (`Segmentos`) e **filtro em links** (`FiltroEmLinks`): trilho preenchido sem borda visível (a borda do erro aparece só com erro). A opção marcada vem num polegar claro, com sombra, contorno fino e em negrito. Todas as opções ficam na cor do texto, com foco visível na opção.
   - **Campo de busca:** todo `input[type=search]` do ERP fica preenchido, sem borda, com a lupa (regra em `tokens.css`, sem mexer nas telas). Com erro, a borda do erro volta. O texto de exemplo vira o texto a 75 %: sobre o preenchimento, o `suave` dava 4,22:1 no fundo creme.
   - **Botão secundário:** o cinza da Apple (preenchimento, texto na cor do texto). O vermelho fica no principal e no perigo, que não mudam.
   - **Alto contraste do aparelho (cores forçadas):** botão secundário, trilho do filtro e busca da barra levam uma borda transparente. Ela não aparece no visual normal e devolve o contorno nesse modo.
   - **Impressão:** sem preenchimento, sem material e sem lupa; o polegar fica branco.
   - **Busca ⌘K na barra:** campo preenchido, com o texto na cor do texto.
4. **Tokens novos, nos dois temas:** `preenchimento` e `preenchimento-forte`, `polegar`, `material` e `lupa`.

**Verificação:**
- **Testes:** 28 em `tests/erp-visual-apple.test.ts`: letra; tokens e contraste, inclusive o pior caso da barra translúcida em repouso e sob o ponteiro; regra do borrão, reservas e o que não pode ir no cabeçalho; controles; busca e erro; impressão; larguras, inclusive a foto da ficha. Com os 37 de `erp-padrao-visual`, 65 passam (`npx vitest run tests/erp-visual-apple.test.ts tests/erp-padrao-visual.test.ts`).
- **Mutantes, só numa cópia exportada:** 22 de 22 morrem. Entre eles: material menos opaco, borrão no próprio elemento, sem as reservas, polegar, exemplo da busca em `suave`, lupa do tema errado, letra sem `system-ui` e as três larguras. Na guarda do cabeçalho, mais 8 de 8, com variante e valor arbitrário: `lg:backdrop-blur-md`, `supports-[backdrop-filter]:backdrop-blur`, `[transform:translateZ(0)]`, `[will-change:transform]`, `[-webkit-backdrop-filter:blur(4px)]`, `md:-translate-y-px`, `motion-safe:will-change-transform` e `[contain:paint]`; depois da confirmação, mais 3 de 3: `[content-visibility:auto]`, `[container-type:inline-size]` e `lg:[transform:none]`. Na foto da ficha, 5 de 5: `min-w-0` de volta, sem mínimo, o mínimo do texto (`min-w-min`), a linha sem `flex-wrap` e o texto longo durante o envio.
- **Navegador** (app local, dados sintéticos): 88 de 88 conferências, em 1280 px claro e escuro, 390 px claro e escuro, 1024 px e 320 px:
  - barra com fundo transparente e o borrão no `::before`;
  - letra do sistema primeiro, com Gelasio no título;
  - busca preenchida, com a lupa;
  - segmentado sem borda, com polegar e negrito;
  - os painéis da barra (visão, notificações, conta) abrem abaixo do botão e dentro da tela, e a busca ⌘K abre centralizada;
  - nenhuma rolagem lateral nova.
- **Larguras:** 42 telas do menu, em 320, 390, 768, 1024 e 1280 px, com a letra nova (aqui a Inter, parecida com a SF) e com a Libre Franklin forçada.
  - A letra nova apertava quatro lugares. Três foram corrigidos:
    - a ação do cabeçalho de página, que vazava em vez de quebrar;
    - a coluna da direita do Acesso, sem `min-w-0`;
    - a coluna "Situação" da lista de insumos, que agora aparece a partir de 1280 px; abaixo disso, a situação vai na linha do nome.
  - O quarto é antigo e também foi corrigido: na Nova ficha em 320 px, a coluna ao lado da foto encolhia até 78 px e o botão "Escolher foto" saía da tela.
    - Agora ela não encolhe abaixo de 8rem, um pouco mais que o maior texto do botão (123 px). Onde não cabe ao lado da miniatura, desce para a linha de baixo: abaixo de uns 370 px pela conta da largura (medido: embaixo a 320 e 360 px, ao lado a 375 px); dali para cima, o layout é o de antes.
    - O mínimo é fixo, e não o do texto, para a coluna não pular de lugar quando o botão muda de texto.
    - Pelo mesmo motivo, o texto durante o envio virou "Enviando…": "Enviando a foto…" tinha 152 px e fazia a coluna descer e voltar a 360–390 px.
  - Contra o master, nenhuma tela passou a rolar de lado. O Acesso em 320 px deixou de rolar (22 px → 0), e a Nova ficha em 320 px caiu de 11 para 2 px. Os 2 px vêm do rótulo "Principal" da validade e aparecem igual com a Libre Franklin. Compras em 1024 px rola 154 px, contra 155 com a Libre Franklin.
- **Portão completo local e CI:** ficam no PR e na página de evidências.

**Revisão independente:** novo revisor, subagente só de leitura.
- **1ecd4c1: aprovado com ressalvas**, sem bloqueante. O revisor conferiu os 9 campos de busca, 59 aberturas dos painéis da barra, a transparência reduzida, a letra, o escopo e o axe-core (nenhuma violação em 24 combinações). Também mediu 210 larguras e rodou 46 mutantes, dos quais 6 sobreviveram.
- **Achados tratados no commit seguinte:**
  - o contraste sob o ponteiro na barra;
  - o contorno no alto contraste;
  - o contorno fino do polegar;
  - a borda de erro da busca;
  - 5 dos 6 mutantes vivos, com testes novos para foco, polegar do filtro e o que não pode ir no cabeçalho (o sexto, `[transform:translateZ(0)]` no cabeçalho, seguiu vivo até a confirmação);
  - textos: o 4,22, a ressalva da preferência, a referência do teste e a impressão.
- **55ef669: aprovado com ressalvas**, sem bloqueante. As 7 correções funcionam no app e nos testes. Duas ressalvas menores, tratadas no commit seguinte:
  - a guarda do cabeçalho olhava só o começo de cada classe e deixava passar 4 mutantes, entre eles o sexto;
  - números desta decisão que a volta das bordas transparentes (+2 px) deixou velhos.
- **f0e95ca: aprovado com ressalvas**, sem bloqueante. Conferiu a guarda (17 de 18 mutantes), a foto da ficha na criação e na edição, de 320 a 1024 px, e os números desta decisão. Duas ressalvas menores, tratadas no commit seguinte:
  - a coluna da foto descia e voltava durante o envio;
  - a explicação da contagem da trilha.
  - O mutante vivo, `[content-visibility:auto]`, também tira os painéis do lugar. O revisor não pediu mudança, mas a guarda passou a cobri-lo.
- **Confirmação do commit seguinte:** fica no PR e na página de evidências.

**Limites:**
- Não testado em Safari/iOS com a SF de verdade: aqui, a Inter faz o papel dela (é parecida e um pouco mais larga).
- Telas com estilo de campo, botão ou segmentado escrito à mão, fora dos componentes compartilhados, seguem como estavam até a fatia delas.
- O protótipo mostrava ainda o menu lateral em lista, o título grande e as listas agrupadas: ficam para A2–A4.
- A letra nova corta mais a trilha do topo a 1280 px. Numa janela de 1280 × 860 px, o nome da tela atual sai cortado em 7 das 40 telas com trilha, contra 4 com a Libre Franklin forçada. A 1440 px, nenhuma.
  - As novas são Compras do período e Novo insumo, com 1 px de corte cada, e o detalhe do insumo.
  - No detalhe, depende do nome: "Cebola roxa" corta 1 px só com a letra nova, nomes curtos não cortam e os longos cortam com as duas. Por isso a contagem varia com os dados.
- O polegar marcado do segmentado tem pouco contraste com o trilho (1,17:1 no claro, 1,28:1 no escuro), como no da Apple. A marcação vem também do contorno fino, do negrito, da sombra e, para o leitor de tela, do rádio marcado ou do `aria-current`.
- Antigos, fora do escopo: Compras rola 154 px a 1024 px; a Nova ficha rola 2 px a 320 px, pelo rótulo "Principal" da validade, que fica para a fatia dos formulários (A4); no hub do nível 1, a 1024 px, o "…" da trilha fica recortado sob o seletor de parceiro.

**Reversão:** reverter os commits desta decisão. Não há migration nem dado.

### 531. 2026-11-18 · Visual da Apple no ERP, fatia A2: o menu lateral em lista, como a barra lateral do iPad

**Fonte e recorte:** segunda fatia do visual da Apple aprovado por Rodolfo em 18/11/2026 (decisão 530), sobre o protótipo que mostrava a barra lateral em lista. Só o menu lateral do ERP (`NavLateral`, `tokens.css`): sem regra, permissão, destino, schema, migration, dado ou infraestrutura.

1. **Lista no lugar da grade** (`.ff-nav-lista`): uma linha por tela, com o ícone (20 px, na tinta da área) à esquerda e o nome (14 px) alinhado à esquerda, 44 px de altura mínima. O nome quebra em linhas e nunca é cortado. Substitui a grade de duas colunas aprovada em 09/11.
2. **Ativo:**
   - a linha preenchida na cor da área, com o nome e o ícone claros, em 600 e com `aria-current`;
   - o nome claro tem ≥ 4,5:1 sobre toda a paleta das áreas;
   - no escuro, o contorno na tinta da área (≥ 3:1 sobre a lateral, o mesmo de antes) separa a linha da lateral;
   - sob o ponteiro, a linha ativa não muda;
   - com cores forçadas (alto contraste do aparelho), o fundo cheio some; o ícone herda a cor do link, como o nome. Sem isso, o ícone claro caía sobre o fundo claro do sistema e sumia (achado da revisão).
3. **Início:** na lista aberta, cada área com o quadrado de cor cheia (28 px, desenho claro), como nos Ajustes do iPhone. Os destinos são os mesmos. O quadrado do próprio Início tem a cor da linha ativa; ali ele ganha um contorno claro.
4. **Grupos:** o nome em 13 px/600, em letra normal (sem a caixa alta de antes), com a seta de abrir e fechar e `aria-expanded`. O ícone que vinha antes do nome do grupo saiu da lista aberta (na barra lateral da Apple o grupo é só o nome); no recolhido, ele segue como âncora.
5. **Também muda:** o nome das linhas que não estão ativas passa do `suave` para a cor do texto, como na barra lateral da Apple; o nome perde o equilíbrio de quebra (`text-wrap: balance`) da grade e quebra normal, alinhado à esquerda. A lateral do menu passou a ter 8 px de cada lado (antes, 6 px aberto), para o anel de foco caber sem ser cortado pela rolagem; o seletor de área, em cima, também, para ficar alinhado com as linhas.
6. **O que não muda:** o seletor de área e a grade de módulos (referência de 12/11), o recolhido (só ícones de 18 px, inclusive no Início, com o nome na dica e para o leitor de tela) e a gaveta do celular, que mostra a mesma lista.

**Verificação:**
- **Testes:** a lista, o ativo e o contraste em `erp-padrao-visual`; a marcação do menu em `erp-menu-lista-apple` (10 novos). Eles cobrem uma coluna (e nenhuma outra regra da `.ff-nav-lista` que mude as colunas), nome que não corta, ativo único, quadrados no Início (e o contorno do quadrado ativo), grupo sem caixa alta, recolhido (inclusive no Início), a lateral de 8 px e as cores forçadas. Com `erp-identidade-modulos` e `erp-visual-apple`, 83 passam nos 4 arquivos.
- **Mutantes, só numa cópia exportada:** os 5 das correções da revisão morrem: o ícone sem herdar a cor com cores forçadas, uma regra posterior com duas colunas, a lateral de 6 px, o quadrado no recolhido e o quadrado ativo sem contorno.
- **Navegador** (app local, dados sintéticos): 38 de 38 conferências em 01de69a, sobre a master com a A1, em 1280 px claro e escuro, 390 px claro e escuro (na gaveta) e 1024 px. Elas cobrem: uma coluna; nenhum nome cortado; altura de 44 px ou mais; ativo na cor cheia com nome e ícone claros; grupos sem caixa alta; quadrados no Início; recolhido com dica; nenhuma rolagem lateral.
- **Revisão independente** (subagente só de leitura) em 01de69a: **aprovado com ressalvas**.
  - O importante foi o ícone do ativo, que sumia com cores forçadas.
  - Os menores: o recolhido do Início e mudanças sem registro, textos que ainda falavam em caixa alta e grade no menu, o anel de foco cortado 1 px pela rolagem, o quadrado do Início sumindo na linha ativa e limites dos testes.
  - Todos tratados em 71f6f90.
- **71f6f90: aprovado com ressalvas**, sem bloqueante. O ícone do ativo aparece com cores forçadas, no aberto e no recolhido (13,99:1 na paleta clara). O Início recolhido tem os ícones de 18 px, e o contorno do quadrado ativo mede 5,98:1. O anel de foco não é cortado em nenhuma parada de Tab. Os 5 mutantes das correções morrem.
  - Ressalvas menores, tratadas no PR seguinte: três imprecisões neste texto e o seletor de área 2 px desalinhado das linhas.
- **Portão completo local e CI:** ficam no PR e na página de evidências.

**Limites:**
- Não testado em Safari/iOS, com leitor de tela real nem no alto contraste real do Windows (só a emulação do Chromium).
- Com cores forçadas, o fundo cheio não aparece. No aberto, a linha ativa se distingue só pelo peso 600; no recolhido, sem nome visível, só pelo `aria-current` (antigo).
- O anel de foco da linha vizinha passa por cima do preenchimento da linha ativa, onde o vermelho sobre a cor da área tem pouco contraste. O resto do anel continua visível.
- A grade de módulos do seletor de área segue a referência de 12/11; trocá-la por todas as áreas no menu, como no protótipo, mudaria a navegação e fica para decisão de Rodolfo.
- Antigo, fora do escopo (achado da revisão): de 900 a 908 px, logo que a lateral aparece, a tabela de insumos rola de lado (9 px a 900, 7 com a Libre Franklin forçada; 1 px a 908). A 899 px e a partir de 909 px, nada.

**Reversão:** reverter os commits desta decisão. Não há migration nem dado.

### 532. 2026-11-18 · Visual da Apple no ERP, fatia A3: título grande e barra de abas no celular

**Fonte e recorte:** terceira fatia do visual da Apple aprovado por Rodolfo em 18/11/2026 (decisões 530 e 531). O protótipo mostrava, no computador e no iPhone, o título grande em Gelasio sem o quadrado da área e, no iPhone, a barra de abas "Início · Cadastros · Compras · Estoque · Mais". Só o shell do ERP e o cabeçalho de página: sem regra, permissão, destino novo, schema, migration, dado ou infraestrutura.

1. **Título grande** (`PageHeader`, todas as larguras): h1 em Gelasio 34 px/1,15, peso regular, sem o quadrado da área ao lado. Substitui o padrão de 09/11 (29 px, 25 no celular, com o quadrado de 40 px). O subtítulo fica logo abaixo, 13 px no celular e 14 a partir de 640 px. As telas seguem passando `icone` e `cor`: a identidade da área continua no menu (decisão 531), nos cards e na aba do celular.
2. **Barra de abas do celular** (`BarraDeAbas`, abaixo de 640 px):
   - **Quais abas** (`abasDoCelular`): Início, as três primeiras áreas da pessoa que têm tela, na ordem do menu (já filtradas por permissão e liberação: o "Em breve" não entra), e Mais, que abre a mesma gaveta do botão de menu. O nome na aba é a primeira palavra da área ("Cadastros e Cardápio" → "Cadastros"). Não cria destino: só repete entradas do menu.
   - **Qual acende:** a da área da tela atual, em qualquer tela dela (`aria-current="page"` na própria entrada, `"true"` dentro da área); se a área ficou fora das abas, o Mais, que diz isso também ao leitor de tela ("Mais (área atual)"). A atual fica em 600 na cor do texto, com o ícone na tinta da área; o nome na cor da área não daria 4,5:1 em toda a paleta. Com cores forçadas, o ícone da atual herda a cor do nome. O nome da aba vai a 10,5 px, um pouco mais justo (-0,01 em), como no iPhone.
   - **Onde:** fixa no pé, 50 px (49 da lista e 1 da borda) mais a área segura, no material translúcido da barra do topo (o borrão no `::before`). Some nas telas com barra fixa de ações, que já ocupa o pé, e enquanto um campo de texto ou uma lista de escolha está em foco (o teclado aberto). O conteúdo reserva o espaço dela no fim da página e, ao rolar até um campo, mais 8 px para o anel de foco aparecer. Sem `:has()` no navegador, ela não aparece, e fica o menu de antes.
   - **Gaveta pelo Mais:** fechar com Escape, com o X ou tocando fora devolve o foco a quem abriu (o Mais ou o menu do topo); escolher um destino leva o foco ao menu do topo, e não ao Mais, que seria a última parada do Tab da página nova.
   - **Barras fixas:** toda barra fixa de ações no pé das telas leva `data-barra-fixa` (faltava em Planejar produção, Pedido e Entrega de requisição; teste). O aviso de período fechado passa a rolar o aviso para cima da barra de abas também.
   - O botão de menu do topo continua: nas telas sem abas, ele é a navegação.
   - **Só no ERP do parceiro (`/erp`).** No nível 1 (`/rodolfo`), o menu é o dos fluxos comerciais internos, fora deste plano: lá a barra não aparece e nada muda.

**Verificação:**
- **Testes:** 20 em `tests/erp-abas-celular.test.ts`. Cobrem:
  - quais abas: dono, pessoa com menos áreas, alcance FlowFoods com o "Em breve" e um módulo sem tela no meio das áreas;
  - qual acende, nome curto, marcação (inclusive o Mais aceso para o leitor de tela), ordem no shell e só no `/erp`, e o foco ao fechar a gaveta;
  - regras de CSS: escondida por padrão, só com `:has()` e abaixo de 640 px, some com barra fixa e com foco, espaço reservado, cores forçadas e impressão;
  - classes separadas das abas da área, toda barra fixa marcada, o aviso de período fechado e o contraste sobre o material com preto e branco por baixo nos dois temas;
  - o título grande.
  - O título de `erp-padrao-visual` passou a 34 px.
- **Revisão independente** (subagente só de leitura) em fb56e1a: **aprovado com ressalvas**, sem bloqueante nem importante. Conferiu o título nas 51 rotas fixas a 320 px e a barra a 390 e 320 px nos dois temas, em 10 telas. Conferiu também as larguras de 639 a 1280 px, o foco, a gaveta, o Tab com a rolagem suave, as cores forçadas, a impressão e as abas da área. Rodou 14 mutantes, 13 mortos.
  - Os 8 achados menores foram o anel de foco coberto pela barra ao rolar, o ícone da aba atual com cores forçadas, o foco que voltava ao Mais depois de escolher um destino, o Mais aceso sem aviso ao leitor de tela, "Faturamento" justo a 320 px, textos, a área segura e o aviso de período fechado da nota.
  - Os seis primeiros foram tratados no commit seguinte; os dois últimos estão nos limites.
- **Navegador, portão completo local e CI:** ficam no PR e na página de evidências.

**Limites:**
- Não testado em Safari/iOS de verdade: teclado e o borrão no iPhone ficam para a validação no aparelho (UX-MOD-3).
- A área segura (`env(safe-area-inset-bottom)`) só vale com `viewport-fit=cover`, que o `/erp` não usa: hoje ela é 0. Hipótese, a conferir no aparelho: o próprio iOS mantém o conteúdo fora da faixa do indicador, e a barra fica logo acima dela.
- Nota de compra: o aviso de período fechado nasce enquanto a pessoa digita a data, com a barra escondida pelo foco; ao sair do campo, a barra volta e pode cobrir o fim do aviso ("Ver os períodos"). Só por leitura de código, porque os dados de teste não têm período fechado.
- Com o teclado aberto, a barra some pelo foco do campo; um teclado que abre sem foco num campo (raro) não a esconde.
- Com cores forçadas (alto contraste do aparelho), a aba atual se distingue pelo peso 600 e pelo `aria-current`; o ícone herda a cor do nome, como o das outras abas. É o mesmo limite do menu (decisão 531).
- Abaixo de 640 px o título grande ocupa mais altura que antes.

**Reversão:** reverter os commits desta decisão. Não há migration nem dado.

### 533. 2026-11-19 · Visual da Apple no ERP, fatia A4: listas agrupadas no celular e o interruptor dos Ajustes

**Fonte e recorte:** quarta fatia do visual da Apple aprovado por Rodolfo em 18/11/2026 (decisões 530 a 532); em 18/11 ele pediu que o plano seguisse com todas as fases sem nova pergunta. O protótipo mostrava, no iPhone, a lista de insumos como lista agrupada (linhas com o nome, o apoio e a seta, separadores recuados) e, no formulário, "onde fica" ligado e desligado por interruptores. Só aparência: sem regra, permissão, destino, nome de campo, valor enviado, schema, migration, dado ou infraestrutura.

1. **Listas agrupadas no celular** (abaixo de 640 px), nas listas que viram linhas: insumos, fichas e notas de compra.
   - O separador começa onde começa o texto, como nos Ajustes (`.ff-lista-agrupada`, recuo em `--ff-recuo-da-lista`): 16 px; nas fichas, depois da miniatura (72 px); nos insumos com a caixa de marcar, depois dela (52 px).
   - A linha que abre o detalhe termina numa seta (`ff-seta-da-linha`), dentro do próprio link; com cores forçadas, a seta herda a cor do link.
   - O nome vai a 17 px/500; nos insumos e nas fichas, quebra em vez de cortar (nos insumos, antes cortado com reticências). Nas notas, o fornecedor continua cortado com reticências, como o remetente numa lista de e-mails: o número e a data vêm logo embaixo (ajuste do texto na confirmação da A4). As linhas de apoio vão a 13 px (antes, 12 px).
   - Nos insumos com a caixa de marcar, abaixo de 360 px, o nome usa hifenização (`hyphens: auto`; a página é `lang="pt-BR"`). Ali a coluna tem uns 93 px, e palavra comum partia a uma letra do fim ("hambúrgue / r", achado da confirmação da A4). Mais largo, a quebra entre palavras basta, e o hífen só atrapalharia a leitura.
   - Nas fichas, Editar e Remover saem do lado do nome para uma linha própria, embaixo, como nos insumos: ao lado da seta, apertavam o nome a 8 ou 9 linhas a 320 px (achado da revisão).
   - O painel em volta dessas listas perde a borda e fica com o raio de 12 px do grupo; com cores forçadas, a borda volta. No computador, nada muda: lá elas são tabela.
2. **Interruptor dos Ajustes** (`INTERRUPTOR`, `.ff-interruptor`) para o que liga e desliga:
   - "Onde fica" da ficha e "prazo depois de aberto" do insumo. Antes era uma caixa de marcar à esquerda; agora, o lugar e, na ponta da linha, o interruptor. A linha inteira continua sendo o alvo do toque.
   - Continua um `input type="checkbox"`, agora com `role="switch"`. O nome (`aceita_X`) e o valor enviado não mudam, e o servidor lê igual.
   - 51 × 31 px como no iPhone, ligado no verde do `ok` com o polegar branco. O desligado leva um contorno no `suave` para ter 3:1 de componente; o cinza da Apple sozinho fica perto de 1,2:1.
   - Com cores forçadas, volta a ser a caixa do sistema. Com movimento reduzido, a regra geral tira a transição.
   - O foco é o anel neutro dos campos (2 px na cor do texto a 70 %, folga de 1 px), como em todo campo: vermelho no campo quer dizer erro.
   - No insumo, o nome que o leitor de tela lê tem o espaço entre o lugar e "conservação principal" (estava colado, achado da revisão).
   - A ajuda das duas telas passa a dizer "Ligue" em vez de "Marque". Na confirmação da A4, as mensagens também: "ou desligue", "Ligue seco…", "desligue as outras" e "precisa estar ligada". No "Consumo imediato", que segue caixa de marcar, continua "desmarque".
   - O "Principal" da ficha segue rádio.
3. **"Principal" a 320 px:** as colunas do celular de "onde fica" passaram de 5,5 + 6,5 rem para 4,75 + 6 rem, com 6 px entre elas (antes, 8). O rótulo, que passava 2 px da tela e da borda do painel (limite antigo registrado na decisão 530), agora fica dentro do painel; ainda passa alguns pixels da própria coluna, para o espaço interno do painel.

**Verificação:**
- **Testes:** 12 em `tests/erp-listas-agrupadas.test.ts`. Cobrem:
  - as três listas: classe, nome em 17 px, apoio em 13 px, texto no meio e a seta por último dentro do link;
  - as ações das fichas embaixo, o recuo do separador, o nome dos insumos que quebra e o painel no celular e no alto contraste;
  - o interruptor: tamanho, ligado, desligado, o foco dos campos, cores forçadas e movimento reduzido, e o contraste nos dois temas;
  - a ficha: quatro interruptores com os nomes de antes, sem `value`, o rádio do "Principal" e as colunas novas;
  - o insumo, desenhado: o interruptor na ponta, sem `value`, com o estado, e o nome lido com espaço;
  - a ajuda que diz "Ligue".
  - Em `erp-padrao-visual`, o painel passou a levar `ff-painel`.
- **Revisão independente** (subagente só de leitura) em 8791c7f: **aprovado com ressalvas**, sem bloqueante. Conferiu que o formulário manda o mesmo de antes (nome, tipo, valor, marcado), a recuperação do Novo insumo (decisão 529), a seleção em massa e as ações dos insumos, o interruptor por toque e teclado, as cores forçadas, o contraste, o computador e a rolagem lateral. Rodou 12 mutantes.
  - Duas regressões importantes: o nome do interruptor do insumo colado para o leitor de tela e as fichas com ações espremidas abaixo de 360 px.
  - Menores: a regra de foco do interruptor que nunca valia, o "Principal" sobre a borda do painel, o separador fora do começo do texto, a seta antes dos botões, o nome dos insumos mais cortado, a seta com cores forçadas, lacunas de teste e a ajuda que dizia "Marque".
  - Todos tratados no commit seguinte.
- **Confirmação** (o mesmo revisor) em 61b2299: **aprovado com ressalvas**, sem bloqueante. Os 10 itens conferem no navegador, e os mutantes que sobreviviam agora falham nos testes. Três menores ficaram para o primeiro commit da fatia seguinte: a palavra partida nos insumos a 320 px com a caixa de marcar, o texto sobre o nome que quebra (não valia para as notas) e as mensagens que ainda falavam em desmarcar.
- **Navegador, portão completo local, CI e revisão independente:** ficam no PR e na página de evidências.

**Limites:**
- As outras listas com divisórias (detalhes, compras, fornecedores) seguem como estavam; entram quando a tela delas for revista.
- Não testado em Safari/iOS de verdade nem com leitor de tela real (o anúncio de "interruptor, ligado/desligado").
- Nas fichas a 320 px, os nomes longos (38 letras) ocupam 4 linhas.
- Nas fichas, Editar e Remover ficam no fim do item, depois do "CMV por canal": pertencem ao item certo, mas longe do nome.

**Reversão:** reverter os commits desta decisão. Não há migration nem dado.

### 534. 2026-11-19 · Visual da Apple no ERP, fatia A5: as folhas

**Fonte e recorte:** quinta e última fatia do visual da Apple aprovado por Rodolfo em 18/11/2026 (decisões 530 a 533), com o pedido de seguir todas as fases sem nova pergunta. O protótipo mostrava a folha "Novo insumo": no iPhone, presa embaixo e com os cantos arredondados; no Mac, centralizada; nos dois, a barra com o título no centro. Só o diálogo do kit (`Dialogo`) e as regras dele em `tokens.css`. Sem regra, permissão, destino, schema, migration, dado ou infraestrutura; nenhuma tela foi transformada em folha.

1. **Barra das folhas** (diálogo que não é gaveta, como "Imprimir a ficha"):
   - o título no centro, em 17 px/600, na letra do sistema;
   - uma coluna vazia à esquerda, do tamanho do fechar, para o título ficar no meio de verdade (ele quebra em vez de cortar);
   - substitui, nesses diálogos, o título em Gelasio 20 px à esquerda.
2. **Fechar redondo** em todos os diálogos e gavetas: o X num círculo de 30 px no `preenchimento` (sob o ponteiro, o forte e o X na cor do texto), com o alvo de 44 px em volta. As gavetas (menu e ajuda) mantêm o título em Gelasio à esquerda.
3. **Folha no celular** (`sheet`, abaixo de 600 px: a busca ⌘K e a ajuda; no ERP de 10/12 também a escolha da oferta no editor de ofertas iFood da ficha e a confirmação de acesso de Pedidos na cozinha, no Barney):
   - continua presa embaixo, na largura disponível, agora com cantos de 14 px (antes, os 19 px do modal);
   - entra de baixo para cima: opacidade e 28 px, a mesma distância e os mesmos 220 ms da gaveta de lado;
   - fechar continua imediato, sem animação de saída;
   - com movimento reduzido, a regra geral tira a animação.
   - Sem o puxador: a Apple só o põe em folha que muda de altura ou fecha ao arrastar, e as nossas não fazem isso.
4. **Busca ⌘K, o diálogo de título escondido:** fica só o título, para o leitor de tela, sem a barra e sem o fechar. Antes, a barra escondida levava junto um X invisível que recebia o foco: Shift+Tab a partir do campo caía nele. A busca tem o próprio fechar ("Fechar a busca"), e o Escape fecha, como em todo diálogo.
5. **Achados da revisão independente** (em ab4918e), tratados no commit seguinte:
   - a barra centrada voltou a `py-2`: com `py-1.5`, o anel de foco do fechar perdia 1 px em cima, cortado pela borda do diálogo;
   - os títulos (folha e gaveta) usam `focus:outline-none`: o `outline-none` do Tailwind é um contorno transparente que as cores forçadas pintam; sem foco, desenhava uma caixa em volta do título, como se fosse um campo;
   - o cartão de ajuda do prazo do insumo dizia "Marque"; agora diz "Ligue" (o texto dos pontos de ajuda não entra na versão da caixa, então ela não volta com "MUDOU");
   - a hifenização dos insumos ficou abaixo de 340 px e só em palavra de 10 letras ou mais (decisão 533);
   - o teste da folha passou a recortar o bloco do celular pelas chaves e a conferir que fora dele não há a entrada de baixo;
   - o comentário da busca dizia "sem animação ao abrir", e a escala de letras do `system.md` não tinha os 17 px.
6. **O que não muda:** o contrato do diálogo nativo (`showModal`, Escape, clique no fundo, o foco que volta), as gavetas de lado no computador, a janela de módulo e o fundo de bloqueio.

**Verificação:**
- **Testes:**
  - 12 em `tests/erp-folhas-apple.test.ts`: a barra, o título sem contorno fora do foco, a gaveta, o fechar nos dois tipos, o título escondido (sem barra e sem fechar), o contrato do diálogo, a folha só no bloco do celular, os cantos e a entrada, a ordem das regras da ajuda e o contraste do fechar nos dois temas.
  - O contrato de movimento de `erp-padrao-visual` passou a incluir a entrada da folha (`ff-folha`).
  - Com os dois arquivos, 49 passam.
- **Navegador, portão completo local, CI e revisão independente:** ficam no PR e na página de evidências.

**Limites:**
- Não testado em Safari/iOS de verdade.
- As telas que abrem "Novo insumo" e afins seguem como páginas: transformar formulários em folhas mudaria a navegação e o retorno (e a recuperação do Novo insumo, decisão 529), e fica fora deste plano visual.

**Reversão:** reverter os commits desta decisão. Não há migration nem dado.

**Adoção em 10/12/2026:** o rascunho do PR 80 ficou parado desde 20/11. A busca ⌘K sem o fechar invisível (ponto 4) e as ressalvas da A4 entraram antes, no PR 162 (decisão 541). Rodolfo viu as janelas lado a lado, hoje e com as folhas, no celular e no computador, em claro e escuro, e escolheu "Adotar a proposta do PR 80". O resto desta decisão (pontos 1, 2, 3 e 5) foi reaplicado sobre o ERP atual, que já tem a Expansão (decisão 535) e o título escondido sem barra (decisão 541).

- **Também mudam:** as duas folhas que surgiram depois do rascunho, a confirmação de vincular ou remover a oferta no editor de ofertas iFood da ficha e a confirmação de acesso de Pedidos na cozinha (Barney). Ganham a barra centrada, o fechar redondo e, no celular, a entrada de baixo. As propriedades, o foco no título, o Escape, o clique no fundo e o foco que volta não mudaram.
- **Verificação da reaplicação:** os dois arquivos citados acima somam hoje 50 testes, todos aprovados. Suíte sem banco, medida em `81dc1753` (base antiga): 268 arquivos e 5.774 testes aprovados, nenhum pulado; sobre a master de 10/12 (`32196bcb`), 270 arquivos e 5.781 testes, e o portão completo do CI passou na execução 540. Tipos, lint (0 erros) e portão de conteúdo limpos. A revisão independente aprovou com ressalvas de documentação, tratadas aqui, e aprovou de novo a versão final.
- **Limite novo (hipótese, sem teste em iPhone):** pelo que se sabe, o Safari não aplica `hyphenate-limit-chars`. Abaixo de 340 px, no iPhone, a lista de insumos deve ficar com a hifenização comum, sem o mínimo de 10 letras. Não quebra a linha nem esconde texto.

### 535. 2026-11-24 · Barra de Módulos, Cápsula e Expansão: a primeira fatia da navegação e do cabeçalho responsivos

**Fonte e recorte:** prévia final aprovada por Rodolfo em 23/11/2026 para a próxima atualização visual do ERP (celular, tablet e desktop), com a Expansão como padrão de abertura de janelas e a Cápsula como destaque entre atalhos. O plano pede uma fatia revisável com cabeçalho, barra e janela de Módulos antes da adoção gradual. O número 534 fica com a fatia A5 (as folhas), que segue num PR próprio de outro executor; esta decisão não toca o diálogo nem as folhas. Sem regra de negócio, permissão, rota, schema, migration ou dado.

1. **Barra de Módulos** (substitui a barra de abas da A3, decisão 532), só no ERP do parceiro, como antes:
   - cinco posições: o botão **Módulos** fixo no centro (quadrado no vermelho de ação, nome na tinta do acento) e quatro atalhos laterais;
   - os atalhos são as quatro primeiras áreas da pessoa que têm tela, na ordem do menu (`atalhosDaBarra`); com menos de quatro, o Início entra primeiro, e o Módulos não sai do centro (`colunaDoAtalho`);
   - os ícones guardam o desenho e a cor da área sempre; o nome da área atual fica em 600 na cor do texto, com `aria-current`;
   - abaixo de 900 px, onde não há menu lateral: no celular em largura cheia; no tablet (640 a 899 px), flutuante no centro, 12 px acima do pé, sem `transform` (a janela que mora nela é fixa na tela);
   - o "Mais" saiu: o menu inteiro continua na gaveta do botão de menu do topo, e o Início fica no logotipo e na janela de Módulos;
   - as cinco posições vêm no HTML na ordem da tela (a ordem do Tab), todas na primeira linha da grade.
2. **Cápsula:** um único fundo arredondado, no tom da área (16 % sobre o painel), que desliza de coluna em coluna (`transform` e opacidade, 220 ms). Módulos não recebe a Cápsula nem o estado da seção; fora dos atalhos, ela some. Borda transparente para aparecer nas cores forçadas; com movimento reduzido, troca na hora.
3. **Janela de Módulos** (`JanelaDeModulos`): abre acima da barra, com título, fechar, "Buscar módulo" e a grade compacta das áreas (o Início, as áreas com tela e, separado, o "Em breve" como texto): duas colunas no celular, três no tablet. Mesmo comportamento do painel do seletor: não bloqueia a página, Escape e o fechar devolvem o foco ao botão, toque fora e o foco que sai fecham, trocar de tela fecha. A busca usa nome, resumo, função e os sinônimos das abas (`filtrarModulos`), e a barra continua à vista com ela em foco (`data-mantem-barra`). Nome curto no bloco (`nomeCurtoDoModulo`: o inteiro até 14 letras, senão a primeira palavra), o inteiro no nome acessível.
4. **Expansão** (`ff-expansao`): a janela nasce do centro do botão que a abriu (escala 0,3 → 1 e opacidade, a curva e os 220 ms das camadas), com a origem medida antes da pintura. Nesta fatia: a janela de Módulos e a grade do seletor de áreas do menu (`Popover` com `expansao`). Fechar continua imediato; com movimento reduzido, abre direto.
5. **Cabeçalho:**
   - **FlowFoods numa linha só**, como na prévia (pedido de Rodolfo em 24/11/2026: "não deve estar quebrado"), com BARNEY OS logo abaixo, alinhado à esquerda (6 px). As duas palavras saem da MESMA imagem oficial transparente, recortadas pelo CSS (cada uma numa janela do tamanho dela) e postas lado a lado, alinhadas pela base: nenhum arquivo novo e nenhum pixel redesenhado. Altura da palavra: 20 px no celular, 24 px a partir de 640 px. No desktop com o menu aberto, o conjunto continua centrado sobre a coluna lateral. Substitui a logo empilhada de 96 px com BARNEY OS 18 px abaixo; o cabeçalho cai de 178 para 124 px no celular e de 124 para 78 px no tablet e no desktop;
   - celular (abaixo de 640 px): FlowFoods + BARNEY OS e a foto na primeira linha; na segunda, uma faixa única com o nome e a seta, que abre o mesmo seletor. **Sem a logo da marca, sem iniciais e sem lugar guardado para ela**; o cadastro da logo não muda;
   - tablet e desktop: a logo cadastrada **ao lado** do nome, numa pílula no centro do cabeçalho (caixa de 72 × 36 px, imagem inteira, sem filtro). Substitui a área de 128 × 64 px acima do nome.

**Verificação:**
- **Testes:** `tests/erp-abas-celular.test.ts` reescrito para a barra nova (atalhos, colunas, Cápsula, janela, onde aparece, contraste sobre o material e sobre a Cápsula em toda a paleta, nos dois temas); `erp-padrao-visual` ganhou a Expansão no contrato de movimento.
- **Navegador (local, Chromium, banco e conta sintéticos):** 320, 390, 768, 1024 e 1440 px, claro e escuro; a logo em uma linha, com a versão certa em cada tema, as duas palavras na mesma altura e as imagens carregadas; sem rolagem lateral; Cápsula centrada no atalho e deslizando ao trocar de área; janela acima da barra e dentro da tela; Escape devolve o foco; toque fora fecha; a busca acha "Faturamento" por "fin" sem esconder a barra; movimento reduzido sem animação. O QA achou e corrigiu o Módulos caindo para uma segunda linha da grade, fora da tela.

**Limites e o que fica para as próximas fatias:**
- Não testado em Safari/iPhone físico nem com leitor de tela real; teclado do iOS sobre a busca da janela a conferir no aparelho.
- "Editar barra" (escolher e reordenar os quatro atalhos, salvo no perfil), o atalho "Trocar logo da marca" no seletor e o botão vermelho "Módulos" no menu lateral do desktop ainda não existem: a janela não mostra link sem destino.
- A Expansão está em duas janelas; as outras seguem com a entrada padrão até serem migradas.
- O rótulo "Grupo ativo" da prévia não foi escrito: o seletor escolhe a MARCA do cabeçalho, e chamar de grupo seria outro dado.

**Reversão:** reverter os commits desta decisão. Não há migration nem dado.

### 536. 2026-11-24 · Barra e cabeçalho, segunda fatia: "Editar barra" e "Trocar logo da marca"

**Fonte e recorte:** a mesma prévia final aprovada por Rodolfo em 23/11/2026 (decisão 535), nos itens que ficaram para depois: "Módulos → Editar barra" (substituir ou reordenar os quatro atalhos laterais, salvar no perfil ou cancelar sem efeito, revalidando contexto e permissões no servidor) e o atalho "Trocar logo da marca" no seletor, separado da troca, reusando o fluxo de Identidade visual e as permissões existentes. Pedido de Rodolfo em 24/11/2026: seguir com o plano. Uma migration ADITIVA (tabela nova de credencial); nenhuma regra de negócio, rota ou permissão nova.

1. **Editar barra** (rodapé da janela de Módulos, só no ERP do parceiro):
   - um seletor por posição, da esquerda para a direita ("1º atalho · à esquerda do Módulos"); trocar o que está num seletor substitui, escolher em outra posição o que já está numa reordena; a repetição é dita e trava o salvar;
   - "Voltar ao padrão" só preenche os seletores; nada grava até "Salvar barra"; "Cancelar" volta à grade sem efeito; o foco vai ao 1º seletor ao abrir e volta ao "Editar barra" ao sair;
   - as opções são o Início e as áreas com tela do menu da pessoa (`opcoesDaBarra`): o "Em breve" nunca entra;
   - a barra mostra a escolha salva que ainda está no menu, sem repetir, e completa com o padrão (`chavesDaBarra`): área que a pessoa perdeu sai sozinha;
   - os seletores da janela ficam na exceção da regra do teclado (`data-mantem-barra`), senão a barra e a janela sumiam ao focar um deles no celular.
2. **Onde a escolha mora:** `AtalhosDaBarraErp`, por VÍNCULO pessoa × parceiro (as áreas mudam de um parceiro para outro, e no aparelho compartilhado a barra é a de quem entrou). Tabela própria, e não coluna no vínculo: mudar a barra não mexe no `atualizadoEm` do vínculo, que a tela da equipe usa. Mesmo modelo da preferência de ajuda (decisão 112): fora do tenant, sem GRANT para `erp_tenant`, só `credenciais.ts` toca, o `prisma` do portal recusa, CHECK de até 4 chaves de até 40 caracteres, apagar o vínculo apaga os atalhos. Lida na mesma chamada que valida a sessão (`validarSessao`, `include`); sem `relationJoins` no Prisma, isso é um SELECT pequeno a mais por requisição (achado da revisão independente: o texto dizia "sem consulta a mais").
3. **Gravação** (`gravarAtalhosDaBarra` + `acaoSalvarAtalhosDaBarra`): quem é a pessoa e o vínculo vêm só do token; a ação recalcula o menu da pessoa (permissões e módulos liberados, como o layout) e só aceita chave dele. Chave fora do menu, repetida, malformada, lista de mais de quatro ou que não é lista recusa o pedido inteiro; lista vazia volta ao padrão. Parceiro suspenso não impede: é a barra da pessoa, não um dado do parceiro.
4. **Trocar logo da marca:** no seletor da marca do cabeçalho, depois das marcas, "Trocar logo da marca · Altera a imagem de X" abre uma janela com o MESMO editor da Identidade visual (prévia, Salvar logo, Cancelar), na rota da marca selecionada. Só aparece para quem pode alterar a logo (`logoBase`: `lojas.gerir` e parceiro desbloqueado, a regra da tela de Lojas); a rota confere de novo. A marca da janela fica presa ao abrir; foto pessoal e outras marcas não mudam; o foco volta ao seletor. No celular a logo continua fora do cabeçalho (decisão 535).
5. **Expansão** no painel do seletor da marca: a segunda janela que já existia a receber o movimento, como pede o plano antes da adoção gradual.

**Verificação:**
- **Testes:** `erp-atalhos-barra.db.test.ts` (Postgres real: padrão sem linha; vale para a pessoa no parceiro e em outro aparelho, não para outra pessoa nem para ela em outro parceiro; recusas sem gravar pela metade; lista vazia; sem sessão; CHECK; cascata; portal e `erp_tenant`), `erp-atalhos-barra-acao.test.ts` (o permitido sai do menu real, nunca o "Em breve"), `erp-abas-celular` (escolha, opções, padrão, rótulos, editor) e `erp-cabecalho-identidade`/`erp-cabecalho-linha` (quem vê o atalho da logo, o mesmo editor, a Expansão).
- **Navegador (local, Chromium, banco e conta sintéticos):** editar, repetir (alerta e salvar travado), cancelar sem efeito, salvar, recarregar e continuar, voltar ao padrão; trocar a logo com prévia e ver a nova no cabeçalho do desktop, sem ela no celular.

**Limites:**
- Não testado em Safari/iPhone físico nem com leitor de tela real.
- O botão vermelho "Módulos" no menu lateral do desktop (prévia) não entrou: ele trocaria o seletor de área, que hoje diz em que área a pessoa está, e isso é decisão de navegação, não de estilo.
- O nível 1 (`/rodolfo`) não tem a barra; o "Editar barra" é só do ERP do parceiro.

**Reversão:** reverter os commits desta decisão; a migration é aditiva (a tabela pode ficar sem uso ou ser apagada por uma migration própria).

### 537. 2026-11-24 · Barra e cabeçalho, terceira fatia: a janela de Módulos no desktop e a Expansão na barra do topo

**Fonte e recorte:** o formato desktop da prévia final aprovada em 23/11/2026 ("Um modal, três formatos": no computador, "menu lateral · modal central na área de trabalho", quatro colunas) e o passo seguinte do movimento padrão ("depois reutilizar a mesma regra nos componentes compartilhados e migrar as demais janelas por partes"). Pedido de Rodolfo em 24/11/2026: executar as recomendações e continuar o plano. Sem regra, permissão, rota, schema, migration ou dado.

1. **Janela central no computador:** o seletor de área da lateral (a partir de 900 px) abre a MESMA janela de Módulos da barra do celular, no formato `central`: entre o fim da lateral e a borda direita, 16 px abaixo da barra presa do topo (as duas medidas ao abrir, inclusive com a página rolada e o menu recolhido), até 760 px, quatro colunas, busca e sem "Editar barra" (no computador não há barra).
   - Ela vai para o fim do `.ff-app` (portal): dentro da lateral, a barra presa do topo, que vem depois no HTML com a mesma camada, passaria por cima. Por isso o foco entra na busca ao abrir (no computador não há teclado virtual a abrir).
   - Mesmo comportamento de antes: não bloqueia a página, Escape devolve o foco ao seletor, clique fora e o foco que sai fecham, trocar de tela fecha.
   - O seletor continua dizendo em que área a pessoa está. O botão vermelho "Módulos" da prévia, que tomaria o lugar dele, fica para decisão de Rodolfo.
   - A gaveta do celular segue com o painel preso ao seletor (o celular abre Módulos pela barra).
2. **Expansão nos painéis da barra do topo:** visão, parceiro, notificações, conta e os níveis da trilha ("…") passam a nascer do botão. O `Popover` fixo também calcula a origem (da posição que ele mesmo calcula para o painel).

**Verificação:** testes em `erp-abas-celular` (formato central, portal, foco, só a lateral abre a central) e `erp-padrao-visual` (todo `Popover` do shell usa a Expansão; a origem do fixo). Navegador local (Chromium, banco e conta sintéticos) a 900, 1024, 1280 (menu recolhido) e 1440 px, claro e escuro: à direita da lateral, centrada na área, abaixo da barra com a página rolada, dentro da tela, quatro colunas, foco na busca, Escape devolve ao seletor, escolher uma área navega e fecha; conta e notificações com a Expansão; sem erros de página.

**Limites:** não testado em Safari/iPhone físico nem com leitor de tela real. As folhas e gavetas (`Dialogo`) ficam com a entrada de hoje: a A5 (PR #80) está mexendo nelas.

**Reversão:** reverter os commits desta decisão. Não há migration nem dado.

**Revisão independente** (revisor só de leitura, sobre 46543e6..3320628): **aprovado com ressalvas**, sem bloqueante e sem problema de segurança, dados ou migration. Tratados no commit seguinte:
- **Importantes:** (1) o bloco e o atalho Início tinham nome visível "Início" e nome acessível "Áreas da Rede" (WCAG 2.5.3): agora os dois são "Início", também no editor; (2) a janela central perdeu o teclado do painel: as setas voltaram (a regra mora em `grade-teclado.ts`, a mesma do seletor) e o Tab que sai pelas pontas fecha a janela e segue como seguiria se ela estivesse logo depois do seletor (antes, o foco saía do documento e a janela ficava aberta); (3) "Salvar barra" sem `try/finally` prendia o editor em "Salvando…" numa falha de rede: agora diz o erro e devolve os controles.
- **Menores:** "Voltar ao padrão" grava lista vazia (a pessoa segue o padrão quando o menu mudar); o "Em breve" mostra o nome inteiro (dois "Pedidos…" ficavam iguais); entre 640 e 899 px a coluna do meio do cabeçalho encolhe para 240 px (a 640 px a palavra FlowFoods entrava 15 px sob a pílula); no nível 1 a janela "Trocar logo" guarda a rota e o parceiro e não some quando o layout recarrega ao salvar; `--ff-lateral` (a COR da lateral) deixou de ser reaproveitado como medida (`--ff-fim-da-lateral`); as regiões de estado ficam montadas e só o texto muda; com toque (tablet deitado acima de 900 px) o foco vai para o título, não para a busca; a gravação recusa se a sessão trocou de parceiro entre o menu conferido e a escrita; `system.md` atualizado.
- **Confirmação** (o mesmo revisor, em f737bf2): **aprovado**, os 12 itens resolvidos e nenhum problema novo de peso. Duas ressalvas pequenas de foco, tratadas no commit seguinte: Shift+Tab a partir do título da janela central (foco inicial com toque) não era interceptado; e, no nível 1, ao fechar a janela "Trocar logo" depois de salvar, o foco ia para o `body` (o seletor é desenhado de novo na recarga): o `voltarPara` agora procura o seletor que estiver na tela.

### 538. 2026-11-25 · Faturamento do mês: sem lançamento, zero declarado e "não vende" são três coisas diferentes

**Fonte e recorte:** proposta P-01 da "Rodada 25/11" do plano (02 · Fases, módulos e sequência), aprovada por Rodolfo em 25/11/2026. Ela vem do QA da mesma data, com Playwright, banco descartável e dados sintéticos. O dia, o Início e o DRE já separavam os casos. A tela do mês, não: loja sem nenhum lançamento mostrava "R$ 0,00" nos cartões, e o canal com "Não vendeu" aparecia igual ao canal em branco ("—" por canal, "R$ 0,00" na linha Rede). A regra do piloto Analytics ("R$ 0 só quando o dia foi coletado e validado com zero; Sem dados sem cobertura") pede a distinção antes da prévia no RP. Muda só a exibição: o dado, a soma, a falta e o cálculo continuam os mesmos.

1. **A regra (pura, `faturamento-cobertura.ts`):** um lançamento é um canal num dia, humano ou da integração; "Não vendeu" conta, porque é zero declarado. Para a loja e para a rede, a regra conta os lançamentos por canal e diz se o canal é vendido (na rede, se alguma loja ativa o vende). Com lançamento, vale o número, e o zero declarado mostra R$ 0,00. Sem lançamento, o canal que a loja vende mostra "sem lançamento" e o que ela não vende mostra "não vende".
2. **Cartões:** sem lançamento nenhum no recorte, Faturamento, Pedidos e Clientes mostram "Sem dados" ("nenhum lançamento neste mês"; "sem lançamento"). Com falta, o total diz "Parcial · N lançamentos faltando". Na rede, acrescenta "· N lojas ainda sem lançamento": só a loja ativa que nunca lançou, porque a falta só conta a partir do 1º lançamento e essa loja não aparecia em lugar nenhum. A loja que já lançou alguma vez fica nas faltas, sem contar duas vezes, e o mês anterior ao 1º lançamento não fica "incompleto". A frase quebra a linha em vez de ser cortada.
3. **Por canal, Por loja (tabela e cartões do celular) e linha Rede:** as mesmas palavras. Sem lançamento, pedidos, clientes e ticket mostram "—", não zero.
4. **Cartões em duas colunas até 1279 px** (antes eram quatro a partir de 1024 px). Ao lado do menu, a 1024 px, o valor do Faturamento era cortado ("R$ 1.250,…"). Defeito anterior, achado no mesmo QA.

**Verificação:** 15 testes novos em `erp-faturamento-mes-estados-ui` (11 na primeira versão e 4 da revisão) (regra e tela da loja e da rede: loja sem nada, o dia do QA com Loja, "Não vendeu" e iFood em branco, loja só com "Não vendeu", rede mista e rede vazia). Os 7 de tela falham na versão anterior. QA no navegador (Chromium, banco e contas sintéticos) a 390, 820, 1024, 1180, 1280 e 1440 px, claro e escuro: estados certos, nenhum valor cortado, sem rolagem lateral.

**Limites:** não testado em Safari/iPhone físico nem com leitor de tela real. Fica como estava o calendário de uma loja, que já separava o dia (o "—" do dia sem lançamento tem rótulo acessível "sem lançamento"). A origem do número (fonte, atualização e cobertura por indicador) é a P-02.

**Reversão:** reverter os commits desta decisão. Não há migration nem dado.

**Revisão** (passada de revisão de código sobre e7d7368..d7503f8, sem subagente independente): dois achados, tratados no commit seguinte. Loja desativada sem lançamento deixou de contar em "lojas sem lançamento" (mesma regra da falta; teste novo). O detalhe do cartão Clientes também quebra a linha em vez de ser cortado (defeito anterior).

**Revisão independente** (revisor só de leitura, sobre e7d7368..ac6d2a0): **aprovado com ressalvas**, sem bloqueante. A cobertura conta os mesmos grãos que `obterMes` soma, então nenhum valor real vira "sem lançamento". Tratados no commit seguinte: (importante) "lojas sem lançamento" contava a loja que começou depois do mês e repetia a loja já presente nas faltas; agora só conta a que nunca lançou ("ainda sem lançamento"). (menor) Na linha Rede, "vende" passou a valer só para lojas ativas. (menor) Testes com grão da integração, inclusive com zero. Ficam como estavam: "Sem dado" (lançamento sem clientes) e "Sem dados" (nenhum lançamento) diferem por uma letra, mas o texto de baixo distingue os dois; o "—" das colunas sem número segue o padrão da tela, e a primeira célula da linha diz "sem lançamento"; a 1280 px, com quatro colunas, um total de rede de 7 dígitos ainda pode ser cortado (defeito anterior a esta decisão).
- **Confirmação** (o mesmo revisor, em 2d5cbdf): **aprovado**. Achados 1, 3 e 5 resolvidos, e a entrada fiel ao código e aos testes (89 testes nos quatro arquivos de faturamento, eslint limpo). O revisor concordou em manter os demais como limites.

### 539. 2026-11-25 · Reorganização do RP: Ficha Técnica, Insumos no Estoque e Integração como área própria

**Fonte e recorte:** decisão "RP · Reorganização prioritária dos módulos", aprovada por Rodolfo em 25/11/2026 (02 · Fases, módulos e sequência). É mudança de nome e de navegação: nenhuma rota, permissão, liberação, dado, custo ou cálculo muda. Menu, hub, ⌘K, janela de Módulos, barra de Módulos e trilha saem de `modulos.ts` e acompanham sozinhos.

1. **Ficha Técnica:** a área "Cadastros e Cardápio" passa a se chamar Ficha Técnica, com Fichas técnicas e Precificação e as ações Nova ficha e Importar planilha. Ganha o ícone e a cor das fichas, que as telas de ficha já usavam. A chave interna continua `cadastros`, porque a barra de Módulos guarda a escolha por chave (decisão 536): quem já tinha a área na barra não perde o atalho. Duas consequências: o atalho salvo passa a abrir Fichas técnicas (`/fichas`), não mais Insumos; e quem vê insumos mas não vê fichas nem preços deixa de ter a área, e o atalho sai sozinho da barra (a vaga volta ao padrão). "Cadastros" e "Cardápio" continuam achando a área na busca.
2. **Insumos no Estoque:** a aba Insumos e a ação Novo insumo passam para Estoque e Movimentações, num grupo próprio depois das Movimentações (antes dos Relatórios). Categorias, classificação, embalagens, detalhe, edição e remoção seguem nas mesmas rotas (`/insumos/...`) e com as mesmas permissões ("ver insumos", "editar insumos"). A entrada do Estoque não muda para nenhum perfil que já o via: Visão geral para quem vê o estoque; Requisições ou Divergências para quem só pede, atende ou ajusta. Quem não via nada do Estoque e vê insumos passa a entrar pelos Insumos. A ficha continua lendo os mesmos insumos e custos, do mesmo cadastro: nada foi copiado, recadastrado ou recalculado. O cabeçalho das telas de insumo passa a usar a cor do Estoque.
3. **Integração como área própria:** a aba Integrações sai de Rede e Equipe e vira a área Integração no menu principal, antes de Rede e Equipe, abrindo direto a Central (no /erp, a tela só leitura do parceiro; no nível 1, a rota do espelho continua levando à Central do parceiro). A área exige o mesmo que a aba exigia: "ver integrações" e o módulo Integração liberado para o parceiro (decisão 491). Sem as duas, ela não aparece. Estar no menu não liga nenhuma API: autorização, ativação e validação continuam por loja e por API. A área ganhou cor própria (`#6E56CF`, regra de 29/10: uma cor por módulo), que passa nas réguas de contraste dos dois temas. No menu, o grupo tem o mesmo nome da aba (Integrações), para não repetir o cabeçalho. Rede e Equipe fica com Lojas e marcas, Equipe, Histórico e Seu acesso (no nível 1, Cadastro do parceiro e Custo médio por loja no lugar de Seu acesso). A janela de módulo (piloto do nível 1: Lojas, Equipe e Histórico) não muda.
4. **Ajuda:** as entradas de Insumos passam a pertencer ao Estoque e as de Integrações à Integração (a área só agrupa; o texto e a versão não mudaram, então o lock da ajuda não muda).

**Limites:** quem não tem o módulo Integração liberado continua sem a área. Mostrar a Central também a quem ainda não tem nenhuma API liberada, com os estados Previsto, Demonstração, Disponível e Pausado, é a P-03 da "Rodada 25/11", fora deste recorte. Os nomes do mapa `docs/NAVEGACAO.md` foram atualizados só na fotografia do estado atual; a proposta de 24/10 ficou como histórico.

**Reversão:** reverter os commits desta decisão. Não há migration nem dado; os atalhos salvos na barra continuam válidos nos dois sentidos.

**Verificação:** testes de navegação, shell, barra, busca, janela, ajuda e visual atualizados para a estrutura nova, com casos novos: entrada do Estoque por perfil, Integração só com "ver integrações" e módulo liberado (menu, barra e ação "Salvar barra"), hub do nível 1 com oito áreas, nome antigo na busca e contraste da cor nova nos dois temas. Suíte inteira com PostgreSQL 16 local (três perfis e migrations): 381 arquivos e 6.764 testes, sem falha e sem skip, antes da revisão; lint sem erros, tipos, portão de conteúdo e contexto IA aprovados.

**Revisão independente** (revisor só de leitura, sobre b0b2380..51fcf3a): **aprovado com ressalvas**, sem bloqueante. Tratados no commit seguinte: (importante) a entrada do Estoque mudava para quem tinha "ver insumos" e requisição sem "ver estoque"; os Insumos foram para depois das Movimentações e há teste por perfil. (menor) Esta entrada registra o efeito do atalho salvo e corrige o nível 1 e o nome da janela. (menor) O grupo da Integração tem o nome da aba. (menor) Comentários com o exemplo antigo. (menor) Testes da chave `integracao` na barra e na ação de salvar, do hub do nível 1 com todos os módulos e do catálogo. O revisor concordou com as demais escolhas (chave mantida, liberação, cor, termos de busca e áreas da ajuda). Fica para validar com Rodolfo: na barra do celular a área aparece como "Ficha" (regra da primeira palavra); na grade e no nome acessível, "Ficha Técnica".
- **Confirmação** (o mesmo revisor, em 7bd8f92): **aprovado**. Os seis achados resolvidos, sem achado novo; a sonda de entrada por perfil bate com a base b0b2380 (507 testes nos arquivos de navegação, shell, barra, busca, janela, ajuda e visual; tipos e eslint limpos). Ficam: validar "Ficha" com Rodolfo e o portão completo com banco no SHA final.

**QA no navegador** (Chromium, build de produção local em 7bd8f92, banco descartável com o seed de teste e pessoas sintéticas): 33 checagens aprovadas e nenhum erro de console. Dono com Integração liberada a 1440, 1024 e 820 px (claro) e no celular e a 320 px (escuro): hub e menu na ordem nova; Insumos acende o Estoque, com a trilha "Estoque e Movimentações › Insumos" e o Novo insumo no ar; a ficha sintética mostra os dois insumos e o custo de R$ 7,49 (5,99 + 1,50); a Central abre na área Integração e Rede e Equipe não tem mais a entrada; a barra do celular mostra "Ficha"; sem rolagem lateral. Operador e Gerente sem "ver integrações" não veem a área, e a URL direta volta ao Início ("sem acesso"); o Operador continua sem Novo insumo. Dono de outro parceiro sem o módulo: sem a área, a URL direta volta ao hub com o aviso de liberação, e nada da Alfa aparece. Não testado: Safari/iPhone físico, leitor de tela real e o nível 1 no navegador (coberto pelos testes de navegação).

**Decisão de Rodolfo** (25/11/2026, depois da revisão): mantém "Ficha" na barra de Módulos do celular. Na grade e no nome acessível, a área continua "Ficha Técnica". Não muda código.

### 540. 2026-11-25 · Permissões por loja como teste automático no navegador (P-05)

**Fonte e recorte:** proposta P-05 da "Rodada 25/11" (02 · Fases, módulos e sequência), liberada por Rodolfo em 25/11/2026, que também autorizou o Playwright como dependência de teste. Transforma em teste os cenários F e G do QA de 25/11 (feitos à mão, todos aprovados) e acrescenta o perfil próprio, a impressão e a exportação. Só teste e portão: nenhuma tela, regra, permissão, rota ou dado do ERP muda.

1. **Ferramenta:** `@playwright/test` 1.63.0 exato, só em `devDependencies`. Não entra no bundle do app; entra na imagem, como as demais `devDependencies` (o `npm ci` do Dockerfile as instala e o worker usa `tsx`): cerca de 19 MB do pacote, sem os navegadores. `scripts/e2e-semear.ts` também vai na imagem, protegido pela trava de banco local. Configuração em `playwright.config.ts`; testes em `e2e/`; estado local (massa, sessões e capturas de falha) em `e2e/.estado/`, fora do Git.
2. **Massa sintética** (`npm run e2e:semear`: o seed de teste e `scripts/e2e-semear.ts`): só em banco local (localhost), idempotente. Quatro perfis: Dono da Alfa, Gerente da Alfa só na loja Vila da Penha, Operador da Casa Beta (outro parceiro) e um perfil próprio da Alfa com só "ver insumos" e "ver fichas". Uma ficha na Alfa e uma nota de compra em cada loja da Alfa e na Beta, com valores que não existem na massa base. A Integração fica liberada só neste banco sintético e só para a Alfa, para a URL direta provar a trava da permissão, e não a do módulo. Senhas e e-mails são fixtures públicas.
3. **Cenários** (15, cada um nas três larguras do QA: celular 390, tablet 820 e desktop 1440): Gerente entra já na loja, sem o botão de troca de visão e sem a outra loja no HTML da página (inclui os dados que o servidor manda para os componentes); Equipe e Integrações pela URL voltam ao Início por falta de permissão; a tela e a planilha de compras só trazem a loja dele, mesmo pedindo a outra pela URL; imprime a ficha. Operador de outro parceiro só vê os insumos dele; o insumo e a impressão da ficha da Alfa pela URL dão 404 sem o nome no corpo da resposta; Faturamento, DRE, Equipe e Integrações voltam ao Início; sem "ver compras", a planilha dá 403, e a do estoque é a da loja dele, sem nada da Alfa. Perfil próprio abre insumos e fichas e imprime; compras, estoque, faturamento, equipe e "novo insumo" voltam ao Início; as planilhas dão 403. Dono, controle positivo: tem o botão de troca de visão (com a outra loja), abre a Central de Integrações, a planilha da rede traz as duas lojas e nada da Beta, e o insumo da Beta pela URL dá 404. Sem sessão: nenhuma tela; a planilha nem chega à rota (307 para o login). Toda recusa é conferida na primeira resposta do servidor (redirecionamento para o Início com o motivo exato, que nestes cenários é sempre `sem-acesso`) e depois no navegador. O caso `sem-modulo` (permissão sem o módulo liberado) não é coberto. Toda tela aberta é conferida sem rolagem lateral. Só leitura: nenhum teste grava dado.
4. **Sessões:** cada perfil entra uma vez pela tela de login real (`e2e/preparar.ts`) e a sessão é reaproveitada nas três larguras: o limite de tentativas de login continua valendo de verdade. Sem nova tentativa automática nem paralelismo.
5. **Portão:** no job do portão (`deploy.yml`), depois do build e das fontes, instala o Chromium, semeia a massa no mesmo Postgres descartável e roda os testes contra `next start`. Uma falha bloqueia o deploy, que depende do job. `AGENTS.md` cita o novo passo.

**Observações do teste (não são defeito):** o filtro "Fornecedor" do relatório de compras lista o cadastro de fornecedores do parceiro inteiro, inclusive para o Gerente de uma loja, porque fornecedor é do parceiro, não da loja; as linhas e a planilha seguem só a loja dele, e o teste confere as linhas (o valor de cada nota). "Rede Completa" aparece para todos no texto de ajuda do Início, por isso a ausência do seletor é conferida pelo botão. Sem planilha da rota sem sessão: o servidor manda para o login antes (307). A planilha de consumo da Beta não tem linhas de insumo, porque a loja sintética não tem estoque aberto; o teste confere a loja dela.

**Limites:** o app do teste usa a conexão de superusuário do banco descartável, como o restante do portão; a RLS forçada continua coberta pelos testes de banco nos três perfis. No portão, a massa entra depois da suíte com banco, no mesmo Postgres; localmente, a simulação foi num banco novo. Não cobre Barney/nível 1, Safari/iPhone físico, leitor de tela, temas, a P-04 (página "sem acesso" dentro do ERP) nem dados reais.

**Reversão:** reverter os commits desta decisão (tira o passo do portão, os testes e a dependência). Não há migration nem dado.

**Verificação:** 45/45 local (15 cenários × 3 larguras) contra o build de produção e PostgreSQL 16 local, com a massa semeada duas vezes (idempotente) e `CI=true` (servidor iniciado pelo próprio Playwright). Checagem negativa: com o Gerente de uma loja trocado pelo Dono, falham os três testes de acesso do cenário F (seletor e outra loja, URL de Equipe e Integrações, compras); a impressão segue passando, como deve. Contrato de deploy 43/43, `ai:check`, `ai:test` 22/22, tipos e portão de conteúdo limpos.

**Revisão independente** (revisor só de leitura, sobre e1a56e4..afc8674): **aprovado com ressalvas**, sem bloqueante. Tratados no commit seguinte: (importante) a ausência do seletor e da outra loja era conferida só no texto visível; agora pelo botão e pelo HTML, com o Dono como controle positivo. (importante) Integrações voltava ao Início pelo módulo não liberado, o que esconderia a falta da permissão; agora o módulo está liberado na massa da Alfa e a recusa exige `sem-acesso`. (menor) Controle positivo na planilha da Beta; valores das notas que não existem na massa base; recusa conferida na primeira resposta; o corpo da resposta nas negativas de "não revela"; esta entrada corrigida quanto à imagem.
- **Confirmação** (o mesmo revisor, em ae900bb): **aprovado**, sem achado novo bloqueante. Ressalvas menores: o caso `sem-modulo` não é coberto (texto e comentário ajustados); duas negativas de lista ainda leem só o texto visível (risco baixo, a consulta já sai filtrada pelo parceiro); um banco local semeado pela versão anterior mantém os valores antigos das notas até ser recriado (o CI usa banco novo). O resultado do portão no SHA final, com a primeira execução real destes testes no CI, fica no PR 92 e no registro 03 do Notion.

### 541. 2026-12-10 · Busca ⌘K sem fechar invisível no Tab; o que se aproveita do rascunho da A5

**Contexto:** o rascunho do PR 80 (fatia A5, decisão 534: as folhas da Apple) ficou parado desde 20/11 e conflita com o padrão visual aprovado em 23/11 (decisões 535 a 537). A Fila pede comparar com a interface atual e manter só o que ainda faz falta.

**Decisão:** entram já, sem mudar o visual, duas correções do rascunho que não dependem das folhas: (1) o diálogo de título escondido (só a busca ⌘K usa) deixa de renderizar a barra em `sr-only`; fica só o título, para o leitor de tela. O "Fechar" daquela barra seguia na ordem do Tab: Shift+Tab a partir do campo caía num botão invisível. A busca tem o próprio "Fechar a busca", e o Escape fecha. (2) As ressalvas da confirmação da A4 (hífen nos insumos abaixo de 360 px e "ligue/desligue" nas mensagens dos interruptores), trazidas do commit 95559043. A barra das folhas, o fechar redondo e a folha que sobe de baixo (o resto da 534) continuam no rascunho, à espera da decisão visual de Rodolfo. Rodolfo escolheu adotá-las no mesmo dia; ver a nota de adoção na decisão 534.

**Sem** regra de negócio, permissão, rota, schema, migration ou dado. Teste: `tests/erp-dialogo-titulo-escondido.test.ts`; sem a correção, ele falha.

### 542. 2026-12-10 · O build confere os tipos do código da imagem; os testes ficam no passo de tipos

**Contexto:** em 10/12 o "Build de produção" do portão falhou duas vezes, na master `0e3c4fa9` (execução 535, merge do PR 161) e no PR 162 (execução 536). O Next compilou e, ao conferir os tipos, estourou a memória: "JavaScript heap out of memory" perto do limite de 6 GB do `scripts/build.mjs`. Os builds anteriores passaram (o TypeScript levou de 106 s a 118 s), e o passo "Tipos" da execução 535 também passou. Nesta máquina, o mesmo build passou, mas com pico de 6,46 GB de memória residente: o portão estava no limite e passava ou não por variação.

**Causa:** o `next build` usava o `tsconfig.json`, que inclui `**/*.ts`: além do app, os 444 arquivos de `tests/` e `e2e/`. A imagem de produção não tem esses arquivos (o `.dockerignore` os deixa fora), então lá o build já conferia só o app. O portão conferia os testes duas vezes: no passo "Tipos" e de novo dentro do build.

**Decisão:**
1. `tsconfig.build.json` herda tudo do `tsconfig.json` e acrescenta só `tests` e `e2e` ao `exclude`.
2. `next.config.js` aponta o build para ele (`typescript.tsconfigPath`). O build do portão passa a conferir o mesmo código que o build da imagem.
3. O `npm run typecheck` continua com o `tsconfig.json` inteiro e roda antes do build no portão: os testes continuam com tipos conferidos.
4. O limite de 6 GB do build não muda: é o mesmo do build da imagem, no servidor de produção.
5. O passo "Tipos" sobe de 6 GB para 8 GB (`npm run typecheck`). Medido nesta máquina, o programa inteiro (3.070 arquivos, 5,8 milhões de tipos e 28,5 milhões de instanciações) estourou os 6 GB e, com folga, usou 6,67 GB; no runner, passou com 6 GB nas execuções 535 e 537, também no limite. O app sozinho usa 2,0 GB (1,0 milhão de tipos, 4,5 milhões de instanciações). O peso dos testes está espalhado: cada teste com banco custa de 0,5 s a 0,9 s de conferência, pelos tipos do Prisma, sem um arquivo que destoe. O runner do repositório (público, `ubuntu-latest`) tem 16 GB sem custo; o passo só roda no portão e na máquina de quem desenvolve, nunca no servidor. Revisa a decisão 354 só no valor.

**Medido nesta máquina** (4 núcleos, mesmo limite de 6 GB, `.next` apagado antes, uma rodada de cada): antes, pico de 6,46 GB de memória residente e TypeScript em 2,6 min; depois, pico de 2,75 GB e TypeScript em 45 s. O build passou nas duas e o Next não reescreveu nenhum tsconfig. No runner do GitHub, o efeito fica medido no portão do PR.

**Sem** regra de negócio, permissão, rota, schema, migration ou dado. O editor continua lendo o `tsconfig.json`.

**Teste:** `tests/build-tsconfig.test.ts` confere o apontamento do `next.config.js`, que o build só deixa de fora `tests/` e `e2e/`, que eles também ficam fora da imagem e que o passo de tipos usa o `tsconfig.json` inteiro, com 8 GB, antes do build.

**Manutenção:** como o `tsconfig.build.json` tem `extends`, o Next não acrescenta mais sozinho globs novos ao `include` (como fez com `.next/dev/types`). Um glob novo vai à mão nos dois arquivos; o teste exige que o `include` seja igual (revisão independente de 10/12).

**Reversão:** reverter o commit desta decisão.

### 543. 2026-12-10 · Sem caixa nas cores forçadas em título, aviso e painel que recebem foco por programa

**Contexto:** a revisão independente da A5 (decisão 534) apontou, fora do escopo dela, títulos com `tabIndex={-1}` e `outline-none` sempre ligado. No Tailwind 3.4, `outline-none` é `outline: 2px solid transparent`. No modo de cores forçadas (alto contraste do Windows), o navegador pinta esse contorno: aparece uma caixa em volta do elemento mesmo sem foco, como se fosse um campo. Rodolfo pediu a correção nesta sessão.

**Decisão:** nos elementos que só recebem foco por programa (título, aviso, painel), `outline-none` vira `focus:outline-none`. Sem foco, não há contorno; com foco, nas cores forçadas, o contorno aparece como indicador de foco. Campos e botões ficam como estão: têm o anel de foco próprio.

**Onde (11):** título do diálogo (`ui/Dialogo.tsx`); nome da janela de Módulos (`shell/JanelaDeModulo.tsx`); título do cartão de ajuda (`shell/pontos.tsx`); painéis de categorias dos insumos e de classificação das fichas; confirmação da ligação na conferência de compras; aviso de lotes gerados na produção; alerta da impressão da ficha; seção de preço e CMV por canal; e, no Barney, o aviso de feito e a resposta dos formulários de integrações.

**Verificação:** no Chromium, com uma página mínima e o CSS do Tailwind do projeto, com cores forçadas: `outline-none` sem foco teve contorno `solid` preto de 2 px; `focus:outline-none` sem foco, `none`; com foco, contorno pintado. Sem cores forçadas, nenhuma diferença visível. `tests/erp-contorno-cores-forcadas.test.ts` varre `src/` pela árvore do TypeScript e falha se um elemento com `tabIndex={-1}` que não é campo, botão nem link tiver `outline-none` sempre ligado; com `pontos.tsx` de volta ao antigo, ele falha. `erp-producao-lista-telas.db` passou a esperar a classe nova.

**Limite:** não testado no Windows com alto contraste de verdade, nem com leitor de tela.

**Ressalvas da revisão independente (10/12), tratadas no PR seguinte:** o gráfico de colunas (`ui/grafico-colunas.tsx`, um `svg` com `tabIndex={0}` e `role="img"`) tinha o mesmo contorno sempre ligado e passou a `focus:outline-none`, mantendo o anel do `focus-visible`. O teste passou a olhar todo `tabIndex` (não só `-1`) e a contar também variantes como `md:outline-none` e `dark:outline-none`; só a variante de foco (`focus:`, `focus-visible:`, `focus-within:`) libera. Limites que ficam: `className` vindo de variável e `tabindex` posto por `setAttribute` (hoje sem `outline-none`).

**Sem** regra de negócio, permissão, rota, texto, schema, migration ou dado.

**Reversão:** reverter o commit desta decisão.

### 544. 2026-12-10 · A mesa do Financial mostra a última tentativa da coleta automática

**Contexto:** a coleta Financial mensal pelo worker (decisões de Rodolfo de 10/12/2026: "Worker coleta todo mês", a partir do dia 8) foi publicada às 12h24. Na conferência autenticada das 12h49, a mesa de fechamento mostrava "Nenhuma leitura da API disponível" para a competência de novembro. A leitura grava só o recibo confirmado; recusa e leitura inconclusiva ficavam só no log do worker. Sem esse log, não havia como distinguir "não rodou" de "rodou e o iFood não devolveu eventos".

**Decisão:** cada tentativa da rotina fica registrada em `IntegracaoTentativaFinancial`, uma tabela só de inclusão, com RLS por parceiro. Cada linha guarda conexão, loja, competência, resultado (`COLETADA`, `RECUSADA`, `INCONCLUSIVA`), motivo em código, código HTTP, contagem de eventos, pendências em código e o instante da tentativa. Não guarda valores, token, resposta do iFood nem texto de erro. No painel "Leituras da API Financial Events", a seção "Coleta automática" mostra a última tentativa de cada conexão da loja na competência, com data, resultado e motivo em português. Também diz quando não há tentativa registrada.

- A seção aparece só em produção e exige as mesmas permissões das leituras, Integração e Faturamento da loja. A consulta filtra parceiro, loja e conexão.
- O registro é acessório. Se falhar, a coleta segue e o log ganha `tentativa-nao-registrada`, como aviso. Uma leitura que estoura sem resultado fica registrada como inconclusiva, com motivo `falha-interna`.
- O comando manual não registra tentativa: o recibo confirmado dele já aparece nas leituras.
- O banco recusa resultado incoerente, como coletada sem contagem ou com pendência, recusada sem motivo ou com eventos, e motivo ou pendência fora do padrão de código. Também recusa alteração e exclusão.
- Revisão independente (10/12): aprovada com ressalvas, todas tratadas antes do merge. O texto de `origem-ou-configuracao-indisponivel` deixou de culpar o iFood: esse motivo vem do próprio serviço, da credencial ou do banco do ERP. O CHECK passou a recusar coletada sem contagem, porque comparação com vazio não recusa. Entraram testes do filtro de ambiente e da permissão de outra loja, mais um teste que exige texto na tela para todo motivo da leitura. Também mudaram o registro de conexão ausente no log, o resumo montado dentro da proteção, "1 evento" no singular, o mesmo nome de origem das leituras e nenhuma consulta no histórico paginado.

**Volume:** no máximo uma tentativa por conexão a cada 24 horas no mesmo processo, do dia 8 ao fim do mês, mais uma a cada reinício do worker. Uma conexão sem recibo gera poucas dezenas de linhas por mês.

**Limite:** tentativas anteriores a esta publicação ficaram só no log. Depois do deploy, o worker reinicia e, sem recibo de novembro, tenta de novo um minuto depois; a mesa passa a mostrar esse resultado. Uma tentativa registrada prova que a coleta rodou, não que a competência está coberta, que o repasse foi previsto ou que o crédito caiu no banco.

**Sem** regra financeira, lançamento, valor ou mudança de permissão. Migração aditiva `20261224000000_erp_financial_tentativas`.

**Reversão:** reverter o commit; a tabela pode ficar, sem leitor nem escritor.

### 545. 2026-12-10 · B0.1 · a operação aberta pelo Barney usa o menu do ERP do parceiro

**Contexto:** o item B0.1 do plano ("Menu único da operação, pelo Barney ou pelo login do parceiro") começa por registrar o antes. Rodolfo decidiu em 10/12/2026: "Antes com perfis sintéticos". O registro do antes foi feito num banco local descartável, com a massa sintética dos testes de navegador (Casa Alfa e Casa Beta; perfis dono, gerente e operador) e um administrador sintético. A Consultoria de Delivery foi liberada só nesse banco, com uma origem sintética. Foram 32 capturas, de desktop, tablet e celular, nas telas Áreas da Rede, Insumos, Fichas técnicas e Consultoria de Delivery. Pelo Barney, `/rodolfo/erp/<slug>` mostrava em toda tela o módulo "Parceiros Flow" no seletor. O menu tinha uns 40 links: Todos os parceiros, Aguardando liberação, a Central de Integrações e, como grupos, todas as áreas do ERP, com os subgrupos achatados. A trilha dizia "Parceiros Flow › Insumos", o contexto dizia "Nível 1 · FlowFoods" e não havia barra de Módulos no celular nem no tablet. Pelo login do parceiro, o seletor mostrava a área ativa, por exemplo "Estoque e Movimentações". O menu tinha só os grupos dela (Estoque, Movimentações, Relatórios), a trilha dizia "Estoque e Movimentações › Insumos" e havia barra de Módulos abaixo de 900 px.

**Decisão:** dentro de um parceiro, `comParceiroAtual` devolve a navegação do ERP desse parceiro, montada por `modulosDoParceiro` com a base `/rodolfo/erp/<slug>`. São as mesmas áreas, na mesma ordem, com os mesmos nomes, ícones, cores, grupos, abas e ações. O Início é o hub do parceiro ("Áreas da Rede"), e a barra de Módulos aparece abaixo de 900 px com os atalhos padrão, sem "Editar barra". Muda a montagem do menu, não o catálogo.

- O nível 1 continua vendo as abas de módulo com liberação em qualquer parceiro, porque é quem libera. Continua também com as abas só dele: Cadastro do parceiro, Custo médio por loja e a Integração que leva à Central do parceiro. A marca "Não liberado" veio na decisão 546.
- Comercial, Clientes e Parceiros Flow saem do menu da operação. Continuam na busca ⌘K, depois das telas do parceiro, porque saíram do menu e não do alcance do nível 1.
- O contexto do menu passa a dizer "<parceiro> · Acesso via Barney", em texto e não só na cor.
- "Voltar ao Barney" fica junto do contexto, no menu lateral e na gaveta; recolhido, só o ícone, com nome acessível. Fica também no menu da conta e na busca. Leva à linha do mesmo parceiro na lista de Parceiros Flow (`/rodolfo/erp?parceiro=<slug>#parceiro-<slug>`). A linha ganhou âncora, margem para a barra do topo e destaque marcado pelo endereço, porque a navegação do Next não acende `:target`. Essa linha é a ficha do parceiro na gestão: situação, lojas, marcas e insumos. Não existe outra ficha hoje.
- A demonstração da Voz do cliente, só do nível 1 e do CRM Clube "Em breve", continua no Início, como diz a ajuda dela. Não acende aba, como o hub. Antes, o item do hub no menu do Barney a cobria pelo prefixo.
- Para a pessoa do parceiro, nada muda: mesmo menu, sem selo, sem volta e sem tela da gestão na busca.

**Sem** mudança de permissão, sessão, rota, login, dado ou integração. Cada página continua conferindo a sessão do nível 1 (`exigirParceiro`) ou a do parceiro (`exigirParceiroDaSessao`).

**Limite:** comparado em navegador headless com massa sintética, não com contas reais do Valentins. A conferência em Safari no iPhone físico, VoiceOver e contas reais fica para o aceite do gerente, como manda o plano. Compras segue no roteiro geral do B0.

**Reversão:** reverter o commit. Não há migração.

### 546. 2026-12-10 · B0.1 · no Barney, módulo que existe mas não está liberado para o parceiro leva a marca "Não liberado"

**Contexto:** a especificação do B0.1 pede, em "Acesso indisponível", distinguir o módulo "Em breve" do módulo que existe, mas não está liberado para aquele parceiro. Depois da decisão 545, o nível 1 via as abas de todos os módulos com liberação em qualquer parceiro, porque é quem libera. Não havia como saber, pelo menu, se a Consultoria de Delivery ou os Pedidos na Cozinha estavam liberados para o parceiro aberto. No registro do antes, o hub de um parceiro sem a cozinha liberada mostrava "Pedidos na Cozinha (KDS)" igual às áreas em uso.

**Decisão:** na operação aberta pelo Barney, a aba de módulo com liberação que o parceiro não tem liberado continua no menu, com a marca "Não liberado". É por ela que o nível 1 chega à liberação.

- A marca aparece no menu lateral, abaixo do nome (recolhido, no título e no nome acessível). Aparece também no seletor de áreas, na janela de Módulos, no card do hub (selo com cadeado) e no detalhe da busca ⌘K. É sempre texto, e o leitor de tela ouve "não liberado para este parceiro".
- A área inteira é marcada quando todas as abas dela são de módulo não liberado. A Integração não é marcada: a Central abre pela permissão (decisão 539) e as leituras conferem a liberação.
- O layout do Barney lê, só para leitura e pelo portão de tenant (`leituraDoParceiro`), os módulos liberados de cada parceiro. É uma consulta curta por parceiro, como na Central de Integrações. Se a leitura de um parceiro falhar, o menu dele não marca nada. Falta de dado não vira "liberado" nem "não liberado".
- Liberar ou bloquear a Consultoria ou a cozinha revalida o layout do Barney. Assim o menu lê de novo e a marca acompanha o estado.
- `modulosDoParceiro` ganhou um 4º parâmetro opcional (`naoLiberados`), que só marca abas que já estão na lista. O /erp não o passa: lá a aba de módulo não liberado nem existe, e a pessoa do parceiro nunca vê a marca.

**Ajustes da revisão independente do PR 165** (aprovado com ressalvas, sem bloqueio):

- A busca ⌘K da operação volta a ter o Início da gestão ("Início do Barney", logo depois de "Voltar ao Barney"). O logo, o Início do menu e a trilha levam ao hub do parceiro, e a gestão saiu do menu, não do alcance.
- O detalhe de "Voltar ao Barney" passa a ser "Barney · <parceiro> em Parceiros Flow". No ERP, "ficha" é a ficha técnica.
- Na lista de Parceiros Flow, a linha de quem voltou diz "Você estava aqui" em texto, e o link dela é marcado como atual para o leitor de tela. Antes, o sinal era só a cor do fundo. O foco não é movido: a tela rola até a linha, e o próximo Tab começa do topo.
- O teste deixou de prometer slug com caractere especial na âncora. O slug só tem minúsculas, números e hífen, e o Next decodifica o fragmento antes de procurar o id.
- Novos testes de renderização (`erp-menu-via-barney`): menu lateral aberto e recolhido, janela de Módulos, card do hub e o layout do Barney sem a barra da pessoa.

**Ajustes da revisão independente do PR 168** (aprovado com ressalvas, sem bloqueio):

- No hub do nível 1, as áreas não liberadas ficam numa seção própria, "Não liberados para este parceiro", fora do "Em uso". No card real, que tem abas, o link do título lê o selo como descrição (`aria-describedby`).
- Se a leitura da liberação falhar no hub, ele abre sem a marca, em vez de mostrar a página de erro.
- O layout lê a liberação em paralelo com as outras leituras, não depois delas. Uma falha fica no log, sem dado do parceiro. Continua sendo uma consulta por parceiro a cada página do Barney, aceitável com poucos parceiros. Se o número crescer, ler só o parceiro do caminho.
- O "·" antes de "Você estava aqui" não é lido em voz alta.

**Notas finais da segunda rodada, aplicadas depois da publicação (11/12):** a falha da leitura da liberação no hub também vai ao log, só com o tipo do erro, como no layout. A descrição da seção passa a dizer "Abra um deles para liberar.": a liberação da Consultoria de Delivery e dos Pedidos na Cozinha fica na página do próprio módulo pelo Barney. A da Integração, que não recebe a marca, segue em Integrações. Limite que já existia: com o parceiro suspenso ou em rascunho, ou sem origem Analytics ativa na Consultoria, a página mostra só o estado, sem o controle de liberar.

**Sem** mudança de permissão, rota, sessão, liberação ou dado. A página continua conferindo a liberação e o acesso; a marca é só apresentação.

**Limite:** conferido em navegador headless com massa sintética. Safari no iPhone físico, VoiceOver e contas reais seguem no aceite do gerente.

**Reversão:** reverter o commit. Não há migração.

### 547. 2026-12-11 · Ficha Técnica · filtros compactos na lista de fichas (piloto visual)

**Contexto:** na lista de fichas, os filtros ocupavam 445 px no desktop de referência (1542 × 828) e 772 px no celular, antes da Saúde do cardápio e da primeira ficha. A meta do card era reduzir o bloco fechado em pelo menos 35%, sem mudar resultados, endereço, permissões nem o caminho pelo Barney.

**Decisão:** a barra fica em duas linhas.
- A partir de 1180 px de tela, a primeira linha traz busca, Seção, Subseção, Tipo e Situação lado a lado. É a largura em que os cinco campos cabem ao lado do menu lateral; abaixo dela, Situação descia sozinha para outra linha.
- Segunda linha: "Mais filtros · Custo e CMV" (fechado por padrão, com a contagem do que está aplicado), Aplicar filtros, Limpar e, à direita, Nova seção e Nova subseção, como ações discretas de gestão.
- Abaixo de 1180 px (celular, tablet, iPad deitado e notebook com o menu lateral), os seletores, Mais filtros e a criação ficam atrás de um botão "Filtros (n)" ao lado da busca. Sem filtro, o botão diz "Filtros · Ativas", porque o resumo vazio saiu; abaixo de 360 px, "· Ativas" só é lido pelo leitor de tela, para a busca e o botão caberem numa linha.
- "Filtros aplicados (n)" só aparece quando há filtro.
- Sem seção escolhida, a Subseção diz "Escolha uma seção" e Nova subseção fica desativada, com a orientação lida pelo leitor de tela, como pedia o card. Com "Sem seção", a Subseção diz "Sem subseção". Com seção arquivada, o motivo continua visível e descreve o botão.

**Medido** em build de produção local, mesma massa sintética (13 fichas na Casa Alfa), antes = master `3c32e6db`, depois = esta mudança:

| Tela | Filtros antes | Filtros depois | Primeira ficha (topo) |
|---|---|---|---|
| Desktop de referência 1542 × 828 | 445 px | 126 px (−72%) | 1245 → 926 px |
| Desktop 1440 × 900 | 445 | 126 (−72%) | 1216 → 896 (no limite da tela: só 4 px aparecem) |
| Tablet 820 × 1180 | 509 | 126 (−75%) | 1501 → 1118 (aparece sem rolar) |
| Celular 390 × 844 | 772 | 126 (−84%) | 1964 → 1318 |
| 320 × 700 | 790 | 126 (−84%) | 2073 → 1409 |
| Zoom 200% | 509 | 126 (−75%) | 1469 → 1086 |
| Busca + tipo, referência | 496 | 182 (−63%) | 924 → 610 |
| Busca + tipo, celular | 822 | 235 (−71%) | 1314 → 727 |
| Operador sem custos, referência | 317 | 126 (−60%) | — |
| Operador sem custos, celular | 614 | 126 (−79%) | — |
| Barney, referência | 445 | 126 (−72%) | 1245 → 926 |
| Barney, celular | 772 | 126 (−84%) | 1964 → 1318 |

- Nos 12 cenários, a lista, o subtítulo e o endereço ficaram iguais, sem rolagem lateral. Buscar com Enter, aplicar Tipo e Limpar geram o mesmo endereço antes e depois.
- Saúde do cardápio no celular: o topo sobe de 1262 para 616 px (tela de 844) e de 1332 para 668 px em 320 × 700; nos dois casos passa a aparecer sem rolar.
- De 1024 a 1542 px de largura (1024, 1100, 1179, 1180, 1280, 1366 e 1542), os filtros ficam em 126 px, sem campo cortado.
- Numa segunda massa sintética (58 fichas, duas seções e duas subseções), no desktop e no celular: Seção → Subseção lista só as subseções da seção; voltar da ficha mantém o recorte; busca sem resultado mostra a mensagem e Limpar; com Tipo aplicado, a página 1 tem 50 fichas e a 2 tem 8, sem a Saúde, e o Tipo continua no campo.

**Limite medido:** no desktop de referência, a primeira ficha continua abaixo da dobra (926 px numa tela de 828). O cabeçalho da página ocupa 333 px e a Saúde do cardápio 348 px; só os filtros não alcançam essa meta. Compactar a Saúde ou o cabeçalho é outra decisão.

**Revisão independente:** aprovada com ressalvas. Os ajustes vieram neste PR: largura de 1180 px, "· Ativas", "Sem subseção", alvos do botão Filtros e testes de alternância, campos com nome e motivo da seção arquivada. Fica como está: o texto de espera da Subseção desativada tem contraste baixo, como todo controle inativo, e a orientação sem seção é só para leitor de tela, como o card pede.

**Sem** mudança de regra, permissão, rota, consulta ou dado. Os nomes dos campos e o GET do formulário são os mesmos; quem não vê custos continua sem Mais filtros.

**Limite:** conferido em navegador headless (claro, escuro, teclado, painel aberto). Safari no iPhone físico e VoiceOver ficam para o aceite.

**Reversão:** reverter os commits. Não há migração.

### 548. 2026-12-11 · Ficha Técnica · Saúde do cardápio recolhida numa linha

**Decisão de Rodolfo (11/12):** depois dos filtros compactos (547), a primeira ficha ainda ficava abaixo da dobra no monitor de referência (1542 × 828). Entre as opções apresentadas, ele escolheu "Saúde vira uma linha": "O painel mostra só o número principal (pratos prontos) e um resumo por canal, numa linha. As barras e o 'o que falta' abrem ao tocar e ficam lembrados no aparelho. As contas e os atalhos para a lista filtrada continuam os mesmos."

**Escolhas de implementação (da sessão, não de Rodolfo):**
- `<details>` nativo: abre e fecha sem JavaScript. O título continua sendo o `h2` que dá nome à seção; o resumo e "Ver detalhes" ficam dentro do `summary`, só com texto, sem bloco.
- Linha fechada: "3 de 13 pratos prontos · Loja: 2 na meta, 1 acima, 10 sem dados · Delivery: nenhum prato oferecido · iFood: 5 sem dados". Cada prato oferecido cai em exatamente uma das três contas, e conta zerada não aparece: nunca "0 na meta". As contas são as das barras; não há fórmula nova.
- O resumo de todos os canais aparece em qualquer largura. Do xl (1280 px) em diante, a linha tem três colunas: título, resumo e "Ver detalhes". Quando as contas não cabem, o resumo quebra dentro da coluna do meio e "Ver detalhes" continua na primeira linha. Abaixo do xl, título e "Ver detalhes" ficam em cima e o resumo inteiro embaixo. Nenhum canal é escondido.
- "Lembrados no aparelho": cookie `ff_saude`, só HTTP (o JavaScript da página não o lê), lido pelo servidor ao montar a página. Guarda a lista de quem deixou a Saúde aberta neste navegador (`erp:` ou `barney:` mais o id interno da conta, até 8 pessoas), por um ano, como as preferências de menu e tema. Sem nome, e-mail ou loja.
- Por isso a página já chega aberta ou fechada, sem pular depois de carregar. Em aparelho compartilhado, quem entra depois não abre a Saúde por causa da escolha de outra pessoa, e quem abre o parceiro pelo Barney é outra pessoa, mesmo no mesmo aparelho. Se outra pessoa entra por outra aba, a próxima montagem desta aba já mostra a Saúde dela: a página dá à Saúde uma chave por pessoa (um resumo curto, sem o identificador), e a troca de pessoa troca o componente.
- Abrir ou fechar grava a escolha pela rota `POST /erp/fichas/saude` (pelo Barney, `/rodolfo/erp/<parceiro>/fichas/saude`), com o corpo `{"aberta": true|false}`. A rota tira a pessoa da sessão, nunca do pedido. Sem cookie de sessão, o middleware desvia o pedido para a tela de entrar (307) antes de chegar à rota, e a página não segue o desvio: nada é baixado nem gravado. Com uma sessão que não vale mais, no ERP a própria rota responde 401; no Barney, o middleware também desvia para a tela de entrar. Recebe 403 quem não vê a Saúde (no ERP, sem "ver fichas técnicas" e "ver preços e margens", como a página) e o pedido de outra origem. Corpo fora do formato recebe 400. Nesses casos o cookie não muda. Gravando, responde 204, sem corpo.
- Não é uma ação do servidor porque, neste Next, gravar cookie numa ação faz a página inteira ser montada de novo a cada toque (cerca de 1 MB, medido na revisão).
- Os pedidos saem em fila, na ordem dos toques. Um toque feito antes de a página terminar de carregar também é guardado: ao carregar, a página confere como a Saúde ficou. Se gravar falhar, a Saúde abre e fecha igual; só não fica lembrada.
- Voltar pelo histórico (no celular, o gesto de voltar): o Next reaproveita a página que guardou, com o aberto ou fechado de quando o servidor a montou. Cada montagem da Saúde no servidor tem uma geração aleatória, sem pessoa, loja ou dado. A aba lembra a ordem em que cada geração apareceu e a última escolha de cada entrada (ERP ou Barney; uma pessoa em cada, como no cookie). Página guardada mais velha que a escolha mostra a escolha, sem pedir nada ao servidor; página nova já chega com o cookie e vale como veio, a não ser que a tela já mostre outra coisa (por exemplo, a mesma página montada de novo com um toque a caminho, um toque antes de a página carregar ou outra aba da mesma pessoa): aí vale a tela, também ao voltar até essa página. Por essa ordem, a escolha de uma pessoa não passa para a próxima que entrar na mesma aba (sair e entrar não recarregam a aba). A memória é só da aba e some ao recarregar, quando o servidor já entrega a escolha.
- Na mesma URL (o link da própria lista, recolher o menu, trocar o tema), o Next monta a página de novo sem trocar a Saúde, com o cookie de quando o servidor a montou. O aberto ou fechado vindo do servidor só vale na primeira montagem: com um toque ainda a caminho, esse cookie é velho, e reaplicá-lo desfaria o toque e gravaria o valor velho.
- O navegador anuncia sozinho se o `<details>` está aberto; não há `aria-expanded`, que ficaria velho antes de a página carregar. Números do painel aberto com separador de milhar, como na linha. Na linha, número e rótulo de cada conta não se separam na quebra (espaço sem quebra): no celular, nunca "123" numa linha e "acima" na seguinte.

**Medido** (build de produção local, PostgreSQL descartável, massa sintética de 58 fichas; dono e Barney; antes = master `a693a7d4`; topo da primeira ficha em px):

| Cenário | Saúde antes → fechada | 1ª ficha antes → depois |
|---|---|---|
| Referência 1542 × 828 | 348 → 50 | 926 → 628 (aparece sem rolar) |
| Desktop 1440 × 900 | 348 → 50 | 896 → 598 |
| Tablet 820 × 1180 | 538 → 65 | 1118 → 645 |
| Celular 390 × 844 | 677 → 106 | 1318 → 747 (aparece sem rolar) |
| 320 × 700 | 716 → 124 | 1409 → 817 |
| Zoom 200% | 538 → 65 | 1086 → 613 |
| Barney, referência | 348 → 50 | 926 → 628 |
| Barney, celular | 677 → 106 | 1318 → 747 |

- A massa sintética não tem preço nem custo, então cada canal mostra só "58 sem dados". Com contas típicas de dois e três dígitos ("Loja: 2 na meta, 1 acima, 55 sem dados · Delivery: nenhum prato oferecido · iFood: 40 sem dados"), a linha fechada mede 48 px a partir de 1366 px, 59 px em 1280 (o resumo quebra em duas linhas, com "Ver detalhes" na primeira), 81 px no tablet e 122 px no celular.
- Com contas de dois e três dígitos em cada canal ("Loja: 12 na meta, 31 acima, 115 sem dados" e parecidas nos outros), a linha mede 59 px de 1280 a 1542 px e cabe numa linha só a partir de 1920 px. Na versão revisada em 11/12, esse caso media 98 px em 1366 px, com "Ver detalhes" sozinho numa linha.
- Com três contas de três dígitos em cada canal, e também com quatro dígitos, a linha mede 59 px de 1280 a 2560 px: o resumo quebra em duas linhas, com "Ver detalhes" na primeira. No tablet, 81 px; no celular, 140 px com três dígitos e 157 px com quatro (175 px em 320 px).
- Aberta, a Saúde mede 361 px na referência (antes 348), 565 no tablet e 754 no celular (antes 677): a linha do resumo continua em cima.
- Sem rolagem lateral em nenhum cenário. Claro e escuro conferidos.

**Limite medido:** em 320 × 700 e no zoom de 200%, a primeira ficha continua abaixo da dobra. O cabeçalho e os filtros já ocupam a maior parte dessas telas.

**Sem** mudança de regra, permissão, consulta ou dado. As duas rotas novas só guardam essa preferência, pela sessão de quem pede e só para quem vê a Saúde; não leem nem gravam dado do parceiro. Quem não vê preços continua sem a Saúde; com filtro ou na página 2, ela não aparece, como antes.

**Revisão independente:** a primeira versão foi reprovada. O resumo por canal sumia abaixo de 1440 px e podia mostrar "0 de N na meta"; a página pulava depois de carregar; o nome acessível juntava número e texto. A segunda versão corrigiu os quatro pontos e foi aprovada com ressalvas, sem nada que bloqueasse:
- gravar o cookie por ação do servidor montava a página inteira de novo a cada toque;
- um toque antes de a página carregar não ficava guardado;
- do xl em diante, "Ver detalhes" descia sozinho quando o resumo quebrava;
- a ação aceitava a pessoa enviada pelo navegador;
- faltava separador de milhar no painel aberto.

Esta versão troca a ação pela rota, tira a pessoa da sessão e corrige os demais pontos.

A terceira rodada aprovou com ressalvas, sem nada que bloqueasse:
- voltar pelo histórico mostrava a escolha anterior;
- sem sessão, cada toque baixava a tela de entrar (o texto dizia 401);
- o pior caso descrito não era o medido.

A quarta versão corrigiu os três pontos. O portão do GitHub da terceira versão falhou num teste de navegador que lia o corpo da resposta 204: o Chrome do runner não entregou esse corpo vazio ao teste (o pedido é keepalive). O teste passou a conferir só o status 204, que por definição não tem corpo.

A quarta rodada aprovou com ressalvas, sem nada que bloqueasse:
- com um toque ainda a caminho, a página montada de novo na mesma URL reaplicava o cookie de antes do toque, desfazia o toque e gravava o valor velho (raro: a janela é o tempo de ida e volta do pedido);
- a regra de ordem da memória da aba não tinha teste: o teste de voltar pelo histórico passaria também com "sempre aplicar a última escolha", que levaria a escolha de uma pessoa para a próxima na mesma aba;
- o 401 com sessão que não vale mais só acontece no ERP.

A quinta versão corrigiu os três: o aberto ou fechado do servidor só vale na primeira montagem; a regra de ordem fica numa função testada sozinha (`criarMemoriaDaAba`), cujo teste de outra pessoa na mesma aba falha sem a comparação de ordem; e um teste de navegador troca o tema com um toque preso no caminho. Esse teste falhou nas três larguras na versão anterior e passa nesta.

A quinta rodada aprovou com ressalvas, sem nada que bloqueasse. São dois casos raros que só mudam a tela, sem gravar nada:
- outra pessoa entra por outra aba: a próxima montagem desta aba mantinha a Saúde como a pessoa anterior deixou, contra a frase acima sobre aparelho compartilhado;
- com um toque ainda a caminho e a mesma página montada de novo, ir a uma ficha e voltar mostrava o valor velho, porque o Next reaproveita a página montada com o cookie de antes do toque.

A versão final corrige os dois: a chave por pessoa troca o componente quando a pessoa muda, e uma página nova cuja tela já difere do servidor registra a tela como a última escolha da aba. Os dois casos ganharam teste de unidade e de navegador.

**Limite:** conferido em Chromium sem tela (Playwright). Safari no iPhone físico e VoiceOver ficam para o aceite de Rodolfo.

**Reversão:** reverter os commits. Não há migração. O cookie `ff_saude` que sobrar no navegador não afeta nada e vence sozinho.

### 549. 2026-12-11 · Sair tira as duas sessões do aparelho antes de ir ao banco

**Contexto:** o teste de Sair do login único falhava num ambiente local porque o banco de testes estava sem duas migrations do PWA. A investigação achou um defeito de produto: o Sair ia ao banco antes de apagar os cookies. Encerrar a sessão do ERP e desligar as notificações do aparelho vinham primeiro; se uma dessas idas falhasse, o resto não acontecia. No caso visto, o cookie do ERP saiu, o da administração ficou no aparelho e o `/rodolfo` continuava abrindo, sem a pessoa saber. Num aparelho compartilhado da loja, a próxima pessoa herdaria a administração. A mensagem do erro, que repete o que foi pedido ao banco, ainda ia para o log do servidor.

**Decisão:**
- O Sair apaga primeiro os cookies das duas sessões: o do ERP e depois o da administração, com os pedaços `.0`, `.1`… do next-auth. Só depois vai ao banco encerrar a sessão do ERP e desligar as notificações do aparelho; uma ida não espera a outra.
- Cada ida ao banco espera no máximo 5 segundos. Banco parado conta como falha: o Sair segue para a tela de entrar, e a ida continua por conta própria, com o resultado ignorado. Enquanto o banco estiver parado, ela segura uma conexão do Prisma. Quando ele volta, a sessão do ERP é encerrada e a transação das notificações é desfeita, com uma linha de erro do próprio Prisma no log, sem token.
- Uma falha no banco não impede a saída. A linha de log do Sair leva só o tipo e o código do erro (`code` nos erros de consulta, como `PrismaClientKnownRequestError P2021`; `errorCode` quando o erro de conexão traz um, como `PrismaClientInitializationError P1001` numa transação; `SemResposta` quando passou o tempo. No Prisma 6.19.3, uma consulta simples com o banco inacessível dá `PrismaClientInitializationError` sem código, e a linha leva só o nome), nunca a mensagem, que pode trazer token ou aparelho. O registro de erros do próprio Prisma (`log: ['error']`) não muda com esta decisão e pode repetir a mensagem do banco; na revisão, com o banco fora, ele não trouxe token.
- Se as notificações podem não ter sido desligadas, a tela de entrar abre com `?saiu=avisos` e diz: "Você saiu, mas as notificações deste aparelho podem não ter sido desligadas. Se ele for compartilhado, bloqueie as notificações deste site no navegador." O ponto ao lado do aviso é o de atenção, não o verde.
- Se só o encerramento da sessão do ERP falhar, o aviso é o de sempre: o cookie já saiu do aparelho, e a sessão no banco vence no prazo dela (até 7 dias) ou cai na troca de senha. A falha fica no log.
- O cookie que identifica o aparelho para as notificações (`ff_pwa_aparelho`) continua, como antes: a próxima entrada neste aparelho desliga de novo as notificações dele.
- Na entrada de outra pessoa no mesmo aparelho, o cookie da administração anterior também sai antes do banco. Se o banco devolver erro ali, a entrada para, como antes, e a administração anterior já saiu. Com o banco parado, esse caminho não tem tempo máximo (ver Limites).
- O Sair pelo next-auth (o `signOut` do menu, quando não há a ação da porta única) já seguia essa regra: o next-auth registra a falha do evento de saída e apaga o cookie do mesmo jeito.

**Testes:**
- `tests/entrar-sair.test.ts`, 10 testes sem banco: banco bem, com os dois cookies saindo antes de qualquer ida ao banco; banco fora ao encerrar a sessão do ERP (erro de conexão real do Prisma, com `errorCode`); ao desligar as notificações; nas duas idas; banco parado nas duas idas e só na do ERP (relógio falso: nada acontece em 4,999 s, e aos 5 s o Sair segue); banco que responde a tempo sem relógio ligado depois; log só com o tipo e o código; aparelho sem sessão; troca de pessoa. Contra a master `a693a7d4`, 8 falham, como deviam; o do aparelho sem sessão e o do banco que responde a tempo passam nas duas versões.
- `tests/tempo-limite.test.ts`, 4 testes do `noMaximo`: resultado a tempo, erro a tempo repassado, `SemResposta` só quando o tempo acaba e nenhuma rejeição solta quando a operação parada falha depois.
- `tests/erp-sessao-async.test.ts`: o teste do logout segue a ordem nova. Enquanto o cookie do ERP não sai, nada vai ao banco; os dois cookies saem antes das duas idas, e a navegação espera as duas.
- Contra a primeira versão desta correção (`22ab3e06`), que já apagava os cookies antes mas sem tempo máximo, 5 dos testes acima falham: a ordem nos dois arquivos, o código de conexão e os dois de banco parado.
- `tests/entrada-unificada.test.ts`: a tela com `?saiu=1`, com `?saiu=avisos` e com a senha recém-criada, que tem a vez.
- `e2e/login-unificado.spec.ts`, nas três larguras: o Sair de verdade mostra "Você saiu. Até a próxima."; o aviso de atenção aparece inteiro, na tela e sem rolagem lateral.

**Sem** mudança de schema, migração, permissão ou rota.

**Limites:**
- A falha do banco é simulada nos testes sem banco; no navegador, o aviso é conferido pelo endereço.
- Com o banco parado, o Sair leva até 5 segundos.
- O tempo máximo libera a pessoa, não a conexão. Na revisão, 12 Sair ao mesmo tempo com uma tabela travada ocuparam as 9 conexões do Prisma do ERP, e outra entrada falhou até a trava sair. Antes desta decisão, a própria requisição ficava presa do mesmo jeito (inferido, não medido na master). Um tempo máximo no próprio banco (`lock_timeout` ou `statement_timeout` nessas idas) fica para outra fatia.
- Na troca de pessoa no aparelho, o erro do banco ainda mostra a página de erro padrão do Next, em inglês, e a entrada da outra pessoa para. Com o banco parado, a entrada espera sem tempo máximo (15 a 29 s na revisão), e o cookie da administração anterior só sai do navegador quando a resposta chega. Os dois casos já existiam antes desta decisão e ficam para outra fatia.

**Reversão:** reverter o merge do PR 173 (ou os três commits dele; o terceiro só muda este texto). Não há migração.

### 550. 2026-12-11 · Publicação · Impressão do código servida e conferida depois do deploy

**Decisão de Rodolfo (11/12):** a pergunta foi se o build podia gravar uma impressão digital do código, o site mostrá-la numa rota pública e o deploy conferir, depois de publicar, que a versão no ar é a do commit aprovado, só acrescentando essa conferência, sem que nenhum deploy deixe de acontecer. Ele escolheu "Pode fazer e publicar": "Implemento em PR, testo, passo por revisão independente e pelo portão e publico. O filtro que pula deploys continua desligado até a conferência passar em algumas publicações; depois disso, te pergunto de novo."

**Escolhas de implementação (da sessão, não de Rodolfo):**
- **Impressão:** `v1:` mais o sha256 da lista "sha256 do conteúdo, caminho" de cada arquivo do contexto do Docker, já sem o que o `.dockerignore` tira, em ordem fixa. Guarda também o número de arquivos e um resumo curto (12 caracteres) por pasta da raiz, para dizer onde está a diferença. Não é o SHA do commit: mudança só em `docs/`, `tests/`, `e2e/`, `.github/` ou nos `.md` da raiz (menos o README) não muda a imagem nem a impressão. Qualquer outro arquivo do contexto muda, inclusive `.agents/`, `.claude/` e `clientes/`.
- **Fora do cálculo**, além do `.dockerignore`: `node_modules`, `.next` e `.git` na raiz, o próprio arquivo da impressão e os arquivos de compose da raiz, que o painel pode reescrever antes do build. Link simbólico, arquivo especial ou nome com quebra de linha fazem o cálculo falhar de propósito; hoje o repositório não tem nenhum.
- **Imagem:** o Dockerfile calcula no estágio de build, logo depois do `COPY . .` e antes do `npm run build`. Se falhar, grava "indisponivel" e o build segue. A imagem final leva o arquivo para `/app`, e `GET /api/versao` devolve só os campos conhecidos, sem cache e com `noindex`. Sem arquivo, responde `{ "impressao": null, "motivo": "ausente" }`.
- **Valor esperado:** o job `impressao` do workflow monta o mesmo contexto pelo próprio Docker (`FROM scratch`, `COPY . /`, mesmo `.dockerignore`, sem baixar imagem) e roda o mesmo script. O deploy depende só do portão: se esse job falhar, o deploy sai igual, sem a conferência.
- **Depois do deploy confirmado (`done`):** o passo "Conferir a versão servida" lê `/api/versao` a cada 10 s, por até 6 min, até ela servir a impressão esperada; depois exige 200 em `/` e `/entrar`, lidas de novo dentro do mesmo prazo. Se não conferir, o job fica vermelho e o resumo mostra o que está no ar e quais pastas diferem. Se a master já estava em outro commit quando o deploy foi disparado, o resumo diz isso e pede para não repetir o deploy. O deploy já aconteceu; o vermelho pede conferência e não desfaz nada.
- **Antes do disparo:** um passo só de observação registra se o código aprovado já estava no ar e lê a ponta pública da master, que entrega ao passo da conferência. Nunca falha e espera no máximo 15 s. O filtro que pularia esse deploy continua desligado, como Rodolfo decidiu.
- O prazo do job de deploy passa de 25 para 32 min: até 1 min antes, até 21 min no disparo, até 8 min na conferência e a preparação. Nenhum segredo entra nos passos de conferência; o disparo do deploy só acrescenta a situação final (`done`, `not_configured`…) à saída do passo.

**Provado (local, 11/12):**
- O mesmo commit deu a mesma impressão por quatro caminhos: o passo do CI, o mesmo cálculo dentro de `node:22-alpine`, o estágio de build da imagem simulado (com `node_modules` vindo de outro estágio) e o contexto montado pelo Docker com o Node local. O valor muda a cada commit que mexe no contexto; por isso não fica registrado aqui.
- Mudar o workflow, os testes e a documentação não mudou a impressão.
- No build de produção local, `/api/versao` respondeu 200, com `no-store`, `application/json` e `noindex`, e o corpo igual ao arquivo da imagem. A conferência de antes disse "igual"; a de depois confirmou na primeira leitura, com `/` e `/entrar` em 200. Com uma impressão esperada diferente, ela apontou a pasta (`src`). Sem o arquivo, a rota respondeu "ausente"; com o cálculo indisponível, "indisponivel".
- Custo: nenhum. O repositório é público, e o job usa runner padrão do GitHub.

**Revisão independente (12/12):** aprovou com ressalvas, sem bloqueio. Ajustes feitos no mesmo PR:
- **Master que anda durante o portão:** o disparo manda só o compose, e o painel publica a ponta da master na hora do clone. Pelos tempos das execuções, em 3 dos 12 últimos deploys a master já tinha avançado quando o deploy começou. Nesses casos a conferência fica vermelha, e o vermelho é verdadeiro. Quando não confere, o passo lê a ponta pública da master (`git ls-remote` fora do checkout, sem configuração nem token); se ela difere do commit da execução, o resumo diz "A master já avançou para X" e "Não repita este deploy".
- As páginas de entrada são lidas de novo dentro do prazo, para que uma falha passageira na troca do container não fique vermelha.
- O job `impressao` declara só `contents: read`.
- Testes novos, que falham com a mutação correspondente: ordem do disco (a lista é ordenada no fim), JSON válido acima de 64 KB, 3xx nas páginas de entrada, páginas lidas de novo, master que avançou, `git` sem token e fora do checkout, segredo só no passo do disparo, prazo do passo e do job cobrindo a espera, e a rota devolvendo só os campos conhecidos de um arquivo presente.
- O procedimento manual usa uma pasta nova a cada vez e grava a lista fora do clone. O exportador do Docker não limpa o destino.

**Segunda rodada da revisão independente (12/12):** aprovou com ressalvas, sem bloqueio. Ajustes feitos no mesmo PR:
- **Causa do vermelho:** lida só no fim da espera, a ponta podia culpar a master por uma falha de outra origem, se ela andasse depois do disparo. Agora o passo de antes lê a ponta logo antes do disparo e a entrega à conferência (`PONTA_NO_DISPARO`). "Não repita este deploy" só sai quando a ponta do disparo era outro commit. Se a master andou depois e a ponta de agora é lida, o resumo diz para onde; se a ponta do disparo não foi lida, ele diz a ponta de agora, quando ela é lida e é outro commit, ou que nenhuma das duas leituras deu certo. Nesses casos, pede para conferir no painel. Quando a ponta de agora é este commit, a master não é a causa, e o resumo não fala dela.
- O `git` que lê a ponta roda numa pasta nova e vazia, que também é a casa do processo: nenhum `.netrc` entra no pedido.
- O comentário sobre a ordem dos arquivos estava errado: `readdirSync` já lê cada pasta em ordem. A ordenação no fim existe porque a visita, pasta por pasta, põe "a/x" antes de "a-b", e o caminho inteiro põe "a-b" antes.
- Testes novos, que falham com a mutação correspondente (17 de 17): ordem do caminho inteiro, corpo cancelado no limite, leituras de antes em paralelo, as três mensagens do vermelho, a linha de comando com um `git` simulado (ponta gravada na saída do passo, sem variável do Actions no `git`), as variáveis do workflow, segredo em qualquer forma fora do disparo e o prazo do job com o minuto do pedido ao painel.
- Leitura real em 12/12, com um commit inventado: o passo de antes leu a ponta `4aeb3ca0` no GitHub; o de depois disse "A master já estava em 4aeb3ca0 quando o deploy foi disparado".

**Limite:** a primeira conferência real só acontece no próximo deploy. Não foi provocada falha nem volta de versão em produção. Se o painel acrescentar ao contexto um arquivo que o CI não vê, a conferência fica vermelha mostrando a pasta; o ajuste é tirar esse caminho do cálculo. O compose, a imagem base e as variáveis do painel ficam fora da impressão: com mudança só neles, ela sai igual, e a mensagem do passo "antes" diz isso.

**Achado da revisão, anterior a esta decisão:** como o painel publica a ponta da master, um commit pode ir ao ar antes de o próprio portão terminar, ou até com o portão vermelho. Pelos tempos, em 10/12 o deploy de `2c07a2c3` (das 14h06 às 14h12 UTC) teria publicado `0e3c4fa9`, cujo portão falhou no build às 14h08. Isso é inferido; o painel não foi consultado. Corrigir exige deixar de disparar o deploy de uma execução já superada, o que muda a regra "nenhum deploy deixa de acontecer". Por isso foi para Rodolfo.

**Decisão de Rodolfo (12/12):** a pergunta foi se o deploy podia publicar só o que passou no próprio portão, deixando de disparar quando a master já andou. Ele escolheu "Manter como está": "O deploy continua publicando a ponta da master. A conferência depois do deploy segue avisando quando isso acontece." O deploy segue sem esse filtro.

**Terceira rodada da revisão independente (12/12):** aprovou com ressalvas, sem bloqueio. Ajustes feitos no mesmo PR:
- A mensagem do passo de antes dizia que o deploy "vai publicar" a ponta lida. Como o painel publica a ponta da master na hora do clone, que pode ser ainda mais nova, agora ela diz "a ponta de então (agora X)".
- Com dois merges seguidos, o GitHub pode cancelar o deploy que ainda esperava a vez. Por isso "Não repita este deploy" agora diz que a conferência fica com a execução mais nova da master (a de X ou uma posterior), se o portão dela passar.
- Quando nenhuma das duas leituras da ponta dá certo, o resumo agora diz isso e pede para conferir no painel, como a documentação já prometia.
- O comentário do passo de antes dizia que ele não atrasa nada; ele segura o disparo no máximo 15 s.
- O teste de segredos passa a pegar também o token do próprio GitHub (`github.token`) fora do passo do disparo. Um teste novo confere que a linha de comando do "depois" entrega ao conferidor a configuração inteira do ambiente, com a ponta do disparo.
- Os testes novos ou ajustados falham com a mutação correspondente (6 de 6).
- Fica fora deste PR, como sugestão da revisão: declarar `permissions: contents: read` também no job `deploy`.
- Verificação dos ajustes pelo mesmo revisor (`2b724d18`): aprovados. De 46 mutações, 42 derrubam algum teste; as quatro restantes são inofensivas ou controles. Ficou só uma imprecisão de texto, corrigida em seguida: a documentação prometia dizer a ponta da master em dois casos raros em que o resumo, com razão, não fala dela.

**Reversão:** reverter os commits. Não há migração. Revertido, o workflow volta a só disparar o deploy, e `/api/versao` deixa de existir.

### 551. 2026-12-12 · Insumos · filtros da lista no botão Filtro, com pop-up (FILTRO-POPUP)

**Pedido de Rodolfo (12/12, INS-FILTROS-POPUP):** na lista de Insumos, todo o bloco de filtros sai da página e fica atrás de um botão vermelho escrito "Filtro", que abre um pop-up com Todas as categorias, Todas as conservações, Todos os tipos, Ativos, Todas as marcas, Só sem custo, Cadastro incompleto e o texto de ajuda do Cadastro incompleto. Aceite: a lista abre sem o bloco de filtros à vista; o botão abre o pop-up com todos esses filtros; os filtros aplicados continuam valendo depois de fechar o pop-up. Busca, Novo insumo, Categorias e a contagem da lista ficam fora do pedido. No mesmo dia, ele estendeu o botão a todos os módulos com filtro (regra geral FILTRO-POPUP). Esta fatia faz o componente comum e a tela de Insumos, no ERP e na operação aberta pelo Barney; as outras telas vêm em fatias próprias. Substitui a fatia local dos filtros compactos de Insumos, que não foi publicada.

**Escolhas de implementação (da sessão, não de Rodolfo):**
- `BotaoFiltro` (`ui/filtro-popup.tsx`, componente de cliente): o botão principal do kit (vermelho), escrito "Filtro", com `aria-haspopup="dialog"`, `aria-expanded` e `aria-controls`. Abre o `Dialogo` do kit (`<dialog>` nativo, título "Filtros"): Escape, o X e o fundo fecham, e o foco volta ao botão. Os campos só existem na página com o pop-up aberto. Largura de até 36rem; no celular, a tela menos as margens.
- O pop-up é um formulário GET próprio, fora do formulário da busca (formulário dentro de formulário não vale em HTML). Ele leva a busca, a ordem e o tamanho da página em campos escondidos; a busca leva os filtros do pop-up que estão valendo. Aplicar ou buscar volta à página 1. Os parâmetros da URL são os mesmos de antes: endereços antigos com filtro abrem a lista filtrada.
- Cada campo ganhou rótulo visível (Categoria, Conservação, Tipo, Situação, Marca de referência); a primeira opção continua "Todas as categorias", "Ativos" e as demais. A ajuda do Cadastro incompleto fica ligada ao campo (`aria-describedby`).
- `RodapeDoFiltro` (`ui/filtros.tsx`): "Limpar" e "Aplicar filtros" presos no pé do pop-up, como no modelo mostrado a Rodolfo. "Limpar" só aparece com filtro do pop-up valendo e tira só esses: a busca, a ordem e o tamanho da página ficam. O "Limpar" que ficava ao lado da busca saiu; o "Limpar filtros" da linha de filtros ativos continua e faz o mesmo que ele fazia.
- O botão da busca passou de "Filtrar" para "Buscar": agora ele só busca.
- O rodapé marca `data-rodape-do-dialogo`, nunca `data-barra-fixa`. A barra fixa de salvar esconde a barra de Módulos do celular, tira a reserva dela do fim do conteúdo e entra na conta do aviso de período fechado: no pop-up, abrir mexeria no conteúdo por baixo. O teste das barras fixas passou a separar os dois casos, e o de navegador confere que o conteúdo por baixo não mexe.
- A busca não encolhe abaixo de 20rem. Onde a linha não comporta busca, "Buscar" e "Filtro" (no celular, abaixo de 430 px), o Filtro desce para a linha de baixo, como o antigo "Filtros" do celular. Assim o texto de exemplo da busca aparece inteiro a partir de 360 px; em 320 px ele corta no fim, como antes. Na primeira versão, tudo numa linha, o texto saía cortado em qualquer celular ("Buscar ı" em 320 px).
- Ficam de fora até Rodolfo aprovar, como a regra pede: a contagem no botão ("Filtro · 2"), a folha que sobe de baixo no celular e o movimento de Expansão. O pop-up usa a janela do kit, com o movimento que ela já tem.
- `FiltrosRecolhiveis` continua no código: os relatórios de Compras e o consumo do Estoque ainda o usam até as fatias deles.

**Medido** (build de produção local, PostgreSQL descartável, a mesma massa sintética nos dois; antes = master `1cf37831`; em px):

| Tela | Filtros na página | 1ª linha da lista |
|---|---|---|
| Referência 1542 × 828 | 142 → 42 | 675 → 575 |
| Desktop 1440 × 900 e 1280 × 800 | 142 → 42 | 675 → 575 |
| 1024 × 768 | 204 → 42 | 735 → 573 |
| Tablet 820 × 1180 | 400 → 44 | 977 → 621 |
| Celular 390 × 844 | 96 → 96 | 776 → 776 |
| 320 × 700 | 96 → 96 | 830 → 830 |
| Zoom 200% | 386 → 42 | 918 → 574 |
| Barney, referência | 142 → 42 | 675 → 575 |
| Operador, referência | 142 → 42 | 624 → 524 |

- No celular, os filtros já ficavam recolhidos atrás de "Filtros": a altura é a mesma, agora com a busca e o botão Filtro.
- Pop-up aberto: 576 × 523 px no desktop e 576 × 535 no tablet, com "Aplicar filtros" à vista; 352 × 784 no celular; 282 × 662 em 320 px. No zoom de 200% (414 px de altura), os campos rolam dentro do pop-up e o rodapé continua à vista. Sem rolagem lateral em nenhum caso. Claro e escuro conferidos; Barney e operador conferidos no desktop e no celular.
- Mesmas ações, mesmo endereço e mesma lista, antes e depois, no desktop e no celular: buscar, escolher o Tipo, somar Só sem custo, Limpar filtros e escolher a Situação. Única diferença: buscar sem filtro não grava mais `situacao=ativos`, que é o padrão; a lista é a mesma.

**Limite medido:** em 320 × 700 e no zoom de 200%, a primeira linha da lista continua abaixo da dobra.

**Sem** mudança de regra, permissão, rota, consulta ou dado.

**Limite:** conferido em Chromium sem tela (Playwright). Safari no iPhone físico e VoiceOver ficam para o aceite de Rodolfo. A publicação depende da aprovação visual de Rodolfo: a fila pede implementar fora do ar, sem publicação automática.

**Reversão:** reverter os commits. Não há migração.

### 552. 2026-12-14 · Porta única · fundo com o vídeo de abertura da cozinha

**Pedido de Rodolfo (14/12):** "atualize o login do flowfoods de acordo com essas imagens e com esse vídeo anexado de abertura; esse login é real e precisa ser adaptado a esse vídeo criado". Referências: uma imagem da tela sobre uma cozinha de neon vermelho e um vídeo de 10 s (1920 × 1080, com som), ambos fora do repositório.

**Achado:** o vídeo não é só fundo. Ele traz a tela de login gravada no meio: marca, cartão, campos e um e-mail digitado. Usado inteiro, o cartão gravado apareceria atrás do real, desalinhado em toda proporção de tela que não fosse 16:9, e o e-mail ficaria público no arquivo servido.

**Escolhas de implementação (da sessão, não de Rodolfo):**
- Dois recortes sem a tela gravada, em `public/entrada/`, fora do matcher do middleware (que cobre `/entrar`). `cozinha-paisagem.mp4` (1760 × 1080) junta as laterais 0–600 e 1320–1920 do original, que esmaecem para o corredor escuro `#0b0b0c` no centro, onde ficam a marca e o cartão. `cozinha-retrato.mp4` (600 × 1080) é a lateral direita (braço robótico e fogão), para o aparelho em pé. Sem som, H.264 (CRF 30) com `faststart`, laço de 9 s com o último segundo esmaecido sobre o primeiro, para a volta não pular. 1,2 MB e 0,7 MB; um quadro parado de cada em `.webp` (96 KB e 58 KB).
- O servidor desenha só a caixa do fundo, com o quadro parado no CSS: a página não espera o vídeo e funciona sem JS. No navegador, `FundoDaEntrada` põe o vídeo por cima, com o mesmo primeiro quadro: mudo, em laço, sem controles, fora do Tab, da leitura de tela e do picture-in-picture. Com movimento reduzido, fica o quadro; com economia de dados também, onde o navegador a informa (hoje só os do Chromium). Se o aparelho recusar tocar (economia de energia do iOS, vídeo que ele não lê), volta ao quadro, sem o botão de play do navegador por cima, e não tenta de novo ao girar a tela. A orientação escolhe o recorte, e girar o aparelho troca o vídeo.
- Botão "Pausar a animação do fundo" (WCAG 2.2.2), no fim da coluna: último no Tab, fora do `aria-hidden` do fundo, alvo de 44 px, com o lugar reservado desde o servidor (o botão entra sem empurrar a marca e o cartão; com movimento reduzido o lugar sai); o nome muda para "Retomar a animação do fundo" e, pausado, girar o aparelho não faz o vídeo voltar a tocar. Não guarda a escolha entre visitas. Some sem vídeo e no papel.
- A capa (marca e "Parceiros · Administração"), o "Precisa de ajuda?" e o botão de pausa ficam sobre o vídeo nos dois temas. Por isso a marca usa só a imagem escura ("Flow" creme), e a classe `ff-entrada-cena` troca os tokens de texto ali dentro: creme da marca e um secundário quase creme. O link do suporte vai no creme, sublinhado: o vermelho, mesmo o claro do tema escuro, cairia abaixo de 4,5:1 nos trechos claros da cozinha; o acento claro fica só no anel de foco. O cartão continua no tema da pessoa, com uma sombra mais funda. A escolha do ambiente (`/entrar/escolher`), que tinha texto solto sobre o fundo, foi para um cartão igual.
- Véu escuro em gradiente sobre o vídeo, registrado como exceção funcional à regra "sem vidro, gradiente, glow" em `.interface-design/system.md`, com o mesmo critério da máscara do trilho de filtros: é ele que dá o contraste. Deitado, o texto fica no corredor escuro e o véu só pesa no alto, no pé e nas bordas; em pé não há corredor, e o véu é forte em toda a altura (no mínimo 66 %, o que dá 4,5:1 ao creme até sobre um pixel branco). Sem sombra de texto e sem brilho na marca. A linha do `/entrar` no `system.md` ganhou a sucessora de 14/12.
- Sai o filete vermelho de 3 px do topo, que a referência não tem. A marca vai a 72 px na tela grande e alta (≥ 1024 × 900), como na referência. Os números do recorte da marca, iguais aos do shell, não mudam. No papel, o "Flow" creme escurece até o quase preto da imagem clara.

**Revisão independente (14/12):** um revisor separado, só leitura e sem rede, analisou o PR #198 e deu "aprovado com ressalvas" (parecer publicado no PR). Confirmou os quatro arquivos limpos: sem a tela gravada, sem o e-mail, sem som e sem metadados pessoais. Ressalvas e o que foi feito:
1. Contraste em pé no tablet: o secundário caía a 3,05:1 (820 × 1180) e a 2,6–2,9:1 (768 × 1024) nos 5 % mais claros do fundo; o rodapé chegava a 1,67:1 (1024 × 1366). Feito: véu forte em pé, secundário quase creme e link em creme.
2. Sem como pausar o laço infinito (WCAG 2.2.2). Feito: o botão acima.
3. Conflito com a regra de design "sem gradiente". Feito: a exceção registrada e a linha do `/entrar` atualizada.
4. Testes fracos: 14 de 29 mutações passavam. Feito: a escolha do vídeo virou função pura testada (`videoDoFundo`, `quadroDoVideo`, `recusaDefinitiva`); o vídeo e o botão são renderizados de verdade; o teste confere o fundo atrás da coluna, o contraste do pior caso a partir do próprio CSS, a impressão, a exceção no `system.md` e as trilhas dos MP4 (só `vide`; a mesma leitura acha `soun` no original).
5. Impressão com o "Flow" invisível e a sombra da marca. Feito: o "Flow" escurece no papel e a sombra saiu.
6. Peso e a promessa da economia de dados. Feito: CRF 30 (de 3,2 MB para 1,9 MB nos dois vídeos) e o texto diz onde o navegador informa.
7. Hipótese do botão de play por cima quando o aparelho recusa tocar. Feito: volta ao quadro.

**Segunda rodada (14/12, mesmo revisor):** aprovado, com as sete ressalvas resolvidas (parecer no PR). Ele remediu o contraste com os quadros novos: em pé, 6,38:1 ou mais nas posições do texto; deitado, 11,97:1 ou mais. Das 14 mutações que passavam, 8 passaram a ser pegas. Dois pontos menores, corrigidos depois: o botão entrava após a hidratação e subia marca e cartão em 28 px (agora o lugar dele vem do servidor), e, após uma recusa, cada giro da tela remontava o vídeo (agora a recusa fica lembrada). A lógica de tocar ou pausar virou função testada (`tocarOuPausar`): o teste confere que pausar chama `pause()`, que o botão chama a troca e que só a recusa definitiva volta ao quadro. Nove mutações conferidas à mão foram pegas: sem `pause()`, botão sem `onClick`, recusa ignorada, sem o mudo, "Flow" claro no papel, véu anulado, vídeo no papel, botão vermelho escuro e o lugar sem altura.

**Provado (local, 14/12):**
- `tests/entrada-unificada.test.ts`: 30 de 30. `npm run typecheck`, `npm run gate` e o ESLint dos arquivos tocados sem erro. Suíte inteira (`npx vitest run`): 5.947 passaram e 1.821 foram pulados, os de banco (sem PostgreSQL nesta máquina): pulados não aprovam o portão. O portão completo do primeiro commit (banco, testes e build) passou na integração contínua do PR.
- Prévia local (`next dev`, sem banco): no computador (1440 × 900) o vídeo largo tocou mudo e em laço; no celular (375 × 812), o vertical; no tablet deitado (1024 × 768) com o tema escuro, cartão escuro e capa legível. Pausar parou o vídeo de fato, retomar voltou a tocar e, pausado, girar trocou o recorte sem tocar. Com o lugar reservado, o deslocamento de layout na carga caiu a 0,001 em 1440 × 900; em 820 × 1180 sobra 0,02, do "Entrar com o rosto", que surge no navegador depois de checar o aparelho e já era assim antes.
- Contraste medido nos quadros reais (18 por vídeo, com o véu do CSS e o texto nas posições reais), pelo pior pixel visível sob o texto: em pé, 7,07:1 (820 × 1180), 8,64:1 (768 × 1024), 7,31:1 (1024 × 1366), 7,85:1 (375 × 812) e 8,94:1 (390 × 844); deitado, 15,3:1 (1024 × 768) e 13,8:1 (1440 × 900).

**Limite:** o portão completo (banco efêmero, e2e no navegador, build) não rodou nesta máquina. O vídeo não foi visto em iPhone real. A impressão foi conferida pelo CSS, não impressa. A pausa não tem e2e: o Chromium do Playwright em geral não lê H.264, então lá o vídeo e o botão somem; um e2e precisaria do Chrome ou de um WebM.

**Reversão:** reverter os commits; os quatro arquivos de `public/entrada/` e a linha do `system.md` saem junto. Não há migração.

### 553. 2026-12-18 · Ficha Técnica · "Pista quente" em onde fica e quanto dura; sai a coluna Fator

**Pedido de Rodolfo (18/12):** "precisa atualizar nas fichas do flowfoods para ter uma opção chamada pista quente" e, sobre a coluna Fator dos insumos da ficha, "deve ser retirada da ficha, não tem utilização".

**Pista quente:**
- Quinta conservação, entre a pista fria e o refrigerado: onde o preparo fica quente para servir (banho-maria, estufa). A linha abre em horas, como a pista fria. Ícone `ThermometerSun`, par do `ThermometerSnowflake` da pista fria.
- Entra no MESMO modelo da ficha e do insumo (decisão 61), não só na ficha: o pré-preparo copia a validade da ficha para o insumo produzido na mesma transação (decisão 62), então o insumo precisa da coluna também. Por isso a pista quente aparece no cadastro do insumo (prazo depois de aberto), na abertura de embalagem e na etiqueta, nos grupos da contagem de estoque e nos filtros por conservação.
- Banco: `20261226020000_erp_pista_quente_enum` só acrescenta o valor ao enum (o valor novo só pode ser usado depois do commit); `20261226030000_erp_pista_quente` acrescenta `validadePistaQuenteMin` (anulável) em `Insumo` e `FichaTecnica`, a faixa de 1 minuto a 730 dias, refaz com o mesmo nome os CHECKs da principal e do consumo imediato e o gatilho da abertura de lote. Toda linha antiga fica como estava. Se alguma linha antiga ferir a regra, o CHECK fica NOT VALID com WARNING, sem travar o deploy, e continua valendo para escrita nova.
- Planilha: coluna opcional `validade_pista_quente` (também "validade banho maria"); conservação "pista quente" ou "banho-maria". "pista" sozinha continua sendo pista fria.

**Fator:**
- Sai a coluna "Fator" (fator de correção, bruto ÷ limpo) do formulário da ficha e a frase que a explicava; a linha fica Insumo, Quantidade, Medida e Custo. Sai também do modelo da planilha para baixar e da ajuda "Montar a ficha" (versão 7).
- O que já está gravado não muda por efeito colateral (custo não muda sem alguém pedir): o item antigo com fator diferente de 1 leva o seu fator num campo oculto e continua mostrando "Bruto … (fator …)" embaixo da linha; trocar o insumo da linha volta o fator a 1. A planilha antiga que ainda traz a coluna `fator` continua lida do mesmo jeito. No detalhe e na impressão, o "bruto (fator)" só aparece quando algum item ainda tem fator.

**Escolhas de implementação (da sessão, não de Rodolfo):** pista quente no insumo além da ficha (consequência do modelo único); a posição na lista; o ícone; os sinônimos da planilha; preservar o fator antigo em vez de zerá-lo.

**Provado (local, 18/12, sobre a master 3be464b6):**
- PostgreSQL 16 descartável com os três perfis do portão (`scripts/preparar-banco-teste.sql`), `prisma migrate deploy` do zero e suíte inteira em série (`npx vitest run --no-file-parallelism`): 444 arquivos, 7.951 testes passaram, 1 pulado, nenhuma falha. Inclui `tests/erp-pista-quente.db.test.ts` (ficha → insumo produzido, filtro, abertura de embalagem pelo gatilho, CHECKs) e `tests/erp-pista-quente-migracao.db.test.ts` (dado antigo intacto nos três perfis, enum na ordem, CHECKs validados, conferidor sem pendência; linha antiga inválida = WARNING e NOT VALID sem travar).
- `npm run typecheck`, `npm run gate`, `npm run build` sem erro; `npm run lint` sem erro (avisos já existentes).
- Prévia local (`next dev`, massa `npm run e2e:semear`): no formulário da ficha, a linha "Pista quente" com ícone, abrindo em horas e virando a principal ao ligar; a lista de insumos com Insumo, Quantidade, Medida e Custo, sem Fator, no computador e a 375 px (sem rolagem lateral).

**Limite:** sem revisão independente. O e2e no navegador (`npm run e2e`) não rodou. Nada publicado. Para zerar os fatores antigos que existirem, é preciso uma decisão de Rodolfo (muda custo de ficha).

**Integração em 19/12.** As duas migrações seguem as de cozinha e de eventos financeiros. O conferidor aponta restrições ainda sem validação. A quinta opção vazia preserva a identificação dos envios anteriores. A planilha sem a coluna mantém o fator do mesmo ingrediente na mesma ficha, inclusive pré-preparo, mesmo em outra ordem. Uma escolha que volta à receita mantém o fator. Um rascunho com fator inválido usa o valor salvo ou 1 para item novo e avisa antes de salvar.

**Reversão.** Antes do primeiro uso da nova opção, é possível voltar o código mantendo as colunas anuláveis. Depois de gravar PISTA_QUENTE, manter um leitor compatível e corrigir na versão seguinte. O cliente Prisma anterior desconhece o novo valor. Preservar os dados e o enum.
