"""Shared app_state persistence (single source of truth for SPA sync)."""
from __future__ import annotations

from datetime import datetime, timezone

from flask import current_app

from common.helpers.constants import DEFAULT_TERM


def empty_state() -> dict:
    """Return an empty state shape used only when no Supabase payload is available.

    This contains no records. It exists solely so endpoints do not crash before
    the first real state is stored in Supabase; it is never written back to the
    database, so placeholder data can never be injected into the cloud store.
    """
    return {
        'mentors': [],
        'requests': [],
        'students': [],
        'tasks': [],
        'meetings': [],
        'messages': [],
        'profiles': {},
        'history': [],
        'tickets': [],
        'blacklisted': [],
        'term': dict(DEFAULT_TERM),
        'communities': [],
        'community_messages': [],
        'users': [],
    }


def get_state() -> dict:
    """Read the persisted application state strictly from Supabase."""
    from extensions import sb
    try:
        result = sb.table('app_state').select('payload').eq('id', 1).limit(1).execute()
        if result.data and result.data[0].get('payload'):
            return result.data[0]['payload']
    except Exception as exc:
        current_app.logger.error('app_state read failed: %s', exc)
    return empty_state()


def save_state(payload: dict) -> None:
    """Persist the application state to Supabase."""
    from extensions import sb
    try:
        sb.table('app_state').upsert({'id': 1, 'payload': payload, 'updated_at': datetime.now(timezone.utc).isoformat()}).execute()
    except Exception as exc:
        current_app.logger.error('Failed to save state to Supabase: %s', exc)
