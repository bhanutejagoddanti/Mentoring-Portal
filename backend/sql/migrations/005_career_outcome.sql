-- Career outcome captured with end-of-term mentorship feedback.
-- Apply after 004_assignment_api_support.sql. Additive and idempotent.

ALTER TABLE public.mentorship_outcomes
  ADD COLUMN IF NOT EXISTS career_outcome text
  CHECK (career_outcome IN ('internship', 'job', 'higher_studies', 'still_looking'));
