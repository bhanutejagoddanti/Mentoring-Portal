"""Route and auth-guard smoke tests for the 30 assigned API operations."""


ASSIGNMENT_ROUTES = [
    ('PATCH', '/api/users/me/profile'),
    ('PUT', '/api/users/me/career-goals'),
    ('GET', '/api/mentors'),
    ('GET', '/api/mentors/recommendations'),
    ('GET', '/api/mentorships'),
    ('GET', '/api/mentorships/history'),
    ('POST', '/api/mentorships/<uuid:mentorship_id>/close'),
    ('POST', '/api/mentorships/<uuid:mentorship_id>/tasks'),
    ('PATCH', '/api/tasks/<uuid:task_id>'),
    ('POST', '/api/mentorships/<uuid:mentorship_id>/feedback'),
    ('POST', '/api/mentorships/<uuid:mentorship_id>/meetings'),
    ('GET', '/api/mentorships/<uuid:mentorship_id>/meetings'),
    ('PATCH', '/api/meetings/<uuid:meeting_id>'),
    ('PUT', '/api/meetings/<uuid:meeting_id>/notes'),
    ('GET', '/api/communities/<uuid:community_id>/members'),
    ('GET', '/api/communities/<uuid:community_id>/messages'),
    ('GET', '/api/communities/<uuid:community_id>/messages/<uuid:message_id>/replies'),
    ('POST', '/api/communities/<uuid:community_id>/events'),
    ('POST', '/api/communities/<uuid:community_id>/resources'),
    ('PATCH', '/api/communities/<uuid:community_id>/reports/<uuid:report_id>'),
    ('POST', '/api/messaging/conversations'),
    ('PUT', '/api/messaging/conversations/<uuid:conversation_id>/read'),
    ('POST', '/api/notifications'),
    ('POST', '/api/help-requests/<uuid:ticket_id>/documents'),
    ('PATCH', '/api/admin/help-requests/<uuid:ticket_id>/status'),
    ('PATCH', '/api/admin/help-requests/<uuid:ticket_id>/assignment'),
    ('PATCH', '/api/admin/academic-terms/<uuid:term_id>'),
    ('POST', '/api/admin/preferences/taxonomy'),
    ('GET', '/api/admin/audit-logs'),
    ('PATCH', '/api/admin/users/<uuid:user_id>/status'),
]


def test_all_30_assignment_routes_are_registered(client):
    registered = {
        (method, str(rule))
        for rule in client.application.url_map.iter_rules()
        for method in rule.methods
        if method not in {'HEAD', 'OPTIONS'}
    }
    missing = [route for route in ASSIGNMENT_ROUTES if route not in registered]
    assert not missing, f'Missing assigned API routes: {missing}'


def test_assigned_routes_require_authentication(client):
    checks = [
        ('PATCH', '/api/users/me/profile'),
        ('PUT', '/api/users/me/career-goals'),
        ('GET', '/api/mentors'),
        ('GET', '/api/mentorships'),
        ('GET', '/api/communities/00000000-0000-0000-0000-000000000000/messages'),
        ('POST', '/api/messaging/conversations'),
        ('POST', '/api/notifications'),
        ('POST', '/api/help-requests/00000000-0000-0000-0000-000000000000/documents'),
        ('GET', '/api/admin/audit-logs'),
    ]
    for method, path in checks:
        assert client.open(path, method=method).status_code == 401, f'{method} {path} must require authentication'
