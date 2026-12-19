# Design System — ERP FlowFoods Barney (shell /erp e /rodolfo)

## Direção

**Personalidade:** precisão e densidade (central de operação de restaurante),
com a identidade editorial FlowFoods.

**Base:** quente (creme e preto, nunca cinza azulado). **Profundidade:**
bordas finas + UMA camada de superfície (`painel` sobre `fundo`); sombra no
que flutua (diálogo, gaveta, popover). Exceção específica aprovada em 29/10:
cards e seletor de módulos recebem borda e sombra tonal discreta da área.

Fontes: geometria e comportamento do kit Kairu Dark "pulso"
(`library:design-central-escura`, `src/design-kit.css` + `src/DesignKit.tsx`);
tabelas do Kairu Corporativo; cor e tipo FlowFoods (CLAUDE.md).

**Revisão de 21/10/2026 (kits lidos pelo MCP da Kairu):** a referência
principal passa a ser o **Kairu Editorial** (`library:design-estoque-editorial`
v1.2.0): título serifado, tons naturais, separadores delicados, sidebar creme,
número de tabela sem serifa, unidade ao lado do número, trabalho útil na
primeira dobra. **Corporativo** (`library:design-precisao-corporativo` v1.2.0)
segue nas tabelas densas. O **Dark** virou v2.0.0 (vidro, violeta, gradiente,
raio 24) e não é mais base: a geometria "pulso" já adotada fica, o resto não
entra. Acento continua o vermelho FlowFoods (o kit manda preservar a marca).

**Revisão de 09/11/2026 (padrão visual aprovado, aplicado em 11/11):** paleta,
raios e movimento abaixo valem para o shell e os componentes compartilhados
(`/erp` e `/rodolfo`, mais `/entrar` e o login do nível 1, que carregam os
mesmos tokens). Site e Portal do cliente (`.ff-site`) não mudam: a paleta
escura deles deixou de ser a do ERP (o teste `paleta-escura` trava as duas).

**Revisão de 18/11/2026 (visual da Apple, decisão 530):** Rodolfo pediu o
layout no padrão Apple (Human Interface Guidelines) e aprovou o protótipo com
as escolhas marcadas: letra do sistema da Apple no texto, títulos em Gelasio,
barras translúcidas. A identidade continua: creme, quase preto, o vermelho
como acento e Gelasio nos títulos. Entra por fatias: **A1 fundação** (letra,
barra do topo translúcida, segmentado, busca e botão secundário, aplicada);
A2 menu lateral em lista; A3 iPhone (barra de abas, título grande); A4 listas
agrupadas e formulários no estilo dos Ajustes; A5 folhas. Só no `.ff-app`:
site e Portal não mudam. Onde esta revisão e a de 09/11 divergem, vale esta.

## Tokens (`src/components/erp/tokens.css`, escopo `.ff-app`)

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `fundo` | #F5F2EB | #181917 | página |
| `painel` / `lateral` / `campo` | #FFFEFB | #242521 | card, tabela, diálogo, menu lateral, barra do topo, campo |
| `forte` | #EDE9E0 | #2D2D29 | cabeçalho de tabela, opção marcada (derivado, não consta do aprovado) |
| `texto` | #292B27 | #EEEAE0 | texto |
| `suave` | #686A61 | #B0B1A6 | texto secundário (aprovado #74766D dava 4,12:1 no claro; ajuste mínimo para 4,5:1) |
| `linha` | #E8E7DE | #3B3D35 | divisórias e bordas de superfície (sólida) |
| `linha-forte` | texto a 22 % | texto a 20 % | borda de campo e de botão secundário (derivado) |
| `acao` / `acao-hover` | #BC382E / #A72D24 | #B83D33 / #A63229 | botão principal |
| `sobre-acao` | #FFFDF8 | #FFFDF8 | texto do botão principal (5,5:1) |
| `acento` / `assinatura` | #BC382E | #EE8C7E | filete do topo, foco, aba ativa, o "Foods" da marca |
| `destaque` | #FBEBE5 | #3C2926 | opção escolhida, linha alvo, fundo do selo de erro cheio |
| `erro` | #BC382E | #EE8C7E | só em selo e texto, sempre com palavra |
| `ok` / `ok-fundo` | #42765B / #EDF4EC | #9BC8AA / #27372C | idem; o fundo só no selo cheio (par ≥ 4,5:1) |
| `atencao` / `atencao-fundo` | #926626 / #FAF2E1 | #E5BB76 / #393222 | idem |
| `bloqueio` | #262A23 a 32 % | preto a 56 % | fundo de modal e gaveta (a página segue reconhecível) |
| `sombra` | 0 18px 60px, 13 % | 0 18px 60px, 40 % | só no que flutua |
| `preenchimento` / `-forte` | #767264 a 13 % / 20 % | #EEEAE0 a 11 % / 17 % | trilho do segmentado, campo de busca, botão secundário (decisão 530) |
| `polegar` | #FFFEFB | #4A4B44 | opção marcada do segmentado |
| `material` | superfície a 92 % | superfície a 92 % | barra translúcida, com borrão |
| `lupa` | lupa em `suave` | lupa em `suave` | ícone do campo de busca (imagem de fundo) |

Farol e séries dos gráficos não mudaram, com uma exceção: `farol-vermelho` no
escuro passou de #F5424D para #F4656C (4,24:1 → 5,09:1 sobre a nova superfície).

Tema: cookie `ff_tema` (claro | escuro | sistema) lido no servidor → `data-tema`.
Cor de módulo: uma paleta central em `src/lib/erp/modulos.ts` para ícone,
card e menu, conforme a decisão do Notion de 29/10. O quadrado mantém fundo
a 14 % (claro) / 22 % (escuro), ícone na cor (escuro: misturado ao creme).
Cards e seletor usam fundo tonal de 7 % (12 % no realce), borda derivada da
tinta e sombra de 2–3 px. O item ativo do menu é a célula preenchida com
contorno e peso 600, na tinta da área, além de `aria-current`; o vermelho
continua no foco e no botão de marca. Liberação, erro e "Em breve" conservam
palavras e controles próprios; "Em breve" é neutro (`COR.futuro`), sem cor de
área.

## Tipo

Texto na letra do sistema (decisão 530): a SF no iPhone, iPad e Mac; nos outros
aparelhos, a do sistema deles (Segoe UI no Windows, Roboto no Android); a
Libre Franklin fica de reserva (`--ff-fonte-texto`). Gelasio nos títulos
editoriais: h1 da página, o título grande da Apple
(34 px/1,15, peso regular, em todas as larguras; decisão 532), título de gaveta
(20 px), número grande e título de estado vazio (sempre
`lining-nums tabular-nums`). Escala 12 · 13 · 14 · 15 · 17 · 20 · 34 (17:
nome das listas agrupadas, 500, decisão 533; título da barra das folhas,
600, decisão 534); título de painel 14 px/600. Mínimo 12 px (rótulo de grupo em caixa alta: 11 px; no menu lateral, desde a decisão 531, o grupo é em letra normal; nome da aba do celular, decisão 532: 10,5 px, como no iPhone). Caixa
alta só no rótulo de seção do hub e nos grupos do seletor de áreas.

## Espaço e raio

Base 4 px: 4 · 8 · 12 · 16 · 24 · 32. Conteúdo com 16/24/32 px de respiro
(celular/tablet/desktop), a escala que as telas e as barras fixas dos
formulários já usam; painel com 16/20. Raios nomeados (tokens `--ff-raio-*`, classes
`rounded-cartao|modal|popover|nav|botao|campo`): cartão 16, modal e gaveta 19,
popover 13, linha do menu 12, botão 10, campo 9. Ficam 7 (selo) e 10
(quadrado do ícone 40, segmentado).

## Padrões

- **Menu lateral** 232 px (68 recolhido), altura total, borda direita, na cor
  da superfície. Desde a decisão 531 (visual da Apple, fatia A2), os itens
  formam uma **lista**, como a barra lateral do iPad: uma linha por tela, com
  o ícone (20 px, na tinta da área) à esquerda e o nome (14 px) alinhado à
  esquerda; 44 px de altura mínima; o nome nunca é cortado (quebra em linhas e
  a linha cresce). No Início, cada área vem com o **quadrado de cor cheia**
  (28 px, desenho claro), como nos Ajustes do iPhone. **Ativo** = a linha
  preenchida na cor da área, com o nome e o ícone claros (≥ 4,5:1 em toda a
  paleta), peso 600 e `aria-current`; no escuro, o contorno na tinta da área
  (≥ 3:1) separa a linha da lateral; sob o ponteiro, a ativa não muda. Grupo
  com o nome em 13 px/600, em letra normal (sem caixa alta), e a seta de abrir
  e fechar (`aria-expanded`). Recolhido: a mesma coluna, só de ícones, com o
  nome na dica e para o leitor de tela. Seletor de área no topo; fase no
  rodapé. < 900 px: gaveta com a mesma lista.
- **Seletor de áreas** abre a **grade de módulos** (referência de 12/11/2026):
  no computador, desde a decisão 537, a **janela de Módulos central** (a da
  barra do celular no formato `central`: na área de trabalho, abaixo da barra
  do topo, até 760 px, quatro colunas e busca com o foco); na gaveta do
  celular, painel flutuante sob o seletor, que nasce dele pela Expansão
  (decisão 535), com um bloco por área em uso,
  sem cartão nem borda: ícone de cor cheia (a cor da área, desenho claro,
  44 px), nome em 14/600 e função curta em 12 px, centralizados, em duas
  colunas na gaveta (coluna mínima de 120 px; só 320 px com barra de
  rolagem clássica cai para uma). A janela central usa os blocos compactos
  da janela de Módulos; o Tab que sai pelas pontas dela segue como se ela
  estivesse logo depois do seletor. Área atual =
  bloco preenchido no tom da área, contorno na tinta dela, nome em 700 e
  `aria-current`; não clareia sob o ponteiro. Setas sem modificador andam
  pela grade (na gaveta e na janela de Módulos, `grade-teclado.ts`); o anel de foco fica por dentro do bloco (a grade rola). Escape
  fecha e devolve o foco ao seletor; clique fora fecha; o foco que sai pelo
  Tab fecha e fica onde foi (vale para todo `Popover`). A altura desconta o
  que fica acima do painel (mais na gaveta), com piso de 200 px: em tela
  muito baixa quem rola é a gaveta. **A lateral tem camada própria (`z-30`)**
  para o painel, que cobre o conteúdo, ficar por cima de tudo que a página
  posiciona (cards, barras fixas `z-20`, links de tabela no toque), e abaixo
  do véu da ajuda (`z-35`) e das camadas de tela cheia (`z-40`). **Regra:**
  nada que uma tela posiciona passa de `z-20`; exceções registradas: camadas
  de tela cheia (`fixed inset-0`, `z-40`) e a lista do seletor de item das
  fichas (`z-30`, presa ao campo e fechada por toque fora e pelo foco que
  sai, então nunca aberta junto com a grade). O ícone do
  próprio seletor é o mesmo, de cor cheia; cabeçalho de página e cards do hub
  seguem com o quadrado tonal. Num grupo separado e nomeado, o catálogo
  **"Em breve"**: bloco sem identidade de área, ícone só com contorno
  tracejado (enfeite; quem diz o estado é o rótulo e o selo), nome,
  finalidade e selo,
  como texto. Nunca link, botão, foco, busca ou consulta. Só o público
  autorizado enxerga o catálogo (`veCatalogoEmBreve`): hoje, o nível 1 dentro
  de um parceiro, pela mesma fonte do hub dele; as pessoas do parceiro não
  veem módulo futuro até o público delas ser definido. Fora de um parceiro o
  seletor do nível 1 não lista futuros. Na gaveta do celular o painel fica na
  largura dela.
- **Janela de módulo** (piloto, decisão 526; só nível 1, área Rede e Equipe):
  a tela abre num diálogo nativo por cima da página, que não sai do lugar
  (rota interceptada: o link direto e a recarga mostram a tela inteira; da
  tela inteira de uma das telas da janela, as outras abrem como tela
  inteira). Cabeçalho com ícone de cor cheia, nome da janela (não é título;
  o h1 é o da tela), contexto do topo e os botões Voltar, Minimizar,
  Expandir (`aria-pressed`, nome fixo) e Fechar (44 px); abas da área, as
  mesmas do menu, num trilho que rola. A janela é uma entrada no histórico:
  abas e links para telas dela substituem o endereço; Voltar anda pela
  pilha da janela; Fechar e o voltar do navegador voltam à página de trás.
  Até 1040 px × 88 % da altura; Expandir ocupa a tela; no celular é a tela
  toda. O shell (trilha, menu, ajuda, Voltar) continua descrevendo a página
  de trás; a caixa "Como funciona" não aparece na janela; o aviso de
  situação do parceiro aparece. Alteração não salva (por formulário, na
  hora) pergunta antes de fechar, voltar, trocar de aba, seguir link ou
  abrir a busca, dentro da janela. Minimizar guarda tudo; "Reabrir" fica na
  barra do topo a partir de 1440 px (o nome encolhe e fica o ícone, com o
  mínimo do conteúdo inteiro: 60 px, ou 76 px com o ponto; o lugar na barra
  tem o mesmo mínimo e quem cede é a trilha) e, abaixo disso, numa
  faixa no alto do conteúdo, no fluxo (presa, cobriria as barras que as
  telas prendem). A rolagem do fundo trava por CSS (`html:has(...)`), nunca pelo
  estilo do body, que o `Dialogo` guarda e devolve. Usa a classe do diálogo
  do kit (entrada, fundo, movimento reduzido). Os testes que varrem rotas
  ignoram só o espaço `@janela` (as páginas dele reexportam rotas que já
  entram na conta ou são rotas vazias).
- **Busca ⌘K** (decisão 527): acha telas, ações e parceiros do menu de
  quem busca, sem acento e sem diferença de maiúsculas. Primeiro o que casa
  pelo nome ou pelo detalhe (área · função), na ordem do menu; depois o que
  só casa pelos `termos` da área ou da aba, pelo começo de uma palavra:
  Financeiro e Financeiro e Resultados, Gestão, Configurações e Configuração,
  iFood e Integração, Analytics. Os termos não aparecem, não mudam o
  primeiro resultado de antes e nunca criam destino: módulo sem tela não
  vira resultado.
- **Barra superior** 64 px, borda inferior, no **material translúcido**
  (decisão 530): a superfície a 92 % com borrão (`saturate(180%) blur(20px)`),
  num `::before` por trás do conteúdo (no próprio elemento, o borrão tiraria
  do lugar os popovers fixos da barra). 92 % é o mínimo para o texto
  secundário da barra ficar com 4,5:1 mesmo com conteúdo preto ou branco
  rolando por baixo. Sem suporte ao borrão ou com a transparência reduzida no
  aparelho (nos navegadores que informam a preferência), a barra é sólida. O
  próprio cabeçalho nunca leva `transform`, `filter`, `will-change`, `contain`
  nem `content-visibility`, nem com variante (`lg:`) ou valor arbitrário
  (`[transform:…]`):
  tiram os painéis fixos do lugar. Sob o ponteiro ou com o menu
  aberto, o texto dos botões da barra vai para `texto`.
- **Botão** 40 px (44 no celular), padding 16, raio 10, 14 px/600. Um
  primário por tela. Variantes: primario (texto `sobre-acao`), secundario (o
  cinza da Apple: `preenchimento`, borda transparente que só aparece no alto
  contraste, texto na cor do texto), perigo (sob o ponteiro, `destaque`),
  fantasma (`classeDeBotao`).
- **Controle segmentado** (`Segmentos`, `FiltroEmLinks`): trilho em
  `preenchimento` com borda transparente (borda `erro` só com erro), opção
  marcada num polegar claro (`polegar`) com sombra, contorno fino em
  `linha-forte` e 600; todas as opções na cor do texto; foco visível na opção.
- **Campo de busca** (todo `input[type=search]` do ERP): `preenchimento`, sem
  borda, raio 10, lupa à esquerda; com `aria-invalid`, a borda `erro` volta.
  Texto de exemplo no texto a 75 %: sobre o preenchimento, o `suave` daria
  4,22:1 no fundo creme.
- **Campo** 42 px (44 no celular, fonte 16 px), raio 9, borda `linha-forte`,
  fundo `campo`, rótulo persistente 13 px/500, erro embaixo ligado por
  `aria-describedby`. Texto de exemplo em `suave` inteiro (a 70 % caía a 3:1).
- **Card** borda `linha`, raio 16, cabeçalho 48 px com título 14 px/600,
  corpo 16/20.
- **Selo** sempre sobre a superfície (opaco: o contraste da palavra não
  depende de onde pousa); `cheio` usa o fundo do par (`ok-fundo`,
  `atencao-fundo`, `destaque`). Palavra de estado solta (`ok`, `atencao`) vai
  sobre `fundo` ou `painel`, nunca sobre `forte` (4,4:1 e 4,2:1 no claro).
- **Histórico** wrapper `HistoricoRecolhivel` sobre os registros já autorizados:
  fechado ao entrar, voltar, restaurar cache ou trocar pessoa/parceiro/visão/objeto;
  preserva expansão ao filtrar/atualizar a mesma consulta. `summary` nativo,
  Ver/Ocultar histórico, `aria-expanded`, foco e toque; links acessórios ficam
  fora do acionador. Alertas e pendências operacionais permanecem visíveis.
- **Voltar** reutiliza o controle de cadastro. Nas listas/hubs inventariados,
  origem comprovada na navegação atual e no mesmo contexto, depois pai
  autorizado e raiz; sem destino seguro, botão inativo explicado. Não usa
  `history.back`. Links de saída dos formulários alterados pedem confirmação.
- **Tabela** linha 44 px, cabeçalho em `forte` 12 px/600, números tabulares à
  direita, sem card em volta de número; no celular, colunas viram linha de
  apoio.
- **Cabeçalho de página** (título grande, decisão 532): h1 Gelasio 34/1,15,
  sem o quadrado da área + subtítulo com contexto e contagem (13 px no
  celular, 14 a partir de 640) + ação à direita + busca/filtros abaixo. A cor
  da área fica no menu, nos cards e na aba do celular.
- **Lista agrupada no celular** (decisão 533): nas listas que viram linhas
  abaixo de 640 px (insumos, fichas, notas), `ff-lista-agrupada` com o
  separador onde começa o texto (`--ff-recuo-da-lista`: 16 px; 72 depois da
  miniatura; 52 depois da caixa de marcar), nome 17/500 que quebra (nas
  notas, o fornecedor corta com reticências; nos insumos com a caixa de
  marcar, abaixo de 340 px, com hífen só em palavra de 10 letras ou mais),
  apoio 13 e a seta de abrir (`ff-seta-da-linha`) por último dentro do
  link; ações (Editar, Remover) numa linha própria, embaixo; o painel em
  volta, no celular, sem borda e com raio de 12 px.
- **Folha** (decisão 534): o diálogo que não é gaveta tem a barra das folhas,
  título no centro em 17/600 na letra do sistema; todo diálogo e gaveta tem o
  fechar redondo (X num círculo de 30 px no `preenchimento`, alvo de 44). No
  celular, a folha (`sheet`) fica presa embaixo com cantos de 14 px e entra de
  baixo (opacidade + 28 px, 220 ms); sem puxador. Com o título escondido
  (busca ⌘K), só o título para o leitor de tela, sem barra e sem fechar: o
  conteúdo traz o próprio fechar.
- **Interruptor** (decisão 533): `INTERRUPTOR` num `input type="checkbox"
  role="switch"` para o que liga e desliga ("onde fica" da ficha, prazo
  depois de aberto do insumo), na ponta da linha; 51 × 31, ligado no `ok`,
  desligado com contorno no `suave`; foco é o anel neutro dos campos; cores
  forçadas voltam à caixa do sistema. Ajuda e mensagens dizem "ligue" e
  "desligue", não "marque".
- **Barra de Módulos** (decisão 535; substitui a barra de abas da 532),
  abaixo de 900 px, onde não há menu lateral: cinco posições, o **Módulos**
  fixo no centro (quadrado 48 × 32 no `acao` com o desenho claro, nome na
  tinta do `acento`, em 600) e quatro atalhos laterais, as quatro primeiras
  áreas da pessoa na ordem do menu (com menos de quatro, o Início entra
  primeiro; o Módulos não sai do centro). Lista de 58 px no material
  translúcido; ícone 24 sempre na tinta da área (a Cápsula não recolore),
  nome 10,5/500 em `suave`; o atual em 600 na cor do texto, com
  `aria-current`. **Cápsula**: um único fundo de 56 × 32, raio 11, no tom
  da área (16 % sobre o painel), que desliza de coluna em coluna
  (`transform` e opacidade, 220 ms); fora dos atalhos ela some; o Módulos
  nunca a recebe. No celular, em largura cheia no pé; no tablet (640 a
  899 px), flutuante no centro, 480 px, raio 20, 12 px acima do pé, sem
  `transform`. Some nas telas com barra fixa de ações (`data-barra-fixa`,
  obrigatório em toda barra fixa no pé) e com um campo de texto em foco,
  menos a busca da janela de Módulos (`data-mantem-barra`); sem `:has()`,
  não aparece. O conteúdo reserva o espaço dela (`--ff-reserva-da-barra`:
  59 px no celular, 72 no tablet). Só no ERP do parceiro (`/erp`); no nível
  1 (`/rodolfo`), não. O menu inteiro segue na gaveta do botão de menu.
  **Editar barra** (decisão 536): no rodapé da janela de Módulos, um
  seletor por posição (rótulo "1º atalho · à esquerda do Módulos"), com
  "Voltar ao padrão" (fantasma), "Cancelar" (fantasma) e "Salvar barra"
  (primário); repetição dita em `erro` e salvar travado. A escolha é por
  vínculo pessoa × parceiro e nunca abre destino fora do menu.
- **Janela de Módulos** (decisão 535): abre acima da barra pela Expansão,
  painel com raio 19 e sombra: título "Módulos" em Gelasio 20, fechar,
  "Buscar módulo" e a grade compacta (Início, áreas com tela, "Em breve"
  como texto), duas colunas no celular e três no tablet. Bloco compacto:
  ícone cheio de 28, nome curto 14/600 (13 abaixo de 360 px), fundo e borda
  tonais da área; a atual com contorno de 2 px na tinta, 700 e
  `aria-current`. Comporta-se como o painel do seletor (não bloqueia,
  Escape e fechar devolvem o foco, toque fora e foco que sai fecham).
- **Hub** grade 4 (≥ 1280) e 2 no tablet e no celular; card com ícone, nome
  15/600, subtítulo 13; no celular, compacto (nome 14, descrição em até 3
  linhas, sem os links das abas). O catálogo **"Em breve"** (só para quem o
  enxerga) é a última seção, depois das áreas e dos indicadores: card neutro
  e tracejado, com nome e
  finalidade inteiros (sem reticências nem corte de linhas) e o selo (mais o
  cadeado em CRM Time e CRM Clube, lido como "Com cadeado"), sem link. Com
  uma loja escolhida a Home analítica toma o lugar do hub e o catálogo fica só
  no seletor de áreas.
- **Caixa "Como funciona"** dentro do `PageHeader`, entre o título e a busca
  (`ContextoDaCaixa`): rótulo 13/600, sem repetir o nome da tela em serifa.
- **Toque** (`pointer: coarse`, tablet e celular): todo alvo volta a 44 px; link
  de texto em tabela e na trilha ganha área de toque de 44 px invisível.
- **Menu**: grupo com um item só vira o item direto (sem cabeçalho).
- **A conta** (assinatura do ERP de custo): custo por unidade em Gelasio +
  a conta por extenso em 12 px tabular ("R$ 89,90 + R$ 5,00 frete ÷ 5 kg =
  R$ 18,98/kg"), igual na prévia, na lista, no detalhe e no histórico. Sem
  preço = selo "Sem preço" (tom atenção), nunca R$ 0,00.
- **Barra de lista** busca + Filtrar na mesma linha, selects e marcadores na
  grade abaixo (2 colunas no celular, uma linha ≥ 1024); estado na URL;
  "Limpar" só com filtro ativo.
- **Formulário de cadastro** em tela própria (max 768), painéis por assunto
  ("O que é", "Como você compra"), resumo de erros quando há mais de um,
  Cancelar (fantasma) + ação principal à direita; bloqueado = fieldset
  desabilitado com o motivo.
- **Foto de cadastro** (ficha técnica, 1.2): miniatura 44 px raio 7 com borda
  `linha` na lista; 4:3 raio 10 no detalhe e no formulário; sem foto = quadro
  `forte` do mesmo tamanho (a linha não pula). Foto e descrição no topo do
  detalhe: quem opera bate o olho e sabe o que é.
- **Custo incompleto**: selo "Custo incompleto" (tom atenção) no lugar do
  número na lista; no detalhe, o parcial com "sem contar X (sem preço)".
- **Foco** anel 3 px `acento`, folga 4 px (campo: 1 px).
- **Movimento** um token de 220 ms. Entrada de modal e popover: opacidade +
  `translateY(-7px) scale(.98)`, `cubic-bezier(.2,.8,.2,1)`; **Expansão**
  (decisão 535, padrão aprovado em 23/11 para janelas e painéis): opacidade
  + `scale(.3)` a partir do centro do acionador (`transform-origin` medido
  ao abrir), hoje na janela de Módulos, na grade do seletor de áreas e em
  todo painel da barra do topo (decisão 537); as folhas e gavetas ainda não; folha no
  celular (decisão 534): opacidade + `translateY(28px)`, de baixo; gaveta de detalhes:
  opacidade + `translateX(28px)` pela direita (o menu do celular espelha, pela
  esquerda); fundo de bloqueio: só opacidade, `ease`; botões e navegação: cor,
  fundo e borda. **Fechar é imediato**, sem animação de saída. Sem laço,
  vai-e-vem ou atraso. `prefers-reduced-motion` zera tudo, inclusive o
  `::backdrop`.
- **Camadas** popover ancorado ao botão, que desliza para caber na tela (12 px
  de folga) sem mover o acionador; abre por clique, toque e teclado; Escape e
  toque fora fecham; o foco volta ao botão. Modal e gaveta = `<dialog>` nativo:
  nome acessível, fundo inerte, Tab contido, Escape, clique no fundo, retorno
  do foco. Abaixo de 600 px a gaveta de detalhes ocupa a largura disponível;
  nunca duas gavetas empilhadas. Abrir, animar e fechar não gravam nem enviam.
  Não há toast no kit: confirmação e erro continuam na própria tela
  (`MensagemDeResposta`, `Resultado`, `Aviso`).

## Decisões

| Decisão | Razão | Data |
|---|---|---|
| Só bordas + uma superfície | ferramenta densa; sombra não carrega informação | 2026-10-16 |
| #C41522 no botão, #EA1D2C no acento | #EA1D2C com branco dá 4,47:1, abaixo de AA em 14 px | 2026-10-16 |
| Sem vidro, gradiente, glow, Inter do kit | identidade FlowFoods e avoid-ai-design (K3, C1) | 2026-10-16 |
| Formulários em tela própria, não painel lateral | sem JS, tela cheia no celular, voltar funciona | 2026-10-16 |
| Referência principal Kairu Editorial; Dark v2 fora | Dark v2 tem vidro e gradiente; Editorial é a identidade FlowFoods | 2026-10-21 |
| Caixa de ajuda abaixo do título | o título vem primeiro; a aula não empurra a tela | 2026-10-21 |
| 44 px por `pointer: coarse` | tablet deitado é dedo, não mouse | 2026-10-21 |
| Hub 2 colunas no celular | Ref.1 do plano vence o kit | 2026-10-21 |
| Erro escuro #F5525A | #F2323F dava 4,42:1 na linha destacada | 2026-10-21 |
| Máscara na borda do trilho de filtros no celular | indício de rolagem (funcional, não decorativa) | 2026-10-16 |
| Paleta, raios e movimento do padrão aprovado em 09/11, só no `.ff-app` | decisão de Rodolfo após experimentar a prévia; site e Portal ficam fora (substitui, para o ERP, o cruzamento da decisão 476) | 2026-11-11 |
| `suave` claro #686A61 e `farol-vermelho` escuro #F4656C | os aprovados davam 4,12:1 e 4,24:1 nas superfícies reais; ajuste mínimo, mesma matiz | 2026-11-11 |
| Lateral em grade de 2 colunas mantendo 232 px (a confirmar com Rodolfo) | "Movimentações" a 12 px/600 pede 92 px; a 142 px os nomes reais só cabem em uma coluna | 2026-11-11 |
| Assinatura `Marca` mantida | não há arquivo de logo oficial no repositório; a marca textual da prévia não a substitui | 2026-11-11 |
| "Em breve" como catálogo de apresentação, só para público autorizado (hoje, o nível 1) | regra do plano de 11/11: futuro não aparece a todo perfil; o público do parceiro é decisão do proprietário, ainda em aberto | 2026-11-12 |
| Selo sobre superfície opaca; tinta só no `cheio`, pelos pares aprovados | `ok` a 15 % dava 4,28:1 com a cor nova; o fundo opaco tira o selo da conta de onde ele pousa | 2026-11-11 |
| Visual da Apple no ERP, em fatias (decisão 530); substitui "sem vidro" e a Libre Franklin no texto | pedido de Rodolfo e protótipo aprovado; a identidade (creme, vermelho, Gelasio) continua | 2026-11-18 |
| Material da barra a 92 %, com o borrão num `::before` | menos opaco, o texto secundário cai abaixo de 4,5:1 com conteúdo escuro por baixo; no próprio elemento, o borrão desloca os popovers fixos | 2026-11-18 |
| Texto de exemplo da busca no texto a 75 % | o `suave` sobre o preenchimento dava 4,22:1 no fundo creme | 2026-11-18 |
| Na barra translúcida, sob o ponteiro, o texto vai para `texto` | o `suave` e o texto a 75 % sobre o realce caíam a 4,17:1 e 4,34:1 no pior caso | 2026-11-18 |
| Borda transparente no secundário, no trilho do filtro e na busca da barra | some no visual normal e devolve o contorno no alto contraste (cores forçadas) | 2026-11-18 |
| Menu lateral em lista, ativo na cor cheia da área (decisão 531); substitui a grade de duas colunas | barra lateral do iPad, do protótipo aprovado; a seleção cheia tem nome claro ≥ 4,5:1 e contorno ≥ 3:1 no escuro | 2026-11-18 |
| Título grande (Gelasio 34 px, sem o quadrado da área) e barra de abas no celular (decisão 532) | protótipo aprovado; a aba repete entradas do menu, some com barra fixa de ações e com o teclado | 2026-11-18 |
| Listas agrupadas no celular (insumos, fichas, notas) e interruptor para o que liga e desliga (decisão 533) | protótipo aprovado; o desligado com contorno no `suave` para 3:1; o formulário manda o mesmo de antes | 2026-11-19 |
| Folhas: barra com título no centro (17/600), fechar redondo; no celular, entrada de baixo e cantos de 14 px (decisão 534) | protótipo aprovado; sem puxador (nossas folhas não mudam de altura nem fecham ao arrastar) | 2026-11-19 |
| Barra de Módulos de cinco posições, Cápsula, janela de Módulos e Expansão; FlowFoods numa linha (recorte da imagem oficial); logo da marca ao lado do nome, e sem ela no celular (decisão 535) | prévia final aprovada em 23/11; a Cápsula no tom da área a 16 % deixa o ícone ≥ 3:1 e o nome ≥ 4,5:1 em toda a paleta | 2026-11-24 |
| "Editar barra" (seletores por posição, salvo por vínculo) e "Trocar logo da marca" no seletor (o editor da Identidade visual numa janela); Expansão no painel da marca (decisão 536) | prévia final aprovada em 23/11; seletor nativo em vez de arrastar: funciona com teclado, leitor de tela e toque sem gesto escondido | 2026-11-24 |
| Porta única `/entrar` (login unificado, referência visual v3 do Notion): FlowFoods e BARNEY OS centralizados (o mesmo recorte da imagem oficial do cabeçalho, a 56 px; 42 no celular), "Parceiros · Administração", cartão claro de 520 px com sombra leve, campos de 52 px, rótulos em letra normal, "Esqueceu a senha?" ao lado do rótulo (abre a troca assistida no próprio cartão), "Manter conectado" e suporte abaixo; sem cabeçalho, rodapé ou slogan. "Entrar com o rosto" compacto, sem divisor | pedido de Rodolfo em 01/12 sobre a referência registrada em 30/11; o rosto continua porque já existia e só aparece onde o aparelho o permite | 2026-12-01 |
| Porta única `/entrar` sobre o vídeo de abertura (decisão 552): cozinha animada em tela cheia, capa e suporte em creme sobre o escuro, cartão no tema da pessoa com sombra mais funda, marca a 72 px em tela ≥ 1024 × 900, sem o filete do topo e com o botão de pausar a animação (WCAG 2.2.2); substitui, no `/entrar`, o fundo creme e a sombra leve da linha de 01/12. **Exceção a "sem gradiente": o véu escuro sobre o vídeo** | pedido de Rodolfo em 14/12 (imagem e vídeo de referência); o véu é funcional, não decorativo, como a máscara do trilho de filtros: é ele que dá 4,5:1 ao texto sobre a cozinha (em pé, até sobre o branco). Sombra de texto e brilho na marca ficaram fora | 2026-12-14 |
- **A cascata (1.3)**: item de pré-preparo = nome com link + selo neutro
  "Pré-preparo"; embaixo, "De onde vem: R$ X por kg (R$ total ÷ rende)" em
  `<details>` que abre a receita dele (filete esquerdo `linha-forte`, 12 px,
  custo de cada item). Fator de correção: quantidade LIMPA no campo, "Peso
  bruto 354 g para 300 g limpos (fator 1,18)" em 12 px suave. Incompleto em
  cascata = selo "Incompleto" (atenção) e a frase com o insumo que falta.
- **Validade por conservação (1.4)**: bloco "Onde fica e quanto dura", o
  MESMO na ficha e no insumo — 4 linhas (marcar + ícone funcional da
  conservação + nome; número inteiro; dias/horas; "Principal" em rádio, só
  entre as marcadas na ficha), cabeçalho de coluna a partir de 640 px. No
  detalhe, lista com ícone, nome, "principal" em 12 px suave e a validade em
  600 tabular à direita; nas listas, a frase "Refrigerado: 3 dias · Congelado:
  30 dias". Não informada = texto (atenção no pré-preparo), nunca um prazo
  inventado. Ícones: Seco `Package`, Pista fria `ThermometerSnowflake`, Pista quente `ThermometerSun`,
  Refrigerado `Refrigerator`, Congelado `Snowflake`, sempre com a palavra.
- **Compras (1.5)**: nota em tela própria (max 896) com três painéis ("A
  nota", "Itens", "Frete e total"); item = insumo, embalagem (padrão, outra
  ou "A granel (por kg)"), quantidade e o VALOR TOTAL DO ITEM; embaixo de cada
  item, em 12 px tabular, "4,54 kg · R$ 65,54/kg com frete · hoje R$ 57,27/kg".
  Total digitado com a conta ao vivo ("… = R$ 471,50 · confere com a nota" em
  `ok`, ou "diferença de R$ X" em `atencao`). Dois envios: "Conferir o
  impacto" (secundário, só prévia) e "Lançar nota" (primário). A prévia é um
  painel com subtítulo "Nada foi gravado" e antes → depois por insumo e por
  ficha, com a palavra "sobe"/"desce" (cor só reforça). Detalhe: total em
  Gelasio, tabela Corporativo (quantidade, valor, frete, custo por unidade)
  e o selo "vale no custo" (ou "vale a de DD/MM"); cancelar pede o motivo na
  própria tela. No insumo: "Custo de referência" com subtítulo "Último preço
  pago" ou "Preço cadastrado…" e o painel "Preço pago" (compras, canceladas
  riscadas, último preço por fornecedor com "mais barato").
- **Estoque (1.6)**: estado da loja em selo com palavra ("Não aberto"
  neutro, "Em contagem" atenção, "Aberto" ok); andamento com a barra fina e
  "1 de 13 contados · faltam 12". **Contagem no celular**: lista agrupada por
  conservação (ícone funcional + nome + "3 de 8"), busca e abas
  Faltam/Contados/Todos fixas sob o topo; item = nome 15/600 + "Não tem" (ou
  Salvando…/Salvo/Falhou · tentar de novo) à direita; campos de 48 px, número
  18/600 alinhado à direita, rótulo visível ("Fechadas · de 2,27 kg" /
  "Solto") e a unidade em segmentado kg|g; embaixo, a conta em 12 px tabular
  ("= 4,89 kg · Teresa, 06:43"). Conflito = quadro neutro com o número e o
  nome de quem contou e dois botões. Rodapé fixo: "Faltam N de T" + barra +
  "Conferir e concluir" (só quem ajusta saldo). **Saldo**: três métricas
  (valor de hoje em Gelasio, insumos com saldo, valor fotografado na
  abertura), tabela Corporativo (insumo, onde fica, quantidade, custo de
  referência, valor; sem preço = selo + "pendente") e o **livro do estoque**
  (quando, insumo, selo do tipo — "Estorno · compra" em atenção —, quantidade
  com sinal, saldo "antes › depois", origem com link da nota).
- **Contagem do dia a dia (1.7)**: estado da contagem em selo com palavra
  ("Em contagem"/"Fechou sem aplicar" atenção, "Pronta para conferir"
  neutro, "Aplicada"/"Fechou sozinha" ok). **Planejar**: filtros em trilho
  (lugar · quais), lista por lugar com a linha inteira clicável (caixa 20 px,
  48 px de altura), apoio "Curva A · contado em 06/10 · venceu 13/10" (atenção
  quando vencido), quem está noutra contagem desabilitado com o nome dela;
  rodapé fixo com "Começar a contagem (N)". **Cobertura × piso**: barra de
  8 px com a marca do piso (filete de 2 px em `texto`), número tabular à
  direita ("47,8 % · piso 80 %") e "atinge"/"abaixo do piso" escrito.
  **Conferir**: três métricas (contados, diferença em R$ com o sinal
  tipográfico, para conferir), tabela Corporativo (livro ao contar, contado,
  diferença com "R$ X a menos · confira" em atenção, depois de contar com
  link da nota, fica em) que rola dentro do painel; "Bateram" recolhido em
  `<details>`; painel lateral ≥ 1280 px. "Para o piso" em 12 px atenção ao
  lado do nome na contagem e selo atenção na lista do período.
- **Requisição (1.8)**: **quadro por estado** (kanban do contrato, seção 5):
  colunas Pedidas · Atendidas em parte · Atendidas · Canceladas (as duas
  últimas da semana), 4 / 2 / 1 por linha (≥ 1280 / ≥ 768 / celular); coluna
  sem caixa (só cabeçalho: título 13/600 na cor do estado — atenção, texto,
  ok, suave —, contador tabular e barra de 2 px na mesma cor); cartão =
  `painel` raio 10 com "#12 · Cozinha", até 3 itens (pedido, ou "600 g de
  1 kg" em atenção) e "Caio · 09:21"; **atrasada = filete vermelho de 3 px à
  esquerda + selo "2d de atraso" (erro)** — exceção registrada à regra "card
  sem borda colorida": é o sinal pedido pelo contrato, sempre com a palavra;
  vazia = "Nenhum item nesta etapa" em borda tracejada. **Pedido e entrega no
  celular**: campos de 48 px, número 18/600 à direita, kg|g segmentado de
  104–112 px, rodapé fixo com a contagem e o botão. Entregar mostra "no livro"
  e "no livro fica" (vermelho com "abaixo de zero"). **Divergências**: três
  métricas (sumiu sem requisição em `erro`, pequeno e repetido em `atencao`,
  requisitado a mais neutro), tabela Corporativo com o sumiço em
  quantidade (15/700) e "R$ X sem requisição" embaixo; selo atenção "pequeno
  e repetido · 2× dentro de R$ 5,00"; por setor; abaixo de zero.
- **Custo por canal (1.9)**: painel no detalhe do prato com a tabela
  Corporativo virada — canais nas COLUNAS (Loja · Delivery · iFood, números
  tabulares à direita) e camadas empilhadas nas linhas (Insumos da receita;
  Embalagens com o total e, recuadas 36 px em 13 px suave, cada embalagem com
  o valor e "1 un" embaixo; Taxa do iFood com a conta "23% de comissão + 3,2%
  de pagamento online = 26,2% do preço" sob o rótulo e "a cada R$ 10,00:
  R$ 2,62" sob o valor; rodapé `linha-forte` "Custo do canal" em 600). Camada
  que não se aplica = "—" suave. Taxa sem preço nunca vira R$: o total diz
  "R$ 9,98" e "+ 26,2% do preço" em 12 px embaixo. Incompleto = selo
  "Incompleto"/"Não configurada" (atenção) e a frase do porquê no pé do
  painel. No celular (< 640), um bloco por canal: nome 15/600 + total à
  direita e as camadas em `dl` de 13 px. **Embalagens por canal**: tela
  própria (max 768), um painel por canal com o total ao vivo no acessório do
  cabeçalho, linha = seletor em largura cheia + quantidade (96 px) + unidade +
  valor + lixeira; campos de largura fixa vão num invólucro (o `CAMPO` é
  `w-full`). **Canais de venda**: tabela "o que entra no custo" + painel da
  taxa (duas porcentagens de 112 px e a conta ao vivo num quadro de borda).
- **Preço e margem por canal (1.10)**: o mesmo painel do custo por canal,
  agora "Preço e margem por canal", com duas faixas na mesma tabela Corporativo:
  o que entra (até "Custo do canal" em `linha-forte`) e, depois de outro filete
  `linha-forte` e da linha "Margem-alvo" em `forte/50`, Preço sugerido (600 +
  a conta curta "R$ 11,10 ÷ 0,138" em 12 px, a inteira no `title`, e o botão de
  texto "usar R$ 28,90"), Preço de venda (campo de 112 px à direita, placeholder =
  o sugerido, "vazio = o sugerido"/"seu preço" em 12 px), Margem bruta e Margem
  líquida (15/600) com "% do preço" embaixo e o farol em selo com a palavra (no
  alvo · abaixo do alvo · prejuízo). Rótulos das linhas com a fórmula em 12 px
  ("bruta − taxa do canal"). "Salvar preços" é secundário (o primário da tela é
  "Editar ficha"). Celular: bloco por canal com o farol ao lado do nome e o
  campo de 128 px. **Dica**: explicação longa vai num `<details>` com
  `CircleHelp` 16 px + rótulo ("Como a conta é feita"), abre no fluxo. **Lista
  de fichas com margem**: grupo "Margem líquida" (cabeçalho de duas linhas,
  `colgroup`) com Loja · Delivery · iFood a partir de 1024 px; sem preço
  próprio = cinza sem farol; abaixo do alvo = palavra em atenção embaixo.
  **Margens-alvo**: linha = canal + ajuda, campo de 96 px + "%", e o exemplo ao
  vivo "Prato de R$ 10,00: sai a R$ 33,34" à direita (14rem).
- **Farol (2.4)**: 5 faixas fixas (azul · verde · amarelo · laranja · vermelho), cor SÓ no glifo e na palavra
  do indicador (nunca borda de card, fundo de linha, cabeçalho ou botão). Glifo = régua de 5 quadrados de 8 px
  com a casa da faixa cheia (a posição diz a faixa em cinza); palavra e desvio sempre juntos; sem dado que feche,
  régua vazia e o motivo escrito. Tokens `--ff-farol-*` (claro #2F5D8A #166534 #6F6300 #B04400 #C41522; escuro
  #8DB4DC #5DBB84 #E2C55A #F0913A #F5424D), contraste ≥ 4,5:1 sobre painel, fundo e linha de resultado.
  Painel no topo do DRE no kit Bento da Kairu: estrutura modular, sem a paleta tonal do kit.
- **Farol do CMV de Fichas (decisão 528)**: outra escala, a das cinco faixas configuráveis por canal. Selo cheio, uma cor
  por faixa, a mesma nos dois temas: Muito favorável azul #1D4ED8, Favorável verde #15803D, Confortável amarelo
  dourado #F2C200, Atenção laranja #F97316, Crítico vermelho #B3001B. O texto do selo é creme #FFFDF8 no azul, no verde e
  no vermelho, e #292B27 no amarelo e no laranja (≥ 4,5:1, o menor é o verde com 4,93:1). Sem dados, Não ofertado e Faixas
  não configuradas continuam no `Selo` neutro. Filtros: amostra redonda de 10 px ao lado do nome; caixa e botão neutros.
  Impressão: a palavra em preto. Tokens `--ff-cmv-*`/`--ff-sobre-cmv-*` só em Fichas (teste-guarda); `--ff-farol-*` não muda.
  Exceção escopada à regra do farol 2.4 ("cor só no texto e no glifo"): aqui a cor fica no selo do indicador, sempre com a
  palavra; nunca em card, linha, cabeçalho ou botão.
- **Orçamento de compra (2.5)**: bloco com o número grande em Gelasio ("ainda cabe no período" em suave, "passou do
  orçamento" em `erro` com a palavra), a conta por extenso em 13 px tabular ("Meta do CMV 30,0 % × R$ 41.000,00 de receita
  prevista = R$ 12.300,00 de teto − R$ 10.000,00 já comprados = R$ 2.300,00") e o ritmo com o `Farol` da 2.4 abaixo de um
  separador. Quem não vê a receita: só o número, com "Pelo teto arredondado para baixo" uma vez no subtítulo. Abaixo do número da
  rede, em `erro`, quem já passou ("a sobra de outra loja não cobre"); número e "Por loja" lado a lado a partir de 1280 px. "Por loja" em tabela Corporativo a partir de
  1024 px, cartões abaixo. Na prévia da nota, um subtítulo "Orçamento de compra" no mesmo painel; no detalhe, `Aviso`
  (tom alerta só quando passou). Nunca bloqueia: o botão de lançar segue.
- **Lista do dia (3.2)**: o dia num segmentado de links (Ontem · Hoje · Amanhã, `aria-current`) + "Outro dia" (campo de data e
  "Abrir", GET). Dois painéis lado a lado a partir de 1280 px ("O que produzir" + "Pré-preparos que entram nas receitas" à esquerda,
  5 fr; "Matéria-prima" + "Para quem compra" à direita, 6 fr). **Matéria-prima em três colunas** (vai usar · tem · comprar), tabela
  Corporativo a partir de 768 px (números `whitespace-nowrap`, à direita), cartão por insumo abaixo (nome 15/600 + "falta X" à direita;
  `dl` de 2 colunas em 13 px). Comprar SEMPRE com a palavra: "falta 500 ml" (600, `erro`) ou "dá" (600, `ok`); saldo negativo
  "−550 ml" + "abaixo de zero" (12 px, `erro`) embaixo do número; sem saldo apurado = "—" (com texto para o leitor de tela) e a frase
  do motivo UMA vez no topo do painel, nunca "0". Embaixo do nome, em 12 px suave: "em <pré-preparos>", "≈ 2 embalagens de 900 ml"
  (só com conteúdo declarado) e, para quem vê custos, "≈ R$ X"; "sem preço" no lugar do valor. Resumo do painel em uma linha ("3
  insumos faltam · 3 dão · 1 abaixo de zero no livro"). **Pré-preparos que entram nas receitas**: nome 15/600, "vai usar · tem · na
  lista" em 13 px, "falta produzir X" (600, `atencao`) ou "dá", e "Pôr na lista" (secundário, 44 px). **O que produzir**: as linhas que
  viraram lote em lista de leitura (nome + quantidade, "no estoque agora", selo da etapa e "Lote AAMMDD-NN" sublinhado, o conjunto é o
  link de 44 px); as em aberto no formulário de celular (seletor em largura cheia; quantidade de 48 px, 18/600, `inputmode=decimal`,
  unidade em caixa de 72 px; "Tirar" fantasma), "Salvar a lista" e, numa caixa de borda, "Gerar os N lotes" (o primário quando não há
  mudança por salvar; com mudança, espera e diz por quê). **Formulário com server action**: o espaçamento (`space-y`) mora numa div
  interna, nunca no `<form>` (o React põe os campos ocultos da action no começo dele e o primeiro bloco ganhava margem).
  Rodada 1 dos fiscais: a partir de 640 px a linha em aberto é UMA fileira (seletor flexível; quantidade de 112 px; unidade de 56 px;
  "Tirar"). Quem lê a lista vê a quantidade na cor do texto e no mesmo 600 do nome ("Molho cheddar · 5 kg"). Com tudo já em lote, o
  formulário abre sem linha vazia (só "Mais um pré-preparo", "Salvar" secundário). "Pôr na lista" espera, com o motivo em 12 px
  `atencao`, enquanto "O que produzir" tem mudança por salvar (as duas ações gravam na lista; a segunda apagaria o que foi digitado).
  **Aviso do que acabou de acontecer** (salvo, gerado, posto): a tela volta do servidor na mesma rolagem, então o aviso vem para a vista
  e recebe o foco (`LevarParaVista`, `scroll-mt-24` para o topo fixo; sem animação com `prefers-reduced-motion`). **Atalho da conta**:
  logo abaixo do Gerar, até 1280 px, o resumo "4 insumos faltam · 1 abaixo de zero: ver a matéria-prima" é um link de 44 px para o
  painel (`#materia-prima`). Dia fora do prazo: a frase uma vez só (no aviso de cima), o vazio só com o título.
- **Tela da cozinha (3.3, Tarefas)**: celular e tablet primeiro (coluna de até 1024 px). **Botão da cozinha** de 56 px
  (`classeDeBotaoDaCozinha`: 16/600, padding 20, quebra a linha em vez de vazar), um por ação, em largura cheia até 768 px e numa
  coluna de 240 px à direita do cartão a partir dela. No alto, dentro do `PageHeader`, "Você está como **Caio**." e "Não é você?
  Trocar de pessoa" (fantasma sublinhado, 56 px): o tablet é compartilhado e cada um entra com o próprio acesso. Seções sem caixa
  (título 15/600 + contagem 13 tabular à direita + separador): **Com você** · **Para pegar** · **Com outras pessoas** · **Feitas
  hoje**; vazia = frase em borda tracejada. **Cartão da tarefa** = `painel` raio 14, o pré-preparo em 18/600 e o quanto em Gelasio
  26/700 tabular (o que a pessoa procura de longe), apoio em 13 suave ("Lote 261021-01 · da lista · pegou 09:12"), selos (atraso
  em `erro` com a palavra + o mesmo filete de 3 px do quadro de requisições, exceção já registrada; "Insumos: entregues" em `ok` ou
  "Insumos: a entregar" em `atencao`). **Exceção a "um primário por tela"**: cada cartão de "Com você" tem o seu Concluir primário (é
  a ação daquele lote; a tela não tem outra ação principal); enquanto os insumos não saem, Concluir secundário desabilitado com o
  motivo ligado por `aria-describedby` ("Falta o estoque entregar os insumos."). "Pegar" mostra só "Pegar" e diz o lote inteiro ao
  leitor de tela ("Pegar Molho cheddar, 6 kg"); com outra pessoa, o cartão diz "com Duda · pegou 09:12" e, para a gerência, "Passar
  para outra pessoa" e "Soltar o lote", ambos pedem o motivo antes de gravar. O aviso do que acabou de acontecer vem para a vista com
  o foco (`LevarParaVista`). **Histórico da produção e Indicadores**: período por segmentado (Hoje · 7 dias · 30 dias) + de/até e
  filtros de pessoa e pré-preparo num GET; histórico em tabela Corporativo a partir de 1280 px (Dia · Pré-preparo · Quanto ·
  Rendimento · Quem fez · Tempo · Custo, este só para quem vê custos), cartões com `dl` de 2/4 colunas abaixo; sem dado = frase
  ("sem hora de pegar", "ninguém pegou"), nunca 0. Indicadores: um painel por pessoa em ordem alfabética, sem cor por pessoa,
  sem nota e sem R$, a amostra sempre escrita ("1 lote: amostra pequena"). **Voltar para…** (`Voltar`) com 44 px em toque em
  qualquer largura (`[@media(pointer:coarse)]:min-h-11`).

## Lista paginada com ações na linha (L.1, lista de insumos)

Padrão para as próximas listas de cadastro (fichas, fornecedores...), tirado do Kairu Corporativo (toolbar + tabela + rodapé com paginação,
"preserve posição e filtros ao voltar do detalhe", "busca sem resultado preserva a busca e oferece limpar", alvos de 44 px) e do Kairu
Editorial (separadores delicados, número de tabela sem serifa):

- **Estado na URL**: busca, filtros, ordem, página e tamanho. Mudar filtro ou tamanho volta à página 1; ordem sempre com desempate por id.
- **Dois totais, dois rótulos**: "No cadastro: N" (tudo o que a pessoa pode ver) e "Nesta lista: N" ("Nesta lista (com os filtros): N" quando há filtro). Nunca a quantidade da página
  como se fosse total. O subtítulo do cabeçalho é o do cadastro ("… no cadastro").
- **Filtros ativos**: faixa "Filtros ativos:" com um chip por filtro (o X tira só aquele; 36 px com mouse, 44 px em toque) e "Limpar filtros", que
  mantém o tamanho da página. Estado vazio útil: diz quantos há no cadastro e como sair.
- **Rodapé** (`PaginacaoNumerada`): "Mostrando 1–25 de 137 insumos · Página 1 de 6", Anterior, números compactos (1 … 4 [5] 6 … 12, o atual com
  `aria-current="page"`; no celular só "Página x de y"), Próxima (a ponta sem destino fica desabilitada sem sumir) e "Itens por página" como
  links (10 · 25 · 50 · 100). Alvos de 44 px em qualquer largura. Zero resultado: "Mostrando 0 de 0", "Página 1 de 1", pontas desabilitadas.
- **Ações na linha**: coluna "Ações" (tabela) ou linha própria no cartão (celular, nada de link dentro de link). Ícone com rótulo acessível que
  diz o nome do item ("Editar Farinha de trigo"), 44 x 44, só para quem pode; o servidor decide de novo. Item que muda por outro lugar mostra o
  motivo ("Pela ficha"). Remover nunca apaga direto: abre uma tela que mostra o que está ligado e só então oferece desativar (com vínculo) ou
  excluir de vez (sem vínculo, com caixa de confirmação obrigatória e botão com o nome do item).
- **Volta da edição**: a caneta volta à LISTA (mesma página, filtros e tamanho) com `AvisoDeSalvo` ("Insumo atualizado com sucesso: nome",
  "Continuar editando", "Ver o insumo"); o nome vem do banco, a URL só escolhe a frase. Colunas secundárias saem antes de a tabela passar da
  largura (abaixo de 1280 px saem "Outras embalagens" e "Custo inicial"): sem rolagem lateral em 820 px.
- **Relatório de compras (L.2)**: duas telas na área Compras (histórico de um insumo; compras do período), em `PageHeader` com o
  recorte no subtítulo ("Casa Alfa · Data da entrada da nota, de 01/10/2026 a 22/10/2026"). **Filtros** em formulário GET com rótulo
  persistente (13/500), grade 2 colunas no celular e 4 em ≥ 1024, recolhidos em "Filtros (n)" abaixo de 640 px (nascem abertos só
  quando a tela ainda não tem o que mostrar); lojas em `<details>` de caixas de marcar (44 px por linha), sem marcar = todas as do
  acesso; **atalhos de período** em chips de 36 px (44 em toque) com `aria-current`; **chips "Valendo:"** com × e "Limpar filtros".
  **Indicadores**: `Cartao` borda `linha`, raio 14, título 12/500, número em Gelasio 26/700 tabular, conta por extenso em 12 px
  ("R$ 118.600,00 ÷ 26 kg = R$ 45,62/kg") e SEMPRE um link "Ver as N linhas" de 44 px; uma linha por unidade (kg, L, un nunca
  somam); "sem base" = selo atenção + o motivo, nunca R$ 0,00. **Para ler os números**: painel de notas em 13 px suave (data usada,
  canceladas, documentos aguardando, sem base, histórico). **Tabela de grupos** (≥ 1024) e **de linhas** em 6 colunas com a
  composição do total na célula ("itens R$ x + frete R$ y − desc. R$ 0,00", 12 px suave) e cartões abaixo de 1024 px (nome e total
  na primeira linha, composição, data · embalagem = quantidade, preço, link da nota com área de 44 px). Cancelada: riscada +
  selo "Cancelada" + banner de atenção no topo. Rodapé: `PaginacaoNumerada` com "Itens por página". **Saída**: "Planilha das
  compras", "Planilha do resumo" e "Imprimir ou salvar em PDF" (secundários, uma linha acima dos indicadores, quebram no celular).
  **Impressão**: mesma tela com `imprimir=1`, papel claro em qualquer tema, sem menu, barra do topo, abas e botões
  (`@media print` em `tokens.css`), tabelas inteiras com cabeçalho repetido e linha que não parte; rolagem na própria região
  (focável) abaixo de 640 px.
- **Comparação de fornecedores e de períodos (L.3)**: duas telas ao lado dos relatórios da L.2, no mesmo `PageHeader`, filtros em formulário GET (rótulo
  persistente; Período A e Período B em dois `fieldset` de duas colunas, sempre à vista; o resto recolhido em "Filtros (n)" abaixo de 640 px),
  atalhos de comparação em chips de 36 px (44 em toque) e chips "Valendo nos dois períodos:". **Períodos**: três `Cartao` (A, B, variação, com o
  gasto em Gelasio 26/700 e a medida, o nº de compras e as quantidades POR UNIDADE em 12 px), o painel "Antes de ler" (cobertura, tamanhos,
  sobreposição; um link no cartão da variação leva a ele), "De onde veio a variação" com a frase efeito preço × volume em 12 px e quatro cartões
  (volume, preço com "do mesmo fornecedor · troca de fornecedor", "só num dos períodos" com entrou e saiu, e "A soma" em lista de quatro linhas
  que termina em "= variação (igual à variação)"); tabela "Por insumo" (≥ 1024 px: Insumo, Quantidade, Custo médio, Gasto, Variação, Efeito
  volume, Efeito preço; A e B empilhados e sem quebra, o gasto de cada lado é link para as compras dele; rodapé "Total de todos os insumos (não só
  desta página)" só quando há mais de um) e cartões abaixo de 1024 px; com um insumo só, uma tabela dos fornecedores lado a lado. **Sinal**:
  valor de variação sempre com + ou − (nunca só cor; o sinal menos é "−" tipográfico), zero sem sinal, "sem base" em palavra, nunca ∞ nem
  0,0% no lugar de "sem base". Sem cor boa/ruim: gastar mais não é erro. **Fornecedores**: cartões do insumo, da marca de referência (só
  informação) e do recorte, e uma tabela por unidade (≥ 1024 px: Fornecedor com selos e embalagens, Compras e quantidade com o frete,
  Preço do item, Custo entregue com a diferença para o mais barato, Última compra) ou cartões (nome e selos, dois preços lado a lado, compras
  · quantidade · frete, embalagens, última compra e "Ver as N linhas"); selos em palavra ("Mais barato no preço do item", "Mais barato
  entregue"), "Sem base" em selo de atenção. Impressão e planilha como as da L.2 (landmarks com nomes únicos).
- **Alvo de toque em link de uma palavra** (L.3): o link de tabela ou marcado com `ff-toque` ganha 9 px de folga invisível nos lados (compensada
  pela margem) além dos 14 px de cima e de baixo: "Ovo" e "Alho" chegam a 44 x 44 sem mexer no desenho.
- **Consumo e conciliação de estoque (L.4)**: uma tela na área Estoque (grupo "Relatórios"), duas rotas filhas ("Movimentos" de cada número e a
  planilha), no mesmo `PageHeader` e filtros em formulário GET (De/Até sempre à vista com atalhos de período; lojas, nome do insumo, um insumo só,
  categoria e "Mostrar" recolhidos em "Filtros (n)" abaixo de 640 px; chips "Valendo:"). Primeira dobra: a frase "Uso é a requisição registrada"
  e três `Cartao` (insumos com movimento, "Conta do livro" Confere/Não confere, sem contagem no período). Depois, o painel "Antes de ler" e UMA
  **ponte por unidade** (kg, L e un nunca somados): tabela de 3 colunas (Coluna com a explicação em 12 px, Quantidade, R$ só para quem vê) que
  vai de Saldo inicial a Saldo final, com a linha "Transferências entre lojas: ainda não existe" e o selo "Confere" (palavra, nunca só cor) e a
  frase de bruto × líquido embaixo. **Tabela por insumo e loja** a partir de 1280 px (Insumo com selos de lacuna e a unidade, 9 colunas numéricas à
  direita, número com sinal, R$ embaixo em 12 px suave, "—" no que não mexeu); abaixo de 1280 px, cartões com só as colunas que mexeram (grade de
  2 colunas: rótulo 12 px e o número como link de 44 px reais). **Sinal**: quantidade com + ou − (o menos é "−" tipográfico), saldo sem sinal, zero
  sem sinal; sem cor boa/ruim. Com um insumo escolhido, o painel "linha a linha" por loja (grupos Entradas, Saídas, Desfazer e devolver, Ajustes
  de inventário; cada caixa com "de onde vem"; o que ainda não existe diz isso) e as lacunas em frase. **Selos de lacuna**: atenção para as duras
  (saldo negativo, sem origem, saldo que não bate), neutro para "Sem contagem no período"; sempre com palavra. Movimentos: tabela ≥ 768 px e lista
  abaixo, quantidade com sinal, "saldo A › B", selo "Estorno" e a origem como link (requisição #N e lote, nota, contagem ou abertura). Impressão
  (A4 paisagem) e planilha como as da L.2.
- **Área de toque (L.4, sistêmico)**: o link de texto com folga invisível (`ff-toque`, link de tabela, de aviso e da trilha) ganha
  `position: relative; z-index: 1` (a folga ganha da linha seguinte, que antes a cobria e deixava o alvo em ~34 px), `min-width: 44px` (número
  curto) e a linha de tabela tem passo de 44 px no toque; número em cartão é um link `inline-flex min-h-11 min-w-11` (caixa real).
- **Relatório pesado (L.4, rodada do Guardião)**: quando o banco corta a consulta (teto de 20 s) ou há outros relatórios grandes rodando, a tela
  mostra o quadro vazio com a frase ("O relatório ficou grande demais" + "Diminua o período ou escolha menos lojas", ou "Há outro relatório grande
  rodando" + "Tente em instantes"), os filtros continuam à vista e a saída é "Tentar de novo" / "Limpar e recomeçar" (`ui/relatorio-grande.tsx`
  nos relatórios de compras). Nunca página de erro. **Quantidade**: o espaço entre número e unidade é o que não quebra ("−37,739 kg" fica numa
  linha só a 390 px) e zero diz a unidade do insumo ("0 kg", "0 L"), nunca a menor ("0 g", "0 ml"). **Menu**: o grupo de um item só mostra o rótulo
  do grupo quando ele diz outra coisa que o item ("RELATÓRIOS › Consumo e conciliação").
