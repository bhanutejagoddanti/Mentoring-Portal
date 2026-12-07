"""Normalized help request status, assignment, and private document APIs."""
from __future__ import annotations

from uuid import UUID, uuid4
from werkzeug.utils import secure_filename
from flask import Blueprint, request
from common.auth.user import current_user
from common.help.common import (
    ALLOWED_STATUSES,
    CLOSED,
    IN_PROGRESS,
    OPEN,
    RESOLVED,
    STATUS_TRANSITIONS,
    STORAGE_STATUS,
    WAITING_ON_REQUESTER,
    display_status,
)
from common.help.requests import ticket_reference
from common.middleware.auth import login_required
from common.middleware.role import roles
from common.responses import api_response, error_response
from extensions import sb

bp = Blueprint('normalized_help_api', __name__)
BUCKET = 'mentoring-files'
MAX_FILE = 10 * 1024 * 1024
ALLOWED = {'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}
EXT_MIME = {'.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.txt': 'text/plain', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}

# Decision shortcuts keep the UI simple while the API stays explicit.
DECISION_MAP = {
    'approve': (IN_PROGRESS, 'Approved'),
    'reject': (CLOSED, 'Rejected'),
    'request_info': (WAITING_ON_REQUESTER, 'More Information Requested'),
    'resolve': (RESOLVED, 'Resolved'),
    'close': (CLOSED, 'Closed'),
    'reopen': (OPEN, 'Reopened'),
}


def _present(ticket):
    item = dict(ticket or {})
    item['storage_status'] = item.get('status')
    item['status'] = display_status(item)
    item['reference'] = ticket_reference(item)
    item['subject'] = item.get('subject') or item.get('ticket_type') or item.get('category') or 'Support request'
    item['last_activity_at'] = item.get('updated_at') or item.get('created_at')
    return item


def _ticket(ticket_id):
    rows = sb.table('help_requests').select('*').eq('id', str(ticket_id)).limit(1).execute().data or []
    if not rows:
        return None
    return dict(rows[0])


def _save_admin_update(ticket, admin_id, changes, action, note=''):
    return sb.rpc('apply_admin_help_update', {
        'p_ticket_id': ticket['id'], 'p_admin_id': admin_id, 'p_updated_at': ticket['updated_at'],
        'p_changes': changes, 'p_action': action, 'p_note': note,
    }).execute().data


@bp.patch('/api/admin/help-requests/<uuid:ticket_id>/status')
@login_required
@roles('admin')
def update_help_status(ticket_id):
    user = current_user()
    ticket = _ticket(ticket_id)
    if not ticket:
        return error_response('Help request not found', 404)
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return error_response('Provide a status or decision', 400)
    decision, requested = body.get('decision'), body.get('status')
    if decision:
        if not isinstance(decision, str) or decision not in DECISION_MAP:
            return error_response('Unsupported decision', 400)
        status, decision_label = DECISION_MAP[decision]
    else:
        status = requested
        decision_label = body.get('decision')
        if not isinstance(status, str) or status not in ALLOWED_STATUSES:
            return error_response(f"Invalid help request status. Allowed: {', '.join(ALLOWED_STATUSES)}", 400)
    current_status = display_status(ticket)
    if status != current_status and status not in STATUS_TRANSITIONS.get(current_status, set()):
        return error_response('Invalid status transition', 409)
    if current_status == CLOSED and decision not in (None, 'reopen'):
        return error_response('This help request is already closed. Reopen it first.', 409)
    note = body.get('resolution_notes') or body.get('reply') or ''
    if not isinstance(note, str) or len(note.strip()) > 4000:
        return error_response('Notes must be text of at most 4000 characters', 400)
    note = note.strip()
    if decision == 'request_info' and not note:
        return error_response('Enter the information the requester should provide', 400)
    if decision == 'resolve' and not note:
        return error_response('Add a short resolution summary before resolving the ticket', 400)
    stored_status, stored_decision = STORAGE_STATUS[status]
    changes = {'status': stored_status, 'decision': stored_decision}
    if decision in {'approve', 'reject'}:
        changes['decision'] = decision_label
    if note:
        changes['reply'] = note
        changes['resolution_notes'] = note
    if status == RESOLVED:
        changes['resolved_by'] = user['id']
    elif status in {OPEN, IN_PROGRESS, WAITING_ON_REQUESTER}:
        changes['resolved_by'] = None
    result = _save_admin_update(ticket, user['id'], changes, 'help_request.status.updated', note)
    if not result:
        return error_response('Help request changed. Refresh it and try again.', 409)
    return api_response(ticket=_present(result))


@bp.patch('/api/admin/help-requests/<uuid:ticket_id>/assignment')
@login_required
@roles('admin')
def assign_help_request(ticket_id):
    """Retained for API compatibility. Tickets auto-route to the sole admin."""
    user = current_user()
    ticket = _ticket(ticket_id)
    if not ticket:
        return error_response('Help request not found', 404)
    body = request.get_json(silent=True) or {}
    assignee = (body.get('assigned_admin_id') or body.get('assigned_admin')) if isinstance(body, dict) else None
    try:
        assignee = str(UUID(str(assignee)))
    except ValueError:
        return error_response('A valid assigned_admin_id is required', 400)
    rows = sb.table('user_profiles').select('id,name,role,active,approved').eq('id', assignee).limit(1).execute().data or []
    if not rows or rows[0]['role'] != 'admin' or not rows[0]['active']:
        return error_response('Assignee must be an active IIC administrator', 400)
    if ticket.get('assigned_admin') == assignee:
        return api_response(ticket=_present(ticket))
    changes = {'assigned_admin': assignee, 'assigned_admin_name': rows[0]['name']}
    result = _save_admin_update(ticket, user['id'], changes, 'help_request.assigned')
    if not result:
        return error_response('Help request or assignee changed. Refresh and try again.', 409)
    return api_response(ticket=_present(result))


@bp.post('/api/admin/help-requests/<uuid:ticket_id>/interventions')
@login_required
@roles('admin')
def log_help_intervention(ticket_id):
    """Internal audit note. Status changes already log an intervention."""
    user = current_user()
    ticket = _ticket(ticket_id)
    if not ticket:
        return error_response('Help request not found', 404)
    body = request.get_json(silent=True) or {}
    action = body.get('action') or 'Note'
    notes = body.get('notes') or ''
    if not isinstance(action, str) or not action.strip() or not isinstance(notes, str):
        return error_response('action and notes must be text', 400)
    row = {'ticket_id': str(ticket_id), 'admin_id': user['id'], 'action_taken': action.strip(), 'notes': notes, 'performed_by': user['id'], 'performed_by_name': user['name'], 'action': action.strip(), 'decision': body.get('decision'), 'resolution': body.get('resolution')}
    result = sb.table('intervention_logs').insert(row).execute().data or []
    return api_response({'intervention': result[0] if result else row}, status=201)


@bp.post('/api/help-requests/<uuid:ticket_id>/documents')
@login_required
def upload_help_document(ticket_id):
    user = current_user()
    ticket = _ticket(ticket_id)
    if not ticket:
        return error_response('Help request not found', 404)
    if user['role'] != 'admin' and ticket.get('user_id') != user['id']:
        return error_response('Help request not found', 404)
    file = request.files.get('file')
    if not file or not file.filename:
        return error_response('file is required', 400)
    name = secure_filename(file.filename)
    if not name or EXT_MIME.get('.' + name.rsplit('.', 1)[-1].lower()) != file.mimetype or file.mimetype not in ALLOWED:
        return error_response('Unsupported document type', 400)
    content = file.read(MAX_FILE + 1)
    if not content or len(content) > MAX_FILE:
        return error_response('File must be between 1 byte and 10 MB', 400)
    if file.mimetype == 'application/pdf' and not content.startswith(b'%PDF-'):
        return error_response('File content does not match its type', 400)
    if file.mimetype == 'image/png' and not content.startswith(b'\x89PNG\r\n\x1a\n'):
        return error_response('File content does not match its type', 400)
    if file.mimetype == 'image/jpeg' and not content.startswith(b'\xff\xd8\xff'):
        return error_response('File content does not match its type', 400)
    if file.mimetype == 'image/webp' and not (content.startswith(b'RIFF') and content[8:12] == b'WEBP'):
        return error_response('File content does not match its type', 400)
    path = f'help-requests/{ticket_id}/{uuid4()}/{name}'
    try:
        sb.storage.from_(BUCKET).upload(path, content, file_options={'content-type': file.mimetype, 'upsert': 'false'})
        row = {'help_request_id': str(ticket_id), 'file_name': name, 'file_url': path, 'storage_path': path, 'mime_type': file.mimetype, 'file_size': len(content), 'uploaded_by': user['id']}
        stored = sb.table('help_request_attachments').insert(row).execute().data or []
    except Exception:
        try:
            sb.storage.from_(BUCKET).remove([path])
        except Exception:
            pass
        return error_response('Unable to store supporting document', 503)
    return api_response({'document': stored[0] if stored else row}, status=201)


@bp.get('/api/help-request-documents/<uuid:document_id>/download')
@login_required
def download_help_document(document_id):
    rows = sb.table('help_request_attachments').select('*').eq('id', str(document_id)).limit(1).execute().data or []
    if not rows:
        return error_response('Document not found', 404)
    doc = rows[0]
    ticket = _ticket(doc.get('help_request_id'))
    user = current_user()
    if not ticket or (user['role'] != 'admin' and ticket.get('user_id') != user['id']):
        return error_response('Document not found', 404)
    path = doc.get('storage_path')
    if not path:
        return error_response('Document file is unavailable', 404)
    try:
        signed = sb.storage.from_(BUCKET).create_signed_url(path, 60)
    except Exception:
        return error_response('Unable to create secure download link', 503)
    return api_response({'signed_url': signed.get('signedURL') or signed.get('signedUrl'), 'expires_in': 60})
