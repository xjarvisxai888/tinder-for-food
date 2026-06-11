#!/usr/bin/env bash
# Applies the migration + smoke tests against a scratch local Postgres.
# Usage: ./run_local.sh   (requires a running Postgres and createdb rights)
set -euo pipefail

cd "$(dirname "$0")"
DB="munchmatch_test_$$"
PSQL="psql -X -q -v ON_ERROR_STOP=1 -d $DB"

dropdb --if-exists "$DB" 2>/dev/null || true
createdb "$DB"
trap 'dropdb --if-exists "$DB"' EXIT

$PSQL -f local_stub.sql
for f in ../migrations/*.sql; do
  echo "applying $(basename "$f")"
  $PSQL -f "$f"
done
$PSQL -f smoke_test.sql
