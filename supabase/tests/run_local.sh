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

# The demo seed must also stay appliable (it's part of the pitch setup).
$PSQL -f ../seed_demo.sql >/dev/null
$PSQL -c "do \$\$ begin
  if (select count(*) from public.swipes where restaurant_id like 'demo-%') < 1000 then
    raise exception 'seed_demo: expected >=1000 demo swipes';
  end if;
end \$\$;"
echo "seed_demo.sql applied and verified"
