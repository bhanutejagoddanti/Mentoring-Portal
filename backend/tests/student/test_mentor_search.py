"""Student semantic search tests (structure + envelope, no live LLM required)."""

def test_search_route_structure(client):
    rules = [str(x) for x in client.application.url_map.iter_rules()]
    assert '/api/mentors/search' in rules
    assert '/api/mentors/filter-options' in rules

def test_search_requires_authentication(client):
    r = client.post('/api/mentors/search', json={'query': '', 'limit': 5})
    assert r.status_code == 401
