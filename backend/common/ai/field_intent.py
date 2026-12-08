"""Deterministic mentor-field intent detection for student search.

This deliberately runs without an LLM or embedding call so `/find` still
understands common domain words when the AI provider is unavailable.
"""
from __future__ import annotations

import re

# Order matters: specialist/role phrases are checked before the broader
# "software" bucket so "software tester" and "full stack developer" win.
CANONICAL_MENTOR_FIELDS = ('Software Engineer', 'ML Engineer', 'AI Engineer', 'Tester', 'Full Stack')

FIELD_PATTERNS = (
    ('Full Stack', (
        r'\bfull[\s-]?stack\b',
        r'\bmern\b',
        r'\bmean[\s-]?stack\b',
    )),
    ('Tester', (
        r'\btester\b',
        r'\btesting\b',
        r'\bqa\b',
        r'\bquality assurance\b',
        r'\bsdet\b',
        r'\bautomation test(?:er|ing)\b',
        r'\bmanual test(?:er|ing)\b',
    )),
    ('ML Engineer', (
        r'\bml\b',
        r'\bmachine learning\b',
        r'\bmlops\b',
        r'\bdata scien(?:ce|tist)\b',
        r'\bdeep learning\b',
        r'\bcomputer vision\b',
    )),
    ('AI Engineer', (
        r'\bai\b',
        r'\bartificial intelligence\b',
        r'\bgen(?:erative)?[\s-]?ai\b',
        r'\bllms?\b',
        r'\brag\b',
        r'\bnlp\b',
    )),
    ('Software Engineer', (
        r'\bsoftware\b',
        r'\bsde\b',
        r'\bswe\b',
        r'\bbackend\b',
        r'\bfrontend\b',
        r'\bdevops\b',
        r'\bsite reliability\b',
    )),
)


def is_canonical_mentor_field(field: str) -> bool:
    """Return True only for the five student-facing mentor domains."""
    return str(field or '').strip().lower() in {
        item.lower() for item in CANONICAL_MENTOR_FIELDS
    }


def detect_field_intent(query: str) -> str:
    """Return a canonical mentor field for a query, or an empty string."""
    text = (query or '').strip().lower()
    if not text:
        return ''
    for field, patterns in FIELD_PATTERNS:
        if any(re.search(pattern, text) for pattern in patterns):
            return field
    return ''
