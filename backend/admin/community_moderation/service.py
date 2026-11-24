"""Community content moderation (reports, actions) - admin only."""
from __future__ import annotations

from extensions import sb
from common.database.state import get_state, save_state


def list_reports(status: str | None = None, limit: int = 100) -> list:
    """List persisted reports with display metadata for the admin queue."""
    query = sb.table('content_reports').select('*').order('created_at', desc=True).limit(limit)
    if status:
        query = query.eq('status', status)
    rows = query.execute().data or []
    for row in rows:
        communities = sb.table('communities').select('id,name').eq('id', row['community_id']).limit(1).execute().data or [] if row.get('community_id') else []
        messages = sb.table('community_messages').select('id,content,sender_name,removed_at').eq('id', row['message_id']).limit(1).execute().data or [] if row.get('message_id') else []
        reporters = sb.table('user_profiles').select('id,name,email').eq('id', row['reported_by']).limit(1).execute().data or [] if row.get('reported_by') else []
        row['community'] = communities[0] if communities else None
        row['message'] = messages[0] if messages else None
        row['reporter'] = reporters[0] if reporters else None
    return rows


def set_report_status(report_id: str, status: str, action_note: str = '') -> dict:
    """Update a content report status (Reviewed / Dismissed / Actioned)."""
    target = str(report_id)
    sb.table('content_reports').update({'status': status, 'resolution_note': action_note or None}).eq('id', target).execute()
    return {'status': status, 'report_id': target, 'action_note': action_note}


def delete_community_message(cid: int, message_id) -> dict:
    """Delete a community message from the working state (moderation action)."""
    state = get_state()
    messages = state.setdefault('community_messages', [])
    before = len(messages)
    filtered = [m for m in messages if not (int(m.get('community_id', -1)) == cid and int(m.get('id', -1)) == int(message_id))]
    state['community_messages'] = filtered
    save_state(state)
    return {'deleted': before - len(filtered), 'status': 'deleted'}
