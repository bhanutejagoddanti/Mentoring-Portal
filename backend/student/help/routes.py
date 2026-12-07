"""Student help routes (canonical /api/help-requests* user endpoints)."""
from __future__ import annotations

from flask import Blueprint, request

from common.auth.user import current_user
from common.middleware.auth import login_required
from common.responses import api_response, error_response
from student.help.service import create_request as svc_create, list_requests as svc_list, get_request as svc_get, add_info as svc_add

bp = Blueprint('student_help', __name__)

EXTRA_KEYS = [
    'current_mentor', 'mentor_name', 'reason_change', 'reason_for_change', 'urgency',
    'student_involved', 'student_name', 'mentorship_related', 'incident_category',
    'incident_date', 'supporting_documents', 'supporting_info', 'evidence',
    'confidential', 'mentor_change_reason',
]


def _owns(ticket: dict, u: dict) -> bool:
    return u.get('id') == ticket.get('user_id')


@bp.get('')
@login_required
def list_help_requests():
    """List help requests, scoped to the current user for non-admins."""
    items = svc_list(current_user(), category=request.args.get('category') or '', status=request.args.get('status') or '', priority=request.args.get('priority') or '')
    return api_response(items=items, total=len(items))


@bp.post('')
@login_required
def create_help_request():
    """Create a new help / support ticket (student & mentor share this endpoint)."""
    u = current_user()
    data = request.get_json() or {}
    ticket_type = data.get('type') or data.get('ticket_type') or 'Other'
    description = (data.get('description') or '').strip()
    if not description:
        return error_response('Ticket description is required', 400)
    payload = dict(data)
    payload['type'] = ticket_type
    if data.get('urgency_level'):
        payload['urgency'] = data.get('urgency_level')
    _tl = ticket_type.lower()
    if any(k in _tl for k in ('conduct', 'disciplinary', 'misconduct', 'inappropriate')):
        payload['confidential'] = True
    result = svc_create(payload, u)
    return api_response(result, status=201)


@bp.get('/<uuid:ticket_id>')
@login_required
def get_help_request(ticket_id: int):
    """Fetch a single help request (owner or admin)."""
    u = current_user()
    ticket = svc_get(ticket_id)
    if not ticket:
        return error_response('Ticket not found', 404)
    if u.get('role') != 'admin' and not _owns(ticket, u):
        return error_response('Ticket not found', 404)
    if u.get('role') == 'admin':
        from extensions import sb
        ticket['messages'] = sb.table('help_request_messages').select('*').eq('help_request_id',str(ticket_id)).order('created_at').execute().data or []
        ticket['interventions'] = sb.table('intervention_logs').select('*').eq('ticket_id',str(ticket_id)).order('performed_at').execute().data or []
    return api_response(ticket)


@bp.post('/<uuid:ticket_id>/messages')
@login_required
def add_help_message(ticket_id: int):
    """Provide additional information on a ticket."""
    u = current_user()
    data = request.get_json() or {}
    message = (data.get('message') or data.get('content') or '').strip()
    if not message:
        return error_response('Message is required', 400)
    if u.get('role') != 'admin':
        ticket = svc_get(ticket_id)
        if not ticket or not _owns(ticket, u):
            return error_response('Ticket not found', 404)
    result = svc_add(ticket_id, u, message, is_internal=bool(data.get('is_internal')) if u.get('role')=='admin' else False)
    if result.get('status') == 404:
        return error_response('Ticket not found', 404)
    return api_response(result)


@bp.delete('/<uuid:ticket_id>/messages/<uuid:message_id>')
@login_required
def delete_help_message(ticket_id, message_id):
    """Delete an erroneous conversation message.

    Admins may remove any message on a ticket; other users may remove only
    their own messages. The ticket's cached latest reply is recalculated.
    """
    from extensions import sb
    u = current_user()
    rows = (
        sb.table('help_request_messages')
        .select('id,sender_id,is_internal')
        .eq('id', str(message_id))
        .eq('help_request_id', str(ticket_id))
        .limit(1)
        .execute()
        .data
        or []
    )
    if not rows:
        return error_response('Message not found', 404)
    message = rows[0]
    if u.get('role') != 'admin' and message.get('sender_id') != u.get('id'):
        return error_response('Message not found', 404)
    sb.table('help_request_messages').delete().eq('id', str(message_id)).execute()
    if not message.get('is_internal'):
        latest = (
            sb.table('help_request_messages')
            .select('message')
            .eq('help_request_id', str(ticket_id))
            .eq('is_internal', False)
            .eq('sender_role', 'admin')
            .order('created_at', desc=True)
            .limit(1)
            .execute()
            .data
            or []
        )
        sb.table('help_requests').update({'reply': latest[0]['message'] if latest else ''}).eq('id', str(ticket_id)).execute()
    return api_response({'status': 'deleted', 'id': str(message_id)})
