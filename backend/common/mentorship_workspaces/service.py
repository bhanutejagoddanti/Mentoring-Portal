"""Mentorship workspaces: settings, proposals, quick chats, roster and bulk actions."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse
from uuid import UUID, uuid4
from werkzeug.utils import secure_filename

from extensions import sb
from common.database.state import get_state, save_state
from common.mentorship_workspaces import availability
from common.mentorship_workspaces.google_meet import GoogleMeetService

DAY_KEYS = availability.DAY_KEYS


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat()


def _parse(value, field: str = 'time') -> datetime:
    parsed = availability.as_dt(value)
    if not parsed:
        raise ValueError(f'{field} must be an ISO 8601 timestamp')
    return parsed


# Explicit workflow state machines: an action is only legal from the listed state.
MEETING_ACTIONS = {
    'pending': {'accept', 'decline', 'cancel', 'reschedule'},
    'confirmed': {'cancel', 'reschedule', 'complete'},
    'cancelled': set(),
    'completed': set(),
    'declined': set(),
}
SESSION_ACTIONS = {
    'pending': {'accept', 'decline', 'cancel', 'reschedule'},
    'confirmed': {'cancel', 'reschedule', 'complete'},
    'declined': set(),
    'cancelled': set(),
    'completed': set(),
}


def _workflow_status(value) -> str:
    """Normalize legacy statuses into the proposal workflow vocabulary."""
    raw = str(value or '').lower()
    return {'scheduled': 'confirmed', 'noshow': 'completed'}.get(raw, raw)


def _profile(user_id: str) -> dict | None:
    rows = sb.table('user_profiles').select('id,name,email,role,active,approved').eq('id', str(user_id)).limit(1).execute().data or []
    return rows[0] if rows else None


def _one(table: str, **filters):
    query = sb.table(table).select('*')
    for key, value in filters.items():
        query = query.eq(key, value)
    rows = query.limit(1).execute().data or []
    return rows[0] if rows else None


def _notify(user_id: str, title: str, body: str, link: str, kind: str = 'meeting') -> None:
    try:
        from common.notifications.service import create_notification
        create_notification(user_id=user_id, notification_type=kind, title=title, body=body, link=link)
    except Exception:
        pass


def _mentorship(mentorship_id, user: dict):
    try:
        rows = sb.table('mentorships').select('*').eq('id', str(mentorship_id)).limit(1).execute().data or []
    except Exception:
        return None, ('Mentorship could not be loaded', 503)
    if not rows:
        return None, ('Mentorship not found', 404)
    mentorship = rows[0]
    if user.get('role') != 'admin' and user.get('id') not in (mentorship.get('mentor_id'), mentorship.get('student_id')):
        return None, ('You are not a participant in this mentorship', 403)
    return mentorship, None


# ---------------------------------------------------------------------------
# Mentor settings
# ---------------------------------------------------------------------------
def get_settings(mentor_id: str) -> dict:
    row = None
    try:
        row = (sb.table('mentor_settings').select('*').eq('mentor_id', mentor_id).limit(1).execute().data or [None])[0]
    except Exception:
        row = None
    if row:
        return {**row, 'persisted': True}
    profile = (sb.table('mentor_profiles').select('slots,available').eq('user_id', mentor_id).limit(1).execute().data or [None])[0] or {}
    return {
        'mentor_id': mentor_id,
        'max_mentee_capacity': profile.get('slots') or 5,
        'open_to_quick_chats': bool(profile.get('available', True)),
        'max_quick_chats_per_week': 2,
        'weekly_availability': availability.DEFAULT_AVAILABILITY,
        'persisted': False,
    }


def _clean_availability(value) -> dict:
    if not isinstance(value, dict):
        raise ValueError('weekly_availability must be an object of day ranges')
    clean = {}
    for key, ranges in value.items():
        if key not in DAY_KEYS:
            raise ValueError('weekly_availability contains an unknown weekday')
        if not isinstance(ranges, list):
            raise ValueError('Each weekday must be a list of [start, end] ranges')
        rows = []
        for item in ranges:
            if not isinstance(item, (list, tuple)) or len(item) != 2:
                raise ValueError('Each availability range must be [start, end]')
            start, end = availability.parse_hm(item[0]), availability.parse_hm(item[1])
            if end <= start:
                raise ValueError('Availability ranges must end after they start')
            rows.append([str(item[0]), str(item[1])])
        clean[key] = rows
    return clean


def update_settings(user: dict, body):
    if user.get('role') != 'mentor':
        return None, ('Mentor access required', 403)
    if not isinstance(body, dict) or not body:
        return None, ('Provide settings to update', 400)
    allowed = {'max_mentee_capacity', 'open_to_quick_chats', 'max_quick_chats_per_week', 'weekly_availability'}
    if set(body) - allowed:
        return None, ('Provide supported settings only', 400)
    changes = {}
    if 'max_mentee_capacity' in body:
        value = body['max_mentee_capacity']
        if type(value) is not int or not 1 <= value <= 100:
            return None, ('max_mentee_capacity must be a whole number between 1 and 100', 400)
        active = sb.table('mentorships').select('id', count='exact', head=True).eq('mentor_id', user['id']).eq('status', 'Active').execute().count or 0
        if value < active:
            return None, (f'Capacity cannot be lower than your {active} active mentees', 409)
        changes['max_mentee_capacity'] = value
    if 'open_to_quick_chats' in body:
        if not isinstance(body['open_to_quick_chats'], bool):
            return None, ('open_to_quick_chats must be true or false', 400)
        changes['open_to_quick_chats'] = body['open_to_quick_chats']
    if 'max_quick_chats_per_week' in body:
        value = body['max_quick_chats_per_week']
        if type(value) is not int or not 0 <= value <= 50:
            return None, ('max_quick_chats_per_week must be a whole number between 0 and 50', 400)
        changes['max_quick_chats_per_week'] = value
    if 'weekly_availability' in body:
        try:
            changes['weekly_availability'] = _clean_availability(body['weekly_availability'])
        except ValueError as exc:
            return None, (str(exc), 400)
    try:
        sb.table('mentor_settings').upsert({'mentor_id': user['id'], **changes, 'updated_at': _iso(_now())}).execute()
    except Exception:
        return None, ('Mentor settings could not be saved. Apply migration 007 and retry.', 503)
    try:
        sync = {}
        if 'max_mentee_capacity' in changes:
            sync['slots'] = changes['max_mentee_capacity']
        if 'open_to_quick_chats' in changes:
            sync['available'] = changes['open_to_quick_chats']
        if sync:
            sb.table('mentor_profiles').update(sync).eq('user_id', user['id']).execute()
    except Exception:
        pass
    return get_settings(user['id']), None


# ---------------------------------------------------------------------------
# Meetings (Tier 1)
# ---------------------------------------------------------------------------
def _names(mentorship: dict) -> tuple[str, str]:
    mentor = _profile(mentorship.get('mentor_id')) or {}
    student = _profile(mentorship.get('student_id')) or {}
    return mentor, student


def propose_meeting(user: dict, body):
    if not isinstance(body, dict):
        return None, ('Provide meeting details', 400)
    mentorship, error = _mentorship(body.get('mentorship_id'), user)
    if error:
        return None, error
    if mentorship.get('status') not in ('Active', 'active'):
        return None, ('Meetings require an active mentorship', 409)
    try:
        start, end = _parse(body.get('start_time'), 'start_time'), _parse(body.get('end_time'), 'end_time')
    except ValueError as exc:
        return None, (str(exc), 400)
    if end <= start:
        return None, ('end_time must be after start_time', 400)
    if start < _now() - timedelta(minutes=1):
        return None, ('Meeting time must be in the future', 400)
    if (end - start) > timedelta(hours=4):
        return None, ('Meetings cannot exceed 4 hours', 400)
    if not availability.is_slot_free(mentorship['mentor_id'], start, end):
        return None, ('That slot is no longer available', 409)
    title = (body.get('title') or 'Mentorship meeting').strip()[:160]
    mentor, student = _names(mentorship)
    row = {
        'mentorship_id': str(mentorship['id']),
        'student_name': student.get('name'),
        'mentor_name': mentor.get('name'),
        'scheduled_at': _iso(start),
        'start_time': _iso(start),
        'end_time': _iso(end),
        'duration_minutes': int((end - start).total_seconds() // 60),
        'title': title,
        'description': (body.get('description') or '').strip() or None,
        'status': 'pending',
        'proposed_by': user['id'],
    }
    try:
        inserted = sb.table('meetings').insert(row).execute().data or []
    except Exception:
        return None, ('Meetings could not be saved. Apply migration 007 and retry.', 503)
    meeting = inserted[0] if inserted else row
    other_id = mentorship['student_id'] if user['id'] == mentorship['mentor_id'] else mentorship['mentor_id']
    _notify(other_id, 'New meeting proposal', f"{user.get('name')} proposed a meeting for {start:%d %b %H:%M} UTC.", '/mentorship')
    return meeting, None


def _google_accept(seed: str, summary: str, start: datetime, end: datetime, mentor: dict, student: dict):
    """Create a Google Meet event when configured, otherwise a working fallback room."""
    from common.mentorship_workspaces.google_meet import fallback_meet_link

    service = GoogleMeetService()
    if service.configured:
        result = service.create_event(
            summary=summary,
            description='IITM BS Mentoring Portal session',
            start_time=_iso(start),
            end_time=_iso(end),
            attendees=[mentor.get('email'), student.get('email')],
        )
        if not result.get('error'):
            return result.get('meet_link'), result.get('google_event_id'), 'google_meet'
    return fallback_meet_link(seed), None, 'fallback'


def respond_meeting(user: dict, meeting_id, body):
    if not isinstance(body, dict):
        return None, ('Provide a response', 400)
    rows = sb.table('meetings').select('*').eq('id', str(meeting_id)).limit(1).execute().data or []
    if not rows:
        return None, ('Meeting not found', 404)
    meeting = rows[0]
    mentorship, error = _mentorship(meeting.get('mentorship_id'), user)
    if error:
        return None, error
    action = str(body.get('action') or '').lower()
    if action not in ('accept', 'decline', 'cancel', 'reschedule', 'complete'):
        return None, ('action must be accept, decline, cancel, reschedule or complete', 400)
    status = _workflow_status(meeting.get('status'))
    if action not in MEETING_ACTIONS.get(status, set()):
        return None, (f'This meeting is {status}; {action} is not allowed.', 409)
    start = availability.as_dt(meeting.get('start_time') or meeting.get('scheduled_at'))
    end = availability.as_dt(meeting.get('end_time')) or (start + timedelta(minutes=int(meeting.get('duration_minutes') or 30)) if start else None)
    if not start or not end:
        return None, ('This meeting has no valid time', 409)
    mentor, student = _names(mentorship)
    changes: dict = {'updated_at': _iso(_now())}
    warning = None
    if action == 'reschedule':
        try:
            new_start = _parse(body.get('new_start_time'), 'new_start_time')
        except ValueError as exc:
            return None, (str(exc), 400)
        new_end = new_start + (end - start)
        if new_start < _now():
            return None, ('The new meeting time must be in the future', 400)
        if not availability.is_slot_free(mentorship['mentor_id'], new_start, new_end, exclude_meeting_id=meeting_id):
            return None, ('That slot is no longer available', 409)
        if meeting.get('google_event_id'):
            result = GoogleMeetService().update_event(meeting['google_event_id'], start_time=_iso(new_start), end_time=_iso(new_end))
            if result.get('error'):
                warning = result['error']
        changes.update({'start_time': _iso(new_start), 'scheduled_at': _iso(new_start), 'end_time': _iso(new_end), 'status': 'pending', 'proposed_by': user['id']})
    elif action in ('decline', 'cancel'):
        changes['status'] = 'cancelled'
        if meeting.get('google_event_id'):
            result = GoogleMeetService().delete_event(meeting['google_event_id'])
            if result.get('error'):
                warning = result['error']
    elif action == 'complete':
        if end > _now():
            return None, ('You can only complete a meeting after it ends', 409)
        changes['status'] = 'completed'
    else:  # accept
        if start < _now():
            return None, ('This meeting time has already passed', 409)
        if meeting.get('proposed_by') and str(meeting['proposed_by']) == str(user['id']) and user.get('role') != 'admin':
            return None, ('Waiting for the other participant to respond', 409)
        if not availability.is_slot_free(mentorship['mentor_id'], start, end, exclude_meeting_id=meeting_id):
            return None, ('That slot is no longer available', 409)
        changes['status'] = 'confirmed'
        if not meeting.get('meet_link') and not meeting.get('google_event_id'):
            meet_link, event_id, _provider = _google_accept(f"meeting-{meeting_id}", f"Mentorship: {meeting.get('title') or 'Meeting'}", start, end, mentor, student)
            if meet_link:
                changes['meet_link'] = meet_link
            if event_id:
                changes['google_event_id'] = event_id
    try:
        updated = sb.table('meetings').update(changes).eq('id', str(meeting_id)).execute().data or []
    except Exception:
        return None, ('Meeting could not be updated. Apply migration 007 and retry.', 503)
    stored = {**meeting, **changes}
    if updated:
        stored.update(updated[0])
    result = {**stored, 'warning': warning}
    other_id = mentorship['student_id'] if user['id'] == mentorship['mentor_id'] else mentorship['mentor_id']
    _notify(other_id, 'Meeting updated', f"{user.get('name')} marked the meeting {changes.get('status', 'updated')}.", '/mentorship')
    return result, None


# ---------------------------------------------------------------------------
# Ad-hoc sessions (Tier 2 quick chats in DMs)
# ---------------------------------------------------------------------------
def _conversation_pair(conversation_id, user: dict):
    cid = str(conversation_id)
    try:
        parts = sb.table('conversation_participants').select('user_id').eq('conversation_id', cid).eq('status', 'active').execute().data or []
    except Exception:
        return None, ('Conversation could not be loaded', 503)
    if not any(str(p['user_id']) == str(user['id']) for p in parts):
        return None, ('Conversation not found', 404)
    others = [p['user_id'] for p in parts if str(p['user_id']) != str(user['id'])]
    if len(others) != 1:
        return None, ('Quick chats require a one-to-one conversation', 400)
    other = _profile(others[0])
    if not other:
        return None, ('The other participant was not found', 404)
    if user.get('role') == 'mentor':
        mentor, student = user, other
    elif user.get('role') == 'student':
        mentor, student = other, user
    else:
        return None, ('Only students and mentors can book quick chats', 403)
    if mentor.get('role') != 'mentor' or student.get('role') != 'student':
        return None, ('Quick chats require one student and one mentor', 400)
    return {'conversation_id': cid, 'mentor': mentor, 'student': student}, None


def _has_active_mentorship(mentor_id: str, student_id: str) -> bool:
    try:
        rows = sb.table('mentorships').select('id').eq('mentor_id', mentor_id).eq('student_id', student_id).in_('status', ['Active', 'active']).limit(1).execute().data or []
        return bool(rows)
    except Exception:
        return False


def _weekly_session_count(mentor_id: str) -> int:
    try:
        rows = sb.table('ad_hoc_sessions').select('id').eq('mentor_id', mentor_id).in_('status', ['pending', 'confirmed']).gte('created_at', _iso(_now() - timedelta(days=7))).execute().data or []
        return len(rows)
    except Exception:
        return 0


def _card_message(conversation_id: str, user: dict, session: dict, agenda: str):
    payload = {
        'type': 'quick_call',
        'session_id': session.get('id'),
        'status': session.get('status') or 'pending',
        'start_time': session.get('start_time'),
        'end_time': session.get('end_time'),
        'agenda': agenda,
        'proposed_by': user.get('id'),
        'proposer_name': user.get('name'),
        'meet_link': session.get('meet_link'),
    }
    try:
        inserted = sb.table('direct_messages').insert({
            'conversation_id': conversation_id,
            'sender_id': user['id'],
            'sender_name': user.get('name') or '',
            'sender_role': user.get('role') or 'student',
            'content': f"Quick call proposed · {agenda[:120]}" if agenda else 'Quick call proposed',
            'attachments': [payload],
        }).execute().data or []
        return inserted[0] if inserted else None
    except Exception:
        return None


def propose_session(user: dict, body):
    if not isinstance(body, dict):
        return None, ('Provide session details', 400)
    pair, error = _conversation_pair(body.get('conversation_id'), user)
    if error:
        return None, error
    mentor, student = pair['mentor'], pair['student']
    settings = get_settings(mentor['id'])
    if not settings.get('open_to_quick_chats'):
        return None, ('This mentor is not accepting quick chats right now', 409)
    try:
        start, end = _parse(body.get('start_time'), 'start_time'), _parse(body.get('end_time'), 'end_time')
    except ValueError as exc:
        return None, (str(exc), 400)
    minutes = (end - start).total_seconds() / 60
    if not 15 <= minutes <= 30:
        return None, ('Quick chats must be between 15 and 30 minutes', 400)
    if start < _now() - timedelta(minutes=1):
        return None, ('Quick call time must be in the future', 400)
    max_week = int(settings.get('max_quick_chats_per_week') or 0)
    if _weekly_session_count(mentor['id']) >= max_week:
        return None, ('This mentor has reached the weekly quick-chat limit', 409)
    agenda = (body.get('agenda') or '').strip()
    if len(agenda) > 2000:
        return None, ('agenda must be at most 2000 characters', 400)
    if not _has_active_mentorship(mentor['id'], student['id']):
        prior = []
        try:
            prior = sb.table('direct_messages').select('id').eq('conversation_id', pair['conversation_id']).eq('sender_id', student['id']).limit(1).execute().data or []
        except Exception:
            prior = []
        if not prior and len(agenda) < 50:
            return None, ('Introduce yourself with at least 50 characters before booking a first quick chat', 400)
    if not availability.is_slot_free(mentor['id'], start, end):
        return None, ('That slot is no longer available', 409)
    row = {
        'dm_thread_id': pair['conversation_id'],
        'mentor_id': mentor['id'],
        'student_id': student['id'],
        'agenda': agenda or None,
        'start_time': _iso(start),
        'end_time': _iso(end),
        'status': 'pending',
        'proposed_by': user['id'],
    }
    try:
        inserted = sb.table('ad_hoc_sessions').insert(row).execute().data or []
    except Exception:
        return None, ('Quick chats could not be saved. Apply migration 007 and retry.', 503)
    session = inserted[0] if inserted else row
    message = _card_message(pair['conversation_id'], user, session, agenda)
    if message and session.get('id'):
        try:
            sb.table('ad_hoc_sessions').update({'proposal_message_id': message['id']}).eq('id', session['id']).execute()
            session['proposal_message_id'] = message['id']
        except Exception:
            pass
    other = student if user['id'] == mentor['id'] else mentor
    _notify(other['id'], 'Quick call proposed', f"{user.get('name')} proposed a {int(minutes)}-minute quick call.", '/inbox', 'meeting')
    return {'session': session, 'message': message}, None


def list_sessions(user: dict, conversation_id: str):
    try:
        parts = sb.table('conversation_participants').select('user_id').eq('conversation_id', str(conversation_id)).eq('user_id', user['id']).execute().data or []
    except Exception:
        return None, ('Conversation could not be loaded', 503)
    if not parts:
        return None, ('Conversation not found', 404)
    try:
        rows = sb.table('ad_hoc_sessions').select('*').eq('dm_thread_id', str(conversation_id)).order('start_time', desc=True).execute().data or []
    except Exception:
        return [], None
    return rows, None


def respond_session(user: dict, session_id, body):
    if not isinstance(body, dict):
        return None, ('Provide a response', 400)
    rows = sb.table('ad_hoc_sessions').select('*').eq('id', str(session_id)).limit(1).execute().data or []
    if not rows:
        return None, ('Quick call not found', 404)
    session = rows[0]
    if user.get('id') not in (session.get('mentor_id'), session.get('student_id')):
        return None, ('You are not a participant in this quick call', 403)
    action = str(body.get('action') or '').lower()
    if action not in ('accept', 'decline', 'cancel', 'reschedule', 'complete'):
        return None, ('action must be accept, decline, cancel, reschedule or complete', 400)
    status = _workflow_status(session.get('status'))
    if action not in SESSION_ACTIONS.get(status, set()):
        return None, (f'This quick call is {status}; {action} is not allowed.', 409)
    mentor, student = _profile(session['mentor_id']) or {}, _profile(session['student_id']) or {}
    start, end = availability.as_dt(session.get('start_time')), availability.as_dt(session.get('end_time'))
    if not start or not end:
        return None, ('This quick call has no valid time', 409)
    changes: dict = {'updated_at': _iso(_now())}
    warning = None
    if action == 'reschedule':
        try:
            new_start = _parse(body.get('new_start_time'), 'new_start_time')
        except ValueError as exc:
            return None, (str(exc), 400)
        new_end = new_start + (end - start)
        if new_start < _now():
            return None, ('The new quick call time must be in the future', 400)
        if not availability.is_slot_free(session['mentor_id'], new_start, new_end, exclude_session_id=session_id):
            return None, ('That slot is no longer available', 409)
        if session.get('google_event_id'):
            result = GoogleMeetService().update_event(session['google_event_id'], start_time=_iso(new_start), end_time=_iso(new_end))
            if result.get('error'):
                warning = result['error']
        changes.update({'start_time': _iso(new_start), 'end_time': _iso(new_end), 'status': 'pending', 'proposed_by': user['id']})
    elif action in ('decline', 'cancel'):
        changes['status'] = 'declined' if action == 'decline' else 'cancelled'
        if session.get('google_event_id'):
            result = GoogleMeetService().delete_event(session['google_event_id'])
            if result.get('error'):
                warning = result['error']
    elif action == 'complete':
        if end > _now():
            return None, ('You can only complete a quick call after it ends', 409)
        changes['status'] = 'completed'
    else:
        if start < _now():
            return None, ('This quick call time has already passed', 409)
        if session.get('proposed_by') and str(session['proposed_by']) == str(user['id']):
            return None, ('Waiting for the other participant to respond', 409)
        if not availability.is_slot_free(session['mentor_id'], start, end, exclude_session_id=session_id):
            return None, ('That slot is no longer available', 409)
        changes['status'] = 'confirmed'
        if not session.get('meet_link') and not session.get('google_event_id'):
            meet_link, event_id, _provider = _google_accept(f"session-{session_id}", f"Quick call: {session.get('agenda') or 'Career advice'}", start, end, mentor, student)
            if meet_link:
                changes['meet_link'] = meet_link
            if event_id:
                changes['google_event_id'] = event_id
    try:
        updated = sb.table('ad_hoc_sessions').update(changes).eq('id', str(session_id)).execute().data or []
    except Exception:
        return None, ('Quick call could not be updated. Apply migration 007 and retry.', 503)
    other_id = session['student_id'] if user['id'] == session['mentor_id'] else session['mentor_id']
    _notify(other_id, 'Quick call updated', f"{user.get('name')} marked the quick call {changes.get('status', 'updated')}.", '/inbox', 'meeting')
    stored = {**session, **changes}
    if updated:
        stored.update(updated[0])
    return {**stored, 'warning': warning}, None


# ---------------------------------------------------------------------------
# Mentor command center
# ---------------------------------------------------------------------------
def _last_message_at(mentor_id: str, student_id: str):
    try:
        from common.database.repos import messaging_repository as repo
        convo = repo.find_direct_conversation(mentor_id, student_id)
        if convo:
            rows = sb.table('conversations').select('last_message_at,updated_at').eq('id', convo['id']).limit(1).execute().data or []
            if rows:
                return rows[0].get('last_message_at') or rows[0].get('updated_at')
    except Exception:
        pass
    return None


def mentor_students(user: dict):
    if user.get('role') != 'mentor':
        return None, ('Mentor access required', 403)
    settings = get_settings(user['id'])
    rows = sb.table('mentorships').select('*').eq('mentor_id', user['id']).eq('status', 'Active').order('start_date', desc=True).execute().data or []
    items = []
    for mentorship in rows:
        student = _profile(mentorship['student_id']) or {}
        meetings = sb.table('meetings').select('*').eq('mentorship_id', mentorship['id']).execute().data or []
        upcoming = []
        for meeting in meetings:
            if str(meeting.get('status') or '') in availability.FREE_STATUSES:
                continue
            when = availability.as_dt(meeting.get('start_time') or meeting.get('scheduled_at'))
            if when and when >= _now() - timedelta(minutes=15):
                upcoming.append((when, meeting))
        upcoming.sort(key=lambda pair: pair[0])
        tasks = sb.table('action_items').select('id,done,updated_at').eq('mentorship_id', mentorship['id']).execute().data or []
        pending = len([task for task in tasks if not task.get('done')])
        activity = [_last_message_at(user['id'], mentorship['student_id'])]
        activity += [meeting.get('updated_at') or meeting.get('created_at') for _, meeting in upcoming[:1]]
        activity += [task.get('updated_at') for task in tasks if task.get('updated_at')]
        last_active = max([value for value in activity if value], default=None)
        items.append({
            'mentorship_id': mentorship['id'],
            'student': {'id': student.get('id'), 'name': student.get('name'), 'email': student.get('email'), 'role': student.get('role')},
            'term_id': mentorship.get('term_id'),
            'start_date': mentorship.get('start_date'),
            'next_meeting': upcoming[0][1] if upcoming else None,
            'pending_tasks': pending,
            'last_active': last_active,
            'inactive': bool(last_active and (availability.as_dt(last_active) or _now()) < _now() - timedelta(days=14)),
        })
    return {
        'items': items,
        'capacity': {'active': len(rows), 'max': settings.get('max_mentee_capacity') or 5},
        'settings': settings,
    }, None


def bulk_action(user: dict, body):
    if user.get('role') != 'mentor':
        return None, ('Mentor access required', 403)
    if not isinstance(body, dict):
        return None, ('Provide the bulk action', 400)
    ids = body.get('mentorship_ids')
    if not isinstance(ids, list) or not ids or len(ids) > 100:
        return None, ('mentorship_ids must be a non-empty list of at most 100 ids', 400)
    ids = list(dict.fromkeys(str(item) for item in ids))
    action = str(body.get('action') or '').lower()
    if action not in ('task', 'announcement'):
        return None, ('action must be task or announcement', 400)
    title = (body.get('title') or '').strip()
    if not title or len(title) > 240:
        return None, ('title is required (at most 240 characters)', 400)
    description = (body.get('description') or '').strip()
    if len(description) > 5000:
        return None, ('description must be at most 5000 characters', 400)
    owned = sb.table('mentorships').select('id,student_id').eq('mentor_id', user['id']).in_('id', ids).execute().data or []
    if len(owned) != len(ids):
        return None, ('You can only act on your own mentorships', 403)
    now = _iso(_now())
    if action == 'task':
        rows = []
        for mentorship in owned:
            student = _profile(mentorship['student_id']) or {}
            rows.append({
                'mentorship_id': mentorship['id'],
                'student_name': student.get('name') or '',
                'title': title,
                'description': description or None,
                'assigned_to': mentorship['student_id'],
                'created_by': user['id'],
                'due_date': body.get('due_date') or None,
                'done': False,
                'status': 'Open',
            })
        try:
            sb.table('action_items').insert(rows).execute()
        except Exception:
            return None, ('Tasks could not be saved', 503)
        return {'created': len(rows), 'mentorship_ids': ids, 'action': 'task'}, None
    try:
        sb.table('mentorship_messages').insert([
            {'mentorship_id': mentorship['id'], 'sender_id': user['id'], 'content': f"{title}\n\n{description}".strip(), 'message_type': 'announcement'}
            for mentorship in owned
        ]).execute()
    except Exception:
        return None, ('Announcements could not be saved. Apply migration 007 and retry.', 503)
    for mentorship in owned:
        _notify(mentorship['student_id'], 'Announcement from your mentor', title, '/mentorship', 'info')
    return {'created': len(owned), 'mentorship_ids': ids, 'action': 'announcement'}, None


# ---------------------------------------------------------------------------
# Mentorship notes workspace
# ---------------------------------------------------------------------------
def add_session_note(user: dict, mentorship_id, body):
    mentorship, error = _mentorship(mentorship_id, user)
    if error:
        return None, error
    if not isinstance(body, dict):
        return None, ('Provide note details', 400)
    notes = (body.get('notes') or '').strip()
    if not notes or len(notes) > 10000:
        return None, ('notes is required (at most 10000 characters)', 400)
    outcome = (body.get('outcome') or '').strip() or None
    row = {'mentorship_id': str(mentorship_id), 'author_id': user['id'], 'notes': notes, 'outcome': outcome}
    for key in ('meeting_id', 'ad_hoc_session_id'):
        if body.get(key):
            try:
                row[key] = str(UUID(str(body[key])))
            except (ValueError, TypeError):
                return None, (f'{key} must be a valid UUID', 400)
    try:
        inserted = sb.table('session_notes').insert(row).execute().data or []
    except Exception:
        return None, ('Notes could not be saved. Apply migration 007 and retry.', 503)
    return inserted[0] if inserted else row, None


def list_session_notes(user: dict, mentorship_id):
    mentorship, error = _mentorship(mentorship_id, user)
    if error:
        return None, error
    try:
        rows = sb.table('session_notes').select('*').eq('mentorship_id', str(mentorship_id)).order('created_at', desc=True).execute().data or []
    except Exception:
        rows = []
    return rows, None


# ---------------------------------------------------------------------------
# Task submissions: the student does and uploads, the mentor reviews
# ---------------------------------------------------------------------------
SUBMISSION_TYPES = {
    '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.webp': 'image/webp', '.txt': 'text/plain',
    '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
SUBMISSION_MAX = 10 * 1024 * 1024


def _task_access(task_id, user: dict):
    task = _one('action_items', id=str(task_id))
    if not task:
        return None, ('Task not found', 404)
    mentorship, error = _mentorship(task.get('mentorship_id'), user)
    if error:
        return None, error
    return {'task': task, 'mentorship': mentorship}, None


def submit_task(user: dict, task_id, file=None, note: str = '', link: str = ''):
    """Store a student's task deliverable so the mentor sees it in their workspace."""
    access, error = _task_access(task_id, user)
    if error:
        return None, error
    task = access['task']
    if user.get('role') != 'student':
        return None, ('Only the assigned student can submit a task', 403)
    if task.get('assigned_to') and str(task['assigned_to']) != str(user['id']):
        return None, ('This task is assigned to another participant', 403)
    if task.get('done'):
        return None, ('This task is already completed', 409)
    note = (note or '').strip()
    link = (link or '').strip()
    if len(note) > 5000:
        return None, ('note must be at most 5000 characters', 400)
    if link:
        parsed = urlparse(link)
        if parsed.scheme not in ('http', 'https') or not parsed.hostname:
            return None, ('link must be a valid HTTP(S) URL', 400)
    name, mime, content = '', None, b''
    if file is not None and getattr(file, 'filename', ''):
        name = secure_filename(file.filename)
        mime = SUBMISSION_TYPES.get('.' + name.rsplit('.', 1)[-1].lower()) if '.' in name else None
        if not name or not mime or file.mimetype not in (mime, 'application/octet-stream'):
            return None, ('Unsupported file type', 400)
        content = file.read(SUBMISSION_MAX + 1)
        if not content or len(content) > SUBMISSION_MAX:
            return None, ('File must be between 1 byte and 10 MB', 400)
        signatures = {
            'application/pdf': b'%PDF-',
            'image/png': b'\x89PNG\r\n\x1a\n',
            'image/jpeg': b'\xff\xd8\xff',
        }
        if mime in signatures and not content.startswith(signatures[mime]):
            return None, ('File content does not match its type', 400)
        if mime == 'image/webp' and not (content.startswith(b'RIFF') and content[8:12] == b'WEBP'):
            return None, ('File content does not match its type', 400)
    if not content and not note and not link:
        return None, ('Attach a file, a note or a link', 400)
    storage_path = None
    if content:
        path = f"task-submissions/{task_id}/{uuid4()}/{name}"
        try:
            sb.storage.from_('mentoring-files').upload(path, content, file_options={'content-type': mime, 'upsert': 'false'})
            storage_path = path
        except Exception:
            return None, ('Unable to store the submitted file', 503)
    submission = {
        'id': str(uuid4()), 'task_id': str(task_id), 'mentorship_id': str(task.get('mentorship_id') or ''),
        'student_id': user['id'], 'student_name': user.get('name') or '',
        'note': note or None, 'link': link or None, 'file_name': name or None,
        'storage_path': storage_path, 'mime_type': mime, 'file_size': len(content) or None,
        'status': 'submitted', 'submitted_at': _iso(_now()),
    }
    state = get_state()
    state.setdefault('task_submissions', []).append(submission)
    save_state(state)
    mentor_id = access['mentorship'].get('mentor_id')
    if mentor_id and str(mentor_id) != str(user['id']):
        _notify(mentor_id, 'Task submitted', f"{user.get('name') or 'Your student'} submitted '{task.get('title')}'.", '/mentorship', 'mentorship')
    return submission, None


def list_task_submissions(user: dict, task_id):
    access, error = _task_access(task_id, user)
    if error:
        return None, error
    rows = [r for r in (get_state().get('task_submissions') or []) if str(r.get('task_id')) == str(task_id)]
    rows.sort(key=lambda r: r.get('submitted_at') or '', reverse=True)
    return rows, None


def download_task_submission(user: dict, submission_id):
    row = next((r for r in (get_state().get('task_submissions') or []) if str(r.get('id')) == str(submission_id)), None)
    if not row or not row.get('storage_path'):
        return None, ('Submission not found', 404)
    access, error = _task_access(row.get('task_id'), user)
    if error:
        return None, error
    try:
        signed = sb.storage.from_('mentoring-files').create_signed_url(row['storage_path'], 60, {'download': True})
        url = signed.get('signedURL') or signed.get('signedUrl')
        if not url:
            raise ValueError
    except Exception:
        return None, ('Unable to create a secure download link', 503)
    return {'signed_url': url, 'expires_in': 60, 'file_name': row.get('file_name')}, None
