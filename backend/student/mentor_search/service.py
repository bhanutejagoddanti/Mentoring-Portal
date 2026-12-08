"""Student mentor search service (AI semantic search + manual filters)."""
from __future__ import annotations

from common.ai.field_intent import is_canonical_mentor_field
from common.ai.retrieval import semantic_search as _semantic_search
from common.ai.matching import pass_search_filters
from common.database.state import get_state


def _normalized_mentors(filters: dict | None = None) -> list:
    """Read discoverable mentors from normalized Supabase tables."""
    from extensions import sb
    filters = filters or {}
    query = sb.table('mentor_profiles').select('*')
    for key in ('field', 'industry', 'role', 'mode'):
        if filters.get(key):
            query = query.ilike(key, str(filters[key]).strip())
    profiles = query.order('created_at', desc=True).execute().data or []
    profiles = [profile for profile in profiles if is_canonical_mentor_field(profile.get('field'))]
    items = []
    for mp in profiles:
        user = sb.table('user_profiles').select('id,email,name,role,approved,active,avatar_url').eq('id', mp['user_id']).eq('approved', True).eq('active', True).limit(1).execute().data
        if not user:
            continue
        expertise = sb.table('mentor_expertise').select('skill,level,years').eq('mentor_id', mp['id']).execute().data or []
        active = sb.table('mentorships').select('id').eq('mentor_id', mp['user_id']).eq('status', 'Active').execute().data or []
        available_slots = max(0, int(mp.get('slots') or 0) - len(active))
        is_available = bool(mp.get('available')) and available_slots > 0
        if 'available' in filters and is_available != bool(filters['available']):
            continue
        items.append({**mp, 'id': mp['user_id'], 'mentor_profile_id': mp['id'], 'name': user[0]['name'], 'email': user[0]['email'], 'avatar_url': user[0].get('avatar_url'), 'approved': True, 'active': True, 'is_available': is_available, 'active_mentees': len(active), 'available_slots': available_slots, 'expertise': expertise})
    return items


def catalogue(field: str = '', query: str = '', filters: dict | None = None) -> list:
    """Approved, active mentors filtered for the student browser (full catalogue)."""
    filters = dict(filters or {})
    if field: filters['field'] = field
    mentors = _normalized_mentors(filters)
    if field:
        mentors = [m for m in mentors if str(m.get('field', '')).lower() == field.lower()]
    if query:
        q = query.strip().lower()
        mentors = [m for m in mentors if q in (m.get('name') or '').lower()]
    return [_public(m) for m in mentors]


def filter_options() -> dict:
    """Distinct filter options for the student discovery UI."""
    mentors = _normalized_mentors()
    return {
        'fields': sorted({m.get('field', '') for m in mentors if m.get('field')}),
        'industries': sorted({m.get('industry', '') for m in mentors if m.get('industry')}),
        'modes': sorted({m.get('mode', '') for m in mentors if m.get('mode')}),
    }


def _public(mentor: dict) -> dict:
    out = dict(mentor)
    out.pop('vector', None)  # never leak raw embeddings to clients
    return out


def semantic_search(query: str, filters: dict | None = None, limit: int = 5, user: dict | None = None) -> dict:
    """Top mentors for a career query (embeds query once; mentor vectors precomputed)."""
    # Delegate to shared RAG core; strip vectors defensively.
    result = _semantic_search(query=query, filters=filters or {}, limit=limit or 5, user=user)
    for item in result.get('items', []):
        item['mentor'] = _public(item.get('mentor') or {})
    return result


def keyword_search(field: str = '', limit: int = 20) -> list:
    """Backwards-compatible helper: ranked fallback (no embeddings)."""
    mentors = [m for m in get_state().get('mentors') or [] if m.get('approved') and m.get('active', True) and pass_search_filters(m, {'field': field})]
    return [{'mentor': _public(m), 'score': 0.5, 'reason': 'Catalogue match'} for m in mentors[:limit]]
