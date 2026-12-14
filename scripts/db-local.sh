#!/usr/bin/env bash
# Rebuild a throwaway local database and run the pgTAP suite against it.
#
#   scripts/db-local.sh reset    # drop, recreate, apply shim + migrations
#   scripts/db-local.sh test     # reset, then run every supabase/tests/*.test.sql
#
# Uses plain PostgreSQL plus supabase/local/supabase_shim.sql. On a machine with
# Docker, `supabase db reset && supabase test db` runs the same migrations and
# tests against the real Supabase images.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="${MEMBERHUB_TEST_DB:-memberhub_test}"
PSQL_ADMIN=(psql -v ON_ERROR_STOP=1 -q -X)
if [[ "$(id -u)" == "0" ]]; then
  PSQL_ADMIN=(sudo -u postgres psql -v ON_ERROR_STOP=1 -q -X)
fi

reset_db() {
  "${PSQL_ADMIN[@]}" -d postgres -c "drop database if exists ${DB} with (force);"
  "${PSQL_ADMIN[@]}" -d postgres -c "create database ${DB};"
  "${PSQL_ADMIN[@]}" -d "${DB}" -f "${ROOT}/supabase/local/supabase_shim.sql"
  for f in "${ROOT}"/supabase/migrations/*.sql; do
    echo "applying $(basename "$f")"
    "${PSQL_ADMIN[@]}" -d "${DB}" -f "$f" > /dev/null
  done
}

case "${1:-test}" in
  reset) reset_db ;;
  test)
    reset_db
    cd "${ROOT}/supabase/tests"
    if [[ "$(id -u)" == "0" ]]; then
      sudo -u postgres pg_prove -d "${DB}" --ext .sql -r .
    else
      pg_prove -d "${DB}" --ext .sql -r .
    fi
    ;;
  *) echo "usage: $0 [reset|test]"; exit 2 ;;
esac
