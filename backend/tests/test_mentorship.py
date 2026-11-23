"""Mentorship + core catalogue route presence."""

def test_mentorship_routes_registered(client):
    rules = [str(x) for x in client.application.url_map.iter_rules()]
    for expected in [
        '/api/mentorship-requests',
        '/api/mentorship-requests/<uuid:req_id>/<decision>',
        '/api/mentors/filter-options',
        '/api/mentors/search',
        '/api/terms/current',
        '/api/state',
    ]:
        assert expected in rules, f'missing {expected}'

def test_filter_options_requires_authentication(client):
    r = client.get('/api/mentors/filter-options')
    assert r.status_code == 401
