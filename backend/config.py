"""Application configuration for the IITM BS Mentoring Portal."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / '.env')


@dataclass(frozen=True)
class Config:
    SUPABASE_URL: str
    SUPABASE_ANON_KEY: str
    SUPABASE_SERVICE_ROLE_KEY: str
    SECRET_KEY: str
    FRONTEND_ORIGIN: str
    OPENROUTER_API_KEY: str
    OPENROUTER_MODEL: str
    PORT: int
    FLASK_DEBUG: bool
    APP_ENV: str = 'development'
    GOOGLE_SERVICE_ACCOUNT_FILE: str = ''
    GOOGLE_WORKSPACE_COORDINATOR: str = ''
    GOOGLE_CALENDAR_ID: str = 'primary'

    @classmethod
    def from_env(cls) -> "Config":
        supabase_url = os.getenv('SUPABASE_URL', '').strip()
        if '/rest/v1' in supabase_url:
            supabase_url = supabase_url.split('/rest/v1')[0].rstrip('/')
        return cls(
            SUPABASE_URL=supabase_url,
            SUPABASE_ANON_KEY=os.getenv('SUPABASE_ANON_KEY', '').strip(),
            SUPABASE_SERVICE_ROLE_KEY=os.getenv('SUPABASE_SERVICE_ROLE_KEY', '').strip(),
            SECRET_KEY=os.getenv('SECRET_KEY', 'change-me'),
            FRONTEND_ORIGIN=os.getenv('FRONTEND_ORIGIN', 'http://localhost:5173'),
            OPENROUTER_API_KEY=os.getenv('OPENROUTER_API_KEY', '').strip(),
            OPENROUTER_MODEL=os.getenv('OPENROUTER_MODEL', 'openrouter/free').strip(),
            PORT=int(os.getenv('PORT', 5001)),
            FLASK_DEBUG=os.getenv('FLASK_DEBUG', 'false').lower() == 'true',
            APP_ENV=os.getenv('APP_ENV', 'development').strip().lower(),
            GOOGLE_SERVICE_ACCOUNT_FILE=os.getenv('GOOGLE_SERVICE_ACCOUNT_FILE', '').strip(),
            GOOGLE_WORKSPACE_COORDINATOR=os.getenv('GOOGLE_WORKSPACE_COORDINATOR', '').strip(),
            GOOGLE_CALENDAR_ID=os.getenv('GOOGLE_CALENDAR_ID', 'primary').strip() or 'primary',
        )

    def validate(self) -> None:
        missing = [
            key
            for key in ('SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY')
            if not getattr(self, key)
        ]
        if missing:
            raise RuntimeError(
                f"Required configuration missing: {', '.join(missing)} must be set in backend/.env"
            )
        if self.APP_ENV == 'production':
            if self.FLASK_DEBUG or len(self.SECRET_KEY) < 32 or self.SECRET_KEY == 'replace-with-a-long-random-secret':
                raise RuntimeError('Production requires FLASK_DEBUG=false and a private SECRET_KEY of at least 32 characters')
            origins = [origin.strip() for origin in self.FRONTEND_ORIGIN.split(',') if origin.strip()]
            if not origins or any(not self.is_https_origin(origin) for origin in origins):
                raise RuntimeError('Production FRONTEND_ORIGIN must contain explicit HTTPS origins')
            if self.SUPABASE_ANON_KEY == self.SUPABASE_SERVICE_ROLE_KEY or self.SUPABASE_ANON_KEY.startswith('sb_secret_'):
                raise RuntimeError('Production requires separate Supabase publishable and server keys')

    @staticmethod
    def is_https_origin(origin: str) -> bool:
        try:
            parsed = urlsplit(origin)
            return bool(parsed.scheme == 'https' and parsed.hostname and parsed.netloc == origin.removeprefix('https://')
                        and '*' not in parsed.netloc and not parsed.username and not parsed.password
                        and parsed.port != 0)
        except ValueError:
            return False


config = Config.from_env()
config.validate()
