# Backend API Design — IITM BS Mentoring Portal

This document maps the current React prototype in `frontend/` to the supplied PostgreSQL schema. The UI currently stores all state in `localStorage`; the endpoints below describe the backend contract to replace that state. They assume a REST API at `/api/v1`, PostgreSQL, and Supabase Auth (the schema already references `auth.users`). All IDs are opaque; UUIDs are strings and identity IDs are JSON numbers/strings depending on the client library.

## Conventions

- Authenticate with `Authorization: Bearer <Supabase access token>`. The server derives the caller from the token; never accept `student_id`, `mentor_id`, `reviewer_id`, `created_by`, or `assigned_by` as trusted identity from the client.
- Enforce role and relationship authorization on every request. Students see their own data; mentors see their assigned requests/mentees; IIC admins can manage the program. Do not rely on frontend role checks.
- JSON uses `snake_case` to match PostgreSQL. Timestamps are ISO 8601 UTC. Dates are `YYYY-MM-DD`.
- Lists use `page` (1-based) and `page_size` (default 20, maximum 100), and return `{ "data": [], "pagination": { "page": 1, "page_size": 20, "total": 0 } }`.
- Mutating actions should be transactional. Return `400` for invalid input, `401` unauthenticated, `403` forbidden, `404` unavailable/not found, `409` conflicting state/capacity, and `422` business-rule failure. Use a consistent error body: `{ "error": { "code": "request_window_closed", "message": "...", "details": {} } }`.

## Frontend-to-schema mapping

| Frontend feature | Schema source of truth | Notes |
|---|---|---|
| Sign up, sign in, logout | `auth.users`, `profiles`, role profile table | Supabase Auth owns passwords and sessions. Create the role profile in the same signup workflow/trigger. Frontend's demo passwords/local accounts must be removed. |
| Student profile | `profiles`, `student_profiles`, `student_preferences` | `program` maps to `degree_type`; `level` to `program_level`; goals to `career_goals`. |
| Mentor directory, search/filter, profile | `profiles`, `mentor_profiles`, `mentor_expertise`, `preference_options` | Availability/max capacity/background/status exist. UI also has role/title, industry, interaction mode and LinkedIn; these are not represented in the supplied schema (see gaps). |
| Recommendations | mentor profile/expertise and student preferences | UI currently does local keyword matching; server can initially rank/filter these fields, with an optional recommendation service behind the same endpoint. |
| Mentorship application and mentor response | `terms`, `mentorship_requests`, `mentorships` | Request statuses map to `pending`, `under_review`, `matched`, `rejected`, `withdrawn`; mentorship lifecycle maps to `offered`, `active`, `completed`, `declined`, `cancelled`. |
| Meetings and meeting count | `meetings`, `terms.min_meetings` | Count completed meetings for program progress; do not count cancelled meetings. |
| Tasks | `tasks` | `description` is the UI task title; `assigned_to` is normally the student. |
| Inbox | `conversations`, `messages` | One conversation per mentorship. Soft delete/edit fields are already present. |
| Feedback | `meeting_feedback`, `mentorship_feedback` | End-of-term student form maps to mentorship feedback; meeting feedback can be collected separately. |
| Help tickets | `help_requests` | UI's free-text reply/status maps to `action_taken` and status/resolution fields. |
| Admin users, approvals, terms, dashboard/statistics | all above; `mentor_profiles.status`, `terms` | Student/mentor deactivate needs a profile-level active flag; mentor status alone does not cover student accounts. Statistics/reports should be server-derived. |
| History | `mentorships`, requests, meetings, feedback | Derive history from completed/cancelled mentorships and associated meetings. There is no `history` table. |

## API endpoints

### Authentication and current user

Auth token/session endpoints are provided by Supabase Auth. The application API provisions and returns app profile data:

| Method and path | Access | Purpose |
|---|---|---|
| `POST /auth/register` | Public | Create Supabase user plus profile and student/mentor profile. Admin role is not self-service. |
| `GET /me` | Any authenticated user | Return profile, role-specific profile, and current term summary. |
| `PATCH /me` | Any authenticated user | Update mutable name/contact/profile fields for the caller. |
| `GET /me/summary` | Student or mentor | Counts, upcoming meetings, active mentorship, outstanding tasks, and current term. |

Registration body examples:

```json
{ "email": "student@iitm.ac.in", "password": "...", "full_name": "Ananya Menon", "role": "student", "student_profile": { "program_level": "Level 2", "degree_type": "BS Data Science", "career_goals": "Explore product analytics" } }
```

```json
{ "email": "mentor@iitm.ac.in", "password": "...", "full_name": "Arjun Nair", "role": "mentor", "mentor_profile": { "background": "Product analytics...", "max_mentees": 2, "availability": { "mode": "online", "weekly_hours": "3-5" }, "expertise_option_ids": [12, 18] } }
```

### Student directory and preferences

| Method and path | Access | Purpose |
|---|---|---|
| `GET /preference-options` | Authenticated | Return expertise/preference taxonomy; optional `level`, `parent_id`, `q`. |
| `GET /mentors` | Authenticated | Directory of approved and available mentors. Query: `q`, `expertise_id`, `industry`, `mode`, `page`, `page_size`, `sort`. |
| `GET /mentors/{mentor_id}` | Authenticated | Public mentor profile plus capacity and expertise. Hide private/admin fields. |
| `GET /students/me/preferences` | Student | Current student's selected options. |
| `PUT /students/me/preferences` | Student | Replace selected preferences: `{ "option_ids": [12, 18] }`. Validate option IDs and deduplicate. |
| `POST /mentors/recommendations` | Student | Rank available approved mentors against profile/preferences and a natural-language goal. Body `{ "query": "I want to work in machine learning", "limit": 5 }`; return mentor cards with a short reason and score. This is an optional smarter replacement for frontend keyword matching. |

`GET /mentors` must exclude pending/inactive mentors, mentors at capacity, and mentors not accepting students in the current term. Capacity is calculated from offered/active mentorships according to the program's agreed reservation rule; reserve a place atomically when an offer is created.

### Profiles

| Method and path | Access | Purpose |
|---|---|---|
| `GET /students/me/profile` | Student | Student profile, selected preferences, and profile completion data. |
| `PATCH /students/me/profile` | Student | Update `program_level`, `degree_type`, `bio`, `career_goals`, and `phone`. |
| `GET /mentors/me/profile` | Mentor | Mentor profile including status, expertise, and availability. |
| `PATCH /mentors/me/profile` | Mentor | Update background, availability, max mentees, and expertise. Status remains admin-controlled. |

### Terms and mentorship requests

| Method and path | Access | Purpose |
|---|---|---|
| `GET /terms/current` | Authenticated | Current request window and minimum-meeting target. |
| `GET /terms` | Admin | List terms, newest first. |
| `POST /terms` | Admin | Create a term. |
| `PATCH /terms/{term_id}` | Admin | Update dates and `min_meetings`; reject invalid date ordering or changes that violate program policy. |
| `POST /mentorship-requests` | Student | Apply for a term. Body `{ "term_id": 42, "goal_text": "...", "mentor_id": "uuid" }`. |
| `GET /mentorship-requests` | Role-scoped | Students see their own requests; mentors see requests addressed to them; admins can filter all by `term_id`, `status`, `mentor_id`, `student_id`. |
| `GET /mentorship-requests/{request_id}` | Related user/admin | Request details and participant summaries. |
| `PATCH /mentorship-requests/{request_id}` | Student owner | Edit goal or withdraw while allowed. |
| `POST /mentorship-requests/{request_id}/review` | Assigned mentor or admin | Set `under_review`, or record a decision. Body `{ "decision": "accept" }` or `{ "decision": "reject", "reason": "..." }`. |
| `POST /mentorship-requests/{request_id}/offer` | Admin | Assign a mentor and create an offered mentorship. Body `{ "mentor_id": "uuid", "start_date": "2026-09-01", "end_date": "2026-12-20" }`. |
| `POST /mentorships/{mentorship_id}/respond` | Student or mentor recipient | Accept or decline an offer: `{ "decision": "accept" }`. On acceptance set mentorship active and request matched in one transaction. |
| `GET /mentorships` | Role-scoped | List current and past mentorships, filterable by status/term. |
| `GET /mentorships/{mentorship_id}` | Participant/admin | Details, participant summaries, meetings, tasks, feedback summary. |
| `POST /mentorships/{mentorship_id}/end` | Participant/admin | End/cancel with an allowed transition; retain reason in audit metadata if captured. |

Request rules: current date must be inside `terms.request_start..request_end`; only one non-withdrawn request per student per term unless the program explicitly allows otherwise; validate mentor approval/capacity; reject duplicate assignment for the same request. Use a database transaction/locking when reserving mentor capacity. Do not allow the browser to set request or mentorship status arbitrarily.

### Meetings and feedback

| Method and path | Access | Purpose |
|---|---|---|
| `GET /mentorships/{mentorship_id}/meetings` | Participant/admin | List meetings ordered by `scheduled_at`. |
| `POST /mentorships/{mentorship_id}/meetings` | Participant | Schedule a meeting: `{ "scheduled_at": "2026-10-12T10:00:00Z", "meeting_link": "https://..." }`. |
| `GET /meetings/{meeting_id}` | Participant/admin | Meeting details. |
| `PATCH /meetings/{meeting_id}` | Participant | Reschedule/cancel; update meeting link, notes or completion status under policy. |
| `POST /meetings/{meeting_id}/feedback` | Meeting participant | Submit `{ "rating": 5, "comments": "..." }`; one feedback per reviewer per meeting. |
| `POST /mentorships/{mentorship_id}/feedback` | Participant | Submit mentorship feedback with `rating`, optional dimension ratings, `comments`, and `would_recommend`. One submission per reviewer per mentorship. |

The UI currently allows a student to schedule meetings and mark tasks complete. Decide whether mentor confirmation is required before exposing a scheduled meeting as confirmed. Meeting `transcript` should be private to authorized participants and omitted from list responses unless requested.

### Tasks

| Method and path | Access | Purpose |
|---|---|---|
| `GET /mentorships/{mentorship_id}/tasks` | Participant | List mentorship tasks. |
| `POST /mentorships/{mentorship_id}/tasks` | Mentor/admin | Create `{ "description": "Update my project portfolio", "assigned_to": "student-uuid", "due_date": "2026-11-20" }`. Server sets `created_by`. |
| `PATCH /tasks/{task_id}` | Participant, with field rules | Update status or description/due date. Students may mark their assigned tasks completed; mentors manage assignment and task details. Set `completed_at` when completed, clear it if reopened. |
| `DELETE /tasks/{task_id}` | Creator/admin | Remove a task if policy permits; otherwise use status/history instead. |

### Conversations and messages

| Method and path | Access | Purpose |
|---|---|---|
| `GET /conversations` | Student/mentor | List conversations for active mentorships, including peer and last message. |
| `GET /mentorships/{mentorship_id}/conversation` | Participant | Return or create the one conversation for this mentorship. |
| `GET /conversations/{conversation_id}/messages` | Participant | Cursor-paginated messages, oldest/newest ordering documented consistently. |
| `POST /conversations/{conversation_id}/messages` | Participant | Send text or file metadata: `{ "message_text": "Hello", "message_type": "text" }`. For files, upload first and pass a server-issued `attachment_url`. |
| `PATCH /messages/{message_id}` | Sender | Edit own message; set `is_edited` and `edited_at`. |
| `DELETE /messages/{message_id}` | Sender/admin | Soft-delete by setting `is_deleted`; return a tombstone to participants. |

Only mentorship participants may access a conversation. The current prototype shows chat only for accepted relationships; enforce active mentorship status (and define whether completed mentorships retain read-only chat access).

### Help and support

| Method and path | Access | Purpose |
|---|---|---|
| `POST /help-requests` | Authenticated | Create `{ "issue_type": "scheduling", "description": "...", "mentorship_id": 123 }`; server sets `raised_by`. |
| `GET /help-requests` | Owner or admin | User sees their tickets; admins can filter by status/type/raiser. |
| `GET /help-requests/{help_id}` | Owner/admin | Ticket detail and resolution action. |
| `PATCH /help-requests/{help_id}` | Admin | Update status and `action_taken`; set `resolved_by`/`resolved_at` when resolved. |

Use schema enum values (`technical`, `mentorship`, `scheduling`, `communication`, `other`). The prototype label “Meeting issue” should map to `scheduling` or be added to the allowed values.

### Admin, reporting, and history

| Method and path | Access | Purpose |
|---|---|---|
| `GET /admin/dashboard` | Admin | Counts for students/mentors, pending approvals, open tickets, current-term requests and latest tickets. |
| `GET /admin/students` | Admin | Searchable/paginated student list, active mentorship and aggregate feedback. |
| `GET /admin/mentors` | Admin | Searchable/paginated mentor list, expertise, approval state, active load/max capacity. |
| `PATCH /admin/users/{user_id}/status` | Admin | Activate/deactivate account. Body `{ "active": false, "reason": "..." }`. |
| `PATCH /admin/mentors/{mentor_id}/approval` | Admin | Approve, reject, or deactivate mentor. Body `{ "status": "approved" }`. |
| `GET /admin/reports/summary` | Admin | Metrics by `term_id`: requests, matches, active/completed mentorships, meetings, average feedback, mentor load. |
| `GET /admin/reports/mentorships.csv` | Admin | Stream CSV report; optional `term_id`. Escape CSV cells and apply the same authorization as JSON reports. |
| `GET /history` | Student/mentor | Completed/cancelled mentorship history for caller with term, participant, meeting count and feedback summary. |

## Representative response shapes

Successful resource responses may use an envelope `{ "data": ... }`. Example mentor card:

```json
{
  "data": {
    "mentor_id": "0ddc...",
    "full_name": "Arjun Nair",
    "background": "Product analytics at a fintech company.",
    "availability": { "mode": "online", "weekly_hours": "3-5" },
    "max_mentees": 2,
    "active_mentees": 1,
    "expertise": [{ "option_id": 12, "label": "Data & Product" }]
  }
}
```

Example mentorship request response:

```json
{
  "data": {
    "request_id": 123,
    "term": { "term_id": 42, "term_name": "Sep-Dec 2026" },
    "student": { "id": "student-uuid", "full_name": "Ananya Menon" },
    "mentor": { "id": "mentor-uuid", "full_name": "Arjun Nair" },
    "goal_text": "Explore product analytics roles",
    "status": "matched",
    "submitted_at": "2026-09-18T12:00:00Z",
    "mentorship": { "mentorship_id": 88, "status": "active" }
  }
}
```

## Schema gaps and recommended decisions

1. **Mentor directory fields:** `mentor_profiles` has no explicit title/current role, industry, LinkedIn, or interaction mode. Add columns or a validated `public_details jsonb`; keep discoverable expertise normalized through `preference_options`/`mentor_expertise`. `availability jsonb` can contain mode/hours, but define a stable JSON contract.
2. **Request introduction:** the UI captures an optional note/message, but `mentorship_requests` has only `goal_text`. Add nullable `intro_message text` if that note should persist.
3. **Account deactivation:** no general account active/blacklist field exists. Add `profiles.is_active boolean NOT NULL DEFAULT true` (and optionally `deactivated_at`, `deactivated_by`, `deactivation_reason`). Use mentor status for approval lifecycle, not as the only account lockout mechanism.
4. **Request-to-mentor targeting:** the UI selects a mentor before submitting. `mentorship_requests` does not identify the requested mentor; mentor is only stored on the later `mentorships` assignment. Add nullable `requested_mentor_id uuid REFERENCES mentor_profiles(mentor_id)` if requests are directed. If admins/mentors match students without a requested mentor, leave it null.
5. **Request review/status audit:** status transitions and rejection reasons are not recorded. Add a `mentorship_request_events` table (actor, old/new status, reason, timestamp) for reliable workflow history.
6. **Admin statistics by term:** `mentorships` has no `term_id` (infer through its request join). Keep term association through request, and ensure reports consistently join that relation.
7. **Feedback uniqueness:** schema permits duplicate feedback. Add unique constraints on `(meeting_id, reviewer_id)` and `(mentorship_id, reviewer_id)`.
8. **Relationship integrity:** add checks/triggers or transactional service validation to ensure `mentorships.student_id` matches the request's student, and `tasks.assigned_to` is a participant in that mentorship. Add indexes for foreign keys and common filters (`status`, `term_id`, `mentor_id`, `student_id`, `scheduled_at`, `conversation_id/sent_at`).
9. **Feedback visibility and identity:** specify who can read comments and whether mentor and student feedback are visible to the other participant. Admin report aggregates should avoid exposing comments unless authorized.
10. **UI status vocabulary:** replace labels `Accepted`, `Declined`, and `Ended` with API lifecycle states: `offered/active/declined/completed` for mentorships and `matched/rejected/withdrawn` for requests. A request acceptance should produce a mentorship offer/active transition; it should not overload one request status to represent the whole relationship.
11. **History seed data:** prototype has manually seeded history with no corresponding records. Production history should be derived from `mentorships`, meetings and feedback; historical imports need explicit migrated records.

## Suggested implementation order

1. Auth/profile provisioning, role authorization and `/me`.
2. Terms, preference options, profiles and mentor directory.
3. Requests, mentor/admin decision workflow and mentorship lifecycle.
4. Meetings, tasks, messaging and feedback.
5. Help tickets, admin operations, dashboard and CSV reporting.

This sequence lets the frontend replace its local mock state feature by feature while keeping the database as the source of truth.
