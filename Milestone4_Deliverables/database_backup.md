# Database backup runbook (free plan)

The Supabase free plan does not provide point-in-time restore, so export a backup
manually before the demo. Keep backups **outside git** (`backups/` and `*.dump`
are gitignored).

## Option A - pg_dump (recommended)

1. Get the connection URI: Supabase -> **Project Settings -> Database ->
   Connection string -> URI**. It looks like
   `postgresql://postgres.<ref>:<password>@<host>:5432/postgres`.
2. Add it to `backend/.env` as `SUPABASE_DB_URL=...` (never commit that file), or
   export it in the shell.
3. Run:

   ```bash
   ./backend/scripts/backup_supabase.sh
   ```

   The script writes `backups/supabase-<UTC timestamp>.dump` using `pg_dump
   --format=custom`. If `pg_dump` is missing, install it with
   `brew install postgresql@16`.

4. Verify the file is non-trivial:

   ```bash
   ls -lh backups/
   pg_restore --list backups/supabase-*.dump | head
   ```

## Option B - Supabase CLI

```bash
supabase db dump --db-url "$SUPABASE_DB_URL" -f backups/supabase-$(date -u +%Y%m%dT%H%M%SZ).sql
```

## Option C - Dashboard export

Supabase -> **Table Editor** -> export each critical table as CSV, or use
**Database -> Backups** if a snapshot is shown for the project. This is a partial
backup; prefer Option A.

## Restore check (optional but recommended)

Restore into a throwaway project or local Postgres to confirm the dump is usable:

```bash
createdb mentoring_restore
pg_restore --no-owner --no-privileges -d mentoring_restore backups/supabase-*.dump
```

Record the date, file name and location in the milestone notes, then delete the
local copy if it contains personal data.
