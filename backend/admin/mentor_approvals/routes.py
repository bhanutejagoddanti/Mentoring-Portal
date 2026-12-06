"""Mentor approval routes (POST /api/admin/mentors/<id>/approve and /review)."""
from __future__ import annotations

from flask import Blueprint, request

from common.auth.user import current_user
from common.middleware.auth import login_required
from common.middleware.role import roles
from common.responses import api_response, error_response
from admin.mentor_approvals.service import approve_mentor, review_mentor

bp = Blueprint('admin_mentor_approvals', __name__)


@bp.post('/mentors/<int:mentor_id>/approve')
@roles('admin')
def approve_mentor_route(mentor_id: int):
    """Approve a mentor (indexing remains an explicit admin action)."""
    result = approve_mentor(mentor_id)
    if result.get('error'):
        return error_response('Mentor not found', 404)
    return api_response(result)


@bp.post('/mentors/<uuid:mentor_id>/review')
@login_required
@roles('admin')
def review_mentor_route(mentor_id):
    """Approve or reject a mentor application with an optional/required comment."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return error_response('Provide a review payload', 400)
    action = body.get('action')
    raw_comment = body.get('comment')
    if raw_comment is not None and not isinstance(raw_comment, str):
        return error_response('comment must be text', 400)
    comment = (raw_comment or '').strip()
    if action not in ('approve', 'reject'):
        return error_response('action must be approve or reject', 400)
    if action == 'reject' and len(comment) < 10:
        return error_response('A rejection comment of at least 10 characters is required', 400)
    result = review_mentor(str(mentor_id), current_user(), action, comment or None)
    if result.get('error'):
        return error_response(result['error'], result.get('status', 400))
    return api_response(result)
