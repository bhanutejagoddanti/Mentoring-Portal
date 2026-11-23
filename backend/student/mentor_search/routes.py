"""Student mentor search routes (AI semantic search + catalogue + filters)."""
from __future__ import annotations

from flask import Blueprint, request

from common.auth.user import current_user
from common.middleware.auth import login_required
from common.responses import api_response
from student.mentor_search.service import catalogue, filter_options, semantic_search

bp = Blueprint('student_mentor_search', __name__)


@bp.get('')
@login_required
def list_mentor_catalog():
    """List approved mentors (student dashboard browser)."""
    filters = {k: request.args.get(k) for k in ('field', 'industry', 'role', 'mode') if request.args.get(k)}
    if request.args.get('available') is not None:
        filters['available'] = request.args.get('available', '').lower() in ('1', 'true', 'yes')
    items = catalogue(query=request.args.get('q', ''), filters=filters)
    try:
        page = max(1, int(request.args.get('page', 1)))
        page_size = min(100, max(1, int(request.args.get('page_size', 20))))
    except ValueError:
        return api_response(error='page and page_size must be integers', status=400)
    total = len(items)
    return api_response(items=items[(page - 1) * page_size:page * page_size], total=total, page=page, page_size=page_size)


@bp.get('/filter-options')
@login_required
def mentor_filter_options():
    """Filter options for student discovery."""
    options = filter_options()
    return api_response(fields=options['fields'], industries=options['industries'], modes=options['modes'])


@bp.post('/search')
@login_required
def mentor_search():
    """AI semantic mentor search (RAG: pgvector/cosine over precomputed vectors, top 5)."""
    data = request.get_json() or {}
    query = (data.get('query') or '').strip()
    filters = data.get('filters') or {}
    # Support flat filter fields as well as nested filters.
    for k in ('field', 'industry', 'mode'):
        if data.get(k) and k not in filters:
            filters[k] = data.get(k)
    limit = int(data.get('limit') or 5)
    limit = max(1, min(5, limit))
    try:
        user = current_user()
    except Exception:
        user = None
    result = semantic_search(query=query, filters=filters, limit=limit, user=user)
    return api_response(result)


@bp.get('/recommendations')
@login_required
def mentor_recommendations():
    """Semantic recommendations from the same normalized mentor candidate set."""
    user = current_user()
    query = (request.args.get('q') or '').strip()
    filters = {k: request.args.get(k) for k in ('field', 'industry', 'role', 'mode') if request.args.get(k)}
    try:
        limit = min(5, max(1, int(request.args.get('limit', 5))))
    except ValueError:
        return api_response(error='limit must be an integer', status=400)
    result = semantic_search(query=query, filters=filters, limit=limit, user=user)
    return api_response(result)
