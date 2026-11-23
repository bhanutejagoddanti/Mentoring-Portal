"""Authentication helpers (bearer token + current user resolution)."""
from __future__ import annotations

from flask import request

from common.database.profile import get_profile


class AuthServiceUnavailable(Exception):
    """Raised when Supabase cannot validate credentials or load profiles."""


def bearer_token() -> str | None:
    """Extract the bearer token from the current request."""
    auth_header = request.headers.get('Authorization', '')
    if auth_header.lower().startswith('bearer '):
        return auth_header[7:].strip()
    return None


def current_user() -> dict | None:
    """Resolve the authenticated user from the bearer token and profile row."""
    from extensions import auth_client

    token = bearer_token()
    if not token:
        return None
    try:
        res = auth_client.auth.get_user(token)
        au = res.user
    except Exception as exc:
        status = getattr(exc, 'status', None) or getattr(exc, 'status_code', None)
        if isinstance(status, int) and 400 <= status < 500 and status != 429:
            return None
        raise AuthServiceUnavailable('Supabase authentication is temporarily unavailable') from exc
    if not au:
        return None
    # The database profile is authoritative for role, approval, and activation.
    # User metadata is client controlled and must never grant application access.
    try:
        p = get_profile(au.id)
    except Exception as exc:
        raise AuthServiceUnavailable('Profile lookup is temporarily unavailable') from exc
    if not p:
        return None
    return {
        'id': au.id, 'email': au.email,
        'name': p.get('name') or 'User',
        'role': p.get('role'),
        'approved': p.get('approved', False), 'active': p.get('active', False),
    }
