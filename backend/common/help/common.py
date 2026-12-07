"""Shared help-domain helpers (single responsibility: statuses + ownership)."""
from __future__ import annotations

# Canonical help-desk lifecycle. "Waiting on Requester" is the standard
# pending-customer state used by ticketing systems (Zendesk calls it Pending).
OPEN = 'Open'
IN_PROGRESS = 'In Progress'
WAITING_ON_REQUESTER = 'Waiting on Requester'
RESOLVED = 'Resolved'
CLOSED = 'Closed'

ALLOWED_STATUSES = [OPEN, IN_PROGRESS, WAITING_ON_REQUESTER, RESOLVED, CLOSED]

# Only forward/backward transitions that make sense for a support ticket.
STATUS_TRANSITIONS = {
    OPEN: {IN_PROGRESS, WAITING_ON_REQUESTER, RESOLVED, CLOSED},
    IN_PROGRESS: {OPEN, WAITING_ON_REQUESTER, RESOLVED, CLOSED},
    WAITING_ON_REQUESTER: {OPEN, IN_PROGRESS, RESOLVED, CLOSED},
    RESOLVED: {OPEN, IN_PROGRESS, CLOSED},
    CLOSED: {OPEN},
}

# Statuses that still need work from the support team / requester.
ACTIVE_STATUSES = {OPEN, IN_PROGRESS, WAITING_ON_REQUESTER}

# The live database constraint historically allowed only four values. To stay
# compatible until migration 009 is applied, "Waiting on Requester" is stored as
# "In Progress" + decision "More Information Requested" and derived on read.
LEGACY_STATUS_MAP = {
    'Submitted': OPEN,
    'Under Review': IN_PROGRESS,
    'Additional Information Required': WAITING_ON_REQUESTER,
    'Approved': RESOLVED,
    'Rejected': CLOSED,
}

# Canonical status -> (stored status, stored decision)
STORAGE_STATUS = {
    OPEN: (OPEN, None),
    IN_PROGRESS: (IN_PROGRESS, 'In Progress'),
    WAITING_ON_REQUESTER: (IN_PROGRESS, 'More Information Requested'),
    RESOLVED: (RESOLVED, 'Resolved'),
    CLOSED: (CLOSED, 'Closed'),
}


def display_status(ticket: dict | None) -> str:
    """Resolve the canonical status shown to users from the stored row."""
    ticket = ticket or {}
    stored = ticket.get('status') or OPEN
    stored = LEGACY_STATUS_MAP.get(stored, stored)
    if stored == IN_PROGRESS and str(ticket.get('decision') or '').strip().lower() == 'more information requested':
        return WAITING_ON_REQUESTER
    return stored


def now_iso() -> str:
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).isoformat()


def is_own(ticket: dict, user) -> bool:
    if not user:
        return False
    names = {ticket.get('name'), ticket.get('user_name')}
    ids = {ticket.get('user_id')}
    return user.get('name') in names or (user.get('id') in ids if user.get('id') else False)


def find_ticket(tickets: list, ticket_id: int):
    return next((t for t in tickets or [] if int(t.get('id', -1)) == int(ticket_id)), None)
