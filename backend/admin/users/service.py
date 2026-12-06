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


def user_profile_detail(user_id: str) -> dict | None:
    """Full admin inspection payload for one user (no secrets or auth tokens)."""
    from extensions import sb

    rows = sb.table('user_profiles').select('*').eq('id', str(user_id)).limit(1).execute().data or []
    if not rows:
        return None
    user = rows[0]
    role = user.get('role')
    detail = {
        'user': {key: user.get(key) for key in ('id', 'name', 'email', 'role', 'approved', 'active', 'avatar_url', 'phone', 'created_at', 'updated_at')},
        'student_profile': None,
        'mentor_profile': None,
        'admin_profile': None,
        'expertise': [],
        'credentials': [],
        'capacity': None,
        'approval_history': [],
    }
    table = {'student': 'student_profiles', 'mentor': 'mentor_profiles', 'admin': 'admin_profiles'}.get(role)
    profile = None
    if table:
        profile = (sb.table(table).select('*').eq('user_id', str(user_id)).limit(1).execute().data or [None])[0]
        detail[f'{role}_profile'] = profile

    if role == 'mentor' and profile:
        detail['expertise'] = sb.table('mentor_expertise').select('skill,level,years').eq('mentor_id', profile['id']).execute().data or []
        try:
            detail['credentials'] = sb.table('mentor_credentials').select('*').eq('mentor_id', profile['id']).execute().data or []
        except Exception:
            detail['credentials'] = []
        active = sb.table('mentorships').select('id', count='exact', head=True).eq('mentor_id', str(user_id)).eq('status', 'Active').execute().count or 0
        detail['capacity'] = {'active_mentees': active, 'max': profile.get('slots') or 5}

    def count(entity, **filters):
        query = sb.table(entity).select('id', count='exact', head=True)
        for key, value in filters.items():
            query = query.eq(key, value)
        try:
            return query.execute().count or 0
        except Exception:
            return 0

    relationship_key = 'student_id' if role == 'student' else 'mentor_id'
    detail['activity'] = {
        'mentorship_requests': count('mentorship_requests', **{relationship_key: str(user_id)}) if role in ('student', 'mentor') else 0,
        'mentorships': count('mentorships', **{relationship_key: str(user_id)}) if role in ('student', 'mentor') else 0,
        'help_requests': count('help_requests', user_id=str(user_id)),
        'notifications': count('notifications', user_id=str(user_id)),
    }
    try:
        detail['approval_history'] = sb.table('audit_logs').select('*').eq('entity_id', str(user_id)).order('created_at', desc=True).limit(20).execute().data or []
    except Exception:
        detail['approval_history'] = []
    return detail
