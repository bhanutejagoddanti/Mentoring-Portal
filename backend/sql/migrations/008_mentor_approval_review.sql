-- =============================================================================
-- 008: Mentor approval workflow + admin profile inspection fields
-- Run in the Supabase SQL editor after 007_mentorship_workspaces.sql.
-- =============================================================================
begin;

-- Approval state lives on mentor_profiles; user_profiles.approved remains the
-- authoritative login gate and is kept in sync by the review endpoint.
alter table public.mentor_profiles add column if not exists approval_status text not null default 'pending';
alter table public.mentor_profiles add column if not exists rejection_comment text;
alter table public.mentor_profiles add column if not exists reviewed_by uuid references public.user_profiles(id) on delete set null;
alter table public.mentor_profiles add column if not exists reviewed_at timestamptz;
alter table public.mentor_profiles add column if not exists github_url text;

alter table public.student_profiles add column if not exists cgpa numeric(4, 2);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'student_profiles_cgpa_check') then
    alter table public.student_profiles add constraint student_profiles_cgpa_check check (cgpa is null or (cgpa >= 0 and cgpa <= 10));
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'mentor_profiles_approval_status_check') then
    alter table public.mentor_profiles
      add constraint mentor_profiles_approval_status_check
      check (approval_status in ('pending', 'approved', 'rejected'));
  end if;
end $$;

-- Existing approved mentors keep working.
update public.mentor_profiles mp
set approval_status = 'approved'
from public.user_profiles up
where mp.user_id = up.id and up.approved = true and mp.approval_status = 'pending';

-- Mentors blocked in user_profiles but not yet reviewed are still pending.
update public.mentor_profiles mp
set approval_status = 'pending'
from public.user_profiles up
where mp.user_id = up.id and up.approved = false and mp.approval_status = 'approved';

create index if not exists idx_mentor_profiles_approval on public.mentor_profiles(approval_status);
create index if not exists idx_mentor_profiles_reviewed_by on public.mentor_profiles(reviewed_by);

commit;
