"""Google Calendar / Meet provisioning for mentorship sessions.

Uses a Workspace service account with domain-wide delegation
(``GOOGLE_SERVICE_ACCOUNT_FILE`` + ``GOOGLE_WORKSPACE_COORDINATOR``). When the
credentials are absent the service reports 503 instead of breaking scheduling:
the session is still confirmed locally and can be retried later.
"""
from __future__ import annotations

import hashlib
import os
from uuid import uuid4


FALLBACK_MEET_BASE = os.getenv('FALLBACK_MEET_BASE', 'https://meet.jit.si')


def fallback_meet_link(seed: str) -> str:
    """Deterministic, working video room used when Google credentials are absent."""
    room = 'iitm-bs-mentoring-' + hashlib.sha256(str(seed).encode()).hexdigest()[:10]
    return f'{FALLBACK_MEET_BASE.rstrip("/")}/{room}'


class GoogleMeetNotConfigured(Exception):
    """Raised when service-account delegation is not configured."""


def _short(exc) -> str:
    return str(exc)[:200]


class GoogleMeetService:
    SCOPES = ['https://www.googleapis.com/auth/calendar']

    def __init__(self, service_file: str | None = None, coordinator: str | None = None, calendar_id: str | None = None):
        from config import config

        self.service_file = service_file or config.GOOGLE_SERVICE_ACCOUNT_FILE
        self.coordinator = coordinator or config.GOOGLE_WORKSPACE_COORDINATOR
        self.calendar_id = calendar_id or config.GOOGLE_CALENDAR_ID or 'primary'

    @property
    def configured(self) -> bool:
        return bool(self.service_file and self.coordinator and os.path.exists(self.service_file))

    def _service(self):
        if not self.configured:
            raise GoogleMeetNotConfigured('Google Calendar is not configured')
        try:
            from google.oauth2 import service_account
            from googleapiclient.discovery import build
        except ImportError as exc:  # pragma: no cover - dependency guard
            raise GoogleMeetNotConfigured('google-api-python-client is not installed') from exc
        credentials = service_account.Credentials.from_service_account_file(self.service_file, scopes=self.SCOPES)
        delegated = credentials.with_subject(self.coordinator)
        return build('calendar', 'v3', credentials=delegated, cache_discovery=False)

    def create_event(self, *, summary: str, description: str, start_time: str, end_time: str,
                     attendees: list[str], timezone: str = 'UTC') -> dict:
        try:
            service = self._service()
        except GoogleMeetNotConfigured as exc:
            return {'error': str(exc), 'status': 503}
        except Exception as exc:
            return {'error': f'Google Calendar authentication failed: {_short(exc)}', 'status': 503}
        body = {
            'summary': summary,
            'description': description or '',
            'start': {'dateTime': start_time, 'timeZone': timezone},
            'end': {'dateTime': end_time, 'timeZone': timezone},
            'attendees': [{'email': email} for email in attendees if email],
            'conferenceData': {
                'createRequest': {
                    'requestId': uuid4().hex,
                    'conferenceSolutionKey': {'type': 'hangoutsMeet'},
                }
            },
        }
        try:
            event = service.events().insert(
                calendarId=self.calendar_id,
                conferenceDataVersion=1,
                sendUpdates='all',
                body=body,
            ).execute()
        except Exception as exc:
            return {'error': f'Google Calendar could not create the event: {_short(exc)}', 'status': 503}
        return {'meet_link': event.get('hangoutLink'), 'google_event_id': event.get('id')}

    def update_event(self, google_event_id: str, *, start_time: str | None = None,
                     end_time: str | None = None, summary: str | None = None,
                     timezone: str = 'UTC') -> dict:
        if not google_event_id:
            return {'error': 'This session has no Google Calendar event', 'status': 400}
        try:
            service = self._service()
        except GoogleMeetNotConfigured as exc:
            return {'error': str(exc), 'status': 503}
        except Exception as exc:
            return {'error': f'Google Calendar authentication failed: {_short(exc)}', 'status': 503}
        body: dict = {}
        if summary:
            body['summary'] = summary
        if start_time:
            body['start'] = {'dateTime': start_time, 'timeZone': timezone}
        if end_time:
            body['end'] = {'dateTime': end_time, 'timeZone': timezone}
        try:
            event = service.events().patch(
                calendarId=self.calendar_id,
                eventId=google_event_id,
                sendUpdates='all',
                body=body,
            ).execute()
        except Exception as exc:
            return {'error': f'Google Calendar could not update the event: {_short(exc)}', 'status': 503}
        return {'meet_link': event.get('hangoutLink'), 'google_event_id': event.get('id')}

    def delete_event(self, google_event_id: str) -> dict:
        if not google_event_id:
            return {'deleted': False}
        try:
            service = self._service()
        except GoogleMeetNotConfigured as exc:
            return {'error': str(exc), 'status': 503}
        except Exception as exc:
            return {'error': f'Google Calendar authentication failed: {_short(exc)}', 'status': 503}
        try:
            service.events().delete(calendarId=self.calendar_id, eventId=google_event_id, sendUpdates='all').execute()
        except Exception as exc:
            return {'error': f'Google Calendar could not delete the event: {_short(exc)}', 'status': 503}
        return {'deleted': True}
