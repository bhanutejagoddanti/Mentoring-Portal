from io import BytesIO
from types import SimpleNamespace
from unittest.mock import ANY, Mock

import pytest


STUDENT = '00000000-0000-4000-8000-000000000001'
MENTOR = '00000000-0000-4000-8000-000000000002'
ADMIN = '00000000-0000-4000-8000-000000000003'
OTHER = '00000000-0000-4000-8000-000000000004'
RESOURCE = '00000000-0000-4000-8000-000000000005'
HEADERS = {'Authorization': 'Bearer isolated-test-token'}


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


@pytest.mark.parametrize(('upstream_status', 'expected'), [(401, 401), (408, 503), (429, 503), (502, 503)])
def test_auth_returns_retryable_errors_for_upstream_failures(client, account, upstream_status, expected):
    verify = account(STUDENT, 'student')
    error = RuntimeError('Authentication failed')
    error.status = upstream_status
    verify.side_effect = error
    response = client.get('/api/notifications', headers=HEADERS)
    assert response.status_code == expected
    if expected == 503:
        assert response.headers['Retry-After'] == '1'


@pytest.mark.parametrize(('method', 'path', 'body'), [
    ('GET', '', None),
    ('POST', '/messages', {'content': 'Fixture message'}),
    ('PUT', '/read', {'message_id': RESOURCE}),
    ('POST', f'/messages/{RESOURCE}/reaction', {'reaction': 'like'}),
])
def test_private_chat_paths_deny_access_without_membership(client, monkeypatch, account, method, path, body):
    import extensions
    from common.messaging import service

    account(OTHER, 'admin')
    query = Mock()
    for method_name in ('select', 'eq', 'limit'):
        getattr(query, method_name).return_value = query
    query.execute.return_value.data = []
    database = Mock()
    database.table.return_value = query
    monkeypatch.setattr(extensions, 'sb', database)
    read_messages = Mock(side_effect=AssertionError('Messages must not be read before membership is verified'))
    monkeypatch.setattr(service.repo, 'list_messages', read_messages)
    response = client.open(f'/api/messaging/conversations/{RESOURCE}{path}', method=method, json=body, headers=HEADERS)
    assert response.status_code == 404
    database.table.assert_called_once_with('conversation_participants')
    query.eq.assert_any_call('user_id', OTHER)
    read_messages.assert_not_called()


def test_inbox_reports_peer_account_role_not_membership_role(client, monkeypatch, account):
    from common.messaging import service

    account(STUDENT, 'student')
    monkeypatch.setattr(service.repo, 'list_user_conversations', lambda uid: [
        {'conversation_id': RESOURCE, 'last_read_at': None, 'role': 'member', 'conversations': {'id': RESOURCE, 'type': 'direct'}},
    ])
    monkeypatch.setattr(service, '_messages_for', lambda cid: [])
    monkeypatch.setattr(service, '_other_participant', lambda cid, uid: {'user_id': MENTOR, 'role': 'member', 'status': 'active', 'last_read_at': None})
    monkeypatch.setattr(service, '_user_by_id', lambda uid: {'id': uid, 'name': 'Mentor', 'email': 'mentor@example.test', 'role': 'mentor'})
    response = client.get('/api/messaging/inbox', headers=HEADERS)
    assert response.status_code == 200
    item = response.get_json()['items'][0]
    assert item['other']['role'] == 'mentor'
    assert item['member_role'] == 'member'


def test_public_profile_exposes_role_details_without_email(client, monkeypatch, account):
    from common import mentorship_api

    account(STUDENT, 'student')
    monkeypatch.setattr(mentorship_api, '_profile', lambda uid: {'id': uid, 'name': 'Mentor Name', 'role': 'mentor', 'email': 'private@example.test', 'avatar_url': None})

    def fake_one(table, **filters):
        if table == 'mentor_profiles':
            return {'id': RESOURCE, 'user_id': MENTOR, 'title': 'Engineer', 'bio': 'Short bio', 'linkedin': 'https://www.linkedin.com/in/example'}
        return None

    monkeypatch.setattr(mentorship_api, '_one', fake_one)
    database = Mock()
    database.table.return_value.select.return_value.eq.return_value.execute.return_value.data = [{'skill': 'Python', 'level': 'advanced', 'years': 5}]
    monkeypatch.setattr(mentorship_api, 'sb', database)
    response = client.get(f'/api/users/{MENTOR}/profile', headers=HEADERS)
    assert response.status_code == 200
    profile = response.get_json()['profile']
    assert profile['role'] == 'mentor'
    assert profile['mentor_profile']['bio'] == 'Short bio'
    assert profile['expertise'] == [{'skill': 'Python', 'level': 'advanced', 'years': 5}]
    assert 'email' not in profile


def test_notification_count_is_scoped_and_survives_unavailable_database(client, monkeypatch, account):
    from common.notifications import service

    verify = account(STUDENT, 'student')
    database = Mock()
    query = database.table.return_value
    query.select.return_value = query
    query.eq.return_value = query
    query.execute.side_effect = [RuntimeError('temporary'), SimpleNamespace(count=4)]
    monkeypatch.setattr(service, 'sb', database)
    assert client.get('/api/notifications/unread-count', headers=HEADERS).status_code == 503
    response = client.get('/api/notifications/unread-count', headers=HEADERS)
    assert response.get_json() == {'count': 4}
    query.eq.assert_any_call('user_id', STUDENT)
    assert verify.call_count == 2


def test_mentor_edit_rejects_identity_and_invalid_capacity(client, account):
    account(MENTOR, 'mentor')
    for changes in ({'id': OTHER}, {'slots': 0}, {'slots': True}, {'available': 'yes'}):
        response = client.patch('/api/mentors/me/profile', json=changes, headers=HEADERS)
        assert response.status_code == 400
    account(STUDENT, 'student')
    assert client.patch('/api/mentors/me/profile', json={'slots': 2}, headers=HEADERS).status_code == 403


def test_mentor_update_uses_capacity_transaction_for_signed_in_user(client, monkeypatch, account):
    import extensions
    from mentor.profile import service

    account(MENTOR, 'mentor')
    database = Mock()
    database.rpc.return_value.execute.side_effect = [SimpleNamespace(data='capacity_in_use'), SimpleNamespace(data='updated')]
    monkeypatch.setattr(extensions, 'sb', database)
    monkeypatch.setattr(service, 'read_profile', lambda user_id: {'user_id': user_id, 'slots': 3})
    path = '/api/mentors/me/profile'
    assert client.patch(path, json={'slots': 1}, headers=HEADERS).status_code == 409
    response = client.patch(path, json={'slots': 3, 'available': False}, headers=HEADERS)
    assert response.get_json()['profile']['slots'] == 3
    database.rpc.assert_called_with('update_mentor_portal_profile', {'p_user_id': MENTOR, 'p_changes': {'slots': 3, 'available': False}})


def test_meeting_transcript_upload_download_and_participant_access(client, monkeypatch, account):
    from common import mentorship_api

    meeting = {'id': RESOURCE, 'mentorship_id': RESOURCE}
    relationship = {'id': RESOURCE, 'student_id': STUDENT, 'mentor_id': MENTOR}
    saved = {'id': RESOURCE, 'storage_path': f'meeting-transcripts/{RESOURCE}/folder/notes.txt', 'summary': 'Summary'}
    rows = {'meetings': meeting, 'mentorships': relationship, 'meeting_transcripts': saved}
    monkeypatch.setattr(mentorship_api, '_one', lambda table, **filters: rows[table])
    database = Mock()
    bucket = database.storage.from_.return_value
    bucket.create_signed_url.return_value = {'signedURL': 'https://storage.example.test/signed'}
    database.table.return_value.insert.return_value.execute.return_value.data = [saved]
    monkeypatch.setattr(mentorship_api, 'sb', database)
    path = f'/api/meetings/{RESOURCE}/transcripts'

    account(STUDENT, 'student')
    response = client.post(path, headers=HEADERS, data={'file': (BytesIO(b'Discussion notes'), 'notes.txt'), 'summary': 'Summary'})
    assert response.status_code == 201
    assert response.get_json()['transcript'] == {'id': RESOURCE, 'file_name': 'notes.txt', 'summary': 'Summary', 'created_at': None}
    bucket.upload.assert_called_once()
    account(MENTOR, 'mentor')
    assert client.get(f'{path}/{RESOURCE}/download', headers=HEADERS).get_json()['expires_in'] == 60
    account(OTHER, 'student')
    assert client.get(f'{path}/{RESOURCE}/download', headers=HEADERS).status_code == 403
    bucket.create_signed_url.assert_called_once()


def test_help_decision_validates_then_passes_note_and_assignment(client, monkeypatch, account):
    from common import help_api

    account(ADMIN, 'admin')
    monkeypatch.setattr(help_api, '_ticket', lambda _: {'id': RESOURCE, 'status': 'Open', 'updated_at': '2026-11-24T00:00:00Z'})
    database = Mock()
    database.rpc.return_value.execute.return_value.data = {'id': RESOURCE, 'status': 'Waiting on Requester'}
    database.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = [
        {'id': ADMIN, 'role': 'admin', 'active': True, 'name': 'Admin'}
    ]
    monkeypatch.setattr(help_api, 'sb', database)
    prefix = f'/api/admin/help-requests/{RESOURCE}'
    assert client.patch(prefix + '/status', json={'decision': 'request_info'}, headers=HEADERS).status_code == 400
    response = client.patch(prefix + '/status', json={'decision': 'request_info', 'resolution_notes': 'Please include the date'}, headers=HEADERS)
    assert response.get_json()['ticket']['status'] == 'Waiting on Requester'
    arguments = database.rpc.call_args.args[1]
    assert arguments['p_changes']['decision'] == 'More Information Requested'
    assert arguments['p_note'] == 'Please include the date'
    assert client.patch(prefix + '/assignment', json={'assigned_admin_id': ADMIN}, headers=HEADERS).status_code == 200
    assert database.rpc.call_args.args[1]['p_changes']['assigned_admin'] == ADMIN


def test_search_requests_1536_dimensions_and_rejects_invalid_vectors(client, monkeypatch):
    import config
    import requests
    from app import app
    from common.ai.client import openrouter_embedding

    monkeypatch.setattr(config, 'config', SimpleNamespace(OPENROUTER_API_KEY='local-test-key'))
    vector = [0.5] * 1536
    valid = Mock(status_code=200, json=lambda: {'data': [{'embedding': vector}]})
    invalid = Mock(status_code=200, json=lambda: {'data': [{'embedding': vector[:10]}]})
    post = Mock(side_effect=[valid, invalid])
    monkeypatch.setattr(requests, 'post', post)
    with app.app_context():
        assert openrouter_embedding('Study Python') == vector
        assert openrouter_embedding('Study Python') is None
    assert post.call_args.kwargs['json']['model'] == 'openai/text-embedding-3-small'
    assert post.call_args.kwargs['json']['dimensions'] == 1536


def test_semantic_ranking_only_sends_eligible_mentors_to_pgvector(client, monkeypatch):
    from app import app
    from common.ai import retrieval
    from student.mentor_search import service

    mentors = [
        {'mentor_profile_id': MENTOR, 'is_available': True, 'field': 'Python', 'vector': [1.0]},
        {'mentor_profile_id': OTHER, 'is_available': False, 'field': 'Python'},
    ]
    monkeypatch.setattr(service, '_normalized_mentors', lambda filters: mentors)
    monkeypatch.setattr(retrieval, 'embed_query', lambda _: [0.5] * 1536)
    monkeypatch.setattr(retrieval, 'log_search', Mock())
    pgvector = Mock(return_value=[{'mentor_id': MENTOR, 'similarity': 0.9}])
    monkeypatch.setattr(retrieval, 'pgvector_top', pgvector)
    monkeypatch.setattr(retrieval, '_cosine_scores', Mock(return_value=[]))
    with app.app_context():
        result = retrieval.semantic_search('Python engineering')
        pgvector.assert_called_once_with([0.5] * 1536, [MENTOR], 5)
        pgvector.return_value = []
        fallback = retrieval.semantic_search('Python engineering')
    assert result['items'][0]['mentor']['mentor_profile_id'] == MENTOR
    assert 'vector' not in result['items'][0]['mentor']
    assert result['items'][0]['match_explanation']
    assert fallback['items'][0]['mentor']['mentor_profile_id'] == MENTOR


def test_semantic_search_fills_remaining_slots_after_partial_vector_matches(monkeypatch):
    from app import app
    from common.ai import retrieval
    from student.mentor_search import service

    mentors = [
        {'mentor_profile_id': f'00000000-0000-4000-8000-00000000000{i}', 'is_available': True, 'field': 'Python', 'name': f'M{i}'}
        for i in range(1, 4)
    ]
    monkeypatch.setattr(service, '_normalized_mentors', lambda filters: mentors)
    monkeypatch.setattr(retrieval, 'embed_query', lambda _: [0.5] * 1536)
    monkeypatch.setattr(retrieval, 'log_search', Mock())
    monkeypatch.setattr(retrieval, 'pgvector_top', Mock(return_value=[{'mentor_id': mentors[0]['mentor_profile_id'], 'similarity': 0.9}]))
    monkeypatch.setattr(retrieval, '_cosine_scores', Mock(return_value=[]))
    with app.app_context():
        result = retrieval.semantic_search('Python engineering')
    assert result['total'] == 3
    assert result['mode'] == 'hybrid'
    assert result['items'][0]['mentor']['mentor_profile_id'] == mentors[0]['mentor_profile_id']
    assert {item['mentor']['mentor_profile_id'] for item in result['items']} == {mentor['mentor_profile_id'] for mentor in mentors}


def test_field_intent_detects_short_domain_queries():
    from common.ai.field_intent import detect_field_intent

    assert detect_field_intent('i want to become an ml specialist') == 'ML Engineer'
    assert detect_field_intent('find me an ai mentor') == 'AI Engineer'
    assert detect_field_intent('qa automation guidance') == 'Tester'
    assert detect_field_intent('full stack developer') == 'Full Stack'
    assert detect_field_intent('backend engineer') == 'Software Engineer'
    assert detect_field_intent('career guidance') == ''


def test_legacy_mentor_fields_are_not_student_discoverable():
    from common.ai.field_intent import is_canonical_mentor_field

    assert is_canonical_mentor_field('ML Engineer')
    assert is_canonical_mentor_field('Full Stack')
    assert not is_canonical_mentor_field('ML')
    assert not is_canonical_mentor_field('SOFTWARE')
    assert not is_canonical_mentor_field('AI Engineering')
    assert not is_canonical_mentor_field(None)


def test_production_requires_explicit_origins_and_disables_debug(client):
    from dataclasses import replace
    from config import config

    production = replace(config, APP_ENV='production', SECRET_KEY='x' * 32,
                         FLASK_DEBUG=False, FRONTEND_ORIGIN='https://portal.example.test')
    production.validate()
    for unsafe in ('*', 'https://*.example.test', 'https://portal.example.test/path', 'http://localhost:5173'):
        with pytest.raises(RuntimeError, match='HTTPS origins'):
            replace(production, FRONTEND_ORIGIN=unsafe).validate()
    with pytest.raises(RuntimeError, match='FLASK_DEBUG'):
        replace(production, FLASK_DEBUG=True).validate()


def test_admin_profile_route_requires_admin(client, monkeypatch, account):
    account(STUDENT, 'student')
    assert client.get(f'/api/admin/users/{MENTOR}/profile', headers=HEADERS).status_code == 403
    account(ADMIN, 'admin')
    monkeypatch.setattr('admin.users.routes.user_profile_detail', lambda uid: {'user': {'id': uid, 'name': 'Mentor', 'role': 'mentor'}, 'mentor_profile': {'bio': 'Bio'}, 'activity': {}})
    response = client.get(f'/api/admin/users/{MENTOR}/profile', headers=HEADERS)
    assert response.status_code == 200
    assert response.get_json()['mentor_profile']['bio'] == 'Bio'
    monkeypatch.setattr('admin.users.routes.user_profile_detail', lambda uid: None)
    assert client.get(f'/api/admin/users/{MENTOR}/profile', headers=HEADERS).status_code == 404


def test_mentor_review_validates_rejection_comment(client, monkeypatch, account):
    account(ADMIN, 'admin')
    reviewed = Mock(return_value={'action': 'reject', 'mentor': {'id': MENTOR}})
    monkeypatch.setattr('admin.mentor_approvals.routes.review_mentor', reviewed)
    path = f'/api/admin/mentors/{MENTOR}/review'
    assert client.post(path, json={'action': 'reject'}, headers=HEADERS).status_code == 400
    assert client.post(path, json={'action': 'reject', 'comment': 'short'}, headers=HEADERS).status_code == 400
    assert client.post(path, json={'action': 'maybe'}, headers=HEADERS).status_code == 400
    reviewed.assert_not_called()
    response = client.post(path, json={'action': 'reject', 'comment': 'Not enough evidence provided'}, headers=HEADERS)
    assert response.status_code == 200
    reviewed.assert_called_once_with(MENTOR, ANY, 'reject', 'Not enough evidence provided')


def test_mentor_review_requires_admin(client, account):
    account(STUDENT, 'student')
    assert client.post(f'/api/admin/mentors/{MENTOR}/review', json={'action': 'approve'}, headers=HEADERS).status_code == 403


def test_community_moderation_status_filter_is_a_body_field_not_http_status(client, monkeypatch, account):
    from admin.community_moderation import service

    account(ADMIN, 'admin')
    monkeypatch.setattr(service, 'list_reports', lambda status=None: [])
    response = client.get('/api/admin/community-moderation/reports?status=Pending', headers=HEADERS)
    assert response.status_code == 200
    assert response.get_json() == {'items': [], 'total': 0, 'status': 'Pending'}


def _mentorship_db(term_end):
    database = Mock()

    def table(name):
        query = Mock()
        for method in ('select', 'eq', 'in_', 'order', 'limit', 'update', 'insert'):
            getattr(query, method).return_value = query
        if name == 'mentorships':
            query.execute.return_value.data = [{'id': RESOURCE, 'student_id': STUDENT, 'mentor_id': MENTOR, 'status': 'Completed', 'term_id': OTHER}]
        elif name == 'mentorship_outcomes':
            query.execute.return_value.data = []
        elif name == 'academic_terms':
            query.execute.return_value.data = [{'id': OTHER, 'end_date': term_end}]
        elif name == 'user_profiles':
            query.execute.return_value.data = [{'id': MENTOR, 'name': 'Mentor', 'role': 'mentor'}]
        else:
            query.execute.return_value.data = []
        return query

    database.table.side_effect = table
    return database


@pytest.mark.parametrize(('term_end', 'eligible', 'reason'), [('2099-01-01', False, 'term ends'), ('2020-01-01', True, None)])
def test_feedback_eligibility_matches_server_rules(client, monkeypatch, account, term_end, eligible, reason):
    from common import mentorship_api

    account(STUDENT, 'student')
    monkeypatch.setattr(mentorship_api, 'sb', _mentorship_db(term_end))
    response = client.get('/api/mentorships', headers=HEADERS)
    assert response.status_code == 200
    item = response.get_json()['items'][0]
    assert item['feedback_eligible'] is eligible
    if reason:
        assert reason in item['feedback_lock_reason']


def test_task_creation_is_mentor_only(client, monkeypatch, account):
    from common import mentorship_api

    account(STUDENT, 'student')
    monkeypatch.setattr(mentorship_api, '_participant', lambda mid, user: ({'id': mid, 'mentor_id': MENTOR, 'student_id': STUDENT}, None))
    response = client.post(f'/api/mentorships/{RESOURCE}/tasks', json={'title': 'Write the report'}, headers=HEADERS)
    assert response.status_code == 403
    assert 'Only mentors can create tasks' in response.get_json()['error']


def test_task_submission_is_stored_and_notifies_mentor(monkeypatch):
    from common.mentorship_workspaces import service

    task = {'id': RESOURCE, 'mentorship_id': OTHER, 'assigned_to': STUDENT, 'title': 'Essay', 'done': False}
    monkeypatch.setattr(service, '_one', lambda table, **filters: task if table == 'action_items' else None)
    monkeypatch.setattr(service, '_mentorship', lambda mid, user: ({'id': mid, 'mentor_id': MENTOR, 'student_id': STUDENT}, None))
    state = {}
    monkeypatch.setattr(service, 'get_state', lambda: state)
    monkeypatch.setattr(service, 'save_state', lambda payload: None)
    notify = Mock()
    monkeypatch.setattr(service, '_notify', notify)
    result, error = service.submit_task({'id': STUDENT, 'role': 'student', 'name': 'Student'}, RESOURCE, None, note='Finished the essay')
    assert error is None
    assert result['note'] == 'Finished the essay'
    assert state['task_submissions'][0]['task_id'] == RESOURCE
    notify.assert_called_once()
    assert notify.call_args.args[0] == MENTOR


def test_task_submission_rejects_mentor_and_empty_payload(monkeypatch):
    from common.mentorship_workspaces import service

    task = {'id': RESOURCE, 'mentorship_id': OTHER, 'assigned_to': STUDENT, 'done': False}
    monkeypatch.setattr(service, '_one', lambda table, **filters: task if table == 'action_items' else None)
    monkeypatch.setattr(service, '_mentorship', lambda mid, user: ({'id': mid, 'mentor_id': MENTOR, 'student_id': STUDENT}, None))
    result, error = service.submit_task({'id': MENTOR, 'role': 'mentor'}, RESOURCE, None, note='Mentor note')
    assert result is None
    assert error == ('Only the assigned student can submit a task', 403)
    result, error = service.submit_task({'id': STUDENT, 'role': 'student'}, RESOURCE, None)
    assert result is None
    assert error == ('Attach a file, a note or a link', 400)


def test_student_cannot_complete_task_without_upload(client, monkeypatch, account):
    from common import mentorship_api

    account(STUDENT, 'student')
    monkeypatch.setattr(mentorship_api, '_participant', lambda mid, user: ({'id': mid, 'mentor_id': MENTOR, 'student_id': STUDENT}, None))
    monkeypatch.setattr(mentorship_api, '_one', lambda table, **filters: {'id': RESOURCE, 'mentorship_id': OTHER, 'assigned_to': STUDENT})
    monkeypatch.setattr('common.database.state.get_state', lambda: {'task_submissions': []})
    response = client.patch(f'/api/tasks/{RESOURCE}', json={'done': True}, headers=HEADERS)
    assert response.status_code == 409
    assert 'Upload your work' in response.get_json()['error']

    monkeypatch.setattr('common.database.state.get_state', lambda: {'task_submissions': [{'task_id': RESOURCE}]})
    database = Mock()
    database.table.return_value.update.return_value.eq.return_value.execute.return_value.data = [{'id': RESOURCE, 'done': True}]
    monkeypatch.setattr(mentorship_api, 'sb', database)
    response = client.patch(f'/api/tasks/{RESOURCE}', json={'done': True}, headers=HEADERS)
    assert response.status_code == 200


def test_task_submission_download_returns_signed_url(monkeypatch):
    from common.mentorship_workspaces import service

    monkeypatch.setattr(service, 'get_state', lambda: {'task_submissions': [{'id': RESOURCE, 'task_id': OTHER, 'storage_path': 'task-submissions/x/y/z.pdf', 'file_name': 'z.pdf'}]})
    monkeypatch.setattr(service, '_task_access', lambda tid, user: ({'task': {'id': tid}, 'mentorship': {}}, None))
    database = Mock()
    database.storage.from_.return_value.create_signed_url.return_value = {'signedURL': 'https://storage.example.test/signed'}
    monkeypatch.setattr(service, 'sb', database)
    result, error = service.download_task_submission({'id': STUDENT, 'role': 'student'}, RESOURCE)
    assert error is None
    assert result['signed_url'] == 'https://storage.example.test/signed'
    assert result['file_name'] == 'z.pdf'


def test_mentor_profile_update_refreshes_semantic_index(client, monkeypatch, account):
    import extensions
    from mentor.profile import service

    account(MENTOR, 'mentor')
    database = Mock()
    database.rpc.return_value.execute.return_value.data = 'updated'
    monkeypatch.setattr(extensions, 'sb', database)
    profile = {'user_id': MENTOR, 'slots': 3, 'field': 'ML'}
    monkeypatch.setattr(service, 'read_profile', lambda user_id: profile)
    refresh = Mock()
    monkeypatch.setattr(service, '_queue_refresh', refresh)
    response = client.patch('/api/mentors/me/profile', json={'field': 'ML'}, headers=HEADERS)
    assert response.status_code == 200
    refresh.assert_called_once_with(MENTOR, profile)


def test_refresh_index_reindexes_mentor_and_persists_state(monkeypatch):
    from mentor.profile import service

    mentor = {'user_id': MENTOR, 'name': 'Mentor', 'field': 'Old', 'vector': [0.1]}
    state = {'mentors': [mentor]}
    monkeypatch.setattr(service, 'get_state', lambda: state)
    saved = {}
    monkeypatch.setattr(service, 'save_state', lambda payload: saved.update(payload=payload))
    seen = {}

    def fake_index(record):
        seen.update(record)
        record['vector'] = [0.2]
        record['ai_profile'] = {'skills': ['ML']}
        record['profile_indexed_at'] = 'indexed'
        return {'indexed': True}

    monkeypatch.setattr(service, 'analyze_and_index_mentor', fake_index)
    service._refresh_index(MENTOR, {'field': 'ML', 'title': 'Engineer'})
    assert seen['field'] == 'ML'
    assert seen['title'] == 'Engineer'
    assert mentor['vector'] == [0.2]
    assert mentor['ai_profile'] == {'skills': ['ML']}
    assert saved['payload'] is state


@pytest.mark.parametrize('url', ['https://example.com/demo', 'https://www.example.org/demo', 'https://calendar.invalid/event'])
def test_placeholder_event_links_are_rejected(client, url):
    from common.community_api import _event_link

    assert not _event_link(url)
    assert _event_link('https://meet.google.com/real-link')
