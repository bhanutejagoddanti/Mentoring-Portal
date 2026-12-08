"""Mentorship workspaces: availability, proposals, quick chats, roster and bulk actions."""
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

STUDENT = '00000000-0000-4000-8000-000000000001'
MENTOR = '00000000-0000-4000-8000-000000000002'
ADMIN = '00000000-0000-4000-8000-000000000003'
OTHER = '00000000-0000-4000-8000-000000000004'
RESOURCE = '00000000-0000-4000-8000-000000000005'
HEADERS = {'Authorization': 'Bearer isolated-test-token'}

FUTURE_START = (datetime.now(timezone.utc) + timedelta(days=2)).replace(minute=0, second=0, microsecond=0)
FUTURE_END = FUTURE_START + timedelta(minutes=30)
FUTURE_END_15 = FUTURE_START + timedelta(minutes=15)


@pytest.fixture
def account(monkeypatch):
    import extensions
    from common.auth import user

    def use(user_id, role):
        auth_user = SimpleNamespace(id=user_id, email='fixture@example.test')
        verify = Mock(return_value=SimpleNamespace(user=auth_user))
        monkeypatch.setattr(extensions.auth_client.auth, 'get_user', verify)
        monkeypatch.setattr(user, 'get_profile', lambda _: {'role': role, 'active': True, 'approved': True, 'name': role.title()})
        return verify

    return use


def _dt(hour, minute=0, day=7):
    return datetime(2026, 12, day, hour, minute, tzinfo=timezone.utc)


def test_workspace_routes_registered(client):
    rules = {str(x) for x in client.application.url_map.iter_rules()}
    for expected in [
        '/api/mentors/<uuid:mentor_id>/available-slots',
        '/api/mentors/me/settings',
        '/api/meetings/propose',
        '/api/meetings/<uuid:meeting_id>/respond',
        '/api/sessions/propose',
        '/api/sessions/<uuid:session_id>/respond',
        '/api/mentor/students',
        '/api/mentor/bulk-action',
        '/api/mentorships/<uuid:mentorship_id>/notes',
    ]:
        assert expected in rules, f'missing {expected}'


def test_workspace_routes_require_auth(client):
    for method, path in [
        ('GET', f'/api/mentors/{MENTOR}/available-slots'),
        ('GET', '/api/mentors/me/settings'),
        ('POST', '/api/meetings/propose'),
        ('POST', f'/api/meetings/{RESOURCE}/respond'),
        ('POST', '/api/sessions/propose'),
        ('GET', f'/api/sessions?conversation_id={RESOURCE}'),
        ('GET', '/api/mentor/students'),
        ('POST', '/api/mentor/bulk-action'),
    ]:
        response = client.open(path, method=method)
        assert response.status_code in (401, 403), f'{method} {path} -> {response.status_code}'


def test_available_slots_subtract_both_meeting_tiers(monkeypatch):
    from common.mentorship_workspaces import availability

    monkeypatch.setattr(availability, 'load_availability', lambda mid: {'mon': [['09:00', '12:00']]})
    monkeypatch.setattr(availability, 'busy_ranges', lambda mid, a, b: [
        (_dt(9, 30), _dt(10, 0), 'meeting-1', 'meeting'),
        (_dt(10, 30), _dt(11, 0), 'session-1', 'session'),
    ])
    slots = availability.available_slots(MENTOR, date(2026, 12, 7), 30, 30, now=_dt(8))
    assert [slot['start'][11:16] for slot in slots] == ['09:00', '10:00', '11:00', '11:30']


def test_slot_overlap_and_self_exclusion(monkeypatch):
    from common.mentorship_workspaces import availability

    monkeypatch.setattr(availability, 'busy_ranges', lambda mid, a, b: [(_dt(10), _dt(11), 'meeting-1', 'meeting')])
    assert availability.is_slot_free(MENTOR, _dt(10, 30), _dt(11, 30)) is False
    assert availability.is_slot_free(MENTOR, _dt(10, 30), _dt(11, 30), exclude_meeting_id='meeting-1') is True
    assert availability.is_slot_free(MENTOR, _dt(11), _dt(11, 30)) is True


def test_propose_meeting_rejects_closed_slot(monkeypatch):
    from common.mentorship_workspaces import service

    monkeypatch.setattr(service, '_mentorship', lambda mid, user: ({'id': mid, 'status': 'Active', 'mentor_id': MENTOR, 'student_id': STUDENT}, None))
    monkeypatch.setattr(service.availability, 'is_slot_free', lambda *a, **k: False)
    result, error = service.propose_meeting({'id': STUDENT, 'role': 'student'}, {
        'mentorship_id': RESOURCE, 'start_time': FUTURE_START.isoformat(), 'end_time': FUTURE_END.isoformat(),
    })
    assert result is None
    assert error == ('That slot is no longer available', 409)


def test_propose_meeting_saves_pending_row(monkeypatch):
    from common.mentorship_workspaces import service

    monkeypatch.setattr(service, '_mentorship', lambda mid, user: ({'id': mid, 'status': 'Active', 'mentor_id': MENTOR, 'student_id': STUDENT}, None))
    monkeypatch.setattr(service, '_names', lambda m: ({'name': 'Mentor', 'email': 'm@example.test'}, {'name': 'Student', 'email': 's@example.test'}))
    monkeypatch.setattr(service.availability, 'is_slot_free', lambda *a, **k: True)
    monkeypatch.setattr(service, '_notify', Mock())
    database = Mock()
    database.table.return_value.insert.return_value.execute.return_value.data = [{'id': RESOURCE, 'status': 'pending'}]
    monkeypatch.setattr(service, 'sb', database)
    result, error = service.propose_meeting({'id': STUDENT, 'role': 'student'}, {
        'mentorship_id': RESOURCE, 'start_time': FUTURE_START.isoformat(), 'end_time': FUTURE_END.isoformat(), 'title': 'Check-in',
    })
    assert error is None
    assert result['status'] == 'pending'
    row = database.table.return_value.insert.call_args.args[0]
    assert row['proposed_by'] == STUDENT
    assert row['duration_minutes'] == 30


def test_respond_meeting_accept_confirms_with_fallback_link(monkeypatch):
    from common.mentorship_workspaces import service

    meeting = {'id': RESOURCE, 'mentorship_id': RESOURCE, 'status': 'pending', 'title': 'Check-in',
               'start_time': FUTURE_START.isoformat(), 'end_time': FUTURE_END.isoformat(), 'proposed_by': MENTOR}
    database = Mock()
    database.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = [meeting]
    database.table.return_value.update.return_value.eq.return_value.execute.return_value.data = [{**meeting, 'status': 'confirmed'}]
    monkeypatch.setattr(service, 'sb', database)
    monkeypatch.setattr(service, '_mentorship', lambda mid, user: ({'id': mid, 'status': 'Active', 'mentor_id': MENTOR, 'student_id': STUDENT}, None))
    monkeypatch.setattr(service, '_names', lambda m: ({'name': 'Mentor', 'email': 'm@example.test'}, {'name': 'Student', 'email': 's@example.test'}))
    monkeypatch.setattr(service.availability, 'is_slot_free', lambda *a, **k: True)
    monkeypatch.setattr(service, '_notify', Mock())

    class NotConfiguredGoogle:
        configured = False

    monkeypatch.setattr(service, 'GoogleMeetService', lambda: NotConfiguredGoogle())
    result, error = service.respond_meeting({'id': STUDENT, 'role': 'student'}, RESOURCE, {'action': 'accept'})
    assert error is None
    assert result['status'] == 'confirmed'
    assert result['meet_link'].startswith('https://meet.jit.si/iitm-bs-mentoring-')
    assert result['warning'] is None
    row = database.table.return_value.update.call_args.args[0]
    assert row['meet_link'] == result['meet_link']


def test_respond_meeting_blocks_proposer_accept(monkeypatch):
    from common.mentorship_workspaces import service

    meeting = {'id': RESOURCE, 'mentorship_id': RESOURCE, 'status': 'pending', 'proposed_by': STUDENT,
               'start_time': FUTURE_START.isoformat(), 'end_time': FUTURE_END.isoformat()}
    database = Mock()
    database.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = [meeting]
    monkeypatch.setattr(service, 'sb', database)
    monkeypatch.setattr(service, '_mentorship', lambda mid, user: ({'id': mid, 'status': 'Active', 'mentor_id': MENTOR, 'student_id': STUDENT}, None))
    result, error = service.respond_meeting({'id': STUDENT, 'role': 'student'}, RESOURCE, {'action': 'accept'})
    assert result is None
    assert error == ('Waiting for the other participant to respond', 409)


def test_quick_chat_respects_mentor_toggle(monkeypatch):
    from common.mentorship_workspaces import service

    monkeypatch.setattr(service, '_conversation_pair', lambda cid, user: ({'conversation_id': cid, 'mentor': {'id': MENTOR, 'role': 'mentor', 'name': 'Mentor'}, 'student': {'id': STUDENT, 'role': 'student', 'name': 'Student'}}, None))
    monkeypatch.setattr(service, 'get_settings', lambda mid: {'open_to_quick_chats': False})
    result, error = service.propose_session({'id': STUDENT, 'role': 'student'}, {
        'conversation_id': RESOURCE, 'start_time': FUTURE_START.isoformat(), 'end_time': FUTURE_END_15.isoformat(), 'agenda': 'x' * 60,
    })
    assert result is None
    assert error == ('This mentor is not accepting quick chats right now', 409)


def test_quick_chat_requires_fifty_char_intro_for_first_contact(monkeypatch):
    from common.mentorship_workspaces import service

    monkeypatch.setattr(service, '_conversation_pair', lambda cid, user: ({'conversation_id': cid, 'mentor': {'id': MENTOR, 'role': 'mentor', 'name': 'Mentor'}, 'student': {'id': STUDENT, 'role': 'student', 'name': 'Student'}}, None))
    monkeypatch.setattr(service, 'get_settings', lambda mid: {'open_to_quick_chats': True, 'max_quick_chats_per_week': 5})
    monkeypatch.setattr(service, '_weekly_session_count', lambda mid: 0)
    monkeypatch.setattr(service, '_has_active_mentorship', lambda m, s: False)
    database = Mock()
    database.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value.data = []
    monkeypatch.setattr(service, 'sb', database)
    result, error = service.propose_session({'id': STUDENT, 'role': 'student'}, {
        'conversation_id': RESOURCE, 'start_time': FUTURE_START.isoformat(), 'end_time': FUTURE_END_15.isoformat(), 'agenda': 'Too short',
    })
    assert result is None
    assert 'at least 50 characters' in error[0]


def test_quick_chat_enforces_weekly_limit(monkeypatch):
    from common.mentorship_workspaces import service

    monkeypatch.setattr(service, '_conversation_pair', lambda cid, user: ({'conversation_id': cid, 'mentor': {'id': MENTOR, 'role': 'mentor', 'name': 'Mentor'}, 'student': {'id': STUDENT, 'role': 'student', 'name': 'Student'}}, None))
    monkeypatch.setattr(service, 'get_settings', lambda mid: {'open_to_quick_chats': True, 'max_quick_chats_per_week': 2})
    monkeypatch.setattr(service, '_weekly_session_count', lambda mid: 2)
    result, error = service.propose_session({'id': STUDENT, 'role': 'student'}, {
        'conversation_id': RESOURCE, 'start_time': FUTURE_START.isoformat(), 'end_time': FUTURE_END_15.isoformat(), 'agenda': 'x' * 60,
    })
    assert result is None
    assert error == ('This mentor has reached the weekly quick-chat limit', 409)


def test_bulk_action_rejects_mentorship_not_owned(monkeypatch):
    from common.mentorship_workspaces import service

    database = Mock()
    database.table.return_value.select.return_value.eq.return_value.in_.return_value.execute.return_value.data = [{'id': RESOURCE, 'student_id': STUDENT}]
    monkeypatch.setattr(service, 'sb', database)
    result, error = service.bulk_action({'id': MENTOR, 'role': 'mentor'}, {
        'mentorship_ids': [RESOURCE, OTHER], 'action': 'task', 'title': 'Read chapter 3',
    })
    assert result is None
    assert error == ('You can only act on your own mentorships', 403)


def _meeting(**overrides):
    base = {'id': RESOURCE, 'mentorship_id': RESOURCE, 'status': 'pending', 'title': 'Check-in',
            'start_time': FUTURE_START.isoformat(), 'end_time': FUTURE_END.isoformat(),
            'proposed_by': MENTOR}
    base.update(overrides)
    return base


def _mock_meeting_db(monkeypatch, meeting):
    from common.mentorship_workspaces import service

    database = Mock()
    database.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = [meeting]
    monkeypatch.setattr(service, 'sb', database)
    return database


def test_respond_meeting_rejects_actions_from_closed_state(monkeypatch):
    from common.mentorship_workspaces import service

    _mock_meeting_db(monkeypatch, _meeting(status='completed'))
    monkeypatch.setattr(service, '_mentorship', lambda mid, user: ({'id': mid, 'mentor_id': MENTOR, 'student_id': STUDENT}, None))
    result, error = service.respond_meeting({'id': STUDENT, 'role': 'student'}, RESOURCE, {'action': 'accept'})
    assert result is None
    assert 'not allowed' in error[0]


def test_respond_meeting_cannot_complete_before_it_ends(monkeypatch):
    from common.mentorship_workspaces import service

    now = datetime.now(timezone.utc)
    _mock_meeting_db(monkeypatch, _meeting(status='confirmed', start_time=(now - timedelta(minutes=10)).isoformat(), end_time=(now + timedelta(minutes=30)).isoformat()))
    monkeypatch.setattr(service, '_mentorship', lambda mid, user: ({'id': mid, 'mentor_id': MENTOR, 'student_id': STUDENT}, None))
    monkeypatch.setattr(service, '_names', lambda m: ({}, {}))
    result, error = service.respond_meeting({'id': STUDENT, 'role': 'student'}, RESOURCE, {'action': 'complete'})
    assert result is None
    assert error == ('You can only complete a meeting after it ends', 409)


def test_respond_meeting_cannot_accept_a_past_slot(monkeypatch):
    from common.mentorship_workspaces import service

    now = datetime.now(timezone.utc)
    _mock_meeting_db(monkeypatch, _meeting(start_time=(now - timedelta(minutes=30)).isoformat(), end_time=(now - timedelta(minutes=5)).isoformat()))
    monkeypatch.setattr(service, '_mentorship', lambda mid, user: ({'id': mid, 'mentor_id': MENTOR, 'student_id': STUDENT}, None))
    monkeypatch.setattr(service, '_names', lambda m: ({}, {}))
    result, error = service.respond_meeting({'id': STUDENT, 'role': 'student'}, RESOURCE, {'action': 'accept'})
    assert result is None
    assert error == ('This meeting time has already passed', 409)


def test_propose_meeting_rejects_past_time(monkeypatch):
    from common.mentorship_workspaces import service

    monkeypatch.setattr(service, '_mentorship', lambda mid, user: ({'id': mid, 'status': 'Active', 'mentor_id': MENTOR, 'student_id': STUDENT}, None))
    result, error = service.propose_meeting({'id': STUDENT, 'role': 'student'}, {
        'mentorship_id': RESOURCE, 'start_time': '2020-01-01T10:00:00Z', 'end_time': '2020-01-01T10:30:00Z',
    })
    assert result is None
    assert error == ('Meeting time must be in the future', 400)


def test_respond_session_state_machine(monkeypatch):
    from common.mentorship_workspaces import service

    now = datetime.now(timezone.utc)
    session = {'id': RESOURCE, 'mentor_id': MENTOR, 'student_id': STUDENT, 'status': 'confirmed', 'proposed_by': MENTOR,
               'start_time': (now - timedelta(minutes=10)).isoformat(), 'end_time': (now + timedelta(minutes=20)).isoformat()}
    database = Mock()
    database.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = [session]
    monkeypatch.setattr(service, 'sb', database)
    monkeypatch.setattr(service, '_profile', lambda uid: {'id': uid, 'role': 'mentor' if uid == MENTOR else 'student'})
    result, error = service.respond_session({'id': STUDENT, 'role': 'student'}, RESOURCE, {'action': 'complete'})
    assert result is None
    assert error == ('You can only complete a quick call after it ends', 409)


def test_google_meet_reports_not_configured():
    from common.mentorship_workspaces.google_meet import GoogleMeetService

    service = GoogleMeetService(service_file='/nonexistent/service.json', coordinator='coordinator@example.test')
    result = service.create_event(
        summary='Test', description='', start_time=FUTURE_START.isoformat(),
        end_time=FUTURE_END.isoformat(), attendees=['a@example.test'],
    )
    assert result['status'] == 503
    assert 'not configured' in result['error']
