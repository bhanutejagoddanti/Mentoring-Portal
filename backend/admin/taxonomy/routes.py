"""Preference taxonomy administration using preference_options."""
from __future__ import annotations

from flask import Blueprint, request
from common.middleware.auth import login_required
from common.middleware.role import roles
from common.auth.user import current_user
from common.responses import api_response, error_response
from extensions import sb

bp = Blueprint('admin_taxonomy', __name__)


@bp.get('/preferences/taxonomy')
@login_required
@roles('admin')
def list_preference_options():
    query = sb.table('preference_options').select('*').order('category').order('label')
    if request.args.get('category'):
        query = query.eq('category', request.args['category'])
    if request.args.get('include_inactive') != 'true':
        query = query.eq('is_active', True)
    rows = query.execute().data or []
    return api_response(items=rows, total=len(rows))


@bp.post('/preferences/taxonomy')
@login_required
@roles('admin')
def create_preference_option():
    body = request.get_json(silent=True) or {}
    category = body.get('category'); label = body.get('label'); value = body.get('value')
    if not all(isinstance(x, str) and x.strip() for x in (category, label, value)):
        return error_response('category, label and value are required strings', 400)
    category, label, value = category.strip(), label.strip(), value.strip()
    options = sb.table('preference_options').select('id,label,value').eq('category', category).execute().data or []
    if any((x.get('label') or '').casefold() == label.casefold() or (x.get('value') or '').casefold() == value.casefold() for x in options):
        return error_response('A taxonomy option with this label or value already exists in the category', 409)
    created = sb.table('preference_options').insert({'category': category, 'label': label, 'value': value, 'is_active': True}).execute().data or []
    from common.audit import record_audit
    record_audit(current_user()['id'],'preference_option.created','preference_option',str((created[0] if created else {}).get('id') or ''),{'option_id':str((created[0] if created else {}).get('id') or '')})
    return api_response({'option': created[0] if created else {'category': category, 'label': label, 'value': value, 'is_active': True}}, status=201)


@bp.patch('/preferences/taxonomy/<uuid:option_id>')
@login_required
@roles('admin')
def update_preference_option(option_id):
    body = request.get_json(silent=True) or {}
    if not body or set(body) - {'category', 'label', 'value', 'is_active'}:
        return error_response('Provide category, label, value or is_active only', 400)
    for key in ('category', 'label', 'value'):
        if key in body and (not isinstance(body[key], str) or not body[key].strip()): return error_response(f'{key} must be non-empty', 400)
    if 'is_active' in body and not isinstance(body['is_active'], bool): return error_response('is_active must be boolean', 400)
    old = sb.table('preference_options').select('id').eq('id', str(option_id)).limit(1).execute().data or []
    if not old: return error_response('Preference option not found', 404)
    result = sb.table('preference_options').update(body).eq('id', str(option_id)).execute().data or []
    from common.audit import record_audit
    record_audit(current_user()['id'],'preference_option.updated','preference_option',str(option_id),{'option_id':str(option_id)})
    return api_response({'option': result[0] if result else {**old[0], **body}})
