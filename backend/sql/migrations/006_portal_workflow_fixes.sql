BEGIN;

CREATE OR REPLACE FUNCTION public.update_mentor_portal_profile(p_user_id uuid, p_changes jsonb)
RETURNS text LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  profile mentor_profiles%ROWTYPE;
  changes mentor_profiles%ROWTYPE;
BEGIN
  SELECT * INTO profile FROM mentor_profiles WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'profile_not_found'; END IF;
  changes := jsonb_populate_record(profile, p_changes);
  IF changes.slots < (SELECT count(*) FROM mentorships WHERE mentor_id = p_user_id AND status = 'Active') THEN
    RETURN 'capacity_in_use';
  END IF;
  UPDATE mentor_profiles SET
    title = changes.title, field = changes.field, industry = changes.industry,
    background = changes.background, bio = changes.bio, linkedin = changes.linkedin,
    mode = changes.mode, hours = changes.hours, slots = changes.slots,
    available = changes.available
  WHERE id = profile.id;
  RETURN 'updated';
END;
$$;

CREATE OR REPLACE FUNCTION public.match_eligible_mentors(
  query_embedding vector(1536), candidate_ids uuid[], match_count integer
)
RETURNS TABLE (mentor_id uuid, similarity double precision)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT mv.mentor_id, 1 - (mv.embedding <=> query_embedding)
  FROM mentor_vectors mv
  WHERE mv.mentor_id = ANY(candidate_ids)
  ORDER BY mv.embedding <=> query_embedding, mv.mentor_id
  LIMIT greatest(1, least(match_count, 50));
$$;

CREATE OR REPLACE FUNCTION public.decide_community_request(
  p_request_id uuid, p_reviewer_id uuid, p_reviewer_name text,
  p_decision text, p_note text, p_moderators uuid[]
)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  req community_requests%ROWTYPE;
  community communities%ROWTYPE;
  member_count integer;
BEGIN
  SELECT * INTO req FROM community_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Community request not found', 'status', 404); END IF;
  IF req.status <> 'Pending' THEN
    RETURN jsonb_build_object('error', 'This request has already been decided', 'status', 409);
  END IF;
  IF p_decision = 'Approved' THEN
    IF EXISTS (
      SELECT 1 FROM unnest(p_moderators) AS candidate(user_id)
      WHERE NOT EXISTS (SELECT 1 FROM user_profiles up WHERE up.id = candidate.user_id AND up.active AND up.approved)
    ) THEN
      RETURN jsonb_build_object('error', 'Each moderator must be an active, approved user', 'status', 400);
    END IF;
    INSERT INTO communities(name, description, category, visibility, creator_id)
    VALUES (req.community_name, coalesce(req.description, ''), coalesce(req.category, 'General'), 'public', req.requester_id)
    RETURNING * INTO community;
    IF req.requester_id IS NOT NULL THEN
      INSERT INTO community_members(community_id, user_id, role, status)
      VALUES (community.id, req.requester_id, 'owner', 'active');
    END IF;
    INSERT INTO community_members(community_id, user_id, role, status)
    SELECT DISTINCT community.id, candidate.user_id, 'moderator', 'active'
    FROM unnest(p_moderators) AS candidate(user_id)
    WHERE candidate.user_id IS DISTINCT FROM req.requester_id;
  ELSIF p_decision = 'Requested Changes' AND req.moderation_note = p_note THEN
    RETURN jsonb_build_object('request', to_jsonb(req));
  ELSIF p_decision NOT IN ('Rejected', 'Requested Changes') THEN
    RETURN jsonb_build_object('error', 'Unsupported community request decision', 'status', 400);
  END IF;

  UPDATE community_requests SET
    status = CASE WHEN p_decision = 'Requested Changes' THEN 'Pending' ELSE p_decision END,
    reviewed_by = p_reviewer_id, reviewed_by_name = p_reviewer_name, reviewed_at = now(),
    rejection_reason = CASE WHEN p_decision = 'Rejected' THEN p_note ELSE NULL END,
    moderation_note = CASE WHEN p_decision = 'Requested Changes' THEN p_note ELSE NULL END,
    created_community_id = community.id
  WHERE id = p_request_id RETURNING * INTO req;

  INSERT INTO community_request_reviews(community_request_id, decision, reason, reviewed_by, reviewed_by_name, created_community_id)
  VALUES (req.id, p_decision, p_note, p_reviewer_id, p_reviewer_name, community.id);

  IF community.id IS NULL THEN
    RETURN jsonb_build_object('request', to_jsonb(req));
  END IF;
  SELECT count(*) INTO member_count FROM community_members cm WHERE cm.community_id = community.id;
  RETURN jsonb_build_object('request', to_jsonb(req), 'community', to_jsonb(community) || jsonb_build_object('member_count', member_count));
END;
$$;

ALTER TABLE public.community_messages ADD COLUMN IF NOT EXISTS removed_at timestamptz;
DROP POLICY IF EXISTS community_messages_visible ON public.community_messages;
CREATE POLICY community_messages_visible ON public.community_messages AS RESTRICTIVE
  FOR SELECT TO authenticated USING (removed_at IS NULL);

CREATE OR REPLACE FUNCTION public.remove_reported_community_message(
  p_community_id uuid, p_report_id uuid, p_actor_id uuid, p_note text
)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  report content_reports%ROWTYPE;
BEGIN
  SELECT * INTO report FROM content_reports
  WHERE id = p_report_id AND community_id = p_community_id FOR UPDATE;
  IF NOT FOUND OR report.message_id IS NULL THEN RETURN NULL; END IF;

  UPDATE community_messages SET removed_at = now()
  WHERE id = report.message_id AND community_id = p_community_id AND removed_at IS NULL;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM community_messages WHERE id = report.message_id AND community_id = p_community_id AND removed_at IS NOT NULL) THEN
      RETURN to_jsonb(report);
    END IF;
    RETURN NULL;
  END IF;

  UPDATE content_reports SET status = 'Actioned', reviewed_by = p_actor_id, resolution_note = p_note
  WHERE id = report.id RETURNING * INTO report;
  INSERT INTO audit_logs(actor_id, action, entity_type, entity_id, metadata)
  VALUES (p_actor_id, 'community_message.removed', 'community_message', report.message_id::text,
          jsonb_build_object('report_id', report.id, 'community_id', p_community_id));
  RETURN to_jsonb(report);
END;
$$;

ALTER TABLE public.meeting_transcripts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authenticated users can access mentoring files" ON storage.objects;
DROP POLICY IF EXISTS "conversation_participants_insert_own" ON public.conversation_participants;
DROP POLICY IF EXISTS "conversation_participants_update_admin" ON public.conversation_participants;
DROP POLICY IF EXISTS "notifications_own_insert" ON public.notifications;

CREATE OR REPLACE FUNCTION public.apply_admin_help_update(
  p_ticket_id uuid, p_admin_id uuid, p_updated_at timestamptz,
  p_changes jsonb, p_action text, p_note text
)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  ticket help_requests%ROWTYPE;
  changes help_requests%ROWTYPE;
  admin_name text;
BEGIN
  SELECT * INTO ticket FROM help_requests WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND OR ticket.updated_at IS DISTINCT FROM p_updated_at THEN RETURN NULL; END IF;
  SELECT name INTO admin_name FROM user_profiles WHERE id = p_admin_id AND role = 'admin' AND active;
  IF NOT FOUND THEN RETURN NULL; END IF;
  changes := jsonb_populate_record(ticket, p_changes);
  IF p_action = 'help_request.assigned' AND NOT EXISTS (
    SELECT 1 FROM user_profiles WHERE id = changes.assigned_admin AND role = 'admin' AND active
  ) THEN RETURN NULL; END IF;

  UPDATE help_requests SET status = changes.status, reply = changes.reply,
    decision = changes.decision, resolution_notes = changes.resolution_notes,
    resolved_by = changes.resolved_by, assigned_admin = changes.assigned_admin,
    assigned_admin_name = changes.assigned_admin_name, updated_at = now()
  WHERE id = p_ticket_id RETURNING * INTO ticket;

  INSERT INTO intervention_logs(ticket_id, help_request_id, admin_id, performed_by, performed_by_name,
    action_taken, action, notes, decision, resolution)
  VALUES (ticket.id, ticket.id, p_admin_id, p_admin_id, admin_name,
    CASE WHEN p_action = 'help_request.assigned' THEN 'Assigned to ' || ticket.assigned_admin_name ELSE 'Help status changed to ' || ticket.status END,
    CASE WHEN p_action = 'help_request.assigned' THEN 'Reassignment' ELSE 'Decision' END,
    p_note, p_changes->>'decision', p_changes->>'resolution_notes');

  IF p_changes->>'decision' = 'More Information Requested' THEN
    INSERT INTO help_request_messages(help_request_id, sender_id, sender_name, sender_role, message, is_internal)
    VALUES (ticket.id, p_admin_id, admin_name, 'admin', p_note, false);
  END IF;
  INSERT INTO audit_logs(actor_id, action, entity_type, entity_id, metadata)
  VALUES (p_admin_id, p_action, 'help_request', ticket.id::text,
    jsonb_strip_nulls(jsonb_build_object('status', p_changes->>'status', 'decision', p_changes->>'decision',
      'assigned_admin_id', p_changes->>'assigned_admin')));
  RETURN to_jsonb(ticket);
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public' AND tablename = 'notifications'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.update_mentor_portal_profile(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.match_eligible_mentors(vector, uuid[], integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.decide_community_request(uuid, uuid, text, text, text, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.remove_reported_community_message(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_admin_help_update(uuid, uuid, timestamptz, jsonb, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_mentor_portal_profile(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.match_eligible_mentors(vector, uuid[], integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.decide_community_request(uuid, uuid, text, text, text, uuid[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.remove_reported_community_message(uuid, uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_admin_help_update(uuid, uuid, timestamptz, jsonb, text, text) TO service_role;

COMMIT;
