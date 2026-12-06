"""Session routes (health, me, logout, password reset)."""
from __future__ import annotations

from flask import Blueprint, request

from extensions import auth_client, sb
from common.middleware.auth import login_required
from common.middleware.rate_limit import rate_limit
from common.auth.user import bearer_token as get_bearer_token
from common.auth.user import current_user
from common.responses import api_response, error_response

bp = Blueprint('auth_session', __name__)


@bp.get('/health')
def health():
    """Health check used by the frontend and monitoring."""
    from config import config

    return api_response({
        'status': 'ok',
        'storage_ready': True,
        'openrouter_configured': bool(config.OPENROUTER_API_KEY),
        'openrouter_model': config.OPENROUTER_MODEL,
    })


@bp.get('/me')
@login_required
def me():
    """Return the current authenticated user."""
    user=current_user()
    table={'student':'student_profiles','mentor':'mentor_profiles','admin':'admin_profiles'}.get(user.get('role'))
    role_profile=None
    if table:
        try:
            rows=sb.table(table).select('*').eq('user_id',user['id']).limit(1).execute().data or []
            role_profile=rows[0] if rows else None
        except Exception:
            return error_response('Profile service is temporarily unavailable',503)
    return api_response(user={**user, f"{user.get('role')}_profile":role_profile})


@bp.post('/logout')
def logout():
    """Sign out the current session."""
    token = get_bearer_token()
    if token:
        try:
            auth_client.auth.sign_out(token)
        except Exception:
            pass
    return api_response({'message': 'Logged out successfully'})


@bp.post('/password-reset')
@rate_limit(5, 60, scope='auth_password_reset')
def password_reset():
    """Request a password reset email for the given address."""
    data = request.get_json(silent=True) or {}
    email = (data.get('email') or '').strip().lower()
    if not email or '@' not in email or len(email) > 320:
        return error_response('A valid email address is required', 400)
    try:
        auth_client.auth.reset_password_for_email(email)
    except Exception:
        # Return a uniform response so reset requests cannot be used to enumerate accounts.
        pass
    return api_response({'message': f'If an account exists for {email}, a password reset link has been sent.'})
