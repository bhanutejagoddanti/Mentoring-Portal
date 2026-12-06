-- Remove synthetic/debug accounts that pollute the mentor catalogue and show
-- up as AI mentor matches.
--
-- Run this in the Supabase SQL Editor. Deleting from auth.users cascades to
-- public.user_profiles (and its dependent rows) because the profile FK is
-- `references auth.users(id) on delete cascade`.
--
-- Canonical demo logins are preserved:
--   student@iitm.ac.in, mentor@iitm.ac.in, admin@iitm.ac.in
--
-- The checklist mentioned 4 debug accounts, but the live project currently has
-- more synthetic accounts from repeated debug/QA/E2E runs. Step 1 previews the
-- exact list before anything is deleted.

-- ===========================================================================
-- Step 1: preview (read-only). Run this first and confirm the list.
-- ===========================================================================
SELECT id, name, email, role, created_at
FROM public.user_profiles
WHERE (
    email ILIKE 'dbg\_%' ESCAPE '\'
    OR email ILIKE 'roster\_%' ESCAPE '\'
    OR email ILIKE 'qa\_%' ESCAPE '\'
    OR email ILIKE 'e2e\_%' ESCAPE '\'
  )
  AND email NOT IN ('student@iitm.ac.in', 'mentor@iitm.ac.in', 'admin@iitm.ac.in')
ORDER BY created_at;

-- ===========================================================================
-- Step 2: delete script-created accounts (dbg_/roster_/qa_/e2e_).
-- These are safe to remove: they are created by automated test/debug runs.
-- ===========================================================================
BEGIN;

DELETE FROM auth.users
WHERE id IN (
  SELECT id
  FROM public.user_profiles
  WHERE (
      email ILIKE 'dbg\_%' ESCAPE '\'
      OR email ILIKE 'roster\_%' ESCAPE '\'
      OR email ILIKE 'qa\_%' ESCAPE '\'
      OR email ILIKE 'e2e\_%' ESCAPE '\'
    )
    AND email NOT IN ('student@iitm.ac.in', 'mentor@iitm.ac.in', 'admin@iitm.ac.in')
);

COMMIT;

-- ===========================================================================
-- Step 3 (optional): manually created test/demo accounts.
-- These may be used for live demos. Uncomment only if you do not need them.
-- ===========================================================================
-- BEGIN;
-- DELETE FROM auth.users
-- WHERE id IN (
--   SELECT id
--   FROM public.user_profiles
--   WHERE (email ILIKE 'teststudent99@%' OR email ILIKE 'demomentoriitm@%')
--     AND email NOT IN ('student@iitm.ac.in', 'mentor@iitm.ac.in', 'admin@iitm.ac.in')
-- );
-- COMMIT;

-- ===========================================================================
-- Step 4: verify. Only the real/demo accounts should remain for these patterns.
-- ===========================================================================
SELECT role, count(*) AS accounts
FROM public.user_profiles
GROUP BY role
ORDER BY role;
