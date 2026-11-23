# API Design — IITM BS Mentoring Portal

This document records the current backend design and how it maps to the supplied Supabase schema. The concrete route reference, request details and verification status are in [API_DOCUMENTATION.md](API_DOCUMENTATION.md).

## Architecture and conventions

- Flask serves the application API under `/api`; the frontend base URL is configured by `VITE_API_BASE_URL`.
- Supabase Auth authenticates users. The backend loads the authoritative role, approval and active state from `user_profiles` for each protected request.
- The Flask server uses the Supabase service-role client for database and Storage operations. The browser only receives the user's access token; service-role credentials must remain server-side.
- UUIDs are used for database resource IDs. Client identity fields such as `student_id`, `mentor_id`, `reviewed_by` and `assigned_admin_id` are checked against the authenticated user or validated database records.
- Resource APIs are the source of truth for profile, mentorship, community, message, support and admin writes. Legacy `/api/state` endpoints remain for compatibility with older, non-critical screens; they are not used for business-critical writes.
- Access checks are enforced in Flask and reinforced by Supabase RLS. Private files are stored in the private `mentoring-files` bucket and exposed through short-lived signed URLs after authorization.

## Supplied-schema mapping

| Feature | Source of truth | Implementation notes |
|---|---|---|
| Accounts and roles | `auth.users`, `user_profiles`, role-specific profile tables | `user_profiles` controls role, approval and active access. |
| Student profile and career goals | `student_profiles`, `career_goals` | Career goals are replaced through a transaction-backed RPC. |
| Mentor discovery | `mentor_profiles`, `mentor_expertise`, `preference_options`, `mentor_vectors` | Filters and recommendations use approved, active mentor records; semantic search has a keyword fallback. |
| Mentorship requests and assignments | `mentorship_requests`, `mentorship_preferences`, `mentorships` | Request creation and decisions use transaction-backed RPCs to protect term windows and mentor capacity. |
| Tasks and meetings | `action_items`, `meetings`, `mentorship_outcomes` | Participant checks guard task, meeting, notes and feedback operations. |
| Communities | `communities`, `community_members`, `community_messages`, `message_replies`, `message_reactions`, `community_events`, `community_resources`, `content_reports` | UUID records, visibility checks, moderator operations and private resource storage. |
| Direct communication | `conversations`, `conversation_participants`, `direct_messages`, `message_reads` | A database RPC serializes direct-conversation creation; participants own their read receipts. |
| Support | `help_requests`, `help_request_messages`, `help_request_attachments`, `intervention_logs` | Ticket ownership and admin actions are checked server-side. |
| Admin settings and history | `academic_terms`, `preference_options`, `audit_logs`, `user_profiles` | Admin endpoints validate changes and record audit entries for audited operations. |
| Notifications | `notifications` | Users may only read/update their own notifications; notification creation is restricted to trusted backend/admin paths. |

## API surface

The 30 assigned endpoints are implemented. They cover profile and career goals, mentor search/recommendations, mentorship lifecycle/tasks/meetings/feedback, community members/messages/replies/events/resources/report moderation, direct conversations/read receipts, notifications, help documents/status/assignment, academic terms, preference taxonomy, audit logs and account status. See [API_DOCUMENTATION.md](API_DOCUMENTATION.md) for the complete method/path list and supporting UI routes.

## Database migration sequence

For a new database, run `backend/supabase_setup.sql`, then migrations 001 through 005 in numeric order. For an existing database at migration 003, apply:

1. `backend/sql/migrations/004_assignment_api_support.sql`
2. `backend/sql/migrations/005_normalized_mentorship_workflow.sql`

Migration 004 adds endpoint-support columns, audit logging, the atomic direct-conversation RPC and private Storage configuration. Migration 005 adds transactional mentorship request/decision and career-goal RPCs. Both are additive; apply them before using APIs that depend on those objects. The migrations have not been applied by this code change.

## Validation status

- Backend pytest: **49 passed, 1 skipped**. The skipped live-write E2E case requires explicit opt-in; route registration/auth smoke coverage and a read-only Supabase connectivity probe pass.
- Frontend: `npm run build` succeeds.
- The suite does not perform live writes for all 30 APIs. Verify the new migrations and use test accounts/test data for end-to-end write validation before production use.
