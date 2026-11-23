"""Shared community infrastructure routes (discovery, membership, messages, approval workflow)."""
from __future__ import annotations

from flask import Blueprint, request

from common.auth.user import current_user
from common.middleware.auth import login_required
from common.middleware.role import roles
from common.responses import api_response, error_response
from common.database.state import get_state

bp = Blueprint('common_communities', __name__, url_prefix='/api')

# --- discovery -------------------------------------------------------------
@bp.get('/communities')
@login_required
def list_communities():
    """List communities visible to the current user."""
    from extensions import sb
    user=current_user()
    memberships=sb.table('community_members').select('community_id,role,status').eq('user_id',user['id']).eq('status','active').execute().data or []
    member_by_id={row['community_id']:row for row in memberships}
    rows=sb.table('communities').select('*').eq('is_archived',False).order('name').execute().data or []
    visible=[]
    for community in rows:
        member=member_by_id.get(community['id'])
        if community.get('visibility')=='private' and not member and user.get('role')!='admin': continue
        count=sb.table('community_members').select('id').eq('community_id',community['id']).eq('status','active').execute().data or []
        visible.append({**community,'member_count':len(count),'joined':bool(member),'member_role':member.get('role') if member else None})
    return api_response(items=visible,total=len(visible))


@bp.post('/communities')
@roles('admin')
def create_community():
    """Admin-only direct creation."""
    data = request.get_json() or {}
    name = (data.get('name') or '').strip()
    if not name:
        return error_response('Community name is required', 400)
    from common.communities.creation import create_community as svc_create
    u = current_user()
    result = svc_create(u.get('id') or '', u.get('name') or '', data)
    return api_response(result, status=201)


# --- creation requests (approval workflow owned by admin/community_approvals service) ---
@bp.post('/community-requests')
@login_required
def create_community_request():
    from common.communities.creation import create_community_request as svc_create
    u = current_user()
    data = request.get_json() or {}
    result = svc_create(requester_id=u.get('id') or '', requester_name=u.get('name') or '', requester_role=u.get('role') or 'student', payload=data)
    if result.get('error'):
        return error_response(result['error'], result.get('status', 400) if isinstance(result.get('status'), int) else 400)
    return api_response(result, status=201)


@bp.get('/community-requests')
@login_required
def list_community_requests():
    from common.communities.creation import list_community_requests as svc_list
    items = svc_list(current_user())
    return api_response(items=items, total=len(items))


@bp.get('/community-requests/<uuid:cid>')
@login_required
def get_community_request(cid: int):
    from common.communities.creation import get_community_request as svc_get
    item = svc_get(cid, current_user())
    if not item:
        return error_response('Community request not found', 404)
    return api_response(item)


@bp.post('/community-requests/<uuid:cid>/approve')
@roles('admin')
def approve_community_request(cid: int):
    from common.communities.approval import approve_request
    data = request.get_json() or {}
    user = current_user()
    result = approve_request(cid, reviewer_name=user.get('name') or '', reviewer_id=user.get('id') or '', moderators=data.get('moderators') or data.get('suggested_moderators'))
    if result.get('error'):
        return error_response(result['error'], result.get('status', 404))
    return api_response(result)


@bp.post('/community-requests/<uuid:cid>/reject')
@roles('admin')
def reject_community_request(cid: int):
    from common.communities.approval import reject_request
    data = request.get_json() or {}
    user = current_user()
    result = reject_request(cid, reviewer_name=user.get('name') or '', reviewer_id=user.get('id') or '', reason=data.get('reason') or '')
    if result.get('error'):
        return error_response(result['error'], result.get('status', 404))
    return api_response(result)


@bp.post('/community-requests/<uuid:cid>/request-changes')
@roles('admin')
def request_community_changes(cid: int):
    from common.communities.approval import request_changes
    data = request.get_json() or {}
    user = current_user()
    result = request_changes(cid, note=data.get('note') or '', reviewer_name=user.get('name') or '', reviewer_id=user.get('id') or '')
    if result.get('error'):
        return error_response(result['error'], result.get('status', 404))
    return api_response(result)
