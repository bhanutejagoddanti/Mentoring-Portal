# Deployment and rollback

## Local and staging verification

1. Follow the frontend and backend setup instructions. Use a dedicated Supabase project with test Student, Mentor and Admin accounts. For a fresh database, apply `backend/sql/master_setup.sql` then migrations `004_assignment_api_support.sql`, `005_normalized_mentorship_workflow.sql`, `005_career_outcome.sql`, and `006_portal_workflow_fixes.sql` in order, and verify with `backend/sql/verify_database.sql`.
2. Set `SUPABASE_URL`, the publishable key and the service-role key in the backend environment. Add `OPENROUTER_API_KEY` if testing live embeddings. Give Vite the API URL and the optional Supabase URL and publishable key for Realtime. Start Flask on port 5001 and Vite on port 5173.
3. Run `python -m pytest -q` from `backend`. From `frontend`, run `npm ci`, `npm run build`, `npx playwright install chromium` and `npm run test:browser`. The browser suite uses local fixtures. In staging, use two participants and a third account to verify private chat, uploads, meeting updates, and the notification bell from separate sessions.
4. Verify `GET /api/health` and `GET /api/health/ready`, reopen each saved profile and meeting, download an uploaded file as a participant, and confirm an unrelated account cannot open it. Verify ticket decisions and assignment from Admin and reopen the ticket as its owner. Check the notification bell while Realtime is disconnected and after reconnecting.

## Release

1. Record the deployed source revision, frontend build, environment settings and database backup reference. Back up database records and Storage objects separately and verify that the backup can be restored to staging.
2. In the production backend environment set `APP_ENV=production`, `FLASK_DEBUG=false`, a generated `SECRET_KEY`, and a comma-separated list of exact HTTPS frontend origins. Keep the Supabase service-role and OpenRouter keys in server secrets. Verify the frontend bundle only uses the publishable key. Rotate any credential confirmed exposed before release.
3. Run `backend/sql/qa_cleanup_review.sql` in the target project to list candidate IDs. Confirm each ID with the team, including the Google Meet links, and check dependent records before deletion. Back up affected rows and files. Delete only the approved records and verify the student, mentor and admin flows again. The review script reads records and leaves them intact.
4. Apply `005_career_outcome.sql` and `006_portal_workflow_fixes.sql` after `005_normalized_mentorship_workflow.sql`. Verify the notifications table is in the `supabase_realtime` publication, the Storage bucket is private, and application assets include `robots.txt`. Deploy the backend with Gunicorn (`gunicorn --bind 0.0.0.0:5001 --workers 2 --threads 8 wsgi:app`, also automated by `backend/start.sh` when `APP_ENV=production`) and the versioned `frontend/dist` build over HTTPS. Repeat the staging checks against approved smoke-test accounts.

## Rollback

1. Return traffic to the previous frontend build and backend revision if health or core workflows fail. Recheck authentication, visibility of moderated messages, and support actions against that revision.
2. Migration 006 adds functions and a moderation marker and tightens database permissions. Keep the permissions in place during a code rollback. The old community client may show previously moderated messages through the old API, so temporarily disable that surface or keep the patched API until it can be verified.
3. Restore a backup into a separate project to inspect missing or damaged data. Recover the affected records and files after reviewing changes since the backup. A full database restore requires agreeing on the downtime and reconciling records created since the snapshot.
