# M4 Checklist Status

Real-browser QA run: **2026-12-03** (see `M4_FINAL_BROWSER_TEST_REPORT.md` / `.docx`).  
Statuses use only: **PASS, FIXED, FAIL, PARTIAL, BLOCKED, NOT TESTED**.  
**Milestone status: INCOMPLETE** — item 9 remains BLOCKED (genuine participant feedback pending). Item 7 is resolved via migration 005 (approved). Item 3 remains PARTIAL due to closed registration window.

| # | Area | Item | Status | Evidence / Notes |
|---|------|------|--------|------------------|
| 1 | Bug | 37 APIs crash with 500 on non-object JSON (DEF-01) | PASS | Real browser/API matrix: 69 mutating routes × 5 invalid bodies + empty bodies = 462 requests, **0 5xx**, all invalid bodies returned 400. Evidence: `test-results/m4/api/invalid-json-matrix.json`, screenshot `test-results/m4/screenshots/shared/01-api-health-and-login-page.png`. Browser login validation also verified (`item1-login`). |
| 2 | Bug | 8 browser alert pop-ups | PASS | No native `alert/confirm/prompt` observed during blocked-request flow; in-app banner shown. Code grep: no `alert(` / `confirm(` / `prompt(` in `frontend/src` or `backend`. Evidence: `item2-3` screenshot `test-results/m4/screenshots/shared/04-blocked-request-in-app-banner.png`. Admin blacklist/activate actions now use an in-app confirmation modal (`ConfirmAccountModal` in `AdminPages.jsx`). |
| 3 | Bug | Mentor request list only updates after re-login | PASS | Mentor on History saw a QA-inserted Pending request after opening Requests (no re-login); Accept persisted after reload and created active mentorship for QA Student. Evidence: `item3` screenshots `06-mentor-sees-new-request.png`, `07-mentor-accepted-persisted.png`. **External blocker (not this bug):** live student-facing request submission is blocked by closed registration window (`close_date` 2026-11-30, tested 2026-12-03); UI returned `request_window_closed`. Student submission cannot be end-to-end browser-verified until window is open. |
| 4 | Bug | AI chatbot works without login | PASS | Logged-out user sees login only; bad token cleared and login shown; unauthenticated `POST /api/mentors/chat` returns 401. Evidence: `item4` screenshot `03-logged-out-no-chat-bad-token.png`. |
| 5 | Feature | Chatbot can't answer navigation/help | PASS | Role-aware chatbot verified in real browser: 10/10 student navigation/help prompts answered with expected guidance; mentor and admin role answers verified. Evidence: `test-results/m4/chat/student-chatbot.json`, `test-results/m4/chat/role-aware-chatbot.json`, screenshots `05-student-chatbot.png`, `05-mentor-chatbot.png`, `05-admin-chatbot.png`. |
| 6 | Feature | No statistics download or term filter | PASS | Admin Statistics term filter shows `Oct–Dec 2026` with non-zero counts; CSV download contains term label and non-zero data. Statistics term-alias patch applied so Sep–Dec and derived Oct–Dec labels match. Evidence: `item6` screenshots `20-admin-statistics.png`, `21-admin-statistics-after-download.png`, download `test-results/m4/screenshots/admin/mentorship-statistics-Oct–Dec 2026.csv`. |
| 7 | Feature | No student career outcome | PASS | Migration 005 applied in Supabase SQL Editor (owner approved); career_outcome column now exists and feedback passes (item7-feedback PASS). |
| 8 | Feature | Admin can't message users from Students/Mentors | PASS | Admin Students/Mentors Message buttons open/create DM; existing conversation reused (no duplicate); cross-role delivery verified (admin↔student, student↔mentor via My Mentorship Open chat). Evidence: `item8-chat`, `item8-duplicate`, `item8-mentor` screenshots `11-admin-message-student-chat.png`, `12-student-private-chat.png`, `13-open-chat-from-mentorship.png`, `14-mentor-received-dm.png`, `19-admin-message-mentor-chat.png`. |
| 9 | Feature | No student/mentor feedback yet | BLOCKED | Genuine participant feedback unavailable; no real Student/Mentor participants were used and no feedback was fabricated. Template remains: `Milestone4_Deliverables/feedback_log.md`. |
| 10 | Cleanup | 4 debug test accounts appear as AI matches | PASS | Legacy debug/demo accounts absent from mentor discovery; genuine mentors (including M4 QA Mentor) present. Evidence: `item10` screenshot `22-student-browse-mentors.png`. |
| 11 | Cleanup | Leftover debug script | PASS | `backend/_tmp_api_debug.py` not present. Evidence: `item11`. |
| 12 | Cleanup | Unused `MyMentorship` (browser-only feedback) | PASS | `frontend/src/pages/MyMentorship.jsx` absent; My Mentorship page loads and works. Evidence: `item12` screenshot `23-student-my-mentorship-page.png`. |
| 13 | Release | No database backup (free plan) | PASS | Logical Supabase JSON export created (pg_dump unavailable; `SUPABASE_DB_URL` not set). Backup: `backups/supabase-logical-backup-20261203T055024Z.json` (43 tables, 422287 bytes, SHA-256 matches `.sha256`). Evidence: `item13`. Restore is logical/manual; not equivalent to pg_dump/pg_restore. |
| 14 | Cleanup | Unused `frontend/src/pages/Inbox.jsx` | PASS | `frontend/src/pages/Inbox.jsx` absent; Chat uses `InboxPage.jsx`. Evidence: `item14` screenshot `24-chat-inbox-page.png`. |
| 15 | Security | No limit on repeated login/chat requests | PASS | Login: 10/min returns 429 on 11th attempt with `Retry-After`; recovery after cooldown. Chat: 30/min returns 429. Evidence: `test-results/m4/security/rate-limits.json`, `item15` screenshot `25-rate-limit-recovery.png`. |

## Final Verification

- Real-browser E2E suite: `frontend/tests/m4-real.e2e.mjs` — **21 PASS, 1 PARTIAL, 2 BLOCKED** (24 steps). Results: `test-results/m4/browser-results.json`.
- `npm run build` (frontend) — PASS.
- `npm run test:browser` (mocked Playwright, 6 tests) — PASS.
- `python -m py_compile` for changed backend modules — PASS.
- Backup JSON integrity: 43 tables, SHA-256 verified against `.sha256`.
- Supabase concurrency fix verified: 120 concurrent inbox/read requests across 4 roles, **0 errors** after forcing HTTP/1.1 for Supabase PostgREST/storage sessions.

## Bugs Found / Fixed During QA

- **Feedback eligibility after reload** — `backend/common/mentorship_api.py`: `feedback_eligible` now excludes mentorships where the current user already submitted `mentorship_outcomes`.
- **Supabase HTTP/2 concurrency 500s** — `backend/extensions.py`: force HTTP/1.1 for PostgREST/storage httpx sessions to avoid httpcore HTTP/2 stream races under Flask threaded concurrency; `messaging_repository.mark_participant_read` retries concurrent upsert races.
- **Statistics term filter alias** — `frontend/src/pages/AdminPages.jsx`: match canonical term and derived/display term labels.
- **Test harness race** — `frontend/tests/m4-real.e2e.mjs`: wait for network idle before nav/reload to avoid lost clicks during app state hydration.

## Blockers / External Actions

1. **Item 7 (PASS):** Migration `backend/sql/migrations/005_career_outcome.sql` applied in Supabase SQL Editor (owner-approved). Career outcome field verified end-to-end in feedback flow.
2. **Item 9 (BLOCKED):** Obtain genuine Student/Mentor feedback with consent; record in `Milestone4_Deliverables/feedback_log.md`. Do not fabricate.
3. **Item 3 submission window (external):** Active term registration closed 2026-11-30. Student request submission cannot be browser-verified until a term window is open; mentor refresh/accept already PASS.
4. **QA cleanup (owner approval required):** Remove QA accounts/test records only after explicit approval. QA records were reset between runs; no production records deleted.
5. **Backup:** Logical JSON export exists; pg_dump/pg_restore is still preferred if DB credentials become available.

## Security / Hygiene Notes

- No passwords, API keys, JWTs, or service-role credentials are included in reports.
- QA credentials were read from `/tmp/m4-qa-accounts.json` (local, not committed).
- Rate limiting is active (10 login/min/IP, 30 chat/min/IP, 10 register/min/IP, 5 password-reset/min/IP); thread-safe and memory-bounded; disabled when `app.testing`.
- `test-results/`, `backups/*.json`, and local QA artifacts should remain uncommitted/gitignored as appropriate.

## Production Hardening (2026-12-04)

- **WSGI & Startup:** Added `gunicorn>=22.0,<24` to `backend/requirements.txt`, created `backend/wsgi.py` (`wsgi:app`), and updated `backend/start.sh` to run Gunicorn automatically when `APP_ENV=production`.
- **Security Headers & Request Limits:** Configured `MAX_CONTENT_LENGTH` (16 MB) in `backend/extensions.py` and added `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store` (for `/api/auth/*`), and production `Strict-Transport-Security` headers in `backend/common/middleware/errors.py`.
- **Rate Limiting & Auth Hardening:** Added `threading.Lock()` and stale-bucket pruning in `backend/common/middleware/rate_limit.py`; added rate limits to `/api/auth/register` and `/api/auth/password-reset`, plus email validation and uniform non-leaking responses on `/api/auth/password-reset`.
- **Readiness & Chatbot Alignment:** Added `GET /api/health/ready` probing Supabase connectivity (`backend/common/database/routes.py`) and updated admin help-ticket chatbot guidance (`backend/common/ai/chat_service.py`) to reference `Help Tickets`.
- **Frontend Resilience & UX:** Added `frontend/src/components/ErrorBoundary.jsx` in `frontend/src/main.jsx`, `ConfirmAccountModal` for admin blacklist/activate in `frontend/src/pages/AdminPages.jsx`, "Forgot password?" recovery flow in `frontend/src/App.jsx`, and ID-aware request matching in `frontend/src/pages/StudentPages.jsx`.
- **Verification:** `backend/.venv/bin/python -m pytest -q` (94 passed, 1 skipped live-write opt-in), `frontend` `npm run build` (PASS), `npm run test:browser` (7/7 PASS), `gunicorn --check-config wsgi:app` (PASS), and live Playwright verification across Student (7 pages), Mentor (7 pages), Admin (12 pages), Forgot Password UI, and Admin Blacklist modal (0 console errors, 0 HTTP>=400 responses).