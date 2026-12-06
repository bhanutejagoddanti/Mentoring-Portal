"""Unified availability: weekly windows minus formal meetings and ad-hoc sessions.

Both tiers are queried for a mentor so a quick chat can never double-book a
term mentorship meeting (and vice versa). All times are UTC.
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone

DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
DEFAULT_AVAILABILITY = {
    'mon': [['04:00', '12:00']],
    'tue': [['04:00', '12:00']],
    'wed': [['04:00', '12:00']],
    'thu': [['04:00', '12:00']],
    'fri': [['04:00', '12:00']],
}
# Statuses that no longer occupy a slot. Everything else is treated as busy.
FREE_STATUSES = {'cancelled', 'Cancelled', 'completed', 'Completed', 'NoShow', 'declined'}


def as_dt(value) -> datetime | None:
    """Parse an ISO timestamp (or datetime) into an aware UTC datetime."""
    if isinstance(value, datetime):
        dt = value
    elif value:
        try:
            dt = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
        except (TypeError, ValueError):
            return None
    else:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def parse_hm(value) -> time:
    parts = str(value).split(':')
    if len(parts) != 2:
        raise ValueError('Time must use HH:MM')
    hour, minute = int(parts[0]), int(parts[1])
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        raise ValueError('Time must use HH:MM')
    return time(hour, minute)


def load_availability(mentor_id: str) -> dict:
    """Weekly windows from mentor_settings, falling back to the default grid."""
    try:
        from extensions import sb
        rows = sb.table('mentor_settings').select('weekly_availability').eq('mentor_id', mentor_id).limit(1).execute().data or []
        if rows and isinstance(rows[0].get('weekly_availability'), dict) and rows[0]['weekly_availability']:
            return rows[0]['weekly_availability']
    except Exception:
        pass
    return DEFAULT_AVAILABILITY


def _windows(availability: dict, day: date) -> list[tuple[datetime, datetime]]:
    ranges = (availability or {}).get(DAY_KEYS[day.weekday()]) or []
    windows = []
    for item in ranges:
        try:
            start, end = parse_hm(item[0]), parse_hm(item[1])
        except (ValueError, TypeError, IndexError):
            continue
        if end <= start:
            continue
        windows.append((datetime.combine(day, start, tzinfo=timezone.utc), datetime.combine(day, end, tzinfo=timezone.utc)))
    return windows


def _mentorship_ids(mentor_id: str) -> list[str]:
    try:
        from extensions import sb
        return [row['id'] for row in (sb.table('mentorships').select('id').eq('mentor_id', mentor_id).execute().data or [])]
    except Exception:
        return []


def busy_ranges(mentor_id: str, window_start: datetime, window_end: datetime) -> list[tuple]:
    """Return (start, end, id, kind) busy ranges across both tiers."""
    from extensions import sb
    busy = []
    mentorship_ids = _mentorship_ids(mentor_id)
    if mentorship_ids:
        try:
            rows = (
                sb.table('meetings').select('*')
                .in_('mentorship_id', mentorship_ids)
                .gte('scheduled_at', window_start.isoformat())
                .lt('scheduled_at', window_end.isoformat())
                .execute().data or []
            )
        except Exception:
            rows = []
        for row in rows:
            if str(row.get('status') or '') in FREE_STATUSES:
                continue
            start = as_dt(row.get('start_time') or row.get('scheduled_at'))
            if not start:
                continue
            end = as_dt(row.get('end_time')) or start + timedelta(minutes=int(row.get('duration_minutes') or 30))
            busy.append((start, end, row.get('id'), 'meeting'))
    try:
        rows = (
            sb.table('ad_hoc_sessions').select('id,start_time,end_time,status')
            .eq('mentor_id', mentor_id)
            .gte('start_time', window_start.isoformat())
            .lt('start_time', window_end.isoformat())
            .execute().data or []
        )
    except Exception:
        rows = []
    for row in rows:
        if row.get('status') not in ('pending', 'confirmed'):
            continue
        start, end = as_dt(row.get('start_time')), as_dt(row.get('end_time'))
        if start and end:
            busy.append((start, end, row.get('id'), 'session'))
    return busy


def is_slot_free(mentor_id: str, start, end, exclude_meeting_id: str | None = None,
                 exclude_session_id: str | None = None) -> bool:
    start, end = as_dt(start), as_dt(end)
    if not start or not end or end <= start:
        return False
    for busy_start, busy_end, busy_id, kind in busy_ranges(mentor_id, start - timedelta(days=1), end + timedelta(days=1)):
        if kind == 'meeting' and exclude_meeting_id and str(busy_id) == str(exclude_meeting_id):
            continue
        if kind == 'session' and exclude_session_id and str(busy_id) == str(exclude_session_id):
            continue
        if start < busy_end and end > busy_start:
            return False
    return True


def available_slots(mentor_id: str, day: date, duration_minutes: int = 30,
                    step_minutes: int = 30, now: datetime | None = None) -> list[dict]:
    """Open UTC slots for one day inside the mentor's weekly availability."""
    now = now or datetime.now(timezone.utc)
    if isinstance(day, datetime):
        day = day.date()
    if not isinstance(day, date):
        day = date.fromisoformat(str(day))
    windows = _windows(load_availability(mentor_id), day)
    if not windows:
        return []
    day_start = datetime.combine(day, time(0, 0), tzinfo=timezone.utc)
    busy = busy_ranges(mentor_id, day_start, day_start + timedelta(days=2))
    slots = []
    for window_start, window_end in windows:
        cursor = window_start
        while cursor + timedelta(minutes=duration_minutes) <= window_end:
            end = cursor + timedelta(minutes=duration_minutes)
            overlaps = any(cursor < b_end and end > b_start for b_start, b_end, _, _ in busy)
            if cursor >= now and not overlaps:
                slots.append({'start': cursor.isoformat(), 'end': end.isoformat()})
            cursor += timedelta(minutes=step_minutes)
    return slots[:60]
