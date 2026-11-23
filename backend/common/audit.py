"""Append-only audit record writes with a narrow, explicit metadata contract."""
from __future__ import annotations

from extensions import sb


def record_audit(actor_id: str, action: str, entity_type: str, entity_id: str, metadata: dict | None = None) -> None:
    allowed = {'status','decision','assigned_admin_id','term_id','option_id','active','community_id'}
    safe = {key:value for key,value in (metadata or {}).items() if key in allowed}
    sb.table('audit_logs').insert({
        'actor_id':actor_id,
        'action':action[:120],
        'entity_type':entity_type[:80],
        'entity_id':str(entity_id)[:200],
        'metadata':safe,
    }).execute()
