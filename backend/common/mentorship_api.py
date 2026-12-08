"""Normalized-table profile and mentorship APIs backed by the supplied schema."""
from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID, uuid4
from urllib.parse import urlparse
from werkzeug.utils import secure_filename

from flask import Blueprint, request

from common.auth.user import current_user
from common.middleware.auth import login_required
from common.responses import api_response, error_response
from extensions import sb

bp = Blueprint('normalized_mentorship_api', __name__)
TRANSCRIPT_TYPES = {'.txt': 'text/plain', '.pdf': 'application/pdf'}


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
    allowed_student = {'program', 'level', 'goals', 'interests', 'cgpa'}
    if not body or set(body) - allowed_user - allowed_student:
        return error_response('Provide supported profile fields only', 400)
    if any(k in body for k in allowed_student) and user.get('role') != 'student':
        return error_response('Academic profile fields are only available to students', 403)
    for field in ('name', 'phone', 'avatar_url', 'program', 'level', 'goals'):
        if field in body and body[field] is not None and not isinstance(body[field], str):
            return error_response(f'{field} must be a string', 400)
    if 'cgpa' in body and body['cgpa'] is not None:
        try:
            body['cgpa'] = float(body['cgpa'])
            if not 0 <= body['cgpa'] <= 10:
                raise ValueError
        except (TypeError, ValueError):
            return error_response('cgpa must be a number between 0 and 10', 400)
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
    if not profile: return api_response({'goals':[]})
    rows=sb.table('career_goals').select('*').eq('student_id',profile['id']).order('created_at').execute().data or []
    return api_response({'goals':rows})


@bp.get('/api/users/<uuid:user_id>/profile')
@login_required
def get_public_profile(user_id):
    """Public mentoring profile for a signed-in user (no email or private fields)."""
    target = _profile(str(user_id))
    if not target:
        return error_response('User not found', 404)
    profile = {
        'id': target.get('id'),
        'name': target.get('name'),
        'role': target.get('role'),
        'avatar_url': target.get('avatar_url'),
    }
    role = target.get('role')
    if role == 'mentor':
        mentor = _one('mentor_profiles', user_id=str(user_id)) or {}
        profile['mentor_profile'] = {key: mentor.get(key) for key in ('title', 'field', 'industry', 'bio', 'background', 'linkedin', 'mode', 'hours') if mentor.get(key)}
        if mentor.get('id'):
            profile['expertise'] = sb.table('mentor_expertise').select('skill,level,years').eq('mentor_id', mentor['id']).execute().data or []
    elif role == 'student':
        student = _one('student_profiles', user_id=str(user_id)) or {}
        profile['student_profile'] = {key: student.get(key) for key in ('program', 'level') if student.get(key)}
    elif role == 'admin':
        admin = _one('admin_profiles', user_id=str(user_id)) or {}
        profile['admin_profile'] = {key: admin.get(key) for key in ('department',) if admin.get(key)}
    return api_response({'profile': profile})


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
    closed_ids = [m['id'] for m in rows if m.get('status') in ('Completed', 'Terminated')]
    submitted = set()
    if closed_ids:
        outcomes = sb.table('mentorship_outcomes').select('mentorship_id').in_('mentorship_id', closed_ids).eq('submitted_by', user['id']).execute().data or []
        submitted = {o['mentorship_id'] for o in outcomes}
    today = datetime.now(timezone.utc).date().isoformat()
    term_cache = {}
    try:
        from common.database.state import get_state
        submissions_by_task = {}
        for submission in get_state().get('task_submissions') or []:
            submissions_by_task.setdefault(str(submission.get('task_id')), []).append(submission)
        for rows_list in submissions_by_task.values():
            rows_list.sort(key=lambda item: item.get('submitted_at') or '', reverse=True)
    except Exception:
        submissions_by_task = {}
    for m in rows:
        m['student'] = _profile(m['student_id'])
        m['mentor'] = _profile(m['mentor_id'])
        m['meetings'] = sb.table('meetings').select('*').eq('mentorship_id', m['id']).order('scheduled_at').execute().data or []
        m['tasks'] = sb.table('action_items').select('*').eq('mentorship_id', m['id']).order('created_at').execute().data or []
        for task in m['tasks']:
            task['submissions'] = submissions_by_task.get(str(task.get('id')), [])
            task['submission'] = task['submissions'][0] if task['submissions'] else None
        closed = m.get('status') in ('Completed', 'Terminated')
        eligible = closed and m['id'] not in submitted
        reason = None
        if closed:
            if m['id'] in submitted:
                reason = 'Feedback already submitted.'
            elif m.get('term_id'):
                term = term_cache.get(m['term_id'])
                if term is None:
                    term = _one('academic_terms', id=m['term_id']) or {}
                    term_cache[m['term_id']] = term
                if term.get('end_date') and str(term['end_date']) > today:
                    eligible = False
                    reason = f"Feedback opens after the term ends ({term['end_date']})."
        m['feedback_eligible'] = eligible
        m['feedback_lock_reason'] = reason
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
    try:
        from common.notifications.service import create_notification
        other_id = m['student_id'] if str(user['id']) == str(m['mentor_id']) else m['mentor_id']
        create_notification(
            user_id=other_id,
            notification_type='mentorship',
            title='Mentorship closed',
            body=f"{user.get('name') or 'Your mentor/mentee'} closed the mentorship.",
            link='/mentorship',
        )
    except Exception:
        pass
    return api_response({'mentorship': updated[0]})


@bp.post('/api/mentorships/<uuid:mentorship_id>/tasks')
@login_required
def create_task(mentorship_id):
    user = current_user()
    m, err = _participant(str(mentorship_id), user)
    if err: return err
    if user.get('role') not in ('mentor', 'admin'):
        return error_response('Only mentors can create tasks', 403)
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
        if body['done'] and user.get('role') == 'student':
            from common.database.state import get_state
            try: submitted = any(str(r.get('task_id')) == str(task_id) for r in (get_state().get('task_submissions') or []))
            except Exception: submitted = False
            if not submitted: return error_response('Upload your work before marking the task done', 409)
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
    career_outcome=body.get('career_outcome')
    allowed_outcomes={'internship','job','higher_studies','still_looking'}
    if career_outcome is not None and career_outcome not in allowed_outcomes:
        return error_response('career_outcome must be one of: internship, job, higher_studies, still_looking',400)
    existing = sb.table('mentorship_outcomes').select('id').eq('mentorship_id', str(mentorship_id)).eq('submitted_by', user['id']).execute().data or []
    if existing: return error_response('Feedback has already been submitted for this mentorship', 409)
    row = {'mentorship_id': str(mentorship_id), 'submitted_by': user['id'], 'rating': rating, 'comments': comments, 'feedback': comments, 'would_recommend': body.get('would_recommend'), 'student_summary': body.get('student_summary'), 'mentor_summary': body.get('mentor_summary')}
    # Only send the new column when the caller actually supplied an outcome so
    # feedback keeps working until migration 005 is applied in Supabase.
    if career_outcome is not None:
        row['career_outcome'] = career_outcome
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
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return error_response('Provide meeting details as an object', 400)
    allowed = {'scheduled_at', 'meeting_link', 'status', 'title', 'description', 'duration_minutes'}
    changes = {k: body[k] for k in allowed if k in body}
    if 'scheduled_at' in changes:
        try:
            scheduled = datetime.fromisoformat(changes['scheduled_at'])
            if scheduled.tzinfo is None:
                raise ValueError
        except (TypeError, ValueError):
            return error_response('scheduled_at must be an ISO 8601 timestamp with a timezone', 400)
    if 'title' in changes and (not isinstance(changes['title'], str) or not changes['title'].strip() or len(changes['title']) > 160):
        return error_response('title must be non-empty text of at most 160 characters', 400)
    if 'status' in changes and changes['status'] not in {'Scheduled', 'Completed', 'Cancelled', 'NoShow', 'pending', 'confirmed', 'cancelled', 'completed', 'declined'}: return error_response('Invalid meeting status', 400)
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
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return error_response('Provide meeting notes or an outcome as an object', 400)
    notes, outcome = body.get('notes'), body.get('outcome')
    for field, value in (('notes', notes), ('outcome', outcome)):
        if value is not None and (not isinstance(value, str) or len(value) > 10000):
            return error_response(f'{field} must be text of at most 10000 characters', 400)
    changes = {k: v for k, v in {'notes': notes, 'outcome': outcome}.items() if v is not None}
    if not changes: return error_response('notes or outcome is required', 400)
    result = sb.table('meetings').update(changes).eq('id', str(meeting_id)).execute().data or []
    return api_response({'meeting': result[0] if result else {**meeting, **changes}})


def _transcript_access(meeting_id):
    meeting = _one('meetings', id=str(meeting_id))
    if not meeting:
        return error_response('Meeting not found', 404)
    _, error = _participant(meeting['mentorship_id'], current_user())
    return error


def _display_transcript(row):
    return {
        'id': row['id'],
        'file_name': row['storage_path'].rsplit('/', 1)[-1],
        'summary': row.get('summary'),
        'created_at': row.get('created_at'),
    }


@bp.get('/api/meetings/<uuid:meeting_id>/transcripts')
@login_required
def list_meeting_transcripts(meeting_id):
    error = _transcript_access(meeting_id)
    if error:
        return error
    rows = sb.table('meeting_transcripts').select('*').eq('meeting_id', str(meeting_id)).order('created_at', desc=True).execute().data or []
    return api_response(items=[_display_transcript(row) for row in rows])


@bp.post('/api/meetings/<uuid:meeting_id>/transcripts')
@login_required
def upload_meeting_transcript(meeting_id):
    error = _transcript_access(meeting_id)
    if error:
        return error
    file = request.files.get('file')
    name = secure_filename(file.filename or '') if file else ''
    extension = '.' + name.rsplit('.', 1)[-1].lower() if '.' in name else ''
    mime = TRANSCRIPT_TYPES.get(extension)
    if not mime or file.mimetype not in {mime, 'application/octet-stream'}:
        return error_response('Choose a plain text or PDF transcript', 400)
    summary = request.form.get('summary', '').strip()
    if len(summary) > 2000:
        return error_response('Summary must be at most 2000 characters', 400)
    limit = 10 * 1024 * 1024
    content = file.read(limit + 1)
    if not content or len(content) > limit:
        return error_response('Transcript must be between 1 byte and 10 MB', 400)
    try:
        if mime == 'text/plain':
            if '\x00' in content.decode('utf-8-sig'):
                raise ValueError
        elif not content.startswith(b'%PDF-'):
            raise ValueError
    except ValueError:
        return error_response('Transcript content does not match its file type', 400)

    bucket = sb.storage.from_('mentoring-files')
    path = f'meeting-transcripts/{meeting_id}/{uuid4()}/{name}'
    uploaded = False
    try:
        bucket.upload(path, content, file_options={'content-type': mime, 'upsert': 'false'})
        uploaded = True
        row = {'meeting_id': str(meeting_id), 'storage_path': path, 'summary': summary or None}
        saved = sb.table('meeting_transcripts').insert(row).execute().data[0]
    except Exception:
        if uploaded:
            try:
                bucket.remove([path])
            except Exception:
                pass
        return error_response('Unable to save transcript', 503)
    return api_response(transcript=_display_transcript(saved), status=201)


@bp.get('/api/meetings/<uuid:meeting_id>/transcripts/<uuid:transcript_id>/download')
@login_required
def download_meeting_transcript(meeting_id, transcript_id):
    error = _transcript_access(meeting_id)
    if error:
        return error
    row = _one('meeting_transcripts', id=str(transcript_id), meeting_id=str(meeting_id))
    if not row:
        return error_response('Transcript not found', 404)
    try:
        result = sb.storage.from_('mentoring-files').create_signed_url(row['storage_path'], 60, {'download': True})
        url = result.get('signedURL') or result.get('signedUrl')
        if not url:
            raise ValueError
    except Exception:
        return error_response('Unable to create secure download link', 503)
    return api_response(signed_url=url, expires_in=60)
