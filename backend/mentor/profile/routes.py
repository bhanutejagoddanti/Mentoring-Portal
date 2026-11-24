from flask import Blueprint, request

from common.auth.user import current_user
from common.middleware.auth import login_required
from common.middleware.role import roles
from common.responses import api_response, error_response
from mentor.profile.service import read_profile, save_profile

bp = Blueprint('mentor_profile', __name__, url_prefix='/api/mentors/me/profile')


@bp.get('')
@login_required
@roles('mentor')
def get_profile():
    profile = read_profile(current_user()['id'])
    if not profile:
        return error_response('Mentor profile not found', 404)
    return api_response(profile=profile)


@bp.patch('')
@login_required
@roles('mentor')
def update_profile():
    profile, error = save_profile(current_user()['id'], request.get_json(silent=True))
    if error:
        return error_response(*error)
    return api_response(profile=profile)
