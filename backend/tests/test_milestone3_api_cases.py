"""Milestone 3 detailed API cases.

These tests live in the backend test suite so the report snapshots are taken
from ``backend/tests``. Each case sends a real request through the Flask test
client and records the observed status/body in
``Milestone3_Deliverables/evidence/test_results.json``.

External boundaries (Supabase Auth, selected database calls, storage and AI)
are replaced with deterministic fixtures; the Flask routes, decorators and
response helpers are real.
"""
from __future__ import annotations

import json
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

STUDENT = '00000000-0000-4000-8000-000000000001'
MENTOR = '00000000-0000-4000-8000-000000000002'
ADMIN = '00000000-0000-4000-8000-000000000003'
RESOURCE = '00000000-0000-4000-8000-000000000005'
HEADERS = {'Authorization': 'Bearer isolated-test-token'}
EVIDENCE = Path(__file__).resolve().parents[2] / 'Milestone3_Deliverables' / 'evidence' / 'test_results.json'


@pytest.fixture(scope='session', autouse=True)
def evidence_file():
    EVIDENCE.parent.mkdir(parents=True, exist_ok=True)
    EVIDENCE.write_text('[]', encoding='utf-8')
    yield


@pytest.fixture
def account(monkeypatch):
    """Authenticate a request as a fixture account with an authoritative profile."""
    import extensions
    from common.auth import user as auth_user

    def use(role='student', active=True, approved=True):
        user_id = {'student': STUDENT, 'mentor': MENTOR, 'admin': ADMIN}[role]
        auth_user_row = SimpleNamespace(id=user_id, email='fixture@example.test')
        verify = Mock(return_value=SimpleNamespace(user=auth_user_row))
        profile = {'name': role.title(), 'role': role, 'active': active, 'approved': approved}
        monkeypatch.setattr(extensions.auth_client.auth, 'get_user', verify)
        monkeypatch.setattr(auth_user, 'get_profile', lambda _: profile)
        return verify

    return use


def _subset(body, expected):
    if expected is None:
        return True
    if not isinstance(body, dict):
        return False
    return all(body.get(key) == value for key, value in expected.items())


@pytest.fixture
def record():
    """Persist the request evidence and assert the expected result."""
    def save(case_id, title, method, path, inputs, expected_status, expected_body,
             response, scope='Flask route; mocked external boundaries'):
        body = response.get_json(silent=True)
        result = 'Success' if response.status_code == expected_status and _subset(body, expected_body) else 'Fail'
        row = {
            'id': case_id,
            'title': title,
            'method': method,
            'path': path,
            'inputs': inputs,
            'expected': {'status': expected_status, 'body_subset': expected_body},
            'actual': {'status': response.status_code, 'body': body},
            'result': result,
            'scope': scope,
        }
        data = json.loads(EVIDENCE.read_text(encoding='utf-8'))
        data.append(row)
        EVIDENCE.write_text(json.dumps(data, indent=2), encoding='utf-8')
        assert response.status_code == expected_status, (
            f'{case_id}: expected HTTP {expected_status}, observed HTTP {response.status_code}'
        )
        if expected_body is not None:
            assert _subset(body, expected_body), f'{case_id}: expected body subset {expected_body}, observed {body}'

    return save


def test_tc01_health(client, monkeypatch, record):
    import config as config_module

    # Health reports the active configuration, so pin it to the offline case
    # this test is asserting. Otherwise a configured developer environment
    # (OPENROUTER_API_KEY set in backend/.env) makes the assertion fail.
    offline = SimpleNamespace(OPENROUTER_API_KEY='', OPENROUTER_MODEL='openrouter/free')
    monkeypatch.setattr(config_module, 'config', offline)
    response = client.get('/api/health')
    record('TC01', 'Public health check', 'GET', '/api/health', {}, 200,
           {'status': 'ok', 'openrouter_configured': False}, response,
           'Real Flask health handler; offline configuration')


def test_tc02_login_required_fields(client, record):
    response = client.post('/api/auth/login', json={})
    record('TC02', 'Login rejects missing credentials', 'POST', '/api/auth/login', {'json': {}}, 400,
           {'error': 'Email and password are required'}, response)


def test_tc03_student_registration(client, monkeypatch, record):
    from common.auth import register
    database = Mock()
    database.auth.admin.create_user.return_value = SimpleNamespace(user=SimpleNamespace(id=STUDENT))
    monkeypatch.setattr(register, 'sb', database)
    payload = {'role': 'student', 'name': 'Fixture Student', 'email': 'fixture@example.test', 'password': 'test-only-pass'}
    response = client.post('/api/auth/register', json=payload)
    record('TC03', 'Student registration creates account and profiles', 'POST', '/api/auth/register',
           {'json': payload}, 201,
           {'user': {'id': STUDENT, 'email': 'fixture@example.test', 'name': 'Fixture Student',
                     'role': 'student', 'approved': True, 'active': True}}, response)
    assert database.table.call_count == 2
    database.auth.admin.create_user.assert_called_once()


def test_tc04_profile_identity_rejected(client, account, record):
    account()
    payload = {'role': 'admin'}
    response = client.patch('/api/users/me/profile', json=payload, headers=HEADERS)
    record('TC04', 'Profile cannot change authoritative role', 'PATCH', '/api/users/me/profile',
           {'role': 'student', 'json': payload}, 400,
           {'error': 'Provide supported profile fields only'}, response)


def test_tc05_career_goals_saved(client, account, monkeypatch, record):
    from common import mentorship_api
    account()
    database = Mock()
    goals = [{'goal_title': 'Learn Python', 'target_timeline': None, 'status': 'In Progress'}]
    database.rpc.return_value.execute.return_value.data = goals
    monkeypatch.setattr(mentorship_api, 'sb', database)
    response = client.put('/api/users/me/career-goals', json={'goals': [{'goal_title': 'Learn Python'}]}, headers=HEADERS)
    record('TC05', 'Career goals saved using transactional RPC', 'PUT', '/api/users/me/career-goals',
           {'role': 'student', 'json': {'goals': [{'goal_title': 'Learn Python'}]}}, 200,
           {'goals': goals}, response)
    database.rpc.assert_called_once_with('replace_student_career_goals', {'p_user_id': STUDENT, 'p_goals': goals})


def test_tc06_mentor_catalogue(client, account, monkeypatch, record):
    from student.mentor_search import routes
    account()
    mentors = [{'id': MENTOR, 'name': 'Fixture Mentor', 'field': 'Python'}]
    monkeypatch.setattr(routes, 'catalogue', Mock(return_value=mentors))
    response = client.get('/api/mentors?page=1&page_size=20', headers=HEADERS)
    record('TC06', 'Mentor catalogue returns paginated results', 'GET', '/api/mentors',
           {'query': {'page': 1, 'page_size': 20}, 'role': 'student'}, 200,
           {'items': mentors, 'total': 1, 'page': 1, 'page_size': 20}, response)


def test_tc07_mentor_invalid_page(client, account, monkeypatch, record):
    from student.mentor_search import routes
    account()
    monkeypatch.setattr(routes, 'catalogue', Mock(return_value=[]))
    response = client.get('/api/mentors?page=abc', headers=HEADERS)
    record('TC07', 'Mentor catalogue rejects invalid pagination', 'GET', '/api/mentors',
           {'query': {'page': 'abc'}}, 400, {'error': 'page and page_size must be integers'}, response)


def test_tc08_task_created(client, account, monkeypatch, record):
    from common import mentorship_api
    account('mentor')
    relationship = {'id': RESOURCE, 'status': 'Active', 'student_id': STUDENT, 'mentor_id': MENTOR}
    monkeypatch.setattr(mentorship_api, '_one',
                        lambda table, **kwargs: relationship if table == 'mentorships' else {'name': 'Fixture Student'})
    database = Mock()
    task = {'id': RESOURCE, 'title': 'Practice SQL', 'status': 'Open', 'assigned_to': STUDENT}
    database.table.return_value.insert.return_value.execute.return_value.data = [task]
    monkeypatch.setattr(mentorship_api, 'sb', database)
    path = f'/api/mentorships/{RESOURCE}/tasks'
    response = client.post(path, json={'title': 'Practice SQL'}, headers=HEADERS)
    record('TC08', 'Mentor creates a task for the student', 'POST', path,
           {'role': 'mentor', 'json': {'title': 'Practice SQL'}}, 201, {'task': task}, response)
    assert database.table.return_value.insert.call_args.args[0]['created_by'] == MENTOR


def test_tc09_foreign_mentorship_denied(client, account, monkeypatch, record):
    from common import mentorship_api
    account()
    monkeypatch.setattr(mentorship_api, '_one',
                        lambda *args, **kwargs: {'student_id': ADMIN, 'mentor_id': MENTOR, 'status': 'Active'})
    path = f'/api/mentorships/{RESOURCE}/tasks'
    response = client.post(path, json={'title': 'Practice SQL'}, headers=HEADERS)
    record('TC09', 'Non-participant cannot create a task', 'POST', path,
           {'role': 'student', 'json': {'title': 'Practice SQL'}}, 403,
           {'error': 'You are not a participant in this mentorship'}, response)


def test_tc10_private_community_denied(client, account, monkeypatch, record):
    from common import community_api
    account()
    monkeypatch.setattr(community_api, '_can_read', lambda *args: ({'visibility': 'private'}, None))
    path = f'/api/communities/{RESOURCE}/messages'
    response = client.get(path, headers=HEADERS)
    record('TC10', 'Private community requires membership', 'GET', path,
           {'role': 'student', 'membership': False}, 403,
           {'error': 'Community membership required'}, response)


def test_tc11_notifications_admin_only(client, account, record):
    account()
    payload = {'user_id': MENTOR, 'title': 'Reminder', 'message': 'Join the meeting'}
    response = client.post('/api/notifications', json=payload, headers=HEADERS)
    record('TC11', 'Student cannot create system notifications', 'POST', '/api/notifications',
           {'role': 'student', 'json': payload}, 403,
           {'error': 'Insufficient permissions. Required role: admin'}, response)


def test_tc12_help_document_rejects_fake_pdf(client, account, monkeypatch, record):
    from common import help_api
    account()
    monkeypatch.setattr(help_api, '_ticket', lambda _: {'user_id': STUDENT})
    path = f'/api/help-requests/{RESOURCE}/documents'
    response = client.post(path, headers=HEADERS,
                           data={'file': (BytesIO(b'not a PDF'), 'evidence.pdf', 'application/pdf')})
    record('TC12', 'Document content must match declared PDF type', 'POST', path,
           {'role': 'student', 'file_name': 'evidence.pdf', 'mime': 'application/pdf',
            'content': 'not a PDF'}, 400,
           {'error': 'File content does not match its type'}, response)


def test_tc13_notification_count_outage(client, account, monkeypatch, record):
    from common.notifications import service
    account()
    monkeypatch.setattr(service, 'unread_count', Mock(side_effect=RuntimeError('fixture outage')))
    response = client.get('/api/notifications/unread-count', headers=HEADERS)
    record('TC13', 'Notification count exposes retryable service failure', 'GET',
           '/api/notifications/unread-count', {'role': 'student', 'database': 'simulated outage'}, 503,
           {'error': 'Notification count is temporarily unavailable'}, response)


def test_tc14_help_status_conflict(client, account, monkeypatch, record):
    from common import help_api
    account('admin')
    monkeypatch.setattr(help_api, '_ticket', lambda _: {'id': RESOURCE, 'status': 'Closed'})
    path = f'/api/admin/help-requests/{RESOURCE}/status'
    response = client.patch(path, json={'status': 'In Progress'}, headers=HEADERS)
    record('TC14', 'Closed support ticket must be reopened before further work', 'PATCH', path,
           {'role': 'admin', 'json': {'status': 'In Progress'}, 'current_status': 'Closed'}, 409,
           {'error': 'Invalid status transition'}, response)


def test_tc15_task_status_boolean(client, account, monkeypatch, record):
    from common import mentorship_api
    account()
    rows = {
        'action_items': {'mentorship_id': RESOURCE, 'assigned_to': STUDENT},
        'mentorships': {'student_id': STUDENT, 'mentor_id': MENTOR},
    }
    monkeypatch.setattr(mentorship_api, '_one', lambda table, **kwargs: rows[table])
    path = f'/api/tasks/{RESOURCE}'
    response = client.patch(path, json={'done': 'yes'}, headers=HEADERS)
    record('TC15', 'Task completion flag must be boolean', 'PATCH', path,
           {'role': 'student', 'json': {'done': 'yes'}}, 400, {'error': 'done must be boolean'}, response)


def test_tc16_nonobject_login_known_defect(client, record):
    response = client.post('/api/auth/login', json=['unexpected-array'])
    record('TC16', 'DEF-01: login must reject a JSON array', 'POST', '/api/auth/login',
           {'json': ['unexpected-array']}, 400, {'error': 'Request body must be a JSON object'},
           response, 'Real handler and global error handler; no external service')


def test_tc17_direct_conversation_created(client, account, monkeypatch, record):
    from common.messaging import service
    account()
    other = {'id': MENTOR}
    conversation = {'id': RESOURCE}
    monkeypatch.setattr(service, '_user_by_id', Mock(return_value=other))
    monkeypatch.setattr(service, 'create_direct_conversation',
                        Mock(return_value={'conversation': conversation, 'created': True}))
    response = client.post('/api/messaging/conversations', json={'participant_id': MENTOR}, headers=HEADERS)
    record('TC17', 'Create direct conversation', 'POST', '/api/messaging/conversations',
           {'role': 'student', 'json': {'participant_id': MENTOR}}, 200,
           {'conversation': conversation, 'created': True}, response)


def test_tc18_feedback_before_closure(client, account, monkeypatch, record):
    from common import mentorship_api
    account()
    monkeypatch.setattr(mentorship_api, '_one',
                        lambda *args, **kwargs: {'student_id': STUDENT, 'mentor_id': MENTOR, 'status': 'Active'})
    path = f'/api/mentorships/{RESOURCE}/feedback'
    response = client.post(path, json={'rating': 5}, headers=HEADERS)
    record('TC18', 'Feedback opens only after mentorship closure', 'POST', path,
           {'role': 'student', 'json': {'rating': 5}, 'mentorship_status': 'Active'}, 409,
           {'error': 'Feedback is available after mentorship closure'}, response)


def test_tc19_logout_is_idempotent(client, record):
    response = client.post('/api/auth/logout')
    record('TC19', 'Logout without token is idempotent', 'POST', '/api/auth/logout', {}, 200,
           {'message': 'Logged out successfully'}, response)


def test_tc20_chat_find_clarification(client, account, record):
    account()
    response = client.post('/api/mentors/chat', json={'message': '/find'}, headers=HEADERS)
    record('TC20', 'AI mentor finder requests clarification', 'POST', '/api/mentors/chat',
           {'role': 'student', 'json': {'message': '/find'}}, 200,
           {'mode': 'clarification', 'items': [], 'total': 0}, response)
