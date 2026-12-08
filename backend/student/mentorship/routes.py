"""Normalized mentorship request routes."""
from __future__ import annotations

from uuid import UUID
from flask import Blueprint, request
from common.auth.user import current_user
from common.middleware.auth import login_required
from common.responses import api_response, error_response
from student.mentorship.service import create_request, list_requests, get_request, decide_request
from extensions import sb

bp = Blueprint('student_mentorship', __name__)


def _ui_request(row):
    return {**row, 'student': row.get('student_name'), 'email': row.get('student_email'), 'mentor': row.get('mentor_name'), 'goal': row.get('goal'), 'term': row.get('term_name')}


@bp.get('')
@login_required
def list_mentorship_requests():
    user = current_user()
    try: items = list_requests(user)
    except Exception: return error_response('Unable to load mentorship requests',503)
    return api_response(items=[_ui_request(item) for item in items],total=len(items))


@bp.post('')
@login_required
def create_mentorship_request():
    user = current_user()
    if user.get('role') != 'student': return error_response('Student access required',403)
    data = request.get_json(silent=True) or {}
    mentor_id = data.get('mentor_id')
    try: mentor_id = str(UUID(str(mentor_id)))
    except (ValueError,TypeError,AttributeError): return error_response('mentor_id must be a valid user UUID',400)
    goal = data.get('goal')
    message = data.get('message') or ''
    preferences = data.get('preferences') or []
    if not isinstance(goal,str) or not goal.strip() or len(goal)>5000: return error_response('goal must be non-empty text of at most 5000 characters',400)
    if not isinstance(message,str) or len(message)>5000: return error_response('message must be text of at most 5000 characters',400)
    if not isinstance(preferences,list) or len(preferences)>50 or not all(isinstance(x,(str,int)) for x in preferences): return error_response('preferences must be an array of at most 50 values',400)
    result=create_request(user['id'],mentor_id,goal.strip(),message.strip(),preferences)
    if result.get('error'): return error_response(result['error'],result.get('status',400))
    if result.get('request'): result['request']=_ui_request(result['request'])
    return api_response(result,status=201)


@bp.post('/<uuid:req_id>/<decision>')
@login_required
def decide_mentorship_request(req_id,decision):
    user=current_user(); item=get_request(str(req_id))
    if not item: return error_response('Mentorship request not found',404)
    if user.get('role')!='admin' and not (user.get('role')=='mentor' and item.get('mentor_id')==user.get('id')):
        return error_response('Only the assigned mentor or an IIC administrator can decide this request',403)
    normalized=str(decision).lower()
    if normalized in ('accepted','accept','approved'): decision='Accepted'
    elif normalized in ('declined','decline','rejected','reject'): decision='Declined'
    else: return error_response('Decision must be Accepted or Declined',400)
    result=decide_request(str(req_id),decision)
    if result.get('error'): return error_response(result['error'],result.get('status',400))
    if result.get('request'): result['request']=_ui_request(result['request'])
    try:
        from common.audit import record_audit
        from common.notifications.service import create_notification
        decided = result.get('request') or {}
        record_audit(user['id'], f"mentorship_request.{decision.lower()}", 'mentorship_request', str(req_id), {'decision': decision})
        target = decided.get('student_id') if user.get('role') != 'student' else decided.get('mentor_id')
        if target:
            create_notification(
                user_id=target,
                notification_type='mentorship',
                title=f"Mentorship request {decision}",
                body='Your mentorship request was accepted.' if decision == 'Accepted' else 'Your mentorship request was declined.',
                link='/mentorship',
            )
    except Exception:
        pass
    return api_response(result)
