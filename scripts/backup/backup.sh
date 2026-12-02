#!/bin/sh
# Daily backup of the database and all files (photos, PDFs) into /backups.
# Runs inside the "backup" container (see docker-compose.yml).
#   Run once now:   docker compose exec backup /scripts/backup.sh once
set -eu
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
INTERVAL="${BACKUP_INTERVAL_SECONDS:-86400}"

run_backup() {
  stamp=$(date +%Y-%m-%d_%H%M)
  echo "[backup] $stamp starting"
  pg_dump -h db -U agency -d agency -Fc -f "/backups/agency-$stamp.dump.part"
  mv "/backups/agency-$stamp.dump.part" "/backups/agency-$stamp.dump"
  tar -czf "/backups/files-$stamp.tar.gz.part" -C /data/files .
  mv "/backups/files-$stamp.tar.gz.part" "/backups/files-$stamp.tar.gz"
  # Remove backups older than KEEP_DAYS days.
  find /backups -maxdepth 1 \( -name 'agency-*.dump' -o -name 'files-*.tar.gz' \) -mtime +"$KEEP_DAYS" -exec rm -f {} \;
  echo "[backup] $stamp done: agency-$stamp.dump, files-$stamp.tar.gz"
}

if [ "${1:-}" = "once" ]; then run_backup; exit 0; fi

# Wait for the database, then back up now and every INTERVAL seconds.
until pg_isready -h db -U agency -d agency >/dev/null 2>&1; do sleep 2; done
while true; do
  run_backup || echo "[backup] FAILED"
  sleep "$INTERVAL"
done
