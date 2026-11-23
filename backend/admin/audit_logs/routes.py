"""Read-only, paginated administrative audit log viewer."""
from __future__ import annotations

from flask import Blueprint, request
from common.middleware.auth import login_required
from common.middleware.role import roles
from common.responses import api_response, error_response
from extensions import sb

bp = Blueprint('admin_audit_logs', __name__)


@bp.get('/audit-logs')
@login_required
@roles('admin')
def list_audit_logs():
    try:
        page = max(1, int(request.args.get('page', 1)))
        size = min(100, max(1, int(request.args.get('page_size', 20))))
    except ValueError:
        return error_response('page and page_size must be integers', 400)
    query = sb.table('audit_logs').select('*, actor:user_profiles!audit_logs_actor_id_fkey(id,name,email,role)', count='exact')
    for key in ('actor_id', 'action', 'entity_type', 'entity_id'):
        if request.args.get(key): query = query.eq(key, request.args[key])
    if request.args.get('from'): query = query.gte('created_at', request.args['from'])
    if request.args.get('to'): query = query.lte('created_at', request.args['to'])
    result = query.order('created_at', desc=True).range((page - 1) * size, page * size - 1).execute()
    return api_response(items=result.data or [], pagination={'page': page, 'page_size': size, 'total': result.count or 0})
