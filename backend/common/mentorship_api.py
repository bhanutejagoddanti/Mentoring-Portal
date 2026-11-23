"""Normalized-table profile and mentorship APIs backed by the supplied schema."""
from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID
from urllib.parse import urlparse

from flask import Blueprint, request

from common.auth.user import current_user
from common.middleware.auth import login_required
from common.responses import api_response, error_response
from extensions import sb

bp = Blueprint('normalized_mentorship_api', __name__)


def _one(table, **filters):
    q = sb.table(table).select('*')
    for key, value in filters.items():
        q = q.eq(key, value)
    rows = q.limit(1).execute().data or []
    return rows[0] if rows else None


def _valid_uuid(value):
    try:
        return str(UUID(str(value)))
    except (ValueError, TypeError, AttributeError):
        return None


def _profile(user_id):
    return _one('user_profiles', id=user_id)


def _participant(mentorship_id, user):
    m = _one('mentorships', id=mentorship_id)
    if not m:
        return None, (error_response('Mentorship not found', 404))
    if user.get('role') != 'admin' and user.get('id') not in (m.get('student_id'), m.get('mentor_id')):
        return None, error_response('You are not a participant in this mentorship', 403)
    return m, None


@bp.patch('/api/users/me/profile')
@login_required
def update_my_profile():
    user = current_user()
    body = request.get_json(silent=True) or {}
    allowed_user = {'name', 'phone', 'avatar_url'}
    allowed_student = {'program', 'level', 'goals', 'interests'}
    if not body or set(body) - allowed_user - allowed_student:
        return error_response('Provide supported profile fields only', 400)
    if any(k in body for k in allowed_student) and user.get('role') != 'student':
        return error_response('Academic profile fields are only available to students', 403)
    for field in ('name', 'phone', 'avatar_url', 'program', 'level', 'goals'):
        if field in body and body[field] is not None and not isinstance(body[field], str):
            return error_response(f'{field} must be a string', 400)
    if 'interests' in body and (not isinstance(body['interests'], list) or not all(isinstance(x, str) for x in body['interests'])):
        return error_response('interests must be an array of strings', 400)
    user_changes = {k: body[k].strip() if isinstance(body[k], str) else body[k] for k in allowed_user if k in body}
    student_changes = {k: body[k] for k in allowed_student if k in body}
    if user_changes:
        sb.table('user_profiles').update(user_changes).eq('id', user['id']).execute()
    if student_changes:
        existing = _one('student_profiles', user_id=user['id'])
        if existing:
            sb.table('student_profiles').update(student_changes).eq('user_id', user['id']).execute()
        else:
            sb.table('student_profiles').insert({'user_id': user['id'], **student_changes}).execute()
    return api_response({'profile': _profile(user['id']), 'student_profile': _one('student_profiles', user_id=user['id'])})


@bp.put('/api/users/me/career-goals')
@login_required
def replace_career_goals():
    user = current_user()
    if user.get('role') != 'student':
        return error_response('Student access required', 403)
    body = request.get_json(silent=True) or {}
    goals = body.get('goals')
    if not isinstance(goals, list) or len(goals) > 50:
        return error_response('goals must be an array of at most 50 items', 400)
    if any(not isinstance(g, dict) or not isinstance(g.get('goal_title'), str) or not g['goal_title'].strip() for g in goals):
        return error_response('Each goal requires a non-empty goal_title', 400)
    clean=[]
    for goal in goals:
        if not isinstance(goal,dict) or not isinstance(goal.get('goal_title'),str) or not goal['goal_title'].strip() or len(goal['goal_title'])>500:
            return error_response('Each goal requires a non-empty goal_title of at most 500 characters',400)
        timeline=goal.get('target_timeline')
        status=goal.get('status') or 'In Progress'
        if timeline is not None and (not isinstance(timeline,str) or len(timeline)>120): return error_response('target_timeline must be at most 120 characters',400)
        if status not in {'In Progress','Completed','On Hold','Cancelled'}: return error_response('Invalid career goal status',400)
        clean.append({'goal_title':goal['goal_title'].strip(),'target_timeline':timeline,'status':status})
    try:
        result=sb.rpc('replace_student_career_goals',{'p_user_id':user['id'],'p_goals':clean}).execute().data
        rows=result if isinstance(result,list) else (result or [])
    except Exception as exc:
        if 'student_profile_not_found' in str(exc): return error_response('Student profile not found',404)
        return error_response('Unable to save career goals',503)
    return api_response({'goals':rows})


@bp.get('/api/users/me/career-goals')
@login_required
def get_career_goals():
    user=current_user()
    if user.get('role')!='student': return error_response('Student access required',403)
    profile=_one('student_profiles',user_id=user['id'])
    if not profile: return error_response('Student profile not found',404)
    rows=sb.table('career_goals').select('*').eq('student_id',profile['id']).order('created_at').execute().data or []
    return api_response({'goals':rows})


@bp.get('/api/mentorships')
@login_required
def list_my_mentorships():
    user = current_user()
    q = sb.table('mentorships').select('*')
    if user.get('role') != 'admin':
        q = q.eq('student_id' if user.get('role') == 'student' else 'mentor_id', user['id'])
    status = request.args.get('status')
    if status:
        q = q.eq('status', status)
    rows = q.order('start_date', desc=True).execute().data or []
    for m in rows:
        m['student'] = _profile(m['student_id'])
        m['mentor'] = _profile(m['mentor_id'])
        m['meetings'] = sb.table('meetings').select('*').eq('mentorship_id', m['id']).order('scheduled_at').execute().data or []
        m['tasks'] = sb.table('action_items').select('*').eq('mentorship_id', m['id']).order('created_at').execute().data or []
        m['feedback_eligible'] = m.get('status') in ('Completed', 'Terminated')
    return api_response(items=rows, total=len(rows))


@bp.get('/api/mentorships/history')
@login_required
def mentorship_history():
    user = current_user()
    q = sb.table('mentorships').select('*').in_('status', ['Completed', 'Terminated'])
    if user.get('role') != 'admin':
        q = q.eq('student_id' if user.get('role') == 'student' else 'mentor_id', user['id'])
    rows = q.order('end_date', desc=True).execute().data or []
    for m in rows:
        m['student'] = _profile(m['student_id'])
        m['mentor'] = _profile(m['mentor_id'])
        m['term'] = _one('academic_terms', id=m['term_id']) if m.get('term_id') else None
        m['meetings'] = sb.table('meetings').select('id').eq('mentorship_id',m['id']).execute().data or []
        m['meeting_count'] = len(m['meetings'])
    return api_response(items=rows, total=len(rows))


@bp.post('/api/mentorships/<uuid:mentorship_id>/close')
@login_required
def close_mentorship(mentorship_id):
    user = current_user(); m, err = _participant(str(mentorship_id), user)
    if err: return err
    if m['status'] != 'Active': return error_response('Only active mentorships can be closed', 409)
    body = request.get_json(silent=True) or {}
    reason = body.get('reason')
    if reason is not None and (not isinstance(reason, str) or len(reason) > 2000): return error_response('reason must be text of at most 2000 characters', 400)
    now = datetime.now(timezone.utc).isoformat()
    updated = sb.table('mentorships').update({'status': 'Completed', 'end_date': now, 'updated_at': now, 'closure_reason': reason}).eq('id', str(mentorship_id)).eq('status', 'Active').execute().data or []
    if not updated: return error_response('Mentorship was already closed', 409)
    if m.get('request_id'):
        sb.table('mentorship_requests').update({'status': 'Ended', 'updated_at': now}).eq('id', m['request_id']).execute()
    from common.audit import record_audit
    record_audit(user['id'],'mentorship.closed','mentorship',str(mentorship_id),{'status':'Completed'})
    return api_response({'mentorship': updated[0]})


@bp.post('/api/mentorships/<uuid:mentorship_id>/tasks')
@login_required
def create_task(mentorship_id):
    user = current_user(); m, err = _participant(str(mentorship_id), user)
    if err: return err
    body = request.get_json(silent=True) or {}; title = body.get('title')
    if not isinstance(title, str) or not title.strip(): return error_response('title is required', 400)
    if m['status'] != 'Active': return error_response('Tasks can only be added to active mentorships', 409)
    assigned = body.get('assigned_user_id') or m['student_id']
    if assigned not in (m['student_id'], m['mentor_id']): return error_response('Assigned user must be a mentorship participant', 400)
    assignee = _profile(assigned)
    description = body.get('description')
    if description is not None and not isinstance(description, str): return error_response('description must be a string', 400)
    row = {'mentorship_id': str(mentorship_id), 'student_name': assignee.get('name') if assignee else '', 'title': title.strip(), 'description': description, 'assigned_to': assigned, 'created_by': user['id'], 'due_date': body.get('due_date'), 'done': False, 'status': 'Open'}
    inserted = sb.table('action_items').insert(row).execute().data or []
    return api_response({'task': inserted[0] if inserted else row}, status=201)


@bp.patch('/api/tasks/<uuid:task_id>')
@login_required
def update_task(task_id):
    user = current_user(); task = _one('action_items', id=str(task_id))
    if not task: return error_response('Task not found', 404)
    m, err = _participant(task.get('mentorship_id'), user)
    if err: return err
    body = request.get_json(silent=True) or {}; changes = {}
    if user.get('role') == 'student' and task.get('assigned_to') not in (None, user.get('id')):
        return error_response('Only the assigned participant can update this task', 403)
    if user.get('role') == 'student' and set(body) - {'done'}:
        return error_response('Students may only update their assigned task status', 403)
    if 'done' in body:
        if not isinstance(body['done'], bool): return error_response('done must be boolean', 400)
        changes['done'] = body['done']
        changes['status'] = 'Completed' if body['done'] else 'Open'
    if 'title' in body:
        if not isinstance(body['title'], str) or not body['title'].strip(): return error_response('title must be non-empty', 400)
        changes['title'] = body['title'].strip()
    if 'due_date' in body: changes['due_date'] = body['due_date']
    if 'description' in body:
        if not isinstance(body['description'], str): return error_response('description must be a string', 400)
        changes['description'] = body['description']
    if 'assigned_user_id' in body:
        if body['assigned_user_id'] not in (m['student_id'], m['mentor_id']): return error_response('Assigned user must be a mentorship participant', 400)
        changes['assigned_to'] = body['assigned_user_id']
    if not changes: return error_response('No supported task fields provided', 400)
    updated = sb.table('action_items').update(changes).eq('id', str(task_id)).execute().data or []
    return api_response({'task': updated[0] if updated else {**task, **changes}})


@bp.post('/api/mentorships/<uuid:mentorship_id>/feedback')
@login_required
def mentorship_feedback(mentorship_id):
    user = current_user(); m, err = _participant(str(mentorship_id), user)
    if err: return err
    if m['status'] not in ('Completed', 'Terminated'): return error_response('Feedback is available after mentorship closure', 409)
    if m.get('status') == 'Completed' and m.get('term_id'):
        term = _one('academic_terms', id=m['term_id'])
        if term and term.get('end_date') and str(term['end_date']) > datetime.now(timezone.utc).date().isoformat():
            return error_response('End-of-term feedback opens after the academic term ends', 409)
    body = request.get_json(silent=True) or {}; rating = body.get('rating')
    if not isinstance(rating, int) or not 1 <= rating <= 5: return error_response('rating must be between 1 and 5', 400)
    comments=body.get('comments') or body.get('feedback')
    if comments is not None and (not isinstance(comments,str) or len(comments)>10000): return error_response('comments must be text of at most 10000 characters',400)
    if body.get('would_recommend') is not None and not isinstance(body['would_recommend'],bool): return error_response('would_recommend must be boolean',400)
    existing = sb.table('mentorship_outcomes').select('id').eq('mentorship_id', str(mentorship_id)).eq('submitted_by', user['id']).execute().data or []
    if existing: return error_response('Feedback has already been submitted for this mentorship', 409)
    row = {'mentorship_id': str(mentorship_id), 'submitted_by': user['id'], 'rating': rating, 'comments': comments, 'feedback': comments, 'would_recommend': body.get('would_recommend'), 'student_summary': body.get('student_summary'), 'mentor_summary': body.get('mentor_summary')}
    result = sb.table('mentorship_outcomes').insert(row).execute().data or []
    return api_response({'feedback': result[0] if result else row}, status=201)


@bp.post('/api/mentorships/<uuid:mentorship_id>/meetings')
@login_required
def create_mentorship_meeting(mentorship_id):
    user = current_user(); m, err = _participant(str(mentorship_id), user)
    if err: return err
    if m['status'] != 'Active': return error_response('Meetings require an active mentorship', 409)
    body = request.get_json(silent=True) or {}; scheduled = body.get('scheduled_at')
    if not isinstance(scheduled, str) or not scheduled.strip(): return error_response('scheduled_at is required', 400)
    try: datetime.fromisoformat(scheduled.replace('Z', '+00:00'))
    except ValueError: return error_response('scheduled_at must be ISO 8601', 400)
    if body.get('title') is not None and (not isinstance(body['title'], str) or not body['title'].strip()): return error_response('title must be non-empty text', 400)
    if body.get('description') is not None and not isinstance(body['description'], str): return error_response('description must be text', 400)
    link=body.get('meeting_link')
    if link is not None and (not isinstance(link,str) or urlparse(link).scheme not in ('http','https') or not urlparse(link).netloc): return error_response('meeting_link must be a valid HTTP(S) URL',400)
    duration = body.get('duration_minutes')
    if duration is not None and (not isinstance(duration, int) or not 5 <= duration <= 480): return error_response('duration_minutes must be between 5 and 480', 400)
    row = {'mentorship_id': str(mentorship_id), 'student_name': (_profile(m['student_id']) or {}).get('name'), 'mentor_name': (_profile(m['mentor_id']) or {}).get('name'), 'scheduled_at': scheduled, 'title': body.get('title'), 'description': body.get('description'), 'duration_minutes': duration, 'meeting_link': body.get('meeting_link'), 'status': 'Scheduled'}
    result = sb.table('meetings').insert(row).execute().data or []
    return api_response({'meeting': result[0] if result else row}, status=201)


@bp.get('/api/mentorships/<uuid:mentorship_id>/meetings')
@login_required
def list_mentorship_meetings(mentorship_id):
    _, err = _participant(str(mentorship_id), current_user())
    if err: return err
    rows = sb.table('meetings').select('*').eq('mentorship_id', str(mentorship_id)).order('scheduled_at').execute().data or []
    return api_response(items=rows, total=len(rows))


@bp.patch('/api/meetings/<uuid:meeting_id>')
@login_required
def update_meeting(meeting_id):
    user = current_user(); meeting = _one('meetings', id=str(meeting_id))
    if not meeting: return error_response('Meeting not found', 404)
    _, err = _participant(meeting.get('mentorship_id'), user)
    if err: return err
    body = request.get_json(silent=True) or {}; allowed = {'scheduled_at', 'meeting_link', 'status', 'title', 'description', 'duration_minutes'}
    changes = {k: body[k] for k in allowed if k in body}
    if 'status' in changes and changes['status'] not in {'Scheduled', 'Completed', 'Cancelled', 'NoShow'}: return error_response('Invalid meeting status', 400)
    if 'duration_minutes' in changes and (not isinstance(changes['duration_minutes'], int) or not 5 <= changes['duration_minutes'] <= 480): return error_response('duration_minutes must be between 5 and 480', 400)
    if 'meeting_link' in changes and changes['meeting_link'] is not None and (not isinstance(changes['meeting_link'],str) or urlparse(changes['meeting_link']).scheme not in ('http','https') or not urlparse(changes['meeting_link']).netloc): return error_response('meeting_link must be a valid HTTP(S) URL',400)
    if not changes: return error_response('No supported meeting fields provided', 400)
    result = sb.table('meetings').update(changes).eq('id', str(meeting_id)).execute().data or []
    return api_response({'meeting': result[0] if result else {**meeting, **changes}})


@bp.put('/api/meetings/<uuid:meeting_id>/notes')
@login_required
def update_meeting_notes(meeting_id):
    user = current_user(); meeting = _one('meetings', id=str(meeting_id))
    if not meeting: return error_response('Meeting not found', 404)
    _, err = _participant(meeting.get('mentorship_id'), user)
    if err: return err
    body = request.get_json(silent=True) or {}; notes = body.get('notes'); outcome = body.get('outcome')
    if notes is not None and not isinstance(notes, str): return error_response('notes must be a string', 400)
    if outcome is not None and not isinstance(outcome, str): return error_response('outcome must be a string', 400)
    changes = {k: v for k, v in {'notes': notes, 'outcome': outcome}.items() if v is not None}
    if not changes: return error_response('notes or outcome is required', 400)
    result = sb.table('meetings').update(changes).eq('id', str(meeting_id)).execute().data or []
    return api_response({'meeting': result[0] if result else {**meeting, **changes}})
