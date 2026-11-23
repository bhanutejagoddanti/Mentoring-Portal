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


def _rpc_error(exc):
    message = str(exc).lower()
    for code, (status, public_message) in ERRORS.items():
        if code in message:
            return {'error': public_message, 'status': status}
    return {'error': 'Mentorship request operation failed temporarily.', 'status': 503}


def create_request(student_id: str, mentor_id: str, goal: str, message: str = '', preferences: list | None = None) -> dict:
    try:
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
