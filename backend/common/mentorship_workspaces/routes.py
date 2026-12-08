"""Mentorship workspace routes: availability, proposals, quick chats, roster, bulk actions."""
from __future__ import annotations

from datetime import date

from flask import Blueprint, request

from common.auth.user import current_user
from common.middleware.auth import login_required
from common.middleware.role import roles
from common.responses import api_response, error_response
from common.mentorship_workspaces import service, availability

bp = Blueprint('mentorship_workspaces', __name__, url_prefix='/api')


def _handle(result, success_status: int = 200):
    data, error = result
    if error:
        message, status = error if isinstance(error, tuple) else (error, 400)
        return error_response(message, status)
    return api_response(data, status=success_status)


@bp.get('/mentors/<uuid:mentor_id>/available-slots')
@login_required
def available_slots(mentor_id):
    """Open UTC slots for a mentor on one day, across both meeting tiers."""
    raw_day = request.args.get('date') or date.today().isoformat()
    try:
        day = date.fromisoformat(raw_day)
    except ValueError:
        return error_response('date must use YYYY-MM-DD', 400)
    try:
        duration = int(request.args.get('duration_minutes') or 30)
    except ValueError:
        return error_response('duration_minutes must be an integer', 400)
    if not 15 <= duration <= 120:
        return error_response('duration_minutes must be between 15 and 120', 400)
    slots = availability.available_slots(str(mentor_id), day, duration_minutes=duration)
    return api_response(items=slots, date=day.isoformat(), mentor_id=str(mentor_id), timezone='UTC', total=len(slots))


@bp.get('/mentors/me/settings')
@login_required
@roles('mentor')
def get_mentor_settings():
    return api_response(service.get_settings(current_user()['id']))


@bp.patch('/mentors/me/settings')
@login_required
@roles('mentor')
def update_mentor_settings():
    return _handle(service.update_settings(current_user(), request.get_json(silent=True) or {}))


@bp.post('/meetings/propose')
@login_required
def propose_meeting():
    return _handle(service.propose_meeting(current_user(), request.get_json(silent=True) or {}), success_status=201)


@bp.post('/meetings/<uuid:meeting_id>/respond')
@login_required
def respond_meeting(meeting_id):
    return _handle(service.respond_meeting(current_user(), meeting_id, request.get_json(silent=True) or {}))


@bp.post('/sessions/propose')
@login_required
def propose_session():
    return _handle(service.propose_session(current_user(), request.get_json(silent=True) or {}), success_status=201)


@bp.post('/sessions/<uuid:session_id>/respond')
@login_required
def respond_session(session_id):
    return _handle(service.respond_session(current_user(), session_id, request.get_json(silent=True) or {}))


@bp.get('/sessions')
@login_required
def list_sessions():
    conversation_id = request.args.get('conversation_id')
    if not conversation_id:
        return error_response('conversation_id is required', 400)
    return _handle(service.list_sessions(current_user(), conversation_id))


@bp.get('/mentor/students')
@login_required
@roles('mentor')
def mentor_students():
    return _handle(service.mentor_students(current_user()))


@bp.post('/mentor/bulk-action')
@login_required
@roles('mentor')
def mentor_bulk_action():
    return _handle(service.bulk_action(current_user(), request.get_json(silent=True) or {}), success_status=201)


@bp.post('/mentorships/<uuid:mentorship_id>/notes')
@login_required
def add_session_note(mentorship_id):
    return _handle(service.add_session_note(current_user(), mentorship_id, request.get_json(silent=True) or {}), success_status=201)


@bp.get('/mentorships/<uuid:mentorship_id>/notes')
@login_required
def list_session_notes(mentorship_id):
    return _handle(service.list_session_notes(current_user(), mentorship_id))


@bp.post('/tasks/<uuid:task_id>/submit')
@login_required
def submit_task(task_id):
    return _handle(
        service.submit_task(
            current_user(), task_id,
            file=request.files.get('file'),
            note=request.form.get('note') or '',
            link=request.form.get('link') or '',
        ),
        success_status=201,
    )


@bp.get('/tasks/<uuid:task_id>/submissions')
@login_required
def list_task_submissions(task_id):
    return _handle(service.list_task_submissions(current_user(), task_id))


@bp.get('/task-submissions/<uuid:submission_id>/download')
@login_required
def download_task_submission(submission_id):
    return _handle(service.download_task_submission(current_user(), submission_id))
