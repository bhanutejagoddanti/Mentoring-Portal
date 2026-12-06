-- =============================================================================
-- 007: Mentorship workspaces, ad-hoc quick chats and unified availability
-- Run in the Supabase SQL editor after 006_portal_workflow_fixes.sql.
--
-- Mapping to the existing schema:
--   * dm_threads            -> conversations
--   * tasks                 -> action_items (already scoped to mentorship_id)
--   * meetings.start_time   -> backfilled from scheduled_at
--   * mentorships.status    keeps the existing vocabulary (Active/Completed/
--     Terminated) and additionally allows the workflow values Pending/Declined.
-- =============================================================================
begin;

-- -----------------------------------------------------------------------------
-- 1. Mentor settings (capacity + quick-chat limits + weekly availability)
-- -----------------------------------------------------------------------------
create table if not exists public.mentor_settings (
  mentor_id uuid primary key references public.user_profiles(id) on delete cascade,
  max_mentee_capacity integer not null default 5 check (max_mentee_capacity between 1 and 100),
  open_to_quick_chats boolean not null default true,
  max_quick_chats_per_week integer not null default 2 check (max_quick_chats_per_week between 0 and 50),
  weekly_availability jsonb not null default '{
    "mon": [["04:00", "12:00"]],
    "tue": [["04:00", "12:00"]],
    "wed": [["04:00", "12:00"]],
    "thu": [["04:00", "12:00"]],
    "fri": [["04:00", "12:00"]]
  }'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.mentor_settings (mentor_id, max_mentee_capacity, open_to_quick_chats)
select mp.user_id, greatest(1, least(100, coalesce(mp.slots, 5))), coalesce(mp.available, true)
from public.mentor_profiles mp
on conflict (mentor_id) do nothing;

-- -----------------------------------------------------------------------------
-- 2. Meetings: proposal workflow + Google Meet fields
-- -----------------------------------------------------------------------------
alter table public.meetings add column if not exists proposed_by uuid references public.user_profiles(id) on delete set null;
alter table public.meetings add column if not exists start_time timestamptz;
alter table public.meetings add column if not exists end_time timestamptz;
alter table public.meetings add column if not exists meet_link text;
alter table public.meetings add column if not exists google_event_id text;
alter table public.meetings add column if not exists updated_at timestamptz not null default now();

update public.meetings
set start_time = scheduled_at
where start_time is null;

update public.meetings
set end_time = coalesce(start_time, scheduled_at) + make_interval(mins => coalesce(duration_minutes, 30))
where end_time is null;

alter table public.meetings alter column start_time set not null;
alter table public.meetings alter column end_time set not null;

alter table public.meetings drop constraint if exists meetings_status_check;
alter table public.meetings add constraint meetings_status_check
  check (status in ('Scheduled', 'Completed', 'Cancelled', 'NoShow',
                    'pending', 'confirmed', 'cancelled', 'completed', 'declined'));

create index if not exists idx_mentorship_meetings_start on public.meetings(mentorship_id, start_time);
create index if not exists idx_meetings_start on public.meetings(start_time);
create index if not exists idx_meetings_google_event on public.meetings(google_event_id);

-- -----------------------------------------------------------------------------
-- 3. Ad-hoc sessions (quick connects / coffee chats inside a DM thread)
-- -----------------------------------------------------------------------------
create table if not exists public.ad_hoc_sessions (
  id uuid primary key default gen_random_uuid(),
  dm_thread_id uuid not null references public.conversations(id) on delete cascade,
  mentor_id uuid not null references public.user_profiles(id) on delete cascade,
  student_id uuid not null references public.user_profiles(id) on delete cascade,
  agenda text,
  start_time timestamptz not null,
  end_time timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'declined', 'completed', 'cancelled')),
  meet_link text,
  google_event_id text,
  proposed_by uuid references public.user_profiles(id) on delete set null,
  proposal_message_id uuid references public.direct_messages(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time > start_time)
);

create index if not exists idx_ad_hoc_mentor_start on public.ad_hoc_sessions(mentor_id, start_time);
create index if not exists idx_ad_hoc_student_start on public.ad_hoc_sessions(student_id, start_time);
create index if not exists idx_ad_hoc_thread on public.ad_hoc_sessions(dm_thread_id);
create index if not exists idx_ad_hoc_status on public.ad_hoc_sessions(status);

-- -----------------------------------------------------------------------------
-- 4. Mentorship-scoped notes and announcements
-- -----------------------------------------------------------------------------
create table if not exists public.session_notes (
  id uuid primary key default gen_random_uuid(),
  mentorship_id uuid references public.mentorships(id) on delete cascade,
  ad_hoc_session_id uuid references public.ad_hoc_sessions(id) on delete cascade,
  meeting_id uuid references public.meetings(id) on delete cascade,
  author_id uuid references public.user_profiles(id) on delete set null,
  notes text not null,
  outcome text,
  created_at timestamptz not null default now(),
  constraint session_notes_parent check (mentorship_id is not null or ad_hoc_session_id is not null or meeting_id is not null)
);

create index if not exists idx_session_notes_mentorship on public.session_notes(mentorship_id, created_at desc);

create table if not exists public.mentorship_messages (
  id uuid primary key default gen_random_uuid(),
  mentorship_id uuid not null references public.mentorships(id) on delete cascade,
  sender_id uuid references public.user_profiles(id) on delete set null,
  content text not null,
  message_type text not null default 'announcement',
  created_at timestamptz not null default now()
);

create index if not exists idx_mentorship_messages_mentorship on public.mentorship_messages(mentorship_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 5. RLS policies
-- -----------------------------------------------------------------------------
alter table public.mentor_settings enable row level security;
drop policy if exists "mentor_settings_read" on public.mentor_settings;
create policy "mentor_settings_read" on public.mentor_settings for select to authenticated using (true);
drop policy if exists "mentor_settings_insert_own" on public.mentor_settings;
create policy "mentor_settings_insert_own" on public.mentor_settings for insert to authenticated with check (mentor_id = auth.uid());
drop policy if exists "mentor_settings_update_own" on public.mentor_settings;
create policy "mentor_settings_update_own" on public.mentor_settings for update to authenticated using (mentor_id = auth.uid()) with check (mentor_id = auth.uid());

alter table public.ad_hoc_sessions enable row level security;
drop policy if exists "ad_hoc_sessions_select_participant" on public.ad_hoc_sessions;
create policy "ad_hoc_sessions_select_participant" on public.ad_hoc_sessions for select to authenticated
  using (mentor_id = auth.uid() or student_id = auth.uid());
drop policy if exists "ad_hoc_sessions_insert_participant" on public.ad_hoc_sessions;
create policy "ad_hoc_sessions_insert_participant" on public.ad_hoc_sessions for insert to authenticated
  with check (mentor_id = auth.uid() or student_id = auth.uid());
drop policy if exists "ad_hoc_sessions_update_participant" on public.ad_hoc_sessions;
create policy "ad_hoc_sessions_update_participant" on public.ad_hoc_sessions for update to authenticated
  using (mentor_id = auth.uid() or student_id = auth.uid())
  with check (mentor_id = auth.uid() or student_id = auth.uid());

alter table public.meetings enable row level security;
drop policy if exists "meetings_participant_select" on public.meetings;
create policy "meetings_participant_select" on public.meetings for select to authenticated
  using (exists (select 1 from public.mentorships m where m.id = meetings.mentorship_id and (m.mentor_id = auth.uid() or m.student_id = auth.uid())));
drop policy if exists "meetings_participant_insert" on public.meetings;
create policy "meetings_participant_insert" on public.meetings for insert to authenticated
  with check (exists (select 1 from public.mentorships m where m.id = meetings.mentorship_id and (m.mentor_id = auth.uid() or m.student_id = auth.uid())));
drop policy if exists "meetings_participant_update" on public.meetings;
create policy "meetings_participant_update" on public.meetings for update to authenticated
  using (exists (select 1 from public.mentorships m where m.id = meetings.mentorship_id and (m.mentor_id = auth.uid() or m.student_id = auth.uid())))
  with check (exists (select 1 from public.mentorships m where m.id = meetings.mentorship_id and (m.mentor_id = auth.uid() or m.student_id = auth.uid())));

alter table public.session_notes enable row level security;
drop policy if exists "session_notes_participant" on public.session_notes;
create policy "session_notes_participant" on public.session_notes for all to authenticated
  using (exists (select 1 from public.mentorships m where m.id = session_notes.mentorship_id and (m.mentor_id = auth.uid() or m.student_id = auth.uid())))
  with check (exists (select 1 from public.mentorships m where m.id = session_notes.mentorship_id and (m.mentor_id = auth.uid() or m.student_id = auth.uid())));

alter table public.mentorship_messages enable row level security;
drop policy if exists "mentorship_messages_participant" on public.mentorship_messages;
create policy "mentorship_messages_participant" on public.mentorship_messages for select to authenticated
  using (exists (select 1 from public.mentorships m where m.id = mentorship_messages.mentorship_id and (m.mentor_id = auth.uid() or m.student_id = auth.uid())));
drop policy if exists "mentorship_messages_sender_insert" on public.mentorship_messages;
create policy "mentorship_messages_sender_insert" on public.mentorship_messages for insert to authenticated
  with check (sender_id = auth.uid() and exists (select 1 from public.mentorships m where m.id = mentorship_messages.mentorship_id and (m.mentor_id = auth.uid() or m.student_id = auth.uid())));

grant select, insert, update on public.mentor_settings, public.ad_hoc_sessions, public.session_notes, public.mentorship_messages to authenticated;

-- Realtime for the DM proposal cards and session updates.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'direct_messages') then
      alter publication supabase_realtime add table public.direct_messages;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ad_hoc_sessions') then
      alter publication supabase_realtime add table public.ad_hoc_sessions;
    end if;
  end if;
end $$;

commit;
