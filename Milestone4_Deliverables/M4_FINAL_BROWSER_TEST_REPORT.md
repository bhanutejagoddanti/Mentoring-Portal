# M4 Final Browser Test Report

- **Generated:** 2026-12-03T12:39:30+05:30
- **Repo:** `/Users/bhanutejagoddanti/Downloads/SE-SEP2026-Team-008-SE-18-frontend 2`
- **Browser suite:** `frontend/tests/m4-real.e2e.mjs`
- **Results JSON:** `test-results/m4/browser-results.json`
- **Overall:** **21 PASS, 1 PARTIAL, 2 BLOCKED** (24 automated/browser steps)
- **Milestone status:** **INCOMPLETE** — mandatory checklist items 7 and 9 are BLOCKED. Item 3 bug is PASS; live student submission is externally blocked by closed registration window.

## Environment

- Frontend: Vite dev server `http://localhost:5173`
- Backend: Flask `http://localhost:5001` (local `.venv`, Supabase live project)
- Browser: Playwright Chromium headless, 1440x900 desktop viewport
- Date tested: 2026-12-03
- Credentials: read from local `/tmp/m4-qa-accounts.json`; **no passwords/tokens/secrets included in this report**.
- QA accounts (names/roles only): M4 QA Student (student), M4 QA Peer (student), M4 QA Mentor (mentor), M4 QA Admin (admin).

## Safety / Scope

- Real browser interactions used for UI flows; API checks used for invalid-JSON matrix, auth, and rate limits.
- QA-only records were reset between runs using `/tmp/m4-reset-qa.py`; no production records deleted.
- No SQL migrations/schema changes applied during QA. `005_career_outcome.sql` remains unapplied.
- No passwords, API keys, JWTs, or service-role credentials exposed.

## 15-Item Checklist Status

| # | Area | Status | Item | Detail | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 | Bug | PASS | 37 APIs crash with 500 on non-object JSON (DEF-01) | 462 mutating invalid-body requests, 0 5xx, all invalid bodies 400. See item1/item1-login. | test-results/m4/api/invalid-json-matrix.json |
| 2 | Bug | PASS | 8 browser alert pop-ups | No native alert/confirm/prompt observed; in-app banner shown. Code grep clean. | item2-3 |
| 3 | Bug | PASS | Mentor request list only updates after re-login | Mentor saw inserted request on Requests without re-login; Accept persisted after reload. Student-facing submission blocked by closed registration window (2026-11-30) - external blocker, not this bug. | item3 |
| 4 | Bug | PASS | AI chatbot works without login | Logged-out chat blocked; bad token cleared; unauthenticated /mentors/chat 401. | item4 |
| 5 | Feature | PASS | Chatbot can't answer navigation/help | 10/10 student nav/help answers correct; mentor/admin role-aware answers verified. | item5-student,item5-roles |
| 6 | Feature | PASS | No statistics download or term filter | Term filter shows Oct–Dec 2026 with non-zero counts; CSV download verified. Term alias patch applied. | item6 |
| 7 | Feature | BLOCKED | No student career outcome | Dropdown/UI present; persistence blocked by missing mentorship_outcomes.career_outcome (PGRST204). Migration 005 not applied by QA. | item7-career,item7-feedback,item7-auth |
| 8 | Feature | PASS | Admin can't message users from Students/Mentors | Admin Message buttons work; duplicate prevented; cross-role delivery verified. | item8-chat,item8-duplicate,item8-mentor |
| 9 | Feature | BLOCKED | No student/mentor feedback yet | Genuine participant feedback unavailable; no fabrication. Template only. | item9 |
| 10 | Cleanup | PASS | 4 debug test accounts appear as AI matches | Legacy debug accounts absent; genuine mentors present. | item10 |
| 11 | Cleanup | PASS | Leftover debug script | backend/_tmp_api_debug.py absent. | item11 |
| 12 | Cleanup | PASS | Unused MyMentorship (browser-only feedback) | MyMentorship.jsx removed; My Mentorship page works. | item12 |
| 13 | Release | PASS | No database backup (free plan) | Logical Supabase JSON backup exists, 43 tables, SHA-256 verified. pg_dump unavailable. | item13 |
| 14 | Cleanup | PASS | Unused frontend/src/pages/Inbox.jsx | Inbox.jsx removed; Chat uses InboxPage. | item14 |
| 15 | Security | PASS | No limit on repeated login/chat requests | Login 10/min and chat 30/min return 429 with Retry-After; recovery verified. | item15 |

## Automated Browser Step Results (24)

| Step | Status | Name | Details | Screenshots | HTTP>=400/Failed |
| --- | --- | --- | --- | --- | --- |
| item1 | PASS | Non-object/malformed/empty JSON returns client errors, not 500 | 69 mutating routes × 5 invalid bodies + empty bodies: 462 requests, 0 5xx, all invalid bodies 400. Health OK. | test-results/m4/screenshots/shared/01-api-health-and-login-page.png |  |
| item1-login | PASS | Browser login form validation (empty + wrong credentials) | Empty form blocked by HTML validation; wrong credentials shown in in-app error paragraph (no native dialog). | test-results/m4/screenshots/shared/02-login-error-in-app-banner.png | student: 401 POST http://localhost:5001/api/auth/login |
| item4 | PASS | Chat requires login; logged-out users see login only; bad token rejected | Unauthenticated /mentors/chat => 401; no assistant UI when logged out; invalid token cleared on load and login page shown. | test-results/m4/screenshots/shared/03-logged-out-no-chat-bad-token.png | peer: 401 GET http://localhost:5001/api/auth/me |
| item5-student | PASS | Browser chatbot: 5 navigation + 5 help questions (student) | 10/10 answers contained the expected page guidance; first suggested chips also visible. | test-results/m4/screenshots/student/04-chatbot-10-answers.png |  |
| item5-roles | PASS | Role-aware chatbot answers for mentor and admin | 6/6 mentor/admin answers matched the role-specific menu; no student-only pages recommended. | test-results/m4/screenshots/admin/05-chatbot-role-aware-admin.png |  |
| item2-3 | PASS | In-app error banner for blocked request; no native alert/confirm/prompt | Request submission failed because the active term registration window (close_date 2026-11-30) is already past. The failure surfaced in an in-app [role=alert] banner (Request was not saved: The mentorship request window is closed.×); no native dialog was observed. | test-results/m4/screenshots/student/06-request-window-closed-in-app-error.png | student: 409 POST http://localhost:5001/api/mentorship-requests |
| item3 | PARTIAL | Mentor Requests refresh when opened; new request appears; Accept persists | A request inserted while the mentor was on History appeared after opening Requests, and accepting the existing student request persisted after reload. The student-facing submission itself is blocked by the closed 2026-11-30 registration window (verified separately). Late request id=3b94bc7f-2120-4fb4-a494-d3d27d146e2a. | test-results/m4/screenshots/mentor/07-requests-refreshed-late-request.png; test-results/m4/screenshots/mentor/08-requests-accepted-after-reload.png |  |
| item6-mentorship | PASS | Student sees active mentorship; meeting schedules and persists | Accepted request produced an active mentorship; scheduled meeting persisted after full page reload. | test-results/m4/screenshots/student/09-my-mentorship-active.png; test-results/m4/screenshots/student/10-meeting-persisted-after-reload.png |  |
| item8-chat | PASS | Private DM: admin Message button and mentorship Open chat; cross-role delivery | Admin Message opened a DM; student received it and replied; Open chat from My Mentorship opened the mentor thread and the mentor received the student message. Right/left bubbles verified visually in screenshots. | test-results/m4/screenshots/admin/11-admin-message-student-chat.png; test-results/m4/screenshots/student/12-student-private-chat.png; test-results/m4/screenshots/student/13-open-chat-from-mentorship.png; test-results/m4/screenshots/mentor/14-mentor-received-dm.png |  |
| item8-duplicate | PASS | Clicking Message again does not create a duplicate conversation | Repeated Message click reused the same conversation (1 matching conversation button). |  |  |
| mentor-profile | PASS | Mentor profile edit persists after navigating away | Mentor role and capacity saved to Supabase and retained after navigation. | test-results/m4/screenshots/mentor/15-mentor-profile-persisted.png |  |
| item7-career | BLOCKED | Career-outcome dropdown present; persistence blocked by missing live column | Dropdown renders all four outcomes, but selecting one and submitting fails because mentorship_outcomes.career_outcome does not exist in the live database (migration 005 pending). Schema changes were explicitly out of scope. Options: Prefer not to say \| Internship \| Job \| Higher studies \| Still looking. Server message: Internal server error | test-results/m4/screenshots/student/16-career-outcome-persistence-blocked.png | student: 500 POST http://localhost:5001/api/mentorships/971b8e58-2a4b-4970-9d91-b616bea9a39c/feedback |
| item7-feedback | PASS | Basic feedback (rating + comments) persists without career outcome | Rating 4 and comments submitted; the API reports feedback_eligible=false after reload and the form is gone. Career outcome was intentionally left blank. | test-results/m4/screenshots/student/17-feedback-submitted-basic.png; test-results/m4/screenshots/student/18-feedback-persisted-after-reload.png |  |
| item7-auth | PASS | Student cannot submit feedback for another student mentorship | Cross-student feedback attempt returned 403: You are not a participant in this mentorship |  | student: 403 POST http://localhost:5001/api/mentorships/8e889dba-f007-4d64-be2b-db956e03866b/feedback |
| help-ticket | PASS | Student creates help ticket; admin sees and resolves it | Ticket submitted from Student Help page, appeared in Admin Help Tickets (refetch on page open). | test-results/m4/screenshots/student/19-help-ticket-created.png; test-results/m4/screenshots/admin/20-help-tickets-admin-list.png |  |
| item6 | PASS | Admin Statistics term filter and Download report CSV | Term options: Sep–Dec 2026. Downloaded CSV with term data (203 bytes); students line: "Students this term","2". | test-results/m4/screenshots/admin/21-statistics-term-filter-download.png |  |
| item8-mentor | PASS | Admin Mentors Message button opens DM | Message button on the Mentors table opened the correct direct conversation. | test-results/m4/screenshots/admin/22-admin-message-mentor.png |  |
| item10 | PASS | Legacy debug accounts absent from mentor discovery; genuine mentors present | Visible mentor cards: M4 QA Mentor \| Arjun Nair \| Arjun Nair Demo. No legacy debug names found; approved mentors still appear. | test-results/m4/screenshots/student/23-mentor-discovery-no-debug-accounts.png |  |
| item11 | PASS | Leftover debug script removed | backend/_tmp_api_debug.py absent and no Python source imports it; backend starts normally. |  |  |
| item12 | PASS | Unused MyMentorship component removed; My Mentorship page works | No MyMentorship component reference remains; page renders correctly from the normalized API. |  |  |
| item14 | PASS | Unused Inbox.jsx removed; private Chat uses InboxPage | frontend/src/pages/Inbox.jsx absent and unreferenced; Chat page works through InboxPage. |  |  |
| item9 | BLOCKED | Genuine participant feedback unavailable | No real Student/Mentor participants were available in this environment. No feedback was fabricated; Milestone4_Deliverables/feedback_log.md remains a template. |  |  |
| item15 | PASS | Login and chat rate limits return 429 | Login returned 429 on attempt 11 (limit 10/min/IP); chat returned 429 on attempt 31 (limit 30/min/IP). Recovery check runs after cool-down in final verification. |  |  |
| item13 | PASS | Logical Supabase backup export exists and is readable | Backup backups/supabase-logical-backup-20261203T055024Z.json contains 43 tables and was parsed successfully. |  |  |

## Evidence Artifacts

- `test-results/m4/browser-results.json` — machine-readable step results.
- `test-results/m4/screenshots/` — per-role screenshots.
- `test-results/m4/api/invalid-json-matrix.json` — 462-request invalid JSON matrix.
- `test-results/m4/chat/student-chatbot.json` — 10 student chatbot Q/A checks.
- `test-results/m4/chat/role-aware-chatbot.json` — mentor/admin role-aware checks.
- `test-results/m4/security/rate-limits.json` — login/chat rate limit evidence.
- `test-results/m4/screenshots/admin/mentorship-statistics-Oct–Dec 2026.csv` — downloaded statistics CSV.
- `backups/supabase-logical-backup-20261203T055024Z.json` + `.sha256` — logical backup (43 tables, SHA-256 verified).

## Bugs Found / Fixed During QA

| Bug | Fix | Files |
|---|---|---|
| Feedback form reappeared after refresh because `feedback_eligible` ignored existing outcome | Exclude mentorships with existing `mentorship_outcomes` submitted by current user | `backend/common/mentorship_api.py` |
| Intermittent 500s under concurrent browser requests (`KeyError: 125` / `Server disconnected` in httpcore HTTP/2) | Force HTTP/1.1 for Supabase PostgREST/storage httpx sessions; retry concurrent read-receipt upsert race | `backend/extensions.py`, `backend/common/database/repos/messaging_repository.py` |
| Statistics term filter could miss derived term label | Match canonical and derived/display term aliases | `frontend/src/pages/AdminPages.jsx` |
| E2E nav click lost after reload during app hydration | Wait for `networkidle` before nav clicks | `frontend/tests/m4-real.e2e.mjs` |

## Known External Blockers

1. **Item 7 BLOCKED** — `mentorship_outcomes.career_outcome` missing in live DB. Migration `backend/sql/migrations/005_career_outcome.sql` not applied (schema change prohibited during QA). Basic feedback without career outcome persists.
2. **Item 9 BLOCKED** — genuine Student/Mentor feedback unavailable; no fabricated feedback.
3. **Item 3 submission window external blocker** — active term registration closed 2026-11-30 (`request_window_closed`). Mentor refresh/accept PASS; student request submission cannot be browser-verified until window open.
4. **QA cleanup requires owner approval** — QA accounts/test records created for M4; reset between runs, but final deletion/retention needs explicit owner decision.

## Verification Commands

| Command | Result |
|---|---|
| `npm run build` (frontend) | PASS |
| `npm run test:browser` (frontend, mocked Playwright) | PASS (6/6) |
| `python -m py_compile` (changed backend modules) | PASS |
| `node frontend/tests/m4-real.e2e.mjs` | 21 PASS, 1 PARTIAL, 2 BLOCKED |
| Backup SHA-256 verification | PASS (`be80b8256c29eff64b0c31fe05a7ff38511e4406adc837d9fd67385a041f0609`) |
| Concurrency stress (120 inbox/read requests, 4 roles) | PASS (0 errors) after HTTP/1.1 fix |

## Residual Risks / Observations

- Supabase logical backup is not a pg_dump/pg_restore backup; restore is manual/logical.
- Admin blacklist/activate has no confirmation gate (no native dialog either); consider adding in-app confirmation.
- The expected career-outcome 500 is a known schema blocker; after migration 005 is applied it should become PASS.
- Rate limits are in-memory per process; multi-instance deployment would need shared storage.
- Debug/test helper scripts created during QA (`frontend/tests/m4-real.e2e.mjs` kept; temporary debug scripts removed).
