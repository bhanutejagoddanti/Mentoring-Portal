"""Semantic retrieval + ranking + explanation (RAG search core).

- Embeds the student query ONCE per search (never re-embeds mentors).
- Prefers pgvector when available, then cosine over stored vectors,
  then keyword overlap.
- Applies eligibility + capacity + user filters before ranking.
- Builds a meaningful reason from ai_profile overlap + score.
"""
from __future__ import annotations

import re
import json

from flask import current_app

from common.ai.embeddings import embed_query, valid_embedding
from common.ai.vector_store import pgvector_top, log_search
from common.ai.matching import cosine_similarity


def _words(query: str) -> set[str]:
    return {w for w in re.findall(r'[a-z0-9+#.]+', (query or '').lower()) if len(w) > 2}


def _assigned_counts() -> dict[str, int]:
    state = get_state()
    counts: dict[str, int] = {}
    for r in state.get('requests') or []:
        if r.get('status') == 'Accepted':
            counts[r.get('mentor')] = counts.get(r.get('mentor'), 0) + 1
    return counts


def is_eligible(mentor: dict, assigned: int) -> bool:
    """Eligibility + capacity gate."""
    if not mentor.get('approved') or not mentor.get('active', True):
        return False
    if mentor.get('available') is False:
        return False
    slots = mentor.get('slots')
    try:
        return int(slots or 0) > int(assigned or 0)
    except Exception:
        return False


def _pass_filters(mentor: dict, filters: dict) -> bool:
    field = filters.get('field') or ''
    industry = filters.get('industry') or ''
    mode = filters.get('mode') or ''
    if field and str(mentor.get('field') or '').lower() != str(field).lower():
        return False
    if industry and str(mentor.get('industry') or '').lower() != str(industry).lower():
        return False
    if mode and str(mentor.get('mode') or '').lower() != str(mode).lower():
        return False
    return True


def build_reason(mentor: dict, query: str, score: float = 0.0, method: str = "") -> str:
    """Short, natural student-facing reason grounded in actual profile data.

    Scores/methods stay internal (ranking only); never surfaced in the text.
    """
    qwords = _words(query)
    ai = mentor.get('ai_profile') or {}
    why_bits: list[str] = []
    for key, label in [('skills', 'skills'), ('mentoring_topics', 'topics they mentor on'), ('career_paths', 'career experience')]:
        terms = ai.get(key) or []
        hits = [str(t).strip() for t in terms if any(w in str(t).lower() for w in qwords)]
        if hits:
            why_bits.append(f"{label}: {', '.join(hits[:3])}")
    field = str(mentor.get('field') or '').strip()
    industry = str(mentor.get('industry') or '').strip()
    if field and field.lower() in (query or '').lower():
        why_bits.append(f"works in {field}")
    if industry and industry.lower() in (query or '').lower():
        why_bits.append(f"{industry} industry experience")
    if why_bits:
        return f"Great fit for what you're looking for — {'; '.join(why_bits)}."
    summary = str(ai.get('summary') or mentor.get('bio') or '').strip()
    if summary:
        return summary[:220]
    bits = [b for b in [field, industry, mentor.get('title') or mentor.get('role') or ''] if b]
    return f"A {bits[0]} professional" + (f" in {bits[1]}" if len(bits) > 1 else "") + " who can guide your next steps." if bits else "An approved mentor who can guide your next steps."


def _strip_vector(mentor: dict) -> dict:
    out = dict(mentor)
    out.pop('vector', None)
    return out


def _cosine_scores(query_vector, candidate_ids):
    from extensions import sb

    try:
        rows = sb.table('mentor_vectors').select('mentor_id,embedding').in_('mentor_id', candidate_ids).execute().data or []
    except Exception as exc:
        current_app.logger.warning('Stored mentor vectors unavailable: %s', exc)
        return []
    scores = []
    for row in rows:
        vector = row.get('embedding')
        try:
            vector = json.loads(vector) if isinstance(vector, str) else vector
        except ValueError:
            continue
        if valid_embedding(vector):
            scores.append({'mentor_id': str(row['mentor_id']), 'similarity': cosine_similarity(query_vector, vector)})
    return scores


def semantic_search(query: str, filters: dict | None = None, limit: int = 5, user: dict | None = None) -> dict:
    """Return top mentors for a student query (max 5 recommended)."""
    filters = filters or {}
    limit = max(1, min(5, int(limit or 5)))
    from student.mentor_search.service import _normalized_mentors
    eligible = [mentor for mentor in _normalized_mentors(filters) if mentor['is_available']]
    q = (query or '').strip()
    qvec = embed_query(q) if q and eligible else None
    items = []
    candidates = {str(mentor['mentor_profile_id']): mentor for mentor in eligible}
    if valid_embedding(qvec) and candidates:
        ids = list(candidates)
        scores = pgvector_top(qvec, ids, limit) or _cosine_scores(qvec, ids)
        for row in scores:
            mentor = candidates.get(str(row['mentor_id']))
            if mentor:
                items.append({'mentor': _strip_vector(mentor), '_score': float(row['similarity'])})
    if not items:
        qwords = _words(q)
        for mentor in eligible:
            hay = ' '.join(str(mentor.get(k) or '') for k in ('field', 'industry', 'role', 'title', 'bio', 'background'))
            hay += ' ' + ' '.join(str(x.get('skill') or '') for x in mentor.get('expertise', []))
            hay += ' ' + ' '.join(str(x) for x in (mentor.get('ai_profile') or {}).get('skills', []))
            hits = sum(1 for word in qwords if word in hay.lower())
            items.append({'mentor': _strip_vector(mentor), '_score': hits / max(1, len(qwords)) if qwords else 0.0})
    items.sort(key=lambda item: (-item['_score'], str(item['mentor']['mentor_profile_id'])))
    items = items[:limit]
    for item in items:
        item['reason'] = build_reason(item['mentor'], q, item['_score'])
        item['match_explanation'] = item['reason']
        item.pop('_score', None)
    log_search(q, filters, len(items), student_id=(user or {}).get('id') if user else None)
    return {'items': items, 'total': len(items)}
