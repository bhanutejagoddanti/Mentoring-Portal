"""Normalized mentorship request operations and atomic workflow RPCs."""
from __future__ import annotations

from extensions import sb

ERRORS = {
    'request_window_closed': (409, 'The mentorship request window is closed.'),
    'request_already_exists': (409, 'You already have a request for this academic term.'),
    'no_active_term': (409, 'There is no active academic term.'),
    'mentor_unavailable': (409, 'The selected mentor is unavailable.'),
    'mentor_at_capacity': (409, 'The selected mentor has reached capacity.'),
    'request_not_found': (404, 'Mentorship request not found.'),
    'request_already_decided': (409, 'This mentorship request has already been decided.'),
    'invalid_decision': (400, 'Decision must be Accepted or Declined.'),
}

TERMINAL_REQUEST_STATUSES = {'Ended', 'Declined', 'Cancelled'}


def _rpc_error(exc):
    message = str(exc).lower()
    for code, (status, public_message) in ERRORS.items():
        if code in message:
            return {'error': public_message, 'status': status}
    return {'error': 'Mentorship request operation failed temporarily.', 'status': 503}


def _active_term() -> dict | None:
    rows = (
        sb.table('academic_terms')
        .select('*')
        .eq('is_active', True)
        .order('start_date', desc=True)
        .limit(1)
        .execute()
        .data or []
    )
    return rows[0] if rows else None


def _request_window_open(term: dict) -> bool:
    from datetime import date

    today = date.today().isoformat()
    start = term.get('registration_start_date') or term.get('start_date')
    end = term.get('registration_end_date') or term.get('close_date')
    return (not start or today >= str(start)) and (not end or today <= str(end))


def _create_replacement_request(
    student_id: str,
    mentor_id: str,
    goal: str,
    message: str,
    preferences: list | None,
    term: dict,
) -> dict:
    """Create a fresh request when the only existing request is terminal.

    The original SQL RPC blocks every status except Cancelled. Students whose
    mentorship has ended (or whose request was declined) must be able to look
    for another mentor in the same term, so this path validates the same gates
    and inserts a new Pending request.
    """
    if not _request_window_open(term):
        return {'error': ERRORS['request_window_closed'][1], 'status': 409}

    mentor_profiles = (
        sb.table('mentor_profiles')
        .select('*')
        .eq('user_id', mentor_id)
        .eq('available', True)
        .limit(1)
        .execute()
        .data or []
    )
    mentor_users = (
        sb.table('user_profiles')
        .select('id,name,email')
        .eq('id', mentor_id)
        .eq('role', 'mentor')
        .eq('approved', True)
        .eq('active', True)
        .limit(1)
        .execute()
        .data or []
    )
    if not mentor_profiles or not mentor_users:
        return {'error': ERRORS['mentor_unavailable'][1], 'status': 409}

    active_mentorships = (
        sb.table('mentorships')
        .select('id')
        .eq('mentor_id', mentor_id)
        .eq('status', 'Active')
        .execute()
        .data or []
    )
    if len(active_mentorships) >= int(mentor_profiles[0].get('slots') or 0):
        return {'error': ERRORS['mentor_at_capacity'][1], 'status': 409}

    student_rows = (
        sb.table('user_profiles')
        .select('id,name,email')
        .eq('id', student_id)
        .limit(1)
        .execute()
        .data or []
    )
    if not student_rows:
        return {'error': 'Student profile not found.', 'status': 404}

    row = {
        'student_id': student_id,
        'mentor_id': mentor_id,
        'student_name': student_rows[0].get('name'),
        'student_email': student_rows[0].get('email'),
        'mentor_name': mentor_users[0].get('name'),
        'term_id': term['id'],
        'term_name': term.get('name'),
        'goal': goal,
        'message': message,
        'preferences': preferences or [],
        'status': 'Pending',
    }
    result = sb.table('mentorship_requests').insert(row).execute()
    created = (result.data or [row])
    return {'request': created[0] if created else row}


def create_request(student_id: str, mentor_id: str, goal: str, message: str = '', preferences: list | None = None) -> dict:
    try:
        term = _active_term()
        existing = []
        if term:
            existing = (
                sb.table('mentorship_requests')
                .select('id,status')
                .eq('student_id', student_id)
                .eq('term_id', term['id'])
                .execute()
                .data or []
            )
        if existing and all(item.get('status') in TERMINAL_REQUEST_STATUSES for item in existing):
            return _create_replacement_request(student_id, mentor_id, goal, message, preferences, term)

        result = sb.rpc('create_mentorship_request', {
            'p_student_id': student_id,
            'p_mentor_id': mentor_id,
            'p_goal': goal,
            'p_message': message,
            'p_preferences': preferences or [],
        }).execute()
        row = result.data
        if isinstance(row, list): row = row[0] if row else None
        return {'request': row}
    except Exception as exc:
        return _rpc_error(exc)


def list_requests(user: dict) -> list:
    query = sb.table('mentorship_requests').select('*')
    if user.get('role') == 'student': query = query.eq('student_id', user['id'])
    elif user.get('role') == 'mentor': query = query.eq('mentor_id', user['id'])
    return query.order('created_at', desc=True).execute().data or []


def get_request(request_id: str) -> dict | None:
    rows = sb.table('mentorship_requests').select('*').eq('id', request_id).limit(1).execute().data or []
    return rows[0] if rows else None


def decide_request(request_id: str, decision: str) -> dict:
    try:
        result = sb.rpc('decide_mentorship_request', {'p_request_id': request_id, 'p_decision': decision}).execute()
        row = result.data
        if isinstance(row, list): row = row[0] if row else None
        return row or {}
    except Exception as exc:
        return _rpc_error(exc)
