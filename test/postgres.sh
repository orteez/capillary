#!/bin/sh
# Runs the built image against a real Postgres and exercises the store through the web app.
#   docker build -t capillary . && sh test/postgres.sh capillary
set -eu
image=${1:-capillary}
port=${PORT:-8097}
name=capillary-check-$$
cleanup() {
    status=$?
    [ "$status" = 0 ] || docker logs "$name" 2>&1 | tail -20
    docker rm -f "$name" "$name-db" >/dev/null 2>&1 || true
    docker network rm "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create "$name" >/dev/null
docker run -d --name "$name-db" --network "$name" -e POSTGRES_PASSWORD=check postgres:17 >/dev/null
# Over TCP, since the image's first-run server answers only on the socket.
ready=0
for _ in $(seq 60); do docker exec "$name-db" pg_isready -q -h 127.0.0.1 && ready=1 && break; sleep 1; done
[ "$ready" = 1 ]

app() {
    docker run -d --name "$name" --network "$name" -p "127.0.0.1:$port:8080" \
        -e CAPILLARY_PASSWORD=check-password -e CAPILLARY_LOCAL_IMAGES=1 -e CAPILLARY_INSECURE_COOKIE=1 \
        -e CAPILLARY_MAX_BLOGS=3 -e "DATABASE_URL=postgres://postgres:check@$name-db:5432/postgres?sslmode=disable&channel_binding=require" \
        "$image" >/dev/null
    for _ in $(seq 30); do curl -fs -o /dev/null "http://127.0.0.1:$port/" && return; sleep 1; done
    return 1
}

app
node "$(dirname "$0")/postgres.mjs" "http://127.0.0.1:$port" first
# A new process on the same database, as after an update. First put the posts back inside
# the account rows, where earlier versions kept them, so that start-up has to move them.
docker rm -f "$name" >/dev/null
docker exec "$name-db" psql -q -v ON_ERROR_STOP=1 -U postgres -c "UPDATE accounts a SET doc = replace(a.doc, '\"posts\":[]', '\"posts\":[' || coalesce((SELECT string_agg(p.doc, ',' ORDER BY p.id) FROM posts p WHERE p.owner = a.name), '') || ']'); DELETE FROM posts"
app
node "$(dirname "$0")/postgres.mjs" "http://127.0.0.1:$port" again
# A backup has to go back in: dump, restore into an empty database, and count.
docker exec "$name-db" psql -q -U postgres -c "CREATE DATABASE restored"
docker exec "$name-db" sh -c 'pg_dump -U postgres postgres | psql -q -v ON_ERROR_STOP=1 -U postgres restored' >/dev/null
count="SELECT count(*) || ' ' || count(card) FROM posts"
[ "$(docker exec "$name-db" psql -U postgres -At -c "$count" restored)" = "$(docker exec "$name-db" psql -U postgres -At -c "$count" postgres)" ]
echo "postgres restore: ok"
