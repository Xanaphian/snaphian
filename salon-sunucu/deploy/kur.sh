#!/bin/bash
# Sunucuda root olarak: Salon'u /opt/salon'a kurar ya da günceller (nginx önde, port 8790).
# Kullanım: bash kur.sh /tmp/snaphian-src/salon-sunucu
# Not: mevcut nginx sitelerine dokunmaz; sohbet.xanaphian.com site dosyasını yalnız yoksa ekler.
set -euo pipefail
SRC=${1:-/tmp/snaphian-src/salon-sunucu}
id salon >/dev/null 2>&1 || useradd --system --home /opt/salon --shell /usr/sbin/nologin salon
install -d -o root -g root -m 755 /opt/salon
install -d -o salon -g www-data -m 750 /var/lib/salon
install -d -o salon -g www-data -m 2750 /var/lib/salon/uploads
cp "$SRC"/server.js "$SRC"/db.js "$SRC"/esle.js "$SRC"/fx.js "$SRC"/package.json "$SRC"/package-lock.json /opt/salon/
cd /opt/salon && npm ci --omit=dev --no-audit --no-fund
if [ ! -f /etc/salon.env ]; then
  sed "s|^SALON_SECRET=.*|SALON_SECRET=$(openssl rand -base64 48 | tr -d '\n')|" "$SRC"/deploy/salon.env.example > /etc/salon.env
  chmod 600 /etc/salon.env
fi
cp "$SRC"/deploy/salon.service /etc/systemd/system/salon.service
install -m 755 "$SRC"/deploy/yedek.sh /etc/cron.daily/salon-yedek
# Site dosyası varsa dokunma: certbot ona HTTPS ayarlarını ekledi, üzerine yazmak sohbeti koparır.
# Yalnız ilk kurulumda kopyalanır (sonra certbot çalıştırılır).
if [ ! -f /etc/nginx/sites-available/sohbet.xanaphian.com ]; then
  cp "$SRC"/deploy/nginx-salon.conf /etc/nginx/sites-available/sohbet.xanaphian.com
  echo "Sertifika için: certbot --nginx -d sohbet.xanaphian.com --redirect"
fi
ln -sf /etc/nginx/sites-available/sohbet.xanaphian.com /etc/nginx/sites-enabled/sohbet.xanaphian.com
nginx -t
systemctl daemon-reload
systemctl enable --now salon
systemctl restart salon
systemctl reload nginx
sleep 2
curl -fsS http://127.0.0.1:8790/api/health && echo
