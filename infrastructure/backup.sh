#!/bin/sh
# Local replica set only. Stop writers and protect backups as sensitive HR data.
set -eu
umask 077
case "$1" in
backup) docker compose exec -T mongo mongodump --db=dayleaf --archive --gzip > "$2" ;;
restore) test -s "$2"; docker compose exec -T mongo mongorestore --archive --gzip --nsFrom='dayleaf.*' --nsTo='dayleaf_recovery.*' < "$2" ;;
*) echo 'backup.sh backup|restore path.archive.gz' >&2; exit 2 ;;
esac
