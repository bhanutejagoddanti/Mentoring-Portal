"""Admin user management routes (POST /api/admin/users/<id>/status)."""
from __future__ import annotations

from flask import Blueprint, request

from common.middleware.role import roles
from common.responses import api_response, error_response
from common.middleware.auth import login_required
from common.auth.user import current_user
from admin.users.service import set_account_active, user_profile_detail
from extensions import sb

bp = Blueprint('admin_users', __name__)


@bp.get('/users/<uuid:user_id>/profile')
@login_required
@roles('admin')
def admin_user_profile(user_id):
    """Complete profile payload for the admin inspection drawer."""
    detail = user_profile_detail(str(user_id))
    if not detail:
        return error_response('User not found', 404)
    return api_response(detail)


@bp.get('/users')
@login_required
@roles('admin')
def list_admin_users():
    query=sb.table('user_profiles').select('id,name,email,role,active,approved',count='exact')
    role=request.args.get('role')
    if role in {'student','mentor','admin'}: query=query.eq('role',role)
    if request.args.get('q'): query=query.ilike('name',f"%{request.args['q']}%")
    try: page=max(1,int(request.args.get('page',1))); size=min(100,max(1,int(request.args.get('page_size',50))))
    except ValueError: return error_response('page and page_size must be integers',400)
    result=query.order('name').range((page-1)*size,page*size-1).execute()
    items=result.data or []
    for item in items:
        table={'student':'student_profiles','mentor':'mentor_profiles','admin':'admin_profiles'}.get(item.get('role'))
        if table:
            profile=sb.table(table).select('*').eq('user_id',item['id']).limit(1).execute().data or []
            item[f"{item['role']}_profile"]=profile[0] if profile else None
            if item.get('role')=='mentor' and profile:
                item.update({k:profile[0].get(k) for k in ('title','field','industry','mode','slots','available','bio','background','linkedin')})
            if item.get('role')=='student' and profile:
                item.update({k:profile[0].get(k) for k in ('program','level','goals','interests')})
    return api_response(items=items,pagination={'page':page,'page_size':size,'total':result.count or 0})


@bp.post('/users/<string:int_or_email>/status')
@roles('admin')
def toggle_user_status(int_or_email):
    """Activate or deactivate a user account."""
    return api_response(set_account_active(int_or_email, (request.get_json() or {}).get('active', True)))


@bp.patch('/users/<uuid:user_id>/status')
@login_required
@roles('admin')
def update_user_status(user_id):
    body = request.get_json(silent=True) or {}
    if not isinstance(body.get('active'), bool):
        return error_response('active must be a boolean', 400)
    result = set_account_active(str(user_id), body['active'])
    if not result.get('matched'):
        return error_response('User not found', 404)
    from common.audit import record_audit
    record_audit(current_user()['id'],'user.status.updated','user',str(user_id),{'active':body['active'],'reason':body.get('reason')})
    return api_response({'user': result})
