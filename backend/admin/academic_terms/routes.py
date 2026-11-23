"""IIC-admin academic term settings."""
from __future__ import annotations

from datetime import date
from flask import Blueprint, request
from common.middleware.auth import login_required
from common.middleware.role import roles
from common.auth.user import current_user
from common.responses import api_response, error_response
from extensions import sb

bp = Blueprint('admin_academic_terms', __name__)


@bp.patch('/academic-terms/<uuid:term_id>')
@login_required
@roles('admin')
def update_academic_term(term_id):
    body = request.get_json(silent=True) or {}
    permitted = {'name', 'start_date', 'close_date', 'end_date', 'min_meetings', 'is_active', 'registration_start_date', 'registration_end_date', 'mentorship_deadline'}
    if not body or set(body) - permitted:
        return error_response('Provide supported academic term fields only', 400)
    current = sb.table('academic_terms').select('*').eq('id', str(term_id)).limit(1).execute().data or []
    if not current:
        return error_response('Academic term not found', 404)
    values = {**current[0], **body}
    try:
        start, close, end = (date.fromisoformat(str(values[k])) for k in ('start_date', 'close_date', 'end_date'))
        reg_start = date.fromisoformat(str(values['registration_start_date'])) if values.get('registration_start_date') else None
        reg_end = date.fromisoformat(str(values['registration_end_date'])) if values.get('registration_end_date') else None
        deadline = date.fromisoformat(str(values['mentorship_deadline'])) if values.get('mentorship_deadline') else None
    except (ValueError, TypeError, KeyError):
        return error_response('Term dates must use YYYY-MM-DD', 400)
    if not start <= close <= end:
        return error_response('Dates must satisfy start_date <= close_date <= end_date', 400)
    if reg_start and reg_end and reg_start > reg_end:
        return error_response('registration_start_date must not be after registration_end_date', 400)
    if deadline and deadline < start:
        return error_response('mentorship_deadline must not precede the term start', 400)
    if 'min_meetings' in body and (not isinstance(body['min_meetings'], int) or not 0 <= body['min_meetings'] <= 100):
        return error_response('min_meetings must be between 0 and 100', 400)
    if 'name' in body and (not isinstance(body['name'], str) or not body['name'].strip()):
        return error_response('name must be non-empty', 400)
    if 'is_active' in body and not isinstance(body['is_active'], bool):
        return error_response('is_active must be boolean', 400)
    changes = dict(body)
    if 'name' in changes: changes['name'] = changes['name'].strip()
    result = sb.table('academic_terms').update(changes).eq('id', str(term_id)).execute().data or []
    from common.audit import record_audit
    record_audit(current_user()['id'],'academic_term.updated','academic_term',str(term_id),{'term_id':str(term_id)})
    return api_response({'term': result[0] if result else {**current[0], **changes}})
