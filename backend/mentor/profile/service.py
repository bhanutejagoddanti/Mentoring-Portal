"""Mentor profile service (credentials, expertise, capacity)."""
from __future__ import annotations

from urllib.parse import urlsplit

from common.database.state import get_state, save_state
from common.ai import analyze_and_index_mentor


PROFILE_FIELDS = {'title': 160, 'field': 120, 'industry': 120, 'background': 5000, 'linkedin': 500, 'github_url': 500, 'mode': 20, 'hours': 25}
INDEX_FIELDS = ('title', 'field', 'industry', 'background', 'bio', 'mode', 'hours', 'slots', 'available', 'linkedin')


def _refresh_index(user_id: str, profile: dict | None) -> None:
    """Best-effort semantic re-index after a mentor edits their profile.

    Keeps the precomputed RAG vector in sync with the saved profile so mentor
    search does not rank on stale skills. Never blocks the save on AI outage.
    """
    try:
        state = get_state()
        mentor = next((m for m in state.get('mentors') or [] if m.get('user_id') == user_id), None)
        if not mentor:
            return
        for key in INDEX_FIELDS:
            if profile and profile.get(key) is not None:
                mentor[key] = profile[key]
        analyze_and_index_mentor(mentor)
        save_state(state)
    except Exception as exc:
        try:
            from flask import current_app
            current_app.logger.warning('Mentor re-index after profile update failed: %s', exc)
        except Exception:
            pass


def _queue_refresh(user_id: str, profile: dict | None) -> None:
    """Run the semantic re-index off the request path (best effort)."""
    try:
        import threading
        from flask import copy_current_request_context

        task = copy_current_request_context(_refresh_index)
        threading.Thread(target=task, args=(user_id, profile), daemon=True, name='mentor-reindex').start()
    except Exception:
        pass


def read_profile(user_id: str) -> dict | None:
    from extensions import sb

    rows = sb.table('mentor_profiles').select('*').eq('user_id', user_id).limit(1).execute().data
    if not rows:
        return None
    result = sb.table('mentorships').select('id', count='exact', head=True).eq('mentor_id', user_id).eq('status', 'Active').execute()
    return {**rows[0], 'active_mentees': result.count or 0}


def _sync_settings(user_id: str, changes: dict) -> None:
    """Keep mentor_settings (workspaces, quick chats) aligned with the profile row."""
    updates = {}
    if 'slots' in changes:
        updates['max_mentee_capacity'] = changes['slots']
    if 'available' in changes:
        updates['open_to_quick_chats'] = changes['available']
    if not updates:
        return
    try:
        from extensions import sb
        existing = sb.table('mentor_settings').select('mentor_id').eq('mentor_id', user_id).limit(1).execute().data or []
        if existing:
            sb.table('mentor_settings').update(updates).eq('mentor_id', user_id).execute()
        else:
            sb.table('mentor_settings').insert({'mentor_id': user_id, **updates}).execute()
    except Exception:
        pass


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
    for link_field in ('linkedin', 'github_url'):
        if changes.get(link_field):
            try:
                link = urlsplit(changes[link_field])
                if link.scheme not in {'http', 'https'} or not link.hostname:
                    raise ValueError
            except ValueError:
                return None, (f'{link_field} must be a valid HTTP(S) URL', 400)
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
    _sync_settings(user_id, changes)
    profile = read_profile(user_id)
    _queue_refresh(user_id, profile)
    return profile, None


def get_own(user: dict) -> dict | None:
    """Return the mentor record for the signed-in mentor."""
    state = get_state()
    return next((m for m in state.get('mentors') or [] if m.get('user_id') == user.get('id') or m.get('name') == user.get('name')), None)


def mentees(user: dict) -> list:
    """Return accepted mentorships for this mentor."""
    state = get_state()
    return [r for r in state.get('requests') or [] if r.get('mentor') == (user.get('name') or '') and r.get('status') == 'Accepted']
