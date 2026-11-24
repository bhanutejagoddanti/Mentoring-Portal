"""Database-backed community approval decisions."""
from __future__ import annotations

from uuid import UUID

from extensions import sb


def _decide(request_id, reviewer_id, reviewer_name, decision, note='', moderators=None):
    return sb.rpc('decide_community_request', {
        'p_request_id': str(request_id),
        'p_reviewer_id': reviewer_id,
        'p_reviewer_name': reviewer_name,
        'p_decision': decision,
        'p_note': note,
        'p_moderators': moderators or [],
    }).execute().data


def approve_request(cid: str, reviewer_name: str = '', moderators=None, reviewer_id: str = '') -> dict:
    moderators = moderators or []
    if not isinstance(moderators, list) or len(moderators) > 25:
        return {'error': 'Provide up to 25 moderator user IDs', 'status': 400}
    try:
        ids = [str(UUID(str(item['user_id']))) for item in moderators]
    except (KeyError, TypeError, ValueError):
        return {'error': 'Each moderator must have a valid user ID', 'status': 400}
    result = _decide(cid, reviewer_id, reviewer_name, 'Approved', moderators=ids)
    if 'community' in result:
        result['message'] = 'Community approved and activated.'
    return result


def reject_request(cid: str, reviewer_name: str = '', reason: str = '', reviewer_id: str = '') -> dict:
    if not isinstance(reason, str) or not reason.strip() or len(reason.strip()) > 2000:
        return {'error': 'Enter a rejection reason of at most 2000 characters', 'status': 400}
    return _decide(cid, reviewer_id, reviewer_name, 'Rejected', reason.strip())


def request_changes(cid: str, note: str = '', reviewer_name: str = '', reviewer_id: str = '') -> dict:
    if not isinstance(note, str) or not note.strip() or len(note.strip()) > 2000:
        return {'error': 'Enter a modification note of at most 2000 characters', 'status': 400}
    return _decide(cid, reviewer_id, reviewer_name, 'Requested Changes', note.strip())
