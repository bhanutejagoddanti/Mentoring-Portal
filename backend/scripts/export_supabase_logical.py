#!/usr/bin/env python3
"""Create a logical JSON backup of every REST-exposed public table.

This is a portable fallback for environments where pg_dump is unavailable.
It uses the service-role key from backend/.env; the key is never written to
the backup or printed. Run from the backend directory:

    ./.venv/bin/python scripts/export_supabase_logical.py
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import requests
from dotenv import load_dotenv
from supabase import create_client

BACKEND = Path(__file__).resolve().parents[1]
REPO = BACKEND.parent
BACKUP_DIR = REPO / "backups"
load_dotenv(BACKEND / ".env")

URL = os.environ.get("SUPABASE_URL")
KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
if not URL or not KEY:
    sys.exit("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in backend/.env")

sb = create_client(URL, KEY)

# The PostgREST root document lists every table/view exposed to the API.
meta = requests.get(
    f"{URL}/rest/v1/",
    headers={"apikey": KEY, "Authorization": f"Bearer {KEY}"},
    timeout=30,
)
meta.raise_for_status()
definitions = meta.json().get("definitions", {})
tables = sorted(definitions)
if not tables:
    sys.exit("No REST-exposed tables found")

backup = {
    "created_at": datetime.now(timezone.utc).isoformat(),
    "project": URL,
    "kind": "logical-json-rest-export",
    "note": "Service-role logical export; not a pg_dump physical backup.",
    "tables": {},
}

for table in tables:
    try:
        rows = sb.table(table).select("*").limit(100000).execute().data or []
        backup["tables"][table] = rows
        print(f"  {table}: {len(rows)} rows")
    except Exception as exc:  # keep going; record the failure without secrets
        backup["tables"][table] = {"error": str(exc)[:300]}
        print(f"  {table}: ERROR {str(exc)[:120]}", file=sys.stderr)

BACKUP_DIR.mkdir(parents=True, exist_ok=True)
stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
out = BACKUP_DIR / f"supabase-logical-backup-{stamp}.json"
raw = json.dumps(backup, indent=2, default=str)
out.write_text(raw)
os.chmod(out, 0o600)
digest = hashlib.sha256(raw.encode()).hexdigest()
(out.with_suffix(".sha256")).write_text(f"{digest}  {out.name}\n")

readable = json.loads(out.read_text())
print(f"wrote {out.relative_to(REPO)} ({len(readable['tables'])} tables, sha256 {digest[:16]}…)")
