# Deploy no Dokploy

> **Estado em 25/09/2026:** feito. O app é o `flowfoods-web` (Docker Compose,
> projeto FlowFoods, composeId `JWsPI2ZLgUrh11MS_EwwB`), com
> `consultoriaflowfoods.com.br` e `www` no serviço `web`, porta 3000, Let's
> Encrypt. O app antigo `flowfoods` está parado e responde só em
> `flowfoods.76.13.230.78.sslip.io`; o novo tem também o provisório
> `novo.76.13.230.78.sslip.io`. Todo push na `master` publica sozinho
> (`deploy.yml` → `compose.deploy`). Para operar o painel sem clicar, use a
> ação `api` do `barney-ops.yml`.
>
> Lição do dia: a rota Traefik do app antigo tinha sido editada à mão (com
> `www`) e continuou segurando o domínio depois que ele foi parado — 502 até
> reescrever `application.updateTraefikConfig`. Domínio de compose só entra no
> ar no próximo deploy.


Eu não alcanço o Dokploy desta sessão — o proxy de saída recusa o túnel para o
domínio e para a VPS (verificado por `curl` e por Chromium). Então o deploy
ficou **zero-config**: os segredos se geram sozinhos no primeiro boot, e o seu
trabalho é apontar e clicar.

---

## Caminho curto — Docker Compose, sem configurar nada

### 1. Crie a aplicação

No projeto `flowfoods` → **Create Application** → tipo **Docker Compose**:

| Campo | Valor |
|---|---|
| Repositório | `Flowfoods/flowfoods` |
| Branch | `master` |
| Compose path | `docker-compose.yml` |

**Não precisa preencher Environment nenhum.** No primeiro boot, o serviço
`segredos` sorteia todos os tokens e guarda num volume — eles sobrevivem a
redeploy e nunca passam por chat, arquivo ou área de transferência.

> Desde 26/08 o Barney vive na `master` (merge `8b0b9aa`, portão verde) — o
> compose sobe da `master` e traz site + `/rodolfo` juntos. O serviço `web`
> serve TUDO: mova o domínio `consultoriaflowfoods.com.br` para ele (porta
> **3000**) e o app Nixpacks antigo fica redundante — pode ser pausado. Se
> preferir testar antes, dê um `staging.consultoriaflowfoods.com.br` ao
> compose e deixe o app antigo onde está.
>
> Se usar um domínio diferente de `consultoriaflowfoods.com.br`, defina UMA
> variável no painel: `NEXTAUTH_URL=https://<seu-dominio>` — o login redireciona
> por ela.

### 2. Deploy

Sobem cinco serviços, nesta ordem: `segredos` (gera e sai) → `postgres`
(espera ficar saudável) → `migrar` (aplica as migrations, roda a conferência e
sai; se a migration falhar, nada mais sobe) → `web` (sobe o Next) e `worker`
(fica dormindo; com `disparoAtivo=false`, o padrão, não envia nada). Desde
23/10/2026 o portão do GitHub roda a suíte inteira com um Postgres de serviço:
teste de integridade que falha segura o deploy (Ponto 4).

### 3. Abra o LOG do serviço `web`

Enquanto não existir admin, o log imprime um bloco assim:

```
────────────────────────────────────────────────────────────────
  PRIMEIRO ACESSO — abra este endereço para definir sua senha:

  https://<dominio>/rodolfo/setup?token=<token>
────────────────────────────────────────────────────────────────
```

Clique, defina a senha, pronto. O token morre na hora e a mensagem some dos
próximos boots. (O log do Dokploy só é visível para quem já administra o
painel — e o token é de uso único.)

### 4. Confira

```bash
./scripts/verificar-deploy.sh https://<seu-dominio>
```

Desde a decisão 550, o próprio workflow confere a versão no ar depois de cada
deploy confirmado. O build grava a **impressão do código** e o site a serve em
`/api/versao`. A impressão é um resumo sha256 dos arquivos do contexto do build,
isto é, o que o commit leva ao Docker já sem o `.dockerignore`. Não é o SHA do
commit. O job `impressao` calcula o mesmo resumo do commit aprovado pelo contexto
do Docker, com o mesmo `.dockerignore`. O passo "Conferir a versão servida"
espera até 6 min o site servir esse resumo e confere `/` e `/entrar`
respondendo 200, lendo de novo dentro do mesmo prazo. O resumo do job diz se
confere e, se não conferir, quais pastas da raiz diferem.

- **Não muda a impressão:** mudança só em `docs/`, `tests/`, `e2e/`, `.github/`
  ou nos `.md` da raiz, menos o `README.md`. É o que um filtro futuro poderia
  usar; ele continua desligado.
- **Muda a impressão:** qualquer outro arquivo do contexto, inclusive `.agents/`,
  `.claude/`, `clientes/` e arquivos soltos na raiz.
- **Fica fora da impressão:** os arquivos de compose da raiz (o painel pode
  reescrevê-los), a imagem base (`node:22-alpine`) e as variáveis do painel.
  Com mudança só neles, a impressão sai igual.

Antes do disparo, um passo só de observação registra se o código aprovado já
estava no ar e lê a ponta da master naquele momento (o painel publica a ponta da
master na hora do clone, que pode ser ainda mais nova). Ele nunca falha e segura
o disparo no máximo 15 s.

**Quando a master anda durante o portão:** o painel publica a ponta da master na
hora do clone, não o commit da execução. Se outro merge entrou enquanto o portão
rodava, o site passa a servir esse commit mais novo, e a conferência desta
execução fica vermelha. Se a ponta lida antes do disparo já era outro commit, X,
o resumo diz "A master já estava em X quando o deploy foi disparado" e "Não
repita este deploy". Repetir dispararia outro deploy à toa. A conferência fica
com a execução mais nova da master (a de X ou uma posterior), se o portão dela
passar: com dois merges seguidos, o GitHub pode cancelar o deploy que ainda
esperava a vez e rodar só o mais novo. Se a master só andou depois do disparo e a
ponta de agora é lida, o resumo diz para onde ela foi. Se a ponta do disparo não
foi lida, ele diz a ponta de agora, quando ela é lida e é outro commit, ou que
nenhuma das duas leituras deu certo. Nesses casos, pede para conferir no painel
qual commit foi publicado antes de repetir o deploy. Quando a ponta de agora é
este commit, a master não é a causa, e o resumo não fala dela.

Para comparar à mão, num clone limpo do commit, monte o contexto pelo próprio
Docker (aplica o `.dockerignore` e não baixa imagem nenhuma) numa pasta nova e
calcule, gravando a lista fora do clone:

```bash
contexto=$(mktemp -d)
docker build --quiet --output type=local,dest="$contexto" -f - . <<'DOCKERFILE'
FROM scratch
COPY . /
DOCKERFILE
node scripts/impressao-do-codigo.mjs --json "$contexto"
lista=$(mktemp)
node scripts/impressao-do-codigo.mjs --lista "$contexto" > "$lista"
echo "Lista em $lista"
```

Use sempre uma pasta nova: o exportador do Docker não apaga o que já havia no
destino. A lista gravada dentro do clone entraria no próximo cálculo.

O `--json` dá a mesma impressão que o site serve em `/api/versao`; o
`--lista` tem uma linha por arquivo, para achar qual difere.

### ERP no celular e avisos de movimentação

A instalação parte de `/entrar`. No iPhone, use **Compartilhar → Adicionar à Tela de Início** no Safari. No Android, use **Instalar aplicativo** ou **Adicionar à tela inicial** no menu do navegador. Abra o FlowFoods ERP pelo ícone, entre na conta, toque no sino e escolha **Ativar avisos**. Cada aparelho pede a própria permissão.

O Barney recebe avisos de formulário enviado, solicitação de acesso, mensagem recebida, pedidos de venda em produção, compras e estoque. A operação do parceiro recebe os eventos das lojas e módulos que a sessão pode consultar. Os avisos levam à tela autenticada correspondente. Movimentos de estoque de uma mesma loja gravados na mesma transação geram um aviso.

O Compose mantém a chave de assinatura Web Push no volume privado de segredos. Preserve esse volume nos backups e redeploys. Em instalação manual, a aplicação web e o worker precisam compartilhar uma `PWA_VAPID_SEED` estável de 32 bytes aleatórios em hexadecimal, fornecida pelo gerenciador de segredos. O worker envia os avisos após a gravação do evento e repete falhas temporárias. A entrega imediata no celular depende de conexão. Sair da conta ou trocar de acesso neste aparelho exige ativar os avisos novamente.

### Quando o WhatsApp entrar

No painel do serviço, preencha `EVOLUTION_API_URL` e `EVOLUTION_API_KEY` e
redeploy. O `EVOLUTION_WEBHOOK_SECRET` já existe no volume desde o primeiro
boot — para configurar o webhook na Evolution, pegue o valor no terminal do
container `web`:

```bash
cat /segredos/webhook_secret
```

O mesmo vale para o token do `--push` do ledsflowfoods:
`cat /segredos/leads_import_token`.

Qualquer variável definida no painel **vence** a do volume — é assim que você
troca um token sem mexer em volume.

---

## Caminho longo — três serviços na mão

Use se preferir controlar cada peça, ou se o compose falhar. É o mesmo
resultado, com mais cliques. Para gerar o bloco de Environment de uma vez:
`./scripts/gerar-env.sh https://<seu-dominio>` imprime tudo com os segredos já
sorteados.

## 1. Postgres

No projeto `flowfoods` do Dokploy → **Create Service → Database → PostgreSQL 16**.

- Nome: `postgres-flowfoods`
- Database: `flowfoods`
- Usuário e senha: gerados pelo Dokploy

Copie a **connection string interna** (a que usa o nome do serviço como host,
não `localhost`). Ela vira o `DATABASE_URL`.

> Se a RAM livre da VPS ficar abaixo de 1 GB depois de subir o Postgres, use o
> Postgres que já existe e crie só o banco `flowfoods` + um usuário próprio.
> Isso é parada de segurança do plano — não vale apertar a VPS por isso.

---

## 2. Gerar os segredos

Rode **no seu terminal**, um por vez. Não me mande os valores — eles vão direto
para o Dokploy:

```bash
openssl rand -hex 32   # NEXTAUTH_SECRET
openssl rand -hex 32   # ADMIN_SETUP_TOKEN
openssl rand -hex 32   # LEADS_IMPORT_TOKEN
openssl rand -hex 32   # EVOLUTION_WEBHOOK_SECRET
```

---

## 3. As variáveis

Cole em **Environment** dos **dois** apps (`web` e `worker`). As duas primeiras
seções são obrigatórias; o resto pode entrar depois.

```env
# Obrigatórias para subir
DATABASE_URL=postgresql://...        # do passo 1
NEXTAUTH_SECRET=...                  # openssl
NEXTAUTH_URL=https://consultoriaflowfoods.com.br
ADMIN_SETUP_TOKEN=...                # openssl — so para definir sua senha
LEADS_IMPORT_TOKEN=...               # openssl — separado: viaja em script

# WhatsApp — sem elas o portal funciona em DRY-RUN (não envia nada)
EVOLUTION_API_URL=https://sua-evolution/
EVOLUTION_API_KEY=...
EVOLUTION_INSTANCE=flowfoods-prospeccao
EVOLUTION_WEBHOOK_SECRET=...         # openssl
RODOLFO_WHATSAPP=5521996416060

# IA — opcional. Sem elas o Inbox funciona sem classificação e sem rascunho
ANTHROPIC_API_KEY=...
AI_DAILY_BUDGET_BRL=5
USD_BRL=5.40

# ERP — "entrar com o rosto" das pessoas dos parceiros (só no `web`). Opcionais:
# vazias = o mesmo endereço do NEXTAUTH_URL. Só preencha se o ERP rodar num
# endereço diferente do site (ex.: portal.consultoriaflowfoods.com.br).
ERP_WEBAUTHN_ORIGIN=https://consultoriaflowfoods.com.br   # endereço exato da página
ERP_WEBAUTHN_RP_ID=consultoriaflowfoods.com.br            # domínio (igual ou "pai" do endereço)

# Central de Integrações — iFood (INT-1.2; só no `worker`). Desligada por padrão.
INTEGRACAO_IFOOD_ATIVA=false                         # só "true" liga; qualquer outro valor deixa desligada
INTEGRACAO_CHAVE_CIFRAGEM=                           # vazia = a do volume de segredos (gerada sozinha; só o worker carrega); fixar: openssl rand -hex 32
IFOOD_API_BASE=https://merchant-api.ifood.com.br     # só o endereço oficial (outro valor é recusado)
IFOOD_TEST_CLIENT_SECRET=...                         # segredo do app Teste (C), INT-0.3 — nunca no Git, no Notion ou em chamado
# IFOOD_BI_CLIENT_SECRET=...                         # só depois de criar o app BI de produção (Rodolfo)
```

**Sobre a Central de Integrações:** o Client ID de cada app fica no cadastro do
app (tela do nível 1), e o segredo só aqui, no painel, com o nome que o cadastro
do app aponta. Para conferir sem mostrar valor nenhum:
`docker compose exec worker sh -c '. ./scripts/exportar-segredos.sh && npm run integracao:conferir'` (diz o que falta; não
chama o iFood). Trocar `INTEGRACAO_CHAVE_CIFRAGEM` só invalida o token guardado:
o serviço pede um novo.

**Primeira leitura TEST (INT-1.4):** com `INTEGRACAO_IFOOD_ATIVA=true` e o
segredo do app Teste (C) no painel, rode no servidor
`docker compose exec worker sh -c '. ./scripts/exportar-segredos.sh && npm run integracao:ler-test -- --client-id <Client ID do Teste (C)>'`
(opcional: `--loja <uuid>`, `--dia AAAA-MM-DD`, `--token-novo`). O comando
cadastra o app de teste na Central se faltar, lista as lojas que o app enxerga,
consulta o Analytics na loja de teste com o cabeçalho de homologação e grava a
evidência (sem token nem segredo) em `/tmp/integracao-leituras/` dentro do
worker. Ligar a chave sozinha não sincroniza nada.

Sem terminal no servidor: GitHub → Actions → **barney-ops** → `reerguer-vps`,
etapa `leitura-ifood-test`. Em `alvos`, tudo opcional e separado por vírgula:
o Client ID (sem ele, usa o do Teste (C)), `loja=<uuid>`, `dia=AAAA-MM-DD`,
`token-novo`. Um compose de uso único com o docker.sock roda o mesmo comando no
worker (com limite de 15 min), mostra só sim/não das variáveis da integração,
devolve o resultado no log e é removido no fim, mesmo se o job for cancelado.

Variável nova ou trocada no painel só chega ao worker depois de um deploy (o
container guarda o ambiente de quando subiu): salve no painel e rode o deploy
(Actions → "Portão e deploy" → Run workflow na `master`, ou o botão Deploy).

**Sobre o ERP do parceiro (`/entrar` e `/erp`):** não pede variável nova. O
rosto (passkey) só funciona em **https** (o navegador recusa em http, fora do
localhost) e fica preso ao domínio: trocar de domínio depois obriga cada pessoa
a ativar o rosto de novo (a senha continua valendo). O cookie da sessão do
parceiro é `__Host-ff_erp` em https e `ff_erp` em http. Enquanto o site
estiver em http, o botão "Entrar com o rosto" não aparece (só e-mail e senha).

**Limite de tentativas por IP:** o app usa o `X-Real-Ip` que o Traefik escreve
(ele descarta o que vier do navegador, na configuração padrão do Dokploy). Não
publique a porta 3000 do `web` direto na internet nem ligue
`forwardedHeaders.insecure` no Traefik: aí o cabeçalho pode ser inventado e o
limite por IP deixa de valer (o limite por e-mail continua).

**Sobre `RODOLFO_WHATSAPP` quando você usa o próprio telefone:** deixe o seu
número mesmo. O sistema detecta que o número que prospecta é o mesmo que
receberia o aviso e **desliga as notificações sozinho** — a resposta do lead já
chega no seu aparelho, mandar um aviso para você mesmo só gastaria atividade do
número. A tela de Config mostra "Modo telefone pessoal" quando isso acontece.

---

## 4. Migration

Roda sozinha a cada deploy, no serviço `migrar` do docker-compose (desde
23/10/2026): não configure "Pre-deploy command" no `web`. Para rodar à mão, no
terminal de um container com o banco:

```bash
npm run db:migrate
npm run erp:conferir-migracao
```

São **442 linhas, só CREATE** — nenhum DROP. Roda em banco vazio sem risco.

> **Nunca** rode `prisma migrate reset`. Apagaria a tabela `OptOut`, e opt-out
> apagado é obrigação de LGPD quebrada com gente que já pediu para sair.

---

## 5. App `web`

**Create Application** no projeto `flowfoods`:

| Campo | Valor |
|---|---|
| Repositório | `Flowfoods/flowfoods` |
| Branch | `master` |
| Build | Nixpacks (autodetecta Next.js) |
| Build command | `npm ci && npm run build` |
| Start command | `npm start` |
| Porta | `3000` |
| Domínio | `consultoriaflowfoods.com.br` + `www` |

O `npm run build` já roda `prisma generate` antes do `next build` — não precisa
de passo separado.

**Teste depois de subir:**

```bash
curl -s https://consultoriaflowfoods.com.br/api/webhooks/evolution
# {"ok":true,"rota":"webhooks/evolution","aguardando":[...]}
```

Se responder isso, o app subiu e o banco respondeu.

---

## 6. App `worker`

**Create Application**, mesmo repositório e mesma branch:

| Campo | Valor |
|---|---|
| Build command | `npm ci` |
| Start command | `npm run worker` |
| Porta | **nenhuma** |
| Domínio | **nenhum** |

O `postinstall` roda `prisma generate`, então `npm ci` basta.

O worker fica de pé, acorda a cada volta e pergunta se pode enviar. Com
`disparoAtivo=false` (o padrão) ele não envia nada — só dorme e loga. É seguro
subir antes de você estar pronto.

**Log esperado no start:**

```json
{"ts":"...","nivel":"info","msg":"worker iniciado","evolutionConfigurada":true,"tz":"America/Sao_Paulo"}
```

Se `evolutionConfigurada` vier `false`, faltou `EVOLUTION_API_URL`/`_API_KEY`.

**Diagnóstico rápido**, no terminal do container:

```bash
npm run worker:estado
```

Despeja a config em vigor e o estado do número — é o jeito mais rápido de
descobrir por que a fila não anda.

---

## 7. Instância na Evolution

Crie `flowfoods-prospeccao` e configure o webhook:

```
URL:    https://consultoriaflowfoods.com.br/api/webhooks/evolution
Header: x-webhook-secret: <EVOLUTION_WEBHOOK_SECRET>
Eventos: MESSAGES_UPSERT, MESSAGES_UPDATE, CONNECTION_UPDATE
```

Pareie o QR com o telefone. Confira em `/rodolfo/config`: a instância precisa
aparecer como `open`.

---

## 8. Sua senha

```
https://consultoriaflowfoods.com.br/rodolfo/setup?token=<ADMIN_SETUP_TOKEN>
```

Define a senha, o token para de valer. Depois disso, `/rodolfo/login`.

---

## 9. Checklist de corte

**Rode o verificador** — ele cobre sozinho a metade automatizável:

```bash
./scripts/verificar-deploy.sh
# ou, para um ambiente de teste:
./scripts/verificar-deploy.sh https://staging.consultoriaflowfoods.com.br
```

Ele não envia mensagem, não cria instância e não altera nada — só lê. Confere
que o site continua no ar, que o webhook está **fechado** para quem não tem o
segredo, que a importação recusa sem token, que `/rodolfo` exige sessão e que a
área privada está `noindex`. Sai com código 1 se algo reprovar, e a saída pode
ser colada inteira numa conversa para diagnóstico.

O que ele **não** consegue ver, e você precisa conferir no navegador:

- [ ] `/rodolfo/login` aceita a senha que você definiu
- [ ] `/rodolfo` mostra "Disparo desligado" (é o esperado no começo)
- [ ] `/rodolfo/config` mostra a instância `open`
- [ ] Log do worker: `worker iniciado`
- [ ] Importar um lote pequeno em `/rodolfo/leads` e ver os leads na lista
- [ ] `/rodolfo/barney` → Montar lote → **Simular o lote** → **ler o texto de uma
      mensagem inteira**, do gancho à assinatura
- [ ] Site em `/` continua igual ao que estava

Depois: ligar o disparo em Regras de envio → 10 envios manuais, um a um, em Cadência (com o disparo desligado nem o manual sai).

---

## Se der errado

| Sintoma | Causa provável |
|---|---|
| Build falha no `npm ci` | `package-lock.json` desatualizado no fork — rode `npm ci` local para confirmar |
| Build falha no Prisma | Falta `libc6-compat`/`openssl` — o Dockerfile já instala; se persistir, me mande o log |
| Erro 500 em toda tela do `/rodolfo` | Migration não rodou, ou `DATABASE_URL` errada |
| `/rodolfo/login` em laço | `NEXTAUTH_SECRET` ou `NEXTAUTH_URL` ausente/errada |
| Setup diz "Token inválido" | `ADMIN_SETUP_TOKEN` diferente do que está na URL |
| Esqueci a senha | Troque o `ADMIN_SETUP_TOKEN` no painel, Redeploy, abra o link novo do log do `web` (ver RUNBOOK) |
| Webhook responde 401 | `EVOLUTION_WEBHOOK_SECRET` diferente do header configurado |
| Tudo aparece "SIMULADO" | `EVOLUTION_API_URL`/`_API_KEY` ausentes — é o dry-run |
| Worker reinicia em laço | Olhe o log: quase sempre é `DATABASE_URL` |
| Deploy falha com "service migrar didn't complete successfully" e o site fica fora | A migration falhou: log do `migrar`, depois docs/RUNBOOK.md 1.2 (corrigir, `prisma migrate resolve --rolled-back <nome>`, redeploy) |
| Portão do GitHub vermelho em "Testes (com banco)" | Um teste de integridade falhou: o deploy não sai até corrigir (Ponto 4). O resumo do job mostra aprovados e pulados |
| "Conferir a versão servida" vermelho com o deploy `done` | O site não serve a impressão do commit aprovado em 6 min. O resumo do job mostra o que ele serve e as pastas diferentes. Se ele disser "A master já estava em X quando o deploy foi disparado", não repita o deploy: a execução mais nova da master (a de X ou uma posterior) confere a versão dela, se o portão dela passar. Nos outros casos (container antigo ainda no ar, build que não usou o commit, arquivo que o painel acrescentou ao contexto), confira no painel antes de repetir o deploy |
| Job `impressao` vermelho | O cálculo falhou (link simbólico ou nome com quebra de linha no commit, ou o Docker do runner não montou o contexto). O deploy sai igual, sem a conferência |

Rollback: o Dokploy guarda o deploy anterior. Como as migrations são só
aditivas, voltar a versão do app não quebra o banco — EXCETO se o deploy que
você quer desfazer parou numa migration com falha: aí o `migrar` da versão
antiga também para (erro P3009) até alguém rodar `npx prisma migrate resolve
--rolled-back <nome>` (docs/RUNBOOK.md 1.2).
