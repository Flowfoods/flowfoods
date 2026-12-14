#!/bin/sh
#
# Carrega os segredos gerados pelo serviço `segredos` do docker-compose.
#
# É "fonte", não executável: web e worker fazem `. ./scripts/exportar-segredos.sh`
# no começo do comando de start. Este arquivo NÃO contém segredo nenhum — ele só
# lê os arquivos que o bootstrap gerou no volume — e por isso pode viver no Git.
#
# Precedência: o que o painel do Dokploy definir SEMPRE vence o arquivo do
# volume. Assim o zero-config funciona sozinho, e quem quiser fixar um valor
# (trocar um token, apontar outro banco) só preenche a variável no painel, sem
# mexer em volume.

seg() { cat "/segredos/$1" 2>/dev/null || true; }

export PWA_VAPID_SEED="${PWA_VAPID_SEED:-$(seg pwa_vapid_seed)}"
export NEXTAUTH_SECRET="${NEXTAUTH_SECRET:-$(seg nextauth_secret)}"
export ADMIN_SETUP_TOKEN="${ADMIN_SETUP_TOKEN:-$(seg admin_setup_token)}"
export LEADS_IMPORT_TOKEN="${LEADS_IMPORT_TOKEN:-$(seg leads_import_token)}"
export EVOLUTION_WEBHOOK_SECRET="${EVOLUTION_WEBHOOK_SECRET:-$(seg webhook_secret)}"
# Central de Integrações (INT-1.2, decisão 487): chave que cifra o token do provedor no banco. Só o serviço da integração
# (o worker, que define SERVICO_DA_INTEGRACAO=1 no compose) a recebe no ambiente; web e migrar não. Vazia no volume antigo =
# o serviço `segredos` gera no próximo deploy; o painel vence.
if [ "${SERVICO_DA_INTEGRACAO:-}" = "1" ]; then
  export INTEGRACAO_CHAVE_CIFRAGEM="${INTEGRACAO_CHAVE_CIFRAGEM:-$(seg integracao_chave_cifragem)}"
  # A credencial do painel tem prioridade. O volume financeiro é montado só no
  # worker. Aceite um único token ASCII imprimível, sem interpretar o arquivo.
  if [ -z "${IFOOD_FIN_CLIENT_SECRET:-}" ]; then
    arquivo_fin=/run/flowfoods/financial/client_secret
    if [ -f "$arquivo_fin" ] && [ ! -L "$arquivo_fin" ] && [ -r "$arquivo_fin" ] &&
      [ "$(wc -c 2>/dev/null < "$arquivo_fin")" -le 8192 ] 2>/dev/null; then
      # Rejeite também NUL e CR em versões do awk que ignoram esses caracteres.
      if valor_fin=$(
        LC_ALL=C tr '\000\015' ' ' 2>/dev/null < "$arquivo_fin" | LC_ALL=C awk '
          NR == 1 && /^[!-~]+$/ { chave = $0 }
          END { if (NR != 1 || !length(chave)) exit 1; printf "%s", chave }
        ' 2>/dev/null
      ); then
        export IFOOD_FIN_CLIENT_SECRET="$valor_fin"
      fi
      unset valor_fin
    fi
    unset arquivo_fin
  fi
fi

# Usuário e banco são fixos ("flowfoods") de propósito: a URL é montada aqui e
# no postgres do compose a partir do MESMO arquivo de senha. Quem precisar de
# outro banco define DATABASE_URL no painel, que vence tudo.
export DATABASE_URL="${DATABASE_URL:-postgresql://flowfoods:$(seg postgres_password)@postgres:5432/flowfoods?schema=public}"

export NEXTAUTH_URL="${NEXTAUTH_URL:-https://consultoriaflowfoods.com.br}"
