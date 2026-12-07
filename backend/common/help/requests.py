"""Help request persistence using help_requests and help_request_messages.

Ticket model (mirrors a conventional help desk):

* one requester (student/mentor) opens a ticket;
* the ticket is automatically routed to the single active IIC administrator;
* every public reply / internal note is stored in ``help_request_messages``;
* every status change is written to ``intervention_logs`` by the
  ``apply_admin_help_update`` RPC, giving an immutable activity trail.
"""
from __future__ import annotations

from datetime import datetime, timezone
from extensions import sb

from common.help.common import (
    CLOSED,
    IN_PROGRESS,
    OPEN,
    RESOLVED,
    STORAGE_STATUS,
    WAITING_ON_REQUESTER,
    display_status,
)


def ticket_reference(ticket: dict) -> str:
    """Human-friendly ticket number derived from the UUID (no schema change)."""
    raw = str(ticket.get('id') or '').replace('-', '')
    return f'TKT-{raw[:8].upper()}' if raw else 'TKT-UNKNOWN'


def _primary_admin() -> dict | None:
    """Return the single active IIC administrator, if one exists."""
    try:
        rows = (
            sb.table('user_profiles')
            .select('id,name')
            .eq('role', 'admin')
            .eq('active', True)
            .eq('approved', True)
            .order('created_at')
            .limit(1)
            .execute()
            .data
            or []
        )
        return rows[0] if rows else None
    except Exception:
        return None


def _enrich(ticket: dict) -> dict:
    ticket = dict(ticket or {})
    ticket['storage_status'] = ticket.get('status')
    ticket['status'] = display_status(ticket)
    ticket['reference'] = ticket_reference(ticket)
    ticket['subject'] = ticket.get('subject') or ticket.get('ticket_type') or ticket.get('category') or 'Support request'
    ticket['last_activity_at'] = ticket.get('updated_at') or ticket.get('created_at')
    return ticket


def create_help_request(user_id: str, user_name: str, user_email: str, user_role: str, ticket_type: str, description: str, priority: str = 'Medium', extra: dict | None = None) -> dict:
    extra = extra or {}
    # Blank optional fields arrive as ''. Postgres rejects '' for the date column,
    # so save them as NULL instead.
    extra = {key: (None if isinstance(value, str) and not value.strip() else value) for key, value in extra.items()}
    admin = _primary_admin()
    row = {
        'user_id': user_id, 'user_name': user_name, 'user_email': user_email, 'role': user_role,
        'ticket_type': ticket_type, 'description': description, 'priority': priority, 'status': OPEN,
        'category': extra.get('category') or ticket_type,
        'current_mentor': extra.get('current_mentor'), 'reason_change': extra.get('reason_change'),
        'urgency': extra.get('urgency'), 'student_involved': extra.get('student_involved'),
        'incident_category': extra.get('incident_category'), 'incident_date': extra.get('incident_date'),
        'confidential': bool(extra.get('confidential', False)),
    }
    if admin:
        row['assigned_admin'] = admin['id']
        row['assigned_admin_name'] = admin['name']
    result = sb.table('help_requests').insert(row).execute().data or []
    ticket = result[0] if result else row
    return {'status': 'created', 'ticket': _enrich(ticket)}


def list_help_requests(user=None, category: str = '', status: str = '', priority: str = '') -> list:
    query = sb.table('help_requests').select('*')
    if user is None or user.get('role') != 'admin':
        query = query.eq('user_id', (user or {}).get('id') or '')
    if category:
        query = query.ilike('category', category)
    if status:
        if status == WAITING_ON_REQUESTER:
            query = query.eq('status', IN_PROGRESS).eq('decision', 'More Information Requested')
        else:
            query = query.eq('status', STORAGE_STATUS.get(status, (status, None))[0])
    if priority:
        query = query.eq('priority', priority)
    rows = query.order('updated_at', desc=True).execute().data or []
    return [_enrich(ticket) for ticket in rows]


def get_help_request(ticket_id):
    rows = sb.table('help_requests').select('*').eq('id', str(ticket_id)).limit(1).execute().data or []
    if not rows:
        return None
    ticket = _enrich(rows[0])
    ticket['messages'] = (
        sb.table('help_request_messages')
        .select('*')
        .eq('help_request_id', str(ticket_id))
        .eq('is_internal', False)
        .order('created_at')
        .execute()
        .data
        or []
    )
    ticket['attachments'] = (
        sb.table('help_request_attachments')
        .select('id,file_name,mime_type,file_size,created_at,uploaded_by')
        .eq('help_request_id', str(ticket_id))
        .order('created_at')
        .execute()
        .data
        or []
    )
    return ticket


def add_help_message(ticket_id, sender_id: str, sender_name: str, sender_role: str, message: str, is_internal: bool = False) -> dict:
    now = datetime.now(timezone.utc).isoformat()
    row = {'help_request_id': str(ticket_id), 'sender_id': sender_id, 'sender_name': sender_name, 'sender_role': sender_role, 'message': message, 'is_internal': is_internal}
    result = sb.table('help_request_messages').insert(row).execute().data or []
    closed_states = {RESOLVED, CLOSED}
    try:
        current = (
            sb.table('help_requests')
            .select('id,status,decision')
            .eq('id', str(ticket_id))
            .limit(1)
            .execute()
            .data
            or []
        )
        if current:
            status = display_status(current[0])
            changes = {'updated_at': now}
            if not is_internal:
                changes['reply'] = message
                if sender_role == 'admin' and status in {OPEN, IN_PROGRESS}:
                    # A public answer hands the ticket back to the requester.
                    changes['status'] = IN_PROGRESS
                    changes['decision'] = 'More Information Requested'
                elif sender_role != 'admin' and status in {WAITING_ON_REQUESTER, *closed_states}:
                    # Requester replied, so the ticket is active again.
                    changes['status'] = OPEN
                    changes['decision'] = None
                    changes['resolved_by'] = None
            sb.table('help_requests').update(changes).eq('id', str(ticket_id)).execute()
    except Exception:
        # A failed status sync must never lose the message itself.
        pass
    return {'status': 'added', 'message': result[0] if result else row}
