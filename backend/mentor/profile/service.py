"""Mentor profile service (credentials, expertise, capacity)."""
from __future__ import annotations

from urllib.parse import urlsplit

from common.database.state import get_state


PROFILE_FIELDS = {'title': 160, 'field': 120, 'industry': 120, 'background': 5000, 'linkedin': 500, 'mode': 20, 'hours': 25}


def read_profile(user_id: str) -> dict | None:
    from extensions import sb

    rows = sb.table('mentor_profiles').select('*').eq('user_id', user_id).limit(1).execute().data
    if not rows:
        return None
    result = sb.table('mentorships').select('id', count='exact', head=True).eq('mentor_id', user_id).eq('status', 'Active').execute()
    return {**rows[0], 'active_mentees': result.count or 0}


def save_profile(user_id: str, body: dict):
    from extensions import sb

    if not isinstance(body, dict) or not body or set(body) - PROFILE_FIELDS.keys() - {'slots', 'available'}:
        return None, ('Provide supported mentor profile fields only', 400)

    changes = dict(body)
    for field, limit in PROFILE_FIELDS.items():
        if field not in changes:
            continue
        value = changes[field]
        if not isinstance(value, str) or len(value.strip()) > limit:
            return None, (f'{field} must be text of at most {limit} characters', 400)
        changes[field] = value.strip()

    if 'mode' in changes and changes['mode'] not in {'Online', 'Hybrid', 'In person'}:
        return None, ('Select a supported interaction mode', 400)
    if 'hours' in changes and changes['hours'] not in {'1-2 hours', '3-5 hours', '5+ hours'}:
        return None, ('Select a supported weekly availability', 400)
    if changes.get('linkedin'):
        try:
            link = urlsplit(changes['linkedin'])
            if link.scheme not in {'http', 'https'} or not link.hostname:
                raise ValueError
        except ValueError:
            return None, ('LinkedIn must be a valid HTTP(S) URL', 400)
    if 'slots' in changes and (type(changes['slots']) is not int or not 1 <= changes['slots'] <= 100):
        return None, ('Capacity must be a whole number between 1 and 100', 400)
    if 'available' in changes and not isinstance(changes['available'], bool):
        return None, ('Availability must be true or false', 400)
    if 'background' in changes:
        changes['bio'] = changes['background']

    result = sb.rpc('update_mentor_portal_profile', {'p_user_id': user_id, 'p_changes': changes}).execute().data
    if result == 'profile_not_found':
        return None, ('Mentor profile not found', 404)
    if result == 'capacity_in_use':
        return None, ('Capacity cannot be lower than your active mentee count', 409)
    if result != 'updated':
        return None, ('Mentor profile could not be saved', 503)
    return read_profile(user_id), None


def get_own(user: dict) -> dict | None:
    """Return the mentor record for the signed-in mentor."""
    state = get_state()
    return next((m for m in state.get('mentors') or [] if m.get('user_id') == user.get('id') or m.get('name') == user.get('name')), None)


def mentees(user: dict) -> list:
    """Return accepted mentorships for this mentor."""
    state = get_state()
    return [r for r in state.get('requests') or [] if r.get('mentor') == (user.get('name') or '') and r.get('status') == 'Accepted']
