#!/bin/sh
# /etc/cron.daily/salon-yedek: SQLite ve fotoğraf yedeği, 14 gün saklanır.
set -e
D=/var/backups/salon
mkdir -p "$D"
T=$(date +%Y%m%d)
sqlite3 /var/lib/salon/salon.db ".backup '$D/salon-$T.db'"
tar -czf "$D/uploads-$T.tar.gz" -C /var/lib/salon uploads
find "$D" -type f -mtime +14 -delete
