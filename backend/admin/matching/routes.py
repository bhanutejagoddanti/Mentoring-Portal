"""Admin matching routes (mentor vector indexing, URL prefix /api/mentors)."""
from __future__ import annotations

from flask import Blueprint, request

from common.middleware.role import roles
from common.responses import api_response, error_response
from admin.matching.service import index_mentor, index_mentor_user, index_status, ensure_indexed

bp = Blueprint('admin_matching', __name__)


@bp.get('/index-status')
@roles('admin')
def admin_index_status():
    """Count approved mentors with and without a stored embedding."""
    return api_response(index_status())


@bp.post('/index-all')
@roles('admin')
def admin_index_all():
    """Embed every approved mentor missing a vector (or all with latest_only)."""
    body = request.get_json(silent=True) or {}
    result = ensure_indexed(latest_only=bool(body.get('latest_only')))
    return api_response(result)


@bp.post('/<int:mentor_id>/index')
@roles('admin')
def admin_index_mentor(mentor_id: int):
    """Legacy numeric indexing route (app_state order)."""
    result = index_mentor(mentor_id)
    if result.get('error'):
        return error_response(result['error'], result.get('status', 400))
    return api_response(result)


@bp.post('/<uuid:mentor_id>/index')
@roles('admin')
def admin_index_mentor_user(mentor_id):
    """Re-index one mentor by their user UUID (normalized mentor_profiles)."""
    result = index_mentor_user(str(mentor_id))
    if result.get('error'):
        return error_response(result['error'], result.get('status', 400))
    return api_response(result)
