-- 009 Single IIC administrator + conventional help-desk lifecycle
--
-- Run once in the Supabase SQL editor after 008. The script is idempotent and
-- non-destructive: surplus administrator accounts are deactivated, not deleted,
-- so the change can be reversed by setting active = true again.
--
-- Canonical admin: admin@iitm.ac.in when present, otherwise the earliest admin.

BEGIN;

-- 1. Relax the old four-value constraint first, migrate legacy statuses, then
--    install the canonical lifecycle constraint.
ALTER TABLE public.help_requests DROP CONSTRAINT IF EXISTS help_requests_status_check;

UPDATE public.help_requests
SET status = CASE status
  WHEN 'Submitted' THEN 'Open'
  WHEN 'Under Review' THEN 'In Progress'
  WHEN 'Additional Information Required' THEN 'Waiting on Requester'
  WHEN 'Approved' THEN 'Resolved'
  WHEN 'Rejected' THEN 'Closed'
  ELSE status
END
WHERE status IN ('Submitted', 'Under Review', 'Additional Information Required', 'Approved', 'Rejected');

ALTER TABLE public.help_requests ADD CONSTRAINT help_requests_status_check
  CHECK (status IN ('Open', 'In Progress', 'Waiting on Requester', 'Resolved', 'Closed'));

-- 2. Keep exactly one active administrator (the IIC owner of the help desk).
WITH canonical AS (
  SELECT id FROM public.user_profiles
  WHERE role = 'admin'
  ORDER BY (email = 'admin@iitm.ac.in') DESC, created_at ASC
  LIMIT 1
)
UPDATE public.user_profiles
SET active = false
WHERE role = 'admin'
  AND id <> (SELECT id FROM canonical);

-- 3. Auto-route every unassigned ticket to the sole active administrator.
WITH admin AS (
  SELECT id, name FROM public.user_profiles
  WHERE role = 'admin' AND active AND approved
  ORDER BY (email = 'admin@iitm.ac.in') DESC, created_at ASC
  LIMIT 1
)
UPDATE public.help_requests h
SET assigned_admin = admin.id, assigned_admin_name = admin.name
FROM admin
WHERE h.assigned_admin IS NULL;

-- 4. updated_at is the canonical "last activity" timestamp shown in the queue.
UPDATE public.help_requests
SET updated_at = GREATEST(updated_at, created_at);

CREATE INDEX IF NOT EXISTS idx_help_requests_updated
  ON public.help_requests(updated_at DESC);

COMMIT;
