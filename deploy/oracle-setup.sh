#!/bin/bash
# =====================================================================
#  Ghazl Abayas — free server setup (Oracle Cloud "Always Free", Ubuntu)
#  Paste this whole file into: Create instance → Advanced options →
#  Management → "Paste cloud-init script". It runs once, by itself,
#  when the server starts for the first time (takes ~5–10 minutes).
#
#  Fill in the 6 lines below first. Nothing else needs changing.
# =====================================================================
DUCKDNS_NAME="ghazlabayas"          # the name you made on duckdns.org (without .duckdns.org)
DUCKDNS_TOKEN="PASTE-YOUR-DUCKDNS-TOKEN-HERE"
ADMIN_EMAIL="PASTE-YOUR-ADMIN-GMAIL-HERE"
REPO_URL="https://github.com/PASTE-YOUR-GITHUB-NAME/ghazl-store.git"
GMAIL="PASTE-THE-STORE-GMAIL-HERE"            # the Gmail that sends the codes (can be the same as ADMIN_EMAIL)
GMAIL_APP_PASSWORD="PASTE-YOUR-16-LETTER-APP-PASSWORD-HERE"
# =====================================================================

set -euxo pipefail
exec > >(tee -a /var/log/ghazl-setup.log) 2>&1
export DEBIAN_FRONTEND=noninteractive
case "$DUCKDNS_TOKEN$ADMIN_EMAIL$REPO_URL$GMAIL$GMAIL_APP_PASSWORD" in *PASTE-*) echo "Fill in the 6 lines at the top first"; exit 1;; esac
GMAIL_APP_PASSWORD="${GMAIL_APP_PASSWORD// /}"   # Google shows it with spaces

DOMAIN="${DUCKDNS_NAME}.duckdns.org"
APP=/opt/ghazl-store
DATA=/var/lib/ghazl

# 1) Point the free address at this server (and keep it updated every 5 minutes)
mkdir -p /opt/duckdns
cat > /opt/duckdns/update.sh <<EOF
#!/bin/sh
curl -fsS "https://www.duckdns.org/update?domains=${DUCKDNS_NAME}&token=${DUCKDNS_TOKEN}&ip=" -o /opt/duckdns/last.txt
EOF
chmod 700 /opt/duckdns/update.sh
/opt/duckdns/update.sh || true
echo "*/5 * * * * root /opt/duckdns/update.sh >/dev/null 2>&1" > /etc/cron.d/duckdns

# 2) Extra memory (the free 1 GB server needs it while installing)
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# 3) Open the web ports in the server's own firewall (Oracle blocks them by default)
apt-get update
apt-get install -y curl git ca-certificates gnupg sqlite3 iptables-persistent debian-keyring debian-archive-keyring apt-transport-https
for p in 443 80; do
  iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport $p -j ACCEPT
done
netfilter-persistent save

# 4) Node.js 22
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs

# 5) Caddy — the web server that adds HTTPS (the padlock) automatically
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt-get update
apt-get install -y caddy
cat > /etc/caddy/Caddyfile <<EOF
${DOMAIN} {
	encode gzip
	request_body {
		max_size 25MB
	}
	reverse_proxy 127.0.0.1:3000
}
EOF

# 6) The store
id ghazl >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin ghazl
mkdir -p "$DATA/data" "$DATA/uploads" "$DATA/backups"
[ -d "$APP/.git" ] || git clone --depth 1 "$REPO_URL" "$APP"
cd "$APP" && npm ci --omit=dev --no-audit --no-fund
chown -R ghazl:ghazl "$DATA" "$APP"

cat > /etc/ghazl-store.env <<EOF
NODE_ENV=production
PORT=3000
PUBLIC_URL=https://${DOMAIN}
ADMIN_EMAILS=${ADMIN_EMAIL}
DATA_DIR=${DATA}/data
UPLOAD_DIR=${DATA}/uploads
TRUST_PROXY=1
SMTP_USER=${GMAIL}
SMTP_PASS=${GMAIL_APP_PASSWORD}
EOF
chmod 600 /etc/ghazl-store.env

cat > /etc/systemd/system/ghazl-store.service <<EOF
[Unit]
Description=Ghazl Abayas store
After=network-online.target
Wants=network-online.target

[Service]
User=ghazl
WorkingDirectory=${APP}
EnvironmentFile=/etc/ghazl-store.env
ExecStart=/usr/bin/node --no-warnings=ExperimentalWarning server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

# 7) Daily backup at 3am (keeps the last 14 days in /var/lib/ghazl/backups)
cat > /usr/local/bin/ghazl-backup <<EOF
#!/bin/sh
set -e
D=\$(date +%F)
sqlite3 ${DATA}/data/store.db ".backup '${DATA}/backups/store-\$D.db'"
tar -czf ${DATA}/backups/files-\$D.tar.gz -C ${DATA} uploads data/receipts 2>/dev/null || true
find ${DATA}/backups -type f -mtime +14 -delete
EOF
chmod 755 /usr/local/bin/ghazl-backup
echo "0 3 * * * ghazl /usr/local/bin/ghazl-backup >/dev/null 2>&1" > /etc/cron.d/ghazl-backup

# 8) Auto-update: when new code is pushed to GitHub, the store updates itself (checks every 10 minutes)
cat > /usr/local/bin/ghazl-update <<EOF
#!/bin/sh
set -e
cd ${APP}
OLD=\$(git rev-parse HEAD)
sudo -u ghazl git pull --ff-only -q
[ "\$OLD" = "\$(git rev-parse HEAD)" ] && exit 0
sudo -u ghazl npm ci --omit=dev --no-audit --no-fund
systemctl restart ghazl-store
EOF
chmod 755 /usr/local/bin/ghazl-update
git config --system --add safe.directory "$APP"
echo "*/10 * * * * root /usr/local/bin/ghazl-update >> /var/log/ghazl-update.log 2>&1" > /etc/cron.d/ghazl-update

# 9) Start everything
systemctl daemon-reload
systemctl enable --now ghazl-store
systemctl restart caddy
echo "DONE — open https://${DOMAIN}"
