#!/usr/bin/env bash
# Cadangan terenkripsi basis data Marky, langsung diuji dengan memulihkannya ke Postgres kosong.
# Butuh Docker dan openssl. Pemakaian: DB_URL=... BACKUP_PASSPHRASE=... ./backup.sh <folder-hasil>
set -euo pipefail
: "${DB_URL:?DB_URL belum diisi}" "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE belum diisi}"
export BACKUP_PASSPHRASE DB_URL

out="${1:?folder hasil belum diisi}"
mkdir -p "$out"
work="$(mktemp -d)"
box="marky-cek-$$"
trap 'docker rm -f "$box" >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
image=postgres:17-alpine
file="$out/marky-$(date -u +%Y%m%d-%H%M).dump.enc"

# storage hanya memuat daftar berkas; isi bucket tidak ikut (lihat docs/BACKUP.md).
docker run --rm ${DOCKER_NET:+--network "$DOCKER_NET"} -e DB_URL "$image" sh -c 'pg_dump "$DB_URL" -Fc \
  -n public -n private -n auth -n storage -n supabase_migrations' > "$work/asli.dump"

openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSPHRASE -in "$work/asli.dump" -out "$file"

# Uji: buka lagi berkas yang akan disimpan, lalu pulihkan. Galat apa pun menggagalkan run.
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in "$file" -out "$work/uji.dump"
docker run -d --name "$box" -e POSTGRES_PASSWORD=uji "$image" >/dev/null
until docker exec "$box" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do sleep 1; done
sql() { docker exec -i "$box" psql -h 127.0.0.1 -U postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
sql <<'SQL'
create role anon; create role authenticated; create role service_role;
create schema extensions;
create extension btree_gist schema extensions;
create extension pgcrypto schema extensions;
create extension "uuid-ossp" schema extensions;
drop schema public;
SQL
docker exec -i "$box" pg_restore -h 127.0.0.1 -U postgres -d postgres --no-owner --no-privileges --exit-on-error < "$work/uji.dump"

count="$(sql -c 'select (select count(*) from public.merchants), (select count(*) from public.bookings), (select count(*) from auth.users)')"
[ "${count%%|*}" -gt 0 ] || { echo "Cadangan kosong: tidak ada merchant" >&2; exit 1; }
echo "OK $(basename "$file") $(du -h "$file" | cut -f1), merchant|booking|akun = $count"
