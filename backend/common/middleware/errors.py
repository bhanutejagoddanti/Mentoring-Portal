"""Global error handling (single responsibility: JSON error envelopes)."""
from __future__ import annotations

from flask import jsonify, request
from werkzeug.exceptions import HTTPException

# Methods that may carry a JSON request body. Every handler in this API expects
# the top-level JSON value to be an object (it calls ``.get(...)``); an array or
# scalar would otherwise raise AttributeError and surface as a 500.
_JSON_BODY_METHODS = {'POST', 'PUT', 'PATCH', 'DELETE'}
_NON_OBJECT_ERROR = 'Request body must be a JSON object'


def reject_non_object_json():
    """Reject JSON request bodies whose top-level value is not an object.

    Registered as a ``before_request`` hook so it runs before any route handler
    parses the body. Returns ``None`` to let valid requests continue.
    """
    if request.method not in _JSON_BODY_METHODS or not request.is_json:
        return None
    data = request.get_json(silent=True)
    if data is None:
        # ``silent=True`` returns None for an empty body (allowed) and for
        # malformed JSON. Only reject malformed JSON bodies, not empty ones.
        if (request.get_data(cache=True, as_text=True) or '').strip():
            return jsonify(error=_NON_OBJECT_ERROR), 400
        return None
    if not isinstance(data, dict):
        return jsonify(error=_NON_OBJECT_ERROR), 400
    return None


def apply_security_headers(response):
    """Attach standard security headers to all API responses."""
    from config import config

    response.headers.setdefault('X-Content-Type-Options', 'nosniff')
    response.headers.setdefault('X-Frame-Options', 'DENY')
    response.headers.setdefault('Referrer-Policy', 'strict-origin-when-cross-origin')
    response.headers.setdefault('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    if request.path.startswith('/api/auth/'):
        response.headers.setdefault('Cache-Control', 'no-store')
    if getattr(config, 'APP_ENV', 'development') == 'production':
        response.headers.setdefault('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
    return response


def register_error_handlers(app) -> None:
    """Register JSON error handlers, security headers, and request validation for the app."""
    app.before_request(reject_non_object_json)
    app.after_request(apply_security_headers)

    @app.errorhandler(404)
    def not_found(_):
        return jsonify(error='Endpoint not found'), 404

    @app.errorhandler(405)
    def method_not_allowed(_):
        return jsonify(error='Method not allowed'), 405

    @app.errorhandler(500)
    def server_error(exc):
        app.logger.exception('Unhandled server error: %s', exc)
        return jsonify(error='Internal server error'), 500

    @app.errorhandler(Exception)
    def unexpected_error(exc):
        from common.auth.user import AuthServiceUnavailable
        if isinstance(exc, AuthServiceUnavailable):
            app.logger.warning('Supabase authentication/profile lookup unavailable: %s', exc)
            return jsonify(error='Authentication service temporarily unavailable'), 503, {'Retry-After': '1'}
        # Werkzeug/Flask HTTP exceptions (400 malformed JSON, 413 too large,
        # 415 wrong content type, ...) are client errors, not server errors.
        # Without this, an empty body sent without a JSON content type was
        # surfaced as a 500 by the catch-all handler.
        if isinstance(exc, HTTPException):
            return jsonify(error=exc.description or exc.name), exc.code or 400
        app.logger.exception('Unhandled server error: %s', exc)
        return jsonify(error='Internal server error'), 500
