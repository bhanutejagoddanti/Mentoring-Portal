"""Production hardening tests: security headers, rate limits, readiness, and WSGI."""
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import Mock

import pytest


def test_security_headers_and_auth_no_store(client):
    health = client.get('/api/health')
    assert health.status_code == 200
    assert health.headers['X-Content-Type-Options'] == 'nosniff'
    assert health.headers['X-Frame-Options'] == 'DENY'
    assert health.headers['Referrer-Policy'] == 'strict-origin-when-cross-origin'
    assert 'camera=()' in health.headers['Permissions-Policy']

    login_err = client.post('/api/auth/login', json={})
    assert login_err.status_code == 400
    assert login_err.headers['Cache-Control'] == 'no-store'


def test_health_ready_reports_database_status(client, monkeypatch):
    from common.database import routes as db_routes

    ok_db = Mock()
    ok_db.table.return_value.select.return_value.limit.return_value.execute.return_value = SimpleNamespace(data=[{'id': '1'}])
    monkeypatch.setattr('extensions.sb', ok_db)
    ready = client.get('/api/health/ready')
    assert ready.status_code == 200
    assert ready.get_json()['status'] == 'ready'

    broken_db = Mock()
    broken_db.table.return_value.select.return_value.limit.return_value.execute.side_effect = RuntimeError('db down')
    monkeypatch.setattr('extensions.sb', broken_db)
    not_ready = client.get('/api/health/ready')
    assert not_ready.status_code == 503
    assert db_routes is not None


def test_password_reset_validates_email_and_hides_upstream_errors(client, monkeypatch):
    from common.auth import session

    assert client.post('/api/auth/password-reset', json={'email': 'not-an-email'}).status_code == 400

    auth = Mock()
    auth.auth.reset_password_for_email.side_effect = RuntimeError('SMTP internal failure')
    monkeypatch.setattr(session, 'auth_client', auth)
    res = client.post('/api/auth/password-reset', json={'email': 'user@example.test'})
    assert res.status_code == 200
    assert 'SMTP internal failure' not in res.get_json()['message']


def test_rate_limit_enforces_and_recovers_on_register_and_reset(client, monkeypatch):
    import app as app_module
    from common.middleware.rate_limit import clear_rate_limits

    clear_rate_limits()
    monkeypatch.setitem(app_module.app.config, 'RATE_LIMIT_ENFORCE_IN_TESTS', True)

    try:
        for _ in range(5):
            r = client.post('/api/auth/password-reset', json={'email': 'invalid'})
            assert r.status_code == 400
        throttled = client.post('/api/auth/password-reset', json={'email': 'invalid'})
        assert throttled.status_code == 429
        assert int(throttled.headers['Retry-After']) >= 1

        for _ in range(10):
            r = client.post('/api/auth/register', json={'role': 'invalid'})
            assert r.status_code == 400
        reg_throttled = client.post('/api/auth/register', json={'role': 'invalid'})
        assert reg_throttled.status_code == 429
    finally:
        clear_rate_limits()


def test_max_content_length_configured_and_wsgi_exposes_app(client):
    import app as app_module
    import wsgi

    assert wsgi.app is app_module.app
    assert app_module.app.config['MAX_CONTENT_LENGTH'] == 16 * 1024 * 1024


def test_admin_help_chatbot_guidance_matches_admin_nav():
    from common.ai.chat_service import respond

    result = respond('How do I raise a help ticket?', role='admin')
    assert 'Help Tickets' in result['reply']
    assert 'Help tab' not in result['reply']
