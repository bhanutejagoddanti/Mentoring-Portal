"""Admin matching service (precomputed RAG indexing + re-indexing).

Indexes the normalized mentor_profiles rows (the same records the student
search reads), not the legacy app_state roster whose entries have no user_id.
"""
from __future__ import annotations

from common.ai import analyze_and_index_mentor


def _mentor_records() -> list[dict]:
    """Approved, active mentors from the normalized tables."""
    from extensions import sb

    profiles = sb.table('mentor_profiles').select('*').execute().data or []
    users = {
        row['id']: row
        for row in (sb.table('user_profiles').select('id,name,email,role,approved,active').execute().data or [])
    }
    try:
        expertise = sb.table('mentor_expertise').select('mentor_id,skill,level,years').execute().data or []
    except Exception:
        expertise = []
    by_mentor: dict = {}
    for item in expertise:
        by_mentor.setdefault(item['mentor_id'], []).append(item)
    records = []
    for profile in profiles:
        user = users.get(profile.get('user_id'))
        if not user or not user.get('approved') or not user.get('active'):
            continue
        rows = by_mentor.get(profile['id'], [])
        records.append({
            **profile,
            'mentor_profile_id': profile['id'],
            'name': user.get('name'),
            'email': user.get('email'),
            'account_role': user.get('role'),
            'approved': True,
            'active': True,
            'expertise': rows,
            'skills': [row['skill'] for row in rows if row.get('skill')],
        })
    return records


def mentor_by_id(mentor_id: int) -> dict | None:
    """Legacy numeric lookup (kept for the original /api/mentors/<int>/index route)."""
    records = _mentor_records()
    try:
        return records[int(mentor_id) - 1] if 0 < int(mentor_id) <= len(records) else None
    except (ValueError, TypeError):
        return None


def index_mentor(mentor_id: int) -> dict:
    """Legacy numeric re-index (kept for backwards compatibility)."""
    mentor = mentor_by_id(mentor_id)
    if not mentor:
        return {'error': 'Mentor not found', 'status': 404}
    return analyze_and_index_mentor(mentor)


def index_mentor_user(user_id: str) -> dict:
    """Re-index one normalized mentor by their user UUID."""
    mentor = next((row for row in _mentor_records() if str(row.get('user_id')) == str(user_id)), None)
    if not mentor:
        return {'error': 'Mentor not found or not approved/active', 'status': 404}
    return analyze_and_index_mentor(mentor)


def index_status() -> dict:
    """How many approved mentors have a stored embedding."""
    from extensions import sb

    records = _mentor_records()
    ids = [row['mentor_profile_id'] for row in records]
    have = set()
    if ids:
        try:
            have = {row['mentor_id'] for row in (sb.table('mentor_vectors').select('mentor_id').in_('mentor_id', ids).execute().data or [])}
        except Exception:
            have = set()
    return {
        'mentors': len(records),
        'indexed': len([item for item in ids if item in have]),
        'missing': len([item for item in ids if item not in have]),
        'openrouter_configured': _openrouter_configured(),
    }


def _openrouter_configured() -> bool:
    try:
        from config import config
        return bool(config.OPENROUTER_API_KEY)
    except Exception:
        return False


def ensure_indexed(latest_only: bool = False) -> dict:
    """Embed every approved mentor that has no stored vector (or all, if latest_only)."""
    from extensions import sb

    records = _mentor_records()
    indexed = skipped = failed = 0
    for record in records:
        existing = []
        if not latest_only:
            try:
                existing = sb.table('mentor_vectors').select('mentor_id').eq('mentor_id', record['mentor_profile_id']).limit(1).execute().data or []
            except Exception:
                existing = []
        if existing:
            skipped += 1
            continue
        try:
            result = analyze_and_index_mentor(record)
            if result.get('has_embedding'):
                indexed += 1
            else:
                failed += 1
        except Exception:
            failed += 1
    return {'indexed': indexed, 'skipped': skipped, 'failed': failed, 'total': len(records)}
