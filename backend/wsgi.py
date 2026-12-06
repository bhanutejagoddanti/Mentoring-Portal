"""Production WSGI entrypoint for Gunicorn / uWSGI / Waitress."""
from __future__ import annotations

from app import app

__all__ = ['app']
