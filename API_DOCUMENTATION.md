# IITM BS Mentoring Portal API

This reference covers the **complete Flask API route map**, including the 30 assignment APIs, supporting routes, legacy compatibility routes and current known limitations. Routes below omit the `/api` prefix unless noted. The base URL is `http://<host>:5001/api`; configure the frontend with `VITE_API_BASE_URL` (default `http://localhost:5001/api`).

Protected routes require `Authorization: Bearer <supabase-access-token>`. The backend resolves the caller's role, approval and active status from `user_profiles`; client-supplied roles are not authoritative. Unless stated otherwise, successful responses are JSON and errors use `{ "error": "..." }`.

## Assignment APIs (30)

Path parameters representing database rows are UUIDs unless explicitly shown otherwise.

| # | Method | Endpoint | Access / behavior |
|---:|---|---|---|
| 1 | PATCH | `/users/me/profile` | Authenticated caller; validates profile changes and protects user ID/role. |
| 2 | PUT | `/users/me/career-goals` | Authenticated caller; transactionally replaces career goals. |
| 3 | GET | `/mentors` | Authenticated; filters approved/active mentors by query, field, industry, role, mode and availability; supports paging. |
| 4 | GET | `/mentors/recommendations` | Authenticated semantic recommendations with keyword fallback. |
| 5 | GET | `/mentorships` | Authenticated participant; own relationships with related records. |
| 6 | GET | `/mentorships/history` | Authenticated participant; completed/terminated relationships. |
| 7 | POST | `/mentorships/{id}/close` | Participant; closes an active relationship with a reason. |
| 8 | POST | `/mentorships/{id}/tasks` | Participant; creates a task and validates assignee membership. |
| 9 | PATCH | `/tasks/{id}` | Participant; updates allowed task fields. |
| 10 | POST | `/mentorships/{id}/feedback` | Participant; validates feedback, optional career outcome and duplicate/eligibility rules. |
| 11 | POST | `/mentorships/{id}/meetings` | Participant; creates a validated meeting. |
| 12 | GET | `/mentorships/{id}/meetings` | Participant; meetings ordered chronologically. |
| 13 | PATCH | `/meetings/{id}` | Participant; updates meeting details or status. |
| 14 | PUT | `/meetings/{id}/notes` | Participant; saves meeting notes/outcome. |
| 15 | GET | `/communities/{id}/members` | Authenticated; visibility-checked and paginated. |
| 16 | GET | `/communities/{id}/messages` | Authenticated; visibility-checked messages with senders, replies and reactions. |
| 17 | GET | `/communities/{id}/messages/{message_id}/replies` | Authenticated; validates the parent belongs to the community. |
| 18 | POST | `/communities/{id}/events` | Moderator/owner/admin; creates an event, does not invent meeting links. |
| 19 | POST | `/communities/{id}/resources` | Moderator/owner/admin; validates and uploads a real file to private storage. |
| 20 | PATCH | `/communities/{id}/reports/{report_id}` | Admin; records status, reviewer and resolution note. |
| 21 | POST | `/messaging/conversations` | Authenticated; creates or reuses a direct conversation through a database RPC. |
| 22 | PUT | `/messaging/conversations/{id}/read` | Participant; saves the caller's read receipt. POST is a compatibility alias. |
| 23 | POST | `/notifications` | Admin-authenticated route with explicit recipient; backend services can create trusted system notifications. |
| 24 | POST | `/help-requests/{id}/documents` | Ticket owner/admin; validated upload to private storage. |
| 25 | PATCH | `/admin/help-requests/{id}/status` | Admin; validates transitions and records action/intervention/audit details. |
| 26 | PATCH | `/admin/help-requests/{id}/assignment` | Compatibility route only. New tickets auto-route to the single active IIC administrator; the UI no longer exposes manual assignment. |
| 27 | PATCH | `/admin/academic-terms/{id}` | Admin; validates and saves term settings. |
| 28 | POST | `/admin/preferences/taxonomy` | Admin; creates a validated, non-duplicate taxonomy option. GET/PATCH are also available. |
| 29 | GET | `/admin/audit-logs` | Admin; filtered, paginated, read-only audit history. |
| 30 | PATCH | `/admin/users/{id}/status` | Admin; activates/deactivates an account and records an audit entry. |

## Complete registered route inventory

Unless a row says **Public**, routes require authentication. Where an admin role is stated, other roles are denied. The static Flask asset route `/static/<path:filename>` is intentionally excluded because it is not an API endpoint.

### Health, authentication and database compatibility

| Method | Route | Access and purpose |
|---|---|---|
| GET | `/health` | Public liveness/configuration status. |
| GET | `/auth/health` | Public auth service health. |
| POST | `/auth/register` | Public registration; provisions Supabase Auth and role profile. |
| POST | `/auth/login` | Public login; checks authoritative role approval/active state. |
| GET | `/auth/me` | Authenticated current user and role profile. |
| POST | `/auth/logout` | Session logout. |
| POST | `/auth/password-reset` | Public password reset request. |
| GET | `/terms/current` | Authenticated active academic term. |
| GET | `/state` | Authenticated legacy application-state read. |
| PUT | `/state` | Authenticated legacy full-state write; compatibility only. |
| PATCH | `/state` | Authenticated legacy partial-state write; do not use for business-critical changes. |

### Students and mentor discovery

| Method | Route | Access and purpose |
|---|---|---|
| GET | `/students` | Authenticated student roster. |
| GET | `/students/{student_id}/history` | Authenticated legacy student history route; `{student_id}` is an integer. Prefer `/mentorships/history` for participant-scoped UUID data. |
| GET | `/mentors` | Authenticated normalized mentor catalogue with filters/pagination. |
| GET | `/mentors/filter-options` | Authenticated discovery filter values. |
| POST | `/mentors/search` | Authenticated semantic search; student/admin roles. |
| GET | `/mentors/recommendations` | Authenticated normalized mentor recommendations. |
| POST | `/mentors/chat` | Authenticated (login required) career assistant and `/find` search interface; rate limited. |
| POST | `/search/mentors` | Legacy alias; requires authentication, validates a query, currently returns an empty result set. Prefer `/mentors` or `/mentors/recommendations`. |
| POST | `/mentors/{mentor_id}/index` | Admin mentor indexing; `{mentor_id}` is an integer. |
| POST | `/admin/mentors/{mentor_id}/approve` | Admin mentor approval; `{mentor_id}` is an integer. |

### Mentorship requests and relationships

| Method | Route | Access and purpose |
|---|---|---|
| GET | `/mentorship-requests` | Authenticated; student own, mentor assigned, or admin request list. |
| POST | `/mentorship-requests` | Student; creates a request using the current term and validated mentor. |
| POST | `/mentorship-requests/{request_id}/{decision}` | Assigned mentor/admin; accepts or declines a UUID request. |
| PATCH | `/users/me/profile` | Authenticated profile update. |
| GET | `/users/me/career-goals` | Authenticated caller's persisted career goals. |
| PUT | `/users/me/career-goals` | Authenticated caller's persisted career-goal replacement. |
| GET | `/mentorships` | Authenticated participant's relationships. |
| GET | `/mentorships/history` | Authenticated participant's completed/terminated relationships. |
| POST | `/mentorships/{mentorship_id}/close` | Participant closes the relationship. |
| POST | `/mentorships/{mentorship_id}/tasks` | Participant creates an action item. |
| PATCH | `/tasks/{task_id}` | Participant updates an action item. |
| POST | `/mentorships/{mentorship_id}/feedback` | Participant submits feedback (rating, comments, optional career outcome) subject to eligibility rules. |
| POST | `/mentorships/{mentorship_id}/meetings` | Participant schedules a meeting. |
| GET | `/mentorships/{mentorship_id}/meetings` | Participant lists relationship meetings. |
| PATCH | `/meetings/{meeting_id}` | Participant updates a meeting. |
| PUT | `/meetings/{meeting_id}/notes` | Participant updates meeting notes/outcome. |
| GET | `/meetings` | Authenticated legacy state-backed meeting list. |
| POST | `/meetings` | Authenticated legacy state-backed meeting create. Prefer `/mentorships/{id}/meetings`. |

### Communities and creation approvals

| Method | Route | Access and purpose |
|---|---|---|
| GET | `/communities` | Authenticated visible community list and membership state. |
| POST | `/communities` | Admin direct community creation. |
| POST | `/community-requests` | Authenticated community creation request. |
| GET | `/community-requests` | Requester's own requests or all requests for admin. |
| GET | `/community-requests/{request_id}` | Owner/admin UUID request detail. |
| POST | `/community-requests/{request_id}/approve` | Admin approves and activates a request. |
| POST | `/community-requests/{request_id}/reject` | Admin rejects a request with reason. |
| POST | `/community-requests/{request_id}/request-changes` | Admin records a required modification note. |
| POST | `/communities/{community_id}/join` | Authenticated join; private communities may require approval. |
| POST | `/communities/{community_id}/leave` | Authenticated leave; owner transfer is required before owner departure. |
| GET | `/communities/{community_id}/members` | Authenticated, visibility-checked member list. |
| GET | `/communities/{community_id}/messages` | Authenticated, visibility-checked chronological messages. |
| POST | `/communities/{community_id}/messages` | Active member sends a message or reply. |
| GET | `/communities/{community_id}/messages/{message_id}/replies` | Authenticated reply list. |
| POST | `/communities/{community_id}/messages/{message_id}/reaction` | Member toggles a reaction. |
| POST | `/communities/{community_id}/report` | Member reports community content. |
| GET | `/communities/{community_id}/events` | Authenticated event list for a visible community. |
| POST | `/communities/{community_id}/events` | Moderator/owner/admin creates an event. |
| GET | `/communities/{community_id}/resources` | Authenticated resource list for a visible community. |
| POST | `/communities/{community_id}/resources` | Moderator/owner/admin uploads a resource. |
| GET | `/community-resources/{resource_id}/download` | Authenticated member/admin receives a short-lived signed URL. |
| PATCH | `/communities/{community_id}/reports/{report_id}` | Admin updates report moderation status and resolution note. |
| GET | `/admin/community-moderation/reports` | Admin report queue; optional status filter. |
| POST | `/admin/community-moderation/reports/{report_id}/status` | Legacy admin status action, retained for compatibility. |
| POST | `/admin/community-moderation/messages/{message_id}/delete` | Legacy admin message deletion route; integer message ID and community ID in request body. |

### Help and support

| Method | Route | Access and purpose |
|---|---|---|
| GET | `/help-requests` | Authenticated; owners see own tickets, admins see support queue. |
| POST | `/help-requests` | Authenticated student/mentor creates a ticket. |
| GET | `/help-requests/{ticket_id}` | Owner/admin UUID ticket detail. |
| POST | `/help-requests/{ticket_id}/messages` | Owner adds information; admin may reply or add internal notes. |
| POST | `/help-requests/{ticket_id}/documents` | Owner/admin uploads a validated private document. |
| GET | `/help-request-documents/{document_id}/download` | Owner/admin signed document download. |
| GET | `/admin/help-requests` | Admin support queue, newest activity first; each row includes `reference`, `subject` and `last_activity_at`. |
| PATCH | `/admin/help-requests/{ticket_id}/status` | Admin UUID status transition/decision. Every change is written to the activity trail by `apply_admin_help_update`. |
| PATCH | `/admin/help-requests/{ticket_id}/assignment` | Compatibility route; tickets auto-route to the single active IIC administrator. |
| POST | `/admin/help-requests/{ticket_id}/interventions` | Admin UUID intervention log (status changes log automatically). |
| PATCH | `/admin/help-requests/{ticket_id}/status` | Legacy integer-ID admin route also exists on this path; see warning below. |
| POST | `/admin/help-requests/{ticket_id}/assign` | Legacy integer-ID assignment route. |
| POST | `/admin/help-requests/{ticket_id}/interventions` | Legacy integer-ID intervention route. |
| PATCH | `/help-requests/{ticket_id}/status` | Legacy integer-ID status route. |
| POST | `/help-requests/{ticket_id}/assign` | Legacy integer-ID assignment route. |
| POST | `/help-requests/{ticket_id}/interventions` | Legacy integer-ID intervention route. |

The two admin status entries above share the same displayed path shape but have different Flask converters (`<uuid:ticket_id>` vs `<int:ticket_id>`). New UI calls use UUID endpoints; the integer routes are compatibility handlers.

**Help-desk lifecycle:** `Open → In Progress → Waiting on Requester → Resolved → Closed`. `Resolved` and `Closed` tickets can be reopened to `Open`; every other transition is validated. A public admin reply moves an `Open`/`In Progress` ticket to `Waiting on Requester`, and a requester reply reopens a waiting/resolved/closed ticket. Tickets are auto-routed to the single active IIC administrator at creation, so `assigned_admin`/`assigned_admin_name` are populated without a manual assignment step. For compatibility with the legacy four-value database constraint, `Waiting on Requester` is persisted as `In Progress` + `decision = 'More Information Requested'` and derived on read; responses expose both `status` (display) and `storage_status` (raw). Migration `009_single_admin_help_desk.sql` widens the constraint if you prefer to store the value directly.

### Direct messaging and notifications

| Method | Route | Access and purpose |
|---|---|---|
| GET | `/messaging/inbox` | Authenticated user's conversations and unread counts. |
| POST | `/messaging/conversations` | Authenticated create/reuse direct conversation. |
| GET | `/messaging/conversations/{conversation_id}` | Conversation participant detail. |
| POST | `/messaging/conversations/{conversation_id}/messages` | Participant sends a direct message. |
| PUT | `/messaging/conversations/{conversation_id}/read` | Participant updates own read receipt. |
| POST | `/messaging/conversations/{conversation_id}/read` | Compatibility alias for read receipt. |
| POST | `/messaging/conversations/{conversation_id}/messages/{message_id}/reaction` | Participant toggles direct-message reaction. |
| GET | `/messaging/users` | Authenticated user search by query/role. |
| GET | `/notifications` | Current user's notifications. |
| POST | `/notifications` | Admin-authenticated route to create a notification for an explicit recipient; internal trusted services also create system notifications. |
| POST | `/notifications/{notification_id}/read` | Owner marks one notification read. |
| POST | `/notifications/read-all` | Marks current user's notifications read. |
| GET | `/notifications/unread-count` | Current user's unread count. |

### Admin, settings and audit

| Method | Route | Access and purpose |
|---|---|---|
| GET | `/admin/dashboard` | Admin dashboard summary. |
| GET | `/admin/users` | Admin roster; supports role/query/pagination. |
| PATCH | `/admin/users/{user_id}/status` | Admin UUID account activation/deactivation. |
| POST | `/admin/users/{int_or_email}/status` | Legacy admin status toggle route. |
| PATCH | `/admin/academic-terms/{term_id}` | Admin validates and updates an academic term. |
| GET | `/admin/preferences/taxonomy` | Admin lists taxonomy options; supports category and inactive filter. |
| POST | `/admin/preferences/taxonomy` | Admin creates an option. |
| PATCH | `/admin/preferences/taxonomy/{option_id}` | Admin updates/deactivates an option. |
| GET | `/admin/audit-logs` | Admin filterable, paginated audit history. |
| POST | `/mentors/{mentor_id}/index` | Admin mentor indexing route under the mentor API prefix; integer mentor ID. |
| POST | `/admin/mentors/{mentor_id}/approve` | Admin mentor approval; integer mentor ID. |

## Database and storage setup

For a new database, run `backend/supabase_setup.sql`, then migrations 001–005 in order. For an existing database at migration 003, apply migrations 004 and 005. Migration 004 adds support columns/audit storage, a direct-conversation RPC and private file-bucket configuration. Migration 005 adds transactional mentorship-request/decision and career-goal RPCs.

Uploads use the private `mentoring-files` bucket. The API issues short-lived signed download URLs after authorization checks. Keep the Supabase service-role key on the backend only.

## Known legacy routes

`/state`, the base `/meetings` routes, integer-ID help handlers, older community moderation actions, and `/search/mentors` remain registered for compatibility. The SPA's business workflows use the dedicated UUID resource routes. `/search/mentors` currently returns no search results; use `/mentors` or `/mentors/recommendations` instead.

## Verification status

The backend test suite reports **49 passed, 1 skipped**. The skipped test is the opt-in live-write E2E case. The suite includes route/auth checks for the 30 assignment APIs and a read-only Supabase connectivity probe. The frontend production build passes. Live writes for every route have not been exercised against production records; apply migrations 004 and 005 before using dependent operations.
