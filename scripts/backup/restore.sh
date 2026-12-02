#!/bin/sh
# Restores a backup. ALL CURRENT DATA IS REPLACED.
#   1. Stop the app and agents:  docker compose stop web agents
#   2. Restore:                  docker compose exec backup /scripts/restore.sh 2026-12-24_0300
#   3. Start again:              docker compose up -d
set -eu
stamp="${1:-}"
if [ -z "$stamp" ]; then
  echo "Usage: restore.sh <stamp>   Available backups:"
  ls /backups | sed -n 's/^agency-\(.*\)\.dump$/  \1/p'
  exit 1
fi
db="/backups/agency-$stamp.dump"
files="/backups/files-$stamp.tar.gz"
[ -f "$db" ] || { echo "Not found: $db"; exit 1; }
echo "Restoring database from $db"
pg_restore -h db -U agency -d agency --clean --if-exists --no-owner "$db"
if [ -f "$files" ]; then
  echo "Restoring files from $files"
  find /data/files -mindepth 1 -maxdepth 1 -exec rm -rf {} +
  tar -xzf "$files" -C /data/files
fi
echo "Restore finished. Start the app again with: docker compose up -d"
