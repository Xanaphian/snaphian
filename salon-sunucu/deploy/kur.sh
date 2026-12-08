#!/bin/bash
# Sunucuda root olarak: kodu /opt/salon'a kurar ya da günceller.
# Kullanım: bash kur.sh /tmp/salon-sunucu
set -euo pipefail
SRC=${1:-/tmp/salon-sunucu}
install -d -o root -g root -m 755 /opt/salon
install -d -o salon -g salon -m 750 /var/lib/salon /var/lib/salon/uploads
setfacl -m u:caddy:rx /var/lib/salon /var/lib/salon/uploads 2>/dev/null || { apt-get -y install acl >/dev/null && setfacl -m u:caddy:rx /var/lib/salon /var/lib/salon/uploads; }
setfacl -d -m u:caddy:r /var/lib/salon/uploads
cp "$SRC"/server.js "$SRC"/db.js "$SRC"/package.json "$SRC"/package-lock.json /opt/salon/
cd /opt/salon && npm ci --omit=dev --no-audit --no-fund
if [ ! -f /etc/salon.env ]; then
  sed "s|^SALON_SECRET=.*|SALON_SECRET=$(openssl rand -base64 48 | tr -d '\n')|" "$SRC"/deploy/salon.env.example > /etc/salon.env
  chmod 600 /etc/salon.env
fi
cp "$SRC"/deploy/salon.service /etc/systemd/system/salon.service
install -m 755 "$SRC"/deploy/yedek.sh /etc/cron.daily/salon-yedek
cp "$SRC"/deploy/Caddyfile /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable --now salon
systemctl restart salon
systemctl reload caddy || systemctl restart caddy
sleep 2
curl -fsS http://127.0.0.1:8787/api/health && echo
