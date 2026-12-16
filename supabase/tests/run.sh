#!/usr/bin/env bash
# Local test runner: fresh DB, shim, migrations, then test files. Usage: PGHOST=... ./run.sh
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-btcci_test}
psql -q -v ON_ERROR_STOP=1 -d postgres -c "drop database if exists $DB" -c "create database $DB"
psql -q -v ON_ERROR_STOP=1 -d $DB -f 00_supabase_shim.sql
for f in ../migrations/*.sql; do echo "== $f"; psql -q -v ON_ERROR_STOP=1 -d $DB -f "$f"; done
for f in [1-9]*_test*.sql; do echo "== TEST $f"; psql -q -At -v ON_ERROR_STOP=1 -d $DB -f "$f" 2>&1 | grep -v "^$" | sed "s/^psql:[^ ]* NOTICE:  //"; test ${PIPESTATUS[0]} -eq 0; done
echo "ALL TESTS PASSED"
