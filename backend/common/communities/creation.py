"""Database-backed community creation and request intake."""
from __future__ import annotations

from extensions import sb


def create_community(creator_id: str, creator_name: str, payload: dict) -> dict:
    name = (payload.get('name') or '').strip()
    if not name:
        return {'error': 'Community name is required', 'status': 400}
    result = sb.table('communities').insert({
        'name': name,
        'description': (payload.get('description') or '').strip(),
        'category': payload.get('category') or 'General',
        'visibility': payload.get('visibility') or 'public',
        'creator_id': creator_id,
    }).execute().data or []
    if not result:
        return {'error': 'Community could not be created', 'status': 503}
    community = result[0]
    sb.table('community_members').upsert({
        'community_id': community['id'], 'user_id': creator_id, 'role': 'owner', 'status': 'active'
    }, on_conflict='community_id,user_id').execute()
    return {'status': 'created', 'community': {**community, 'member_count': 1, 'joined': True}}


def create_community_request(requester_id: str, requester_name: str, requester_role: str, payload: dict) -> dict:
    name = (payload.get('community_name') or payload.get('name') or '').strip()
    if not name:
        return {'error': 'Community name is required', 'status': 400}
    result = sb.table('community_requests').insert({
        'requester_id': requester_id,
        'requester_name': requester_name,
        'requester_role': requester_role,
        'community_name': name,
        'description': payload.get('description') or '',
        'category': payload.get('category') or 'General',
        'purpose': payload.get('purpose') or '',
        'target_audience': payload.get('target_audience') or '',
        'community_type': payload.get('community_type') or 'Discussion',
        'reason': payload.get('reason') or '',
        'suggested_moderators': payload.get('suggested_moderators') or [],
        'supporting_info': payload.get('supporting_info') or '',
        'status': 'Pending',
    }).execute().data or []
    return {'status': 'pending', 'request': result[0]} if result else {'error': 'Community request could not be saved', 'status': 503}


def list_community_requests(user) -> list:
    query = sb.table('community_requests').select('*').order('created_at', desc=True)
    if not user or user.get('role') != 'admin':
        query = query.eq('requester_id', (user or {}).get('id'))
    return query.execute().data or []


def get_community_request(cid: str, user=None) -> dict | None:
    query = sb.table('community_requests').select('*').eq('id', str(cid))
    if user and user.get('role') != 'admin':
        query = query.eq('requester_id', user.get('id'))
    rows = query.limit(1).execute().data or []
    return rows[0] if rows else None
