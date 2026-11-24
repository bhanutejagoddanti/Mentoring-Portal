"""Shared notification routes."""
from __future__ import annotations

from flask import Blueprint, request

from common.auth.user import current_user
from common.middleware.auth import login_required
from common.middleware.role import roles
from common.responses import api_response, error_response
from extensions import sb

bp = Blueprint('common_notifications', __name__, url_prefix='/api/notifications')


@bp.get('')
@login_required
def list_notifications():
    """List notifications for the current user."""
    u = current_user()
    items = (
        sb.table('notifications')
        .select('*')
        .eq('user_id', u.get('id'))
        .order('created_at', desc=True)
        .limit(50)
        .execute()
        .data
    )
    return api_response(items=items or [], total=len(items or []))


@bp.post('')
@login_required
@roles('admin')
def create_notification_route():
    """Administrative/system-facing notification creation; recipients are explicit."""
    from extensions import sb
    data = request.get_json() or {}
    recipient = data.get('user_id')
    title = data.get('title'); message = data.get('message') or data.get('body')
    kind = data.get('type') or 'info'
    if not recipient or not isinstance(title, str) or not title.strip() or not isinstance(message, str) or not message.strip():
        return error_response('user_id, title and message are required', 400)
    if kind not in {'info', 'success', 'warning', 'error', 'message', 'mentorship', 'meeting', 'system'}:
        return error_response('Unsupported notification type', 400)
    payload = data.get('payload') or {}
    link = data.get('link') or ''
    if not isinstance(payload, dict) or not isinstance(link, str) or len(link) > 2048:
        return error_response('payload must be an object and link must be a short string', 400)
    if not sb.table('user_profiles').select('id').eq('id', recipient).limit(1).execute().data:
        return error_response('Notification recipient not found', 404)
    row = {'user_id': recipient, 'title': title.strip(), 'message': message.strip(), 'type': kind, 'link': link, 'payload': payload, 'read': False}
    inserted = sb.table('notifications').insert(row).execute().data or []
    return api_response({'notification': inserted[0] if inserted else row}, status=201)


@bp.post('/read-all')
@login_required
def mark_all_read():
    """Mark all notifications for the current user as read."""
    from common.notifications.service import mark_all_read
    u = current_user()
    updated = mark_all_read(u.get('id') or '')
    return api_response({'updated': updated})


@bp.post('/<uuid:notification_id>/read')
@login_required
def mark_read(notification_id: str):
    """Mark a single notification as read (owner only)."""
    from common.notifications.service import mark_read
    u = current_user()
    item = mark_read(notification_id, u.get('id') or '')
    if not item:
        return error_response('Notification not found', 404)
    return api_response(item)


@bp.get('/unread-count')
@login_required
def unread_count():
    """Return unread notification count for the current user."""
    from common.notifications.service import unread_count
    u = current_user()
    try:
        return api_response({'count': unread_count(u['id'])})
    except Exception:
        return error_response('Notification count is temporarily unavailable', 503)
