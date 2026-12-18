#!/usr/bin/env bash
# Mette sul VPS (Ubuntu 22.04/24.04, es. Hostinger KVM 4) il sito secretvolution.com
# e l'assistente IA con un modello open source (Ollama). Si può rilanciare: aggiorna senza rompere.
# Uso, da root sul VPS:
#   curl -fsSL https://raw.githubusercontent.com/francescogas/secretvolution/main/server-ia/installa.sh | bash
# Variabili facoltative: DOMINIO (default secretvolution.com), MODELLO (default qwen3.5:4b), RAMO (default main),
#   ALTRI_DOMINI="altrodominio.it www.altrodominio.it" per reindirizzarli (301) a secretvolution.com
set -euo pipefail

DOMINIO="${DOMINIO:-secretvolution.com}"
MODELLO="${MODELLO:-qwen3.5:4b}"
RAMO="${RAMO:-main}"
ALTRI_DOMINI="${ALTRI_DOMINI:-}"
REPO="https://github.com/francescogas/secretvolution.git"
SITO=/var/www/secretvolution

[ "$(id -u)" = 0 ] || { echo "Lancia lo script come root."; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "==> Controllo le porte 80 e 443"
OCCUPATE=$(ss -ltnp '( sport = :80 or sport = :443 )' 2>/dev/null | grep -v caddy | tail -n +2 || true)
if [ -n "$OCCUPATE" ]; then
  echo "Le porte 80/443 sono già usate da un altro programma (per esempio nginx, apache o un pannello):"
  echo "$OCCUPATE"
  echo "Fermalo o dimmi cosa c'è installato prima di continuare. Non ho cambiato niente."
  exit 1
fi

echo "==> Aggiorno il sistema"
apt-get update -y && apt-get upgrade -y
apt-get install -y curl git ca-certificates gnupg ufw debian-keyring debian-archive-keyring apt-transport-https

echo "==> Sito: copia da GitHub ($RAMO), aggiornata ogni 5 minuti"
if [ -d "$SITO/.git" ]; then git -C "$SITO" fetch -q origin "$RAMO" && git -C "$SITO" checkout -q -B "$RAMO" "origin/$RAMO"
else rm -rf "$SITO"; git clone -q --depth 1 --branch "$RAMO" "$REPO" "$SITO"; fi
cat > /etc/systemd/system/aggiorna-sito.service <<UNIT
[Unit]
Description=Aggiorna secretvolution.com da GitHub
[Service]
Type=oneshot
ExecStart=/usr/bin/bash -c 'git -C $SITO fetch -q --depth 1 origin $RAMO && git -C $SITO reset -q --hard origin/$RAMO'
UNIT
cat > /etc/systemd/system/aggiorna-sito.timer <<'UNIT'
[Unit]
Description=Aggiorna il sito ogni 5 minuti
[Timer]
OnBootSec=1min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload && systemctl enable --now aggiorna-sito.timer

echo "==> Node.js 22"
if ! node -v 2>/dev/null | grep -qE '^v(2[2-9]|[3-9][0-9])'; then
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
systemctl daemon-reload && systemctl enable ollama && systemctl restart ollama
sleep 3
echo "==> Scarico il modello $MODELLO (qualche minuto)"
ollama pull "$MODELLO"

echo "==> Servizio dell'assistente"
id assistente >/dev/null 2>&1 || useradd --system --home /opt/assistente-ia --shell /usr/sbin/nologin assistente
mkdir -p /opt/assistente-ia
cp "$SITO/server-ia/server.mjs" /opt/assistente-ia/server.mjs
[ -f /etc/assistente-ia.env ] || cat > /etc/assistente-ia.env <<ENV
MODELLO=$MODELLO
CARTELLA_SITO=$SITO
ORIGINI=https://$DOMINIO,https://www.$DOMINIO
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
systemctl daemon-reload && systemctl enable assistente-ia && systemctl restart assistente-ia

echo "==> Caddy: sito + assistente con HTTPS automatico"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi
REDIR=""
for d in $ALTRI_DOMINI; do REDIR="$REDIR, $d"; done
cat > /etc/caddy/Caddyfile <<CADDY
www.$DOMINIO$REDIR {
	redir https://$DOMINIO{uri} permanent
}

$DOMINIO {
	encode zstd gzip
	header {
		-Server
		X-Content-Type-Options nosniff
		Referrer-Policy strict-origin-when-cross-origin
		Strict-Transport-Security "max-age=31536000"
	}

	handle_path /api/ia/* {
		request_body {
			max_size 16KB
		}
		reverse_proxy 127.0.0.1:8787 {
			flush_interval -1
		}
	}

	@nascosti path /.git* /server-ia/* /CNAME
	handle @nascosti {
		respond 404
	}

	handle {
		root * $SITO
		file_server
	}
}
CADDY
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl enable caddy && systemctl restart caddy

echo "==> Firewall: solo SSH, HTTP e HTTPS"
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable

echo "==> Prova veloce"
sleep 2
curl -fsS http://127.0.0.1:8787/salute && echo
IP=$(curl -fsS -4 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')
echo
echo "Fatto. Ultimo passo: nel DNS di $DOMINIO metti i record A di '@' e 'www' sull'IP $IP"
echo "(al posto di quelli di GitHub Pages). Dopo qualche minuto apri https://$DOMINIO"
[ -z "$ALTRI_DOMINI" ] || echo "Fai lo stesso per: $ALTRI_DOMINI (verranno reindirizzati a https://$DOMINIO)"
