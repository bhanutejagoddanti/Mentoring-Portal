"""Register a student or mentor and provision normalized profile rows."""
from __future__ import annotations

from flask import Blueprint, request

from extensions import sb
from common.middleware.rate_limit import rate_limit
from common.responses import api_response, error_response

bp = Blueprint('auth_register', __name__)


@bp.post('/register')
@rate_limit(10, 60, scope='auth_register')
def register():
    data = request.get_json(silent=True) or {}
    role = data.get('role')
    if role not in ('student', 'mentor'):
        return error_response('Role must be student or mentor', 400)
    name = (data.get('name') or '').strip()
    email = (data.get('email') or '').strip().lower()
    password = data.get('password') or ''
    if not name or not email or len(password) < 8:
        return error_response('Full name, valid email, and password of at least 8 characters are required.', 400)
    if '@' not in email or len(email) > 320:
        return error_response('A valid email address is required', 400)
    slots = 2
    if role == 'mentor':
        try: slots = int(data.get('slots') or 2)
        except (TypeError, ValueError): return error_response('slots must be an integer', 400)
        if not 1 <= slots <= 100: return error_response('slots must be between 1 and 100', 400)
    interests = data.get('interests') or []
    if role == 'student' and (not isinstance(interests, list) or not all(isinstance(x, str) for x in interests)):
        return error_response('interests must be an array of strings', 400)
    try:
        created = sb.auth.admin.create_user({
            'email': email,
            'password': password,
            'email_confirm': True,
            # Application roles are stored only in server-controlled user_profiles.
            'user_metadata': {'name': name},
        })
    except Exception:
        return error_response('Unable to create account. Check the email and try again.', 409)
    au = created.user
    approved = role == 'student'
    try:
        sb.table('user_profiles').insert({'id': au.id, 'email': email, 'name': name, 'role': role, 'approved': approved, 'active': True}).execute()
        if role == 'student':
            sb.table('student_profiles').insert({
                'user_id': au.id,
                'program': data.get('program') or 'BS Data Science',
                'level': data.get('level') or 'Level 1',
                'goals': data.get('goals') or '',
                'interests': interests,
            }).execute()
        else:
            sb.table('mentor_profiles').insert({
                'user_id': au.id,
                'title': data.get('job') or '', 'role': data.get('job') or '',
                'field': data.get('field') or '', 'industry': data.get('industry') or '',
                'mode': data.get('mode') or 'Online', 'slots': slots,
                'bio': data.get('background') or '', 'background': data.get('background') or '',
                'linkedin': data.get('linkedin') or '', 'available': True,
            }).execute()
    except Exception:
        # Roll back the newly-created auth identity if database provisioning fails.
        try: sb.auth.admin.delete_user(au.id)
        except Exception: pass
        return error_response('Account provisioning failed. Please retry.', 503)
    return api_response({
        'message': f'{role.capitalize()} registration submitted successfully. Mentor accounts await IIC Admin approval.',
        'user': {'id': au.id, 'email': email, 'name': name, 'role': role, 'approved': approved, 'active': True},
    }, status=201)
