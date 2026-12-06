"""Mentor approval service (verify + approve + auto-index for RAG)."""
from __future__ import annotations

from common.ai import analyze_and_index_mentor
from common.database.state import get_state, save_state


def review_mentor(mentor_user_id: str, admin: dict, action: str, comment: str | None = None) -> dict:
    """Approve or reject a mentor application and keep every representation in sync."""
    from datetime import datetime, timezone
    from extensions import sb

    rows = sb.table('mentor_profiles').select('*').eq('user_id', str(mentor_user_id)).limit(1).execute().data or []
    if not rows:
        return {'error': 'Mentor not found', 'status': 404}
    profile = rows[0]
    approved = action == 'approve'
    now = datetime.now(timezone.utc).isoformat()
    changes = {
        'approval_status': 'approved' if approved else 'rejected',
        'reviewed_by': admin['id'],
        'reviewed_at': now,
        'rejection_comment': None if approved else comment,
    }
    try:
        updated = sb.table('mentor_profiles').update(changes).eq('id', profile['id']).execute().data or []
    except Exception:
        return {'error': 'Mentor review could not be saved. Apply migration 008 and retry.', 'status': 503}
    try:
        user_changes = {'approved': approved}
        if approved:
            user_changes['active'] = True
        sb.table('user_profiles').update(user_changes).eq('id', str(mentor_user_id)).execute()
    except Exception:
        pass
    try:
        state = get_state()
        mentor = next((m for m in state.get('mentors') or [] if str(m.get('user_id')) == str(mentor_user_id) or str(m.get('id')) == str(mentor_user_id)), None)
        if mentor:
            mentor['approved'] = approved
            mentor['active'] = True
            mentor['approval_status'] = changes['approval_status']
            if not approved:
                mentor['rejection_comment'] = comment
            save_state(state)
    except Exception:
        pass
    try:
        from common.audit import record_audit
        record_audit(admin['id'], 'mentor.approved' if approved else 'mentor.rejected', 'mentor', str(mentor_user_id), {'decision': action, 'status': changes['approval_status']})
    except Exception:
        pass
    try:
        from common.notifications.service import create_notification
        create_notification(
            user_id=str(mentor_user_id),
            notification_type='system',
            title='Mentor application approved' if approved else 'Mentor application rejected',
            body='Your mentor profile is approved. You can now sign in.' if approved else f'Your mentor application was rejected. Reason: {comment}',
            link='/profile',
        )
    except Exception:
        pass
    user_row = (sb.table('user_profiles').select('*').eq('id', str(mentor_user_id)).limit(1).execute().data or [{}])[0]
    return {'action': action, 'mentor': {**user_row, 'mentor_profile': updated[0] if updated else {**profile, **changes}}}


def approve_mentor(mentor_id: int) -> dict:
    """Approve a mentor and immediately analyze + embed their profile.

    Indexing is best-effort: approval succeeds even if the LLM/embeddings
    call fails, but the result reports has_embedding so the admin can
    re-index explicitly via POST /api/mentors/<id>/index.
    """
    state = get_state()
    mentor = next((m for m in state.get('mentors') or [] if int(m.get('id', -1)) == int(mentor_id)), None)
    if not mentor:
        return {'error': 'Mentor not found', 'status': 404}
    mentor['approved'] = True
    mentor['active'] = True
    # Sync the auth profile so the mentor can actually log in (login gate reads user_profiles).
    if mentor.get('user_id'):
        try:
            from extensions import sb
            sb.table('user_profiles').update({'approved': True, 'active': True}).eq('id', mentor['user_id']).execute()
        except Exception as exc:
            try:
                from flask import current_app
                current_app.logger.warning('user_profiles approve sync notice: %s', exc)
            except Exception:
                pass
    indexed: dict = {}
    try:
        indexed = analyze_and_index_mentor(mentor)
    except Exception as exc:  # never block approval on AI outage
        try:
            from flask import current_app
            current_app.logger.warning('Approval indexing deferred for mentor %s: %s', mentor_id, exc)
        except Exception:
            pass
        indexed = {'indexed': False, 'has_embedding': False, 'error': str(exc)[:300]}
    save_state(state)
    return {'status': 'approved', 'mentor': mentor, 'indexing': indexed}
