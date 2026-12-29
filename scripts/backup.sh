#!/bin/sh
# Saves the database and the data folder of a running capillary, and keeps the last KEEP of
# each. The files hold the session key and password hashes, so only their owner can read them.
set -eu
umask 077
dir=${BACKUP_DIR:-$HOME/capillary-backups}
app=${APP_CONTAINER:-capillary}
db=${DB_CONTAINER:-capillary-db}
keep=${KEEP:-14}
stamp=$(date +%Y-%m-%d-%H%M%S)
mkdir -p "$dir"
work=$(mktemp -d "$dir/.partial.XXXXXX")
trap 'rm -rf "$work"' EXIT

# Each step writes a plain file first, so that a failure can't pass for a backup.
docker exec "$db" pg_dump --clean --if-exists -U capillary capillary > "$work/db.sql"
docker cp "$app:/data" - > "$work/data.tar"
gzip "$work/db.sql" "$work/data.tar"
mv "$work/db.sql.gz" "$dir/nightly-db-$stamp.sql.gz"
mv "$work/data.tar.gz" "$dir/nightly-data-$stamp.tar.gz"

# Only files this script made are ever removed. Their names sort by age.
for pattern in 'nightly-db-*.sql.gz' 'nightly-data-*.tar.gz'; do
    find "$dir" -maxdepth 1 -name "$pattern" | sort -r | tail -n +"$((keep + 1))" | while read -r old; do rm -- "$old"; done
done
echo "backed up to $dir ($stamp)"
