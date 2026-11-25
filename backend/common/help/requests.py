"""Help request persistence using help_requests and help_request_messages."""
from __future__ import annotations

from datetime import datetime, timezone
from extensions import sb


def create_help_request(user_id: str, user_name: str, user_email: str, user_role: str, ticket_type: str, description: str, priority: str = 'Medium', extra: dict | None = None) -> dict:
    extra=extra or {}
    # Blank optional fields arrive as ''. Postgres rejects '' for the date column,
    # so save them as NULL instead.
    extra={key: (None if isinstance(value, str) and not value.strip() else value) for key, value in extra.items()}
    row={
        'user_id':user_id,'user_name':user_name,'user_email':user_email,'role':user_role,
        'ticket_type':ticket_type,'description':description,'priority':priority,'status':'Open',
        'category':extra.get('category') or ticket_type,
        'current_mentor':extra.get('current_mentor'),'reason_change':extra.get('reason_change'),
        'urgency':extra.get('urgency'),'student_involved':extra.get('student_involved'),
        'incident_category':extra.get('incident_category'),'incident_date':extra.get('incident_date'),
        'confidential':bool(extra.get('confidential',False)),
    }
    result=sb.table('help_requests').insert(row).execute().data or []
    ticket=result[0] if result else row
    return {'status':'created','ticket':ticket}


def list_help_requests(user=None, category: str = '', status: str = '', priority: str = '') -> list:
    query=sb.table('help_requests').select('*')
    if user is None or user.get('role')!='admin': query=query.eq('user_id',(user or {}).get('id') or '')
    if category: query=query.ilike('category',category)
    if status: query=query.eq('status',status)
    if priority: query=query.eq('priority',priority)
    return query.order('created_at',desc=True).execute().data or []


def get_help_request(ticket_id):
    rows=sb.table('help_requests').select('*').eq('id',str(ticket_id)).limit(1).execute().data or []
    if not rows: return None
    ticket=rows[0]
    ticket['messages']=sb.table('help_request_messages').select('*').eq('help_request_id',str(ticket_id)).eq('is_internal',False).order('created_at').execute().data or []
    ticket['attachments']=sb.table('help_request_attachments').select('id,file_name,mime_type,file_size,created_at,uploaded_by').eq('help_request_id',str(ticket_id)).order('created_at').execute().data or []
    return ticket


def add_help_message(ticket_id, sender_id: str, sender_name: str, sender_role: str, message: str, is_internal: bool = False) -> dict:
    now=datetime.now(timezone.utc).isoformat()
    row={'help_request_id':str(ticket_id),'sender_id':sender_id,'sender_name':sender_name,'sender_role':sender_role,'message':message,'is_internal':is_internal}
    result=sb.table('help_request_messages').insert(row).execute().data or []
    if sender_role=='admin' and not is_internal:
        sb.table('help_requests').update({'reply':message,'updated_at':now}).eq('id',str(ticket_id)).execute()
    return {'status':'added','message':result[0] if result else row}
