-- Additive support for the 30 endpoint assignment against the supplied schema.
-- Apply after 003_communication.sql. No existing records are deleted.

ALTER TABLE public.mentorships
  ADD COLUMN IF NOT EXISTS closure_reason text;

ALTER TABLE public.academic_terms
  ADD COLUMN IF NOT EXISTS registration_start_date date,
  ADD COLUMN IF NOT EXISTS registration_end_date date,
  ADD COLUMN IF NOT EXISTS mentorship_deadline date;

ALTER TABLE public.action_items
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS assigned_to uuid REFERENCES public.user_profiles(id),
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.user_profiles(id),
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'Open';

ALTER TABLE public.meetings
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS duration_minutes integer,
  ADD COLUMN IF NOT EXISTS outcome text;

ALTER TABLE public.community_events
  ADD COLUMN IF NOT EXISTS duration_minutes integer;
ALTER TABLE public.community_resources
  ADD COLUMN IF NOT EXISTS storage_path text;
ALTER TABLE public.content_reports
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES public.user_profiles(id),
  ADD COLUMN IF NOT EXISTS resolution_note text;

ALTER TABLE public.mentorship_outcomes
  ADD COLUMN IF NOT EXISTS submitted_by uuid REFERENCES public.user_profiles(id),
  ADD COLUMN IF NOT EXISTS comments text,
  ADD COLUMN IF NOT EXISTS would_recommend boolean;

ALTER TABLE public.help_request_attachments
  ADD COLUMN IF NOT EXISTS storage_path text,
  ADD COLUMN IF NOT EXISTS mime_type text,
  ADD COLUMN IF NOT EXISTS file_size bigint,
  ADD COLUMN IF NOT EXISTS uploaded_by uuid REFERENCES public.user_profiles(id);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.user_profiles(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mentorships_student_status_idx ON public.mentorships(student_id, status);
CREATE INDEX IF NOT EXISTS mentorships_mentor_status_idx ON public.mentorships(mentor_id, status);
CREATE INDEX IF NOT EXISTS meetings_mentorship_scheduled_idx ON public.meetings(mentorship_id, scheduled_at);
CREATE INDEX IF NOT EXISTS action_items_mentorship_created_idx ON public.action_items(mentorship_id, created_at);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON public.audit_logs(entity_type, entity_id);
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_logs_admin_read ON public.audit_logs;
CREATE POLICY audit_logs_admin_read ON public.audit_logs FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

-- Keep uploaded help documents and community resources private. The Flask
-- backend writes with its server key and issues short-lived signed URLs after
-- applying ownership/membership checks.
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('mentoring-files', 'mentoring-files', false, 10485760,
  ARRAY['application/pdf','image/png','image/jpeg','image/webp','text/plain','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 10485760,
  allowed_mime_types = ARRAY['application/pdf','image/png','image/jpeg','image/webp','text/plain','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
DROP POLICY IF EXISTS "Authenticated users can access mentoring files" ON storage.objects;

-- Serialize creation by the canonical user pair so concurrent requests reuse
-- the same direct conversation instead of creating duplicates.
CREATE OR REPLACE FUNCTION public.get_or_create_direct_conversation(p_user_a uuid, p_user_b uuid, p_created_by uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE existing_id uuid; created_id uuid;
BEGIN
  IF p_user_a = p_user_b THEN RAISE EXCEPTION 'direct conversation participants must differ'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(LEAST(p_user_a::text, p_user_b::text) || ':' || GREATEST(p_user_a::text, p_user_b::text), 0));
  SELECT c.id INTO existing_id
  FROM conversations c
  WHERE c.type = 'direct' AND c.status = 'active'
    AND EXISTS (SELECT 1 FROM conversation_participants p WHERE p.conversation_id=c.id AND p.user_id=p_user_a AND p.status='active')
    AND EXISTS (SELECT 1 FROM conversation_participants p WHERE p.conversation_id=c.id AND p.user_id=p_user_b AND p.status='active')
    AND 2 = (SELECT count(*) FROM conversation_participants p WHERE p.conversation_id=c.id AND p.status='active')
  ORDER BY c.created_at ASC LIMIT 1;
  IF existing_id IS NOT NULL THEN RETURN existing_id; END IF;
  INSERT INTO conversations(type, status, created_by) VALUES ('direct', 'active', p_created_by) RETURNING id INTO created_id;
  INSERT INTO conversation_participants(conversation_id,user_id,role,status) VALUES
    (created_id,p_user_a,'member','active'), (created_id,p_user_b,'member','active');
  RETURN created_id;
END;
$$;
REVOKE ALL ON FUNCTION public.get_or_create_direct_conversation(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_or_create_direct_conversation(uuid, uuid, uuid) TO service_role;

-- Preserve any legacy repeated outcome rows. API writes record the submitting
-- participant; uniqueness is enforced per participant for all future rows.
CREATE UNIQUE INDEX IF NOT EXISTS mentorship_outcomes_submitter_unique
  ON public.mentorship_outcomes(mentorship_id, submitted_by)
  WHERE submitted_by IS NOT NULL;
