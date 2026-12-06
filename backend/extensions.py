"""Central Flask extensions and infrastructure clients."""
from __future__ import annotations

import httpx
from flask import Flask
from flask_cors import CORS
from supabase import Client, create_client

from config import config

app: Flask = Flask(__name__)
app.config['SECRET_KEY'] = config.SECRET_KEY

sb: Client = None  # Service role client (server-side admin operations only)
auth_client: Client = None  # Anon key client (end-user identity operations)


def _force_http1(session: httpx.Client) -> httpx.Client:
    """Clone an httpx session without HTTP/2.

    Supabase's Python client enables HTTP/2 on its shared PostgREST/storage
    sessions. Those sessions are used by Flask's threaded workers, and httpcore's
    HTTP/2 stream table is not safe under that concurrency (``KeyError`` on a
    stream id, or ``Server disconnected``). HTTP/1.1 connection pooling is
    thread-safe and avoids those intermittent 500s.
    """
    replacement = httpx.Client(
        base_url=session.base_url,
        headers=session.headers,
        timeout=session.timeout,
        follow_redirects=session.follow_redirects,
        http2=False,
    )
    session.close()
    return replacement


def _prepare_client(client: Client) -> Client:
    client.postgrest.session = _force_http1(client.postgrest.session)
    storage = client.storage
    if getattr(storage, '_client', None) is not None:
        storage._client = _force_http1(storage._client)
    return client


def init_extensions(flask_app: Flask) -> Flask:
    """Initialize CORS, request limits, and Supabase clients onto the Flask app."""
    flask_app.config['SECRET_KEY'] = config.SECRET_KEY
    if not flask_app.config.get('MAX_CONTENT_LENGTH'):
        flask_app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024
    CORS(
        flask_app,
        resources={r'/api/*': {'origins': [o.strip() for o in config.FRONTEND_ORIGIN.split(',') if o.strip()]}},
        supports_credentials=True,
        expose_headers=['Retry-After'],
    )
    global sb, auth_client
    sb = _prepare_client(create_client(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY))
    auth_client = _prepare_client(create_client(config.SUPABASE_URL, config.SUPABASE_ANON_KEY))
    return flask_app


def create_app() -> Flask:
    """Application factory used by app.py when running the service."""
    return init_extensions(app)
