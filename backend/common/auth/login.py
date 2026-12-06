"""Supabase authentication with authoritative user_profiles authorization."""
from __future__ import annotations

from flask import Blueprint, request
from extensions import auth_client, sb
from common.auth.user import invalid_credentials
from common.middleware.rate_limit import rate_limit
from common.responses import api_response, error_response

bp = Blueprint('auth_login', __name__)


@bp.post('/login')
@rate_limit(10, 60, scope='auth_login')
def login():
    data = request.get_json(silent=True) or {}
    email = (data.get('email') or '').strip().lower()
    password = data.get('password') or ''
    if not email or not password:
        return error_response('Email and password are required',400)
    try:
        res=auth_client.auth.sign_in_with_password({'email':email,'password':password})
    except Exception as exc:
        if invalid_credentials(exc):
            return error_response('Incorrect email or password. Please verify your credentials.',401)
        return error_response('Authentication service is temporarily unavailable',503)
    au=res.user
    try:
        rows=sb.table('user_profiles').select('*').eq('id',au.id).limit(1).execute().data or []
    except Exception:
        return error_response('Profile service is temporarily unavailable',503)
    if not rows:
        try: auth_client.auth.sign_out(res.session.access_token)
        except Exception: pass
        return error_response('Account profile is not provisioned. Contact the IIC administrator.',403)
    profile=rows[0]
    if not profile.get('active',False): return error_response('This account has been deactivated. Please contact the IIC Admin.',403)
    if profile.get('role') not in {'student','mentor','admin'}: return error_response('Account role is not valid',403)
    if profile['role']=='mentor' and not profile.get('approved',False): return error_response('Your mentor registration is pending IIC Admin approval.',403)
    extra={}
    table={'student':'student_profiles','mentor':'mentor_profiles','admin':'admin_profiles'}.get(profile['role'])
    if table:
        try:
            role_rows=sb.table(table).select('*').eq('user_id',au.id).limit(1).execute().data or []
            extra[f"{profile['role']}_profile"]=role_rows[0] if role_rows else None
        except Exception:
            return error_response('Profile service is temporarily unavailable',503)
    user={'id':au.id,'name':profile['name'],'email':profile['email'],'role':profile['role'],'approved':profile['approved'],'active':profile['active'],**extra}
    return api_response({'access_token':res.session.access_token,'refresh_token':res.session.refresh_token,'user':user})
