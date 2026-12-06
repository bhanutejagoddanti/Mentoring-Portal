#!/usr/bin/env bash
# Manual Supabase database backup (the free plan has no point-in-time restore).
#
# Usage:
#   SUPABASE_DB_URL='postgresql://postgres.<ref>:<password>@<host>:5432/postgres' \
#     ./backend/scripts/backup_supabase.sh
#
# Or add SUPABASE_DB_URL to backend/.env (never commit that file).
# Get the URI from Supabase -> Project Settings -> Database -> Connection string (URI).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT_DIR="${BACKUP_DIR:-$ROOT/backups}"
mkdir -p "$OUT_DIR"

if [[ -z "${SUPABASE_DB_URL:-}" && -f "$ROOT/backend/.env" ]]; then
  # shellcheck disable=SC1091
  set -a
  source "$ROOT/backend/.env"
  set +a
fi

if [[ -z "${SUPABASE_DB_URL:-}" ]]; then
  echo "SUPABASE_DB_URL is not set." >&2
  echo "Add it to backend/.env or export it before running this script." >&2
  echo "Supabase -> Project Settings -> Database -> Connection string (URI)." >&2
  exit 1
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$OUT_DIR/supabase-$STAMP.dump"

if command -v pg_dump >/dev/null 2>&1; then
  echo "Writing custom-format dump to $OUT"
  pg_dump "$SUPABASE_DB_URL" --no-owner --no-privileges --format=custom --file="$OUT"
elif command -v supabase >/dev/null 2>&1; then
  OUT="$OUT_DIR/supabase-$STAMP.sql"
  echo "pg_dump not found; using Supabase CLI to write $OUT"
  supabase db dump --db-url "$SUPABASE_DB_URL" -f "$OUT"
else
  echo "Neither pg_dump nor the Supabase CLI is installed." >&2
  echo "Install one, then rerun:" >&2
  echo "  brew install postgresql@16     # provides pg_dump" >&2
  echo "  brew install supabase/tap/supabase" >&2
  exit 1
fi

echo "Backup written: $OUT"
echo "Keep backups outside git. Do not commit database dumps."
