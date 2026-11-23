"""Database-backed community approval decisions."""
from __future__ import annotations

from extensions import sb


def _request(request_id):
    rows = sb.table('community_requests').select('*').eq('id', str(request_id)).limit(1).execute().data or []
    return rows[0] if rows else None


def _review(request_id, decision, reviewer_id, reviewer_name, reason='', community_id=None):
    sb.table('community_request_reviews').insert({
        'community_request_id': str(request_id), 'decision': decision, 'reason': reason,
        'reviewed_by': reviewer_id, 'reviewed_by_name': reviewer_name,
        'created_community_id': community_id,
    }).execute()


def approve_request(cid: str, reviewer_name: str = '', moderators=None, reviewer_id: str = '') -> dict:
    req = _request(cid)
    if not req: return {'error': 'Community request not found', 'status': 404}
    if req.get('status') != 'Pending': return {'error': 'Only pending requests can be approved', 'status': 409}
    created = sb.table('communities').insert({
        'name': req['community_name'], 'description': req.get('description') or '',
        'category': req.get('category') or 'General', 'visibility': 'public', 'creator_id': req.get('requester_id'),
    }).execute().data or []
    if not created: return {'error': 'Community could not be created', 'status': 503}
    community = created[0]
    if req.get('requester_id'):
        sb.table('community_members').upsert({'community_id': community['id'], 'user_id': req['requester_id'], 'role': 'owner', 'status': 'active'}, on_conflict='community_id,user_id').execute()
    for moderator in moderators or []:
        # Moderator assignments must be user UUIDs; names are not reliable identifiers.
        if isinstance(moderator, dict) and moderator.get('user_id'):
            sb.table('community_members').upsert({'community_id': community['id'], 'user_id': moderator['user_id'], 'role': 'moderator', 'status': 'active'}, on_conflict='community_id,user_id').execute()
    sb.table('community_requests').update({'status': 'Approved', 'reviewed_by': reviewer_id or None, 'reviewed_by_name': reviewer_name, 'created_community_id': community['id']}).eq('id', str(cid)).eq('status', 'Pending').execute()
    _review(cid, 'Approved', reviewer_id, reviewer_name, community_id=community['id'])
    return {'message': 'Community approved and activated.', 'community': {**community, 'member_count': 1, 'joined': True}}


def reject_request(cid: str, reviewer_name: str = '', reason: str = '', reviewer_id: str = '') -> dict:
    req = _request(cid)
    if not req: return {'error': 'Community request not found', 'status': 404}
    if req.get('status') != 'Pending': return {'error': 'Only pending requests can be rejected', 'status': 409}
    reason = (reason or '').strip() or 'Does not meet IIC guidelines.'
    sb.table('community_requests').update({'status': 'Rejected', 'rejection_reason': reason, 'reviewed_by': reviewer_id or None, 'reviewed_by_name': reviewer_name}).eq('id', str(cid)).eq('status', 'Pending').execute()
    _review(cid, 'Rejected', reviewer_id, reviewer_name, reason)
    return {'message': 'Community request rejected.', 'request': {**req, 'status': 'Rejected', 'rejection_reason': reason}}


def request_changes(cid: str, note: str = '', reviewer_name: str = '', reviewer_id: str = '') -> dict:
    req = _request(cid)
    if not req: return {'error': 'Community request not found', 'status': 404}
    if req.get('status') != 'Pending': return {'error': 'Only pending requests can be modified', 'status': 409}
    note = (note or '').strip()
    if not note: return {'error': 'A modification note is required', 'status': 400}
    sb.table('community_requests').update({'moderation_note': note, 'reviewed_by': reviewer_id or None, 'reviewed_by_name': reviewer_name}).eq('id', str(cid)).eq('status', 'Pending').execute()
    _review(cid, 'Requested Changes', reviewer_id, reviewer_name, note)
    return {'message': 'Modification requested for community.', 'request': {**req, 'moderation_note': note}}
