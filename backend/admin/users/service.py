"""Admin user management service (student/mentor rosters + activation)."""
from __future__ import annotations

import re

from common.database.state import get_state, save_state

_UUID_RE = re.compile(r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')


def set_account_active(identifier: str, active: bool) -> dict:
    """Activate/deactivate an account by id/name/email.

    Updates the synced app_state rosters and the authoritative auth profile so
    a deactivated account can no longer sign in (login checks user_profiles.active).
    """
    ident = str(identifier or '').strip()
    from extensions import sb
    if not isinstance(active, bool):
        return {'error': 'active must be a boolean', 'matched': False}
    if '@' in ident:
        res = sb.table('user_profiles').update({'active': active}).ilike('email', ident).execute()
    else:
        res = sb.table('user_profiles').update({'active': active}).eq('id', ident).execute()
    profile_updated = bool(res.data)

    return {
        'message': 'Account status updated',
        'active': active,
        'matched': profile_updated,
        'user': (res.data or [None])[0],
    }


def roster() -> dict:
    """Students + mentors rosters for admin tables."""
    state = get_state()
    return {'students': state.get('students') or [], 'mentors': state.get('mentors') or []}
