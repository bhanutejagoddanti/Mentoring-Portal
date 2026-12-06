"""Shared database/state routes (health, terms, state lifecycle)."""
from __future__ import annotations

from flask import Blueprint, request

from common.database.state import get_state, save_state
from common.middleware.auth import login_required
from common.responses import api_response, error_response

bp = Blueprint('common_database', __name__, url_prefix='/api')


@bp.get('/health')
def health():
    """Health check for the backend and frontend integration."""
    from config import config
    return api_response({'status': 'ok', 'openrouter_configured': bool(config.OPENROUTER_API_KEY), 'openrouter_model': config.OPENROUTER_MODEL})


@bp.get('/health/ready')
def health_ready():
    """Readiness probe verifying Supabase database connectivity."""
    from extensions import sb
    try:
        sb.table('academic_terms').select('id').limit(1).execute()
        return api_response({'status': 'ready', 'database': 'ok'})
    except Exception:
        return error_response('Database connectivity check failed', 503)


@bp.get('/terms/current')
@login_required
def current_term():
    """Return the current academic term window."""
    from extensions import sb
    rows = sb.table('academic_terms').select('*').eq('is_active', True).order('start_date', desc=True).limit(1).execute().data or []
    if not rows:
        return api_response({'term': None})
    term = rows[0]
    return api_response({'term': {**term, 'start': term.get('registration_start_date') or term.get('start_date'), 'close': term.get('registration_end_date') or term.get('close_date'), 'end': term.get('end_date'), 'minMeetings': term.get('min_meetings', 3)}})


@bp.get('/state')
@login_required
def read_state_route():
    """Read the full application state."""
    return api_response({key: value for key, value in get_state().items() if key != 'dm_reactions'})


def _preserve_vectors(payload: dict) -> dict:
    """Never let a client full-state sync wipe precomputed RAG vectors/ai_profile.

    If an incoming mentor lacks vector/ai_profile but the stored mentor has them,
    carry the stored values forward (vectors are precomputed; see sessions).
    """
    try:
        existing = get_state()
        stored = {m.get('name'): m for m in existing.get('mentors') or []}
        for m in payload.get('mentors') or []:
            keep = stored.get(m.get('name'))
            if keep and not m.get('vector') and keep.get('vector'):
                m['vector'] = keep['vector']
            if keep and not m.get('ai_profile') and keep.get('ai_profile'):
                m['ai_profile'] = keep['ai_profile']
            if keep and not m.get('profile_indexed_at') and keep.get('profile_indexed_at'):
                m['profile_indexed_at'] = keep['profile_indexed_at']
    except Exception:
        pass
    return payload


@bp.put('/state')
@login_required
def write_state_route():
    """Write the full application state (preserving RAG vectors)."""
    payload = request.get_json()
    if not isinstance(payload, dict):
        return error_response('State must be a JSON object', 400)
    if 'dm_reactions' in payload:
        return error_response('Use the messaging API for reactions', 400)
    current = get_state()
    save_state(_preserve_vectors({**payload, 'dm_reactions': current.get('dm_reactions', [])}))
    return api_response({'message': 'State synchronized with Supabase PostgreSQL'})


@bp.patch('/state')
@login_required
def patch_state_route():
    """Merge a partial state update into the latest stored state.

    The SPA edits a few client-owned keys (profiles, tasks, term settings,
    mentor profile). Sending the whole cached snapshot also re-sends stale
    copies of API-managed collections (messages, reports, tickets, meetings)
    and can erase data written by other endpoints. The client therefore sends
    only the keys it actually changed.
    """
    patch = request.get_json()
    if not isinstance(patch, dict):
        return error_response('State patch must be a JSON object', 400)
    if 'dm_reactions' in patch:
        return error_response('Use the messaging API for reactions', 400)
    state = get_state()
    state.update(patch)
    state = _preserve_vectors(state)
    save_state(state)
    return api_response({key: value for key, value in state.items() if key != 'dm_reactions'})
