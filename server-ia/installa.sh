#!/usr/bin/env bash
# Installa l'assistente IA di SecretVolution su un VPS Ubuntu 24.04 (es. Hostinger KVM 4).
# Uso, da utente root sul server:
#   curl -fsSL https://raw.githubusercontent.com/francescogas/secretvolution/main/server-ia/installa.sh | bash
# Variabili facoltative: DOMINIO (default ia.secretvolution.com), MODELLO (default qwen3.5:4b)
set -euo pipefail

DOMINIO="${DOMINIO:-ia.secretvolution.com}"
MODELLO="${MODELLO:-qwen3.5:4b}"
RAMO="${RAMO:-main}"
REPO_RAW="https://raw.githubusercontent.com/francescogas/secretvolution/$RAMO/server-ia"

[ "$(id -u)" = 0 ] || { echo "Lancia lo script come root."; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "==> Aggiorno il sistema"
apt-get update -y && apt-get upgrade -y
apt-get install -y curl ca-certificates gnupg ufw debian-keyring debian-archive-keyring apt-transport-https

echo "==> Node.js 22"
if ! node -v 2>/dev/null | grep -q '^v2[2-9]'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "==> Ollama"
command -v ollama >/dev/null || curl -fsSL https://ollama.com/install.sh | sh
mkdir -p /etc/systemd/system/ollama.service.d
cat > /etc/systemd/system/ollama.service.d/secretvolution.conf <<'CONF'
[Service]
Environment="OLLAMA_HOST=127.0.0.1:11434"
Environment="OLLAMA_NUM_PARALLEL=1"
Environment="OLLAMA_MAX_LOADED_MODELS=1"
Environment="OLLAMA_KEEP_ALIVE=24h"
CONF
systemctl daemon-reload && systemctl enable --now ollama && systemctl restart ollama
sleep 3
echo "==> Scarico il modello $MODELLO (qualche minuto)"
ollama pull "$MODELLO"

echo "==> Caddy (HTTPS automatico)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi
cat > /etc/caddy/Caddyfile <<CADDY
$DOMINIO {
	encode zstd gzip
	request_body {
		max_size 16KB
	}
	header {
		-Server
		X-Content-Type-Options nosniff
		Referrer-Policy no-referrer
	}
	reverse_proxy 127.0.0.1:8787 {
		flush_interval -1
	}
}
CADDY
systemctl enable caddy && systemctl reload caddy || systemctl restart caddy

echo "==> Servizio dell'assistente"
id assistente >/dev/null 2>&1 || useradd --system --home /opt/assistente-ia --shell /usr/sbin/nologin assistente
mkdir -p /opt/assistente-ia
curl -fsSL "$REPO_RAW/server.mjs" -o /opt/assistente-ia/server.mjs
[ -f /etc/assistente-ia.env ] || cat > /etc/assistente-ia.env <<ENV
MODELLO=$MODELLO
ORIGINI=https://secretvolution.com,https://www.secretvolution.com
DOMANDE_ORA=20
DOMANDE_MINUTO=4
IN_PARALLELO=1
CODA_MAX=6
MAX_TOKENS=350
ENV
cat > /etc/systemd/system/assistente-ia.service <<'UNIT'
[Unit]
Description=Assistente IA SecretVolution
After=network-online.target ollama.service
Wants=network-online.target

[Service]
User=assistente
EnvironmentFile=/etc/assistente-ia.env
ExecStart=/usr/bin/node /opt/assistente-ia/server.mjs
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
MemoryMax=512M

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload && systemctl enable --now assistente-ia && systemctl restart assistente-ia

echo "==> Firewall: solo SSH, HTTP e HTTPS"
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable

echo "==> Prova veloce"
sleep 2
curl -fsS http://127.0.0.1:8787/salute && echo
echo
echo "Fatto. Controlla che il record DNS A di $DOMINIO punti all'IP di questo server,"
echo "poi apri https://$DOMINIO/salute dal browser: deve rispondere {\"ok\":true,...}"
