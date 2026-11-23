-- Atomic request creation and mentor decisions. Apply after migration 004.
CREATE OR REPLACE FUNCTION public.create_mentorship_request(
  p_student_id uuid,
  p_mentor_id uuid,
  p_goal text,
  p_message text,
  p_preferences jsonb DEFAULT '[]'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE term_row academic_terms%ROWTYPE; mentor_row mentor_profiles%ROWTYPE;
        active_count integer; req mentorship_requests%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_student_id::text || ':mentorship_request', 0));
  SELECT * INTO term_row FROM academic_terms WHERE is_active ORDER BY start_date DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'no_active_term'; END IF;
  IF current_date < COALESCE(term_row.registration_start_date, term_row.start_date)
     OR current_date > COALESCE(term_row.registration_end_date, term_row.close_date) THEN
    RAISE EXCEPTION 'request_window_closed';
  END IF;
  IF EXISTS (SELECT 1 FROM mentorship_requests WHERE student_id=p_student_id AND term_id=term_row.id AND status <> 'Cancelled') THEN
    RAISE EXCEPTION 'request_already_exists';
  END IF;
  SELECT mp.* INTO mentor_row
  FROM mentor_profiles mp JOIN user_profiles up ON up.id=mp.user_id
  WHERE mp.user_id=p_mentor_id AND up.role='mentor' AND up.approved AND up.active AND mp.available
  FOR UPDATE OF mp;
  IF NOT FOUND THEN RAISE EXCEPTION 'mentor_unavailable'; END IF;
  SELECT count(*) INTO active_count FROM mentorships WHERE mentor_id=p_mentor_id AND status='Active';
  IF active_count >= mentor_row.slots THEN RAISE EXCEPTION 'mentor_at_capacity'; END IF;
  INSERT INTO mentorship_requests(student_id,mentor_id,student_name,student_email,mentor_name,term_id,term_name,goal,message,preferences,status)
  SELECT p_student_id,p_mentor_id,student.name,student.email,mentor.name,term_row.id,term_row.name,p_goal,p_message,COALESCE(p_preferences,'[]'::jsonb),'Pending'
  FROM user_profiles student CROSS JOIN user_profiles mentor
  WHERE student.id=p_student_id AND mentor.id=p_mentor_id
  RETURNING * INTO req;
  RETURN to_jsonb(req);
END; $$;

CREATE OR REPLACE FUNCTION public.decide_mentorship_request(p_request_id uuid,p_decision text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE req mentorship_requests%ROWTYPE; mentor_slots integer; active_count integer;
        relationship mentorships%ROWTYPE;
BEGIN
  SELECT * INTO req FROM mentorship_requests WHERE id=p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'request_not_found'; END IF;
  IF req.status <> 'Pending' THEN RAISE EXCEPTION 'request_already_decided'; END IF;
  IF p_decision='Declined' THEN
    UPDATE mentorship_requests SET status='Declined',updated_at=now() WHERE id=p_request_id RETURNING * INTO req;
    RETURN jsonb_build_object('request',to_jsonb(req),'mentorship',NULL);
  END IF;
  IF p_decision <> 'Accepted' THEN RAISE EXCEPTION 'invalid_decision'; END IF;
  SELECT slots INTO mentor_slots FROM mentor_profiles WHERE user_id=req.mentor_id AND available FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'mentor_unavailable'; END IF;
  SELECT count(*) INTO active_count FROM mentorships WHERE mentor_id=req.mentor_id AND status='Active';
  IF active_count >= mentor_slots THEN RAISE EXCEPTION 'mentor_at_capacity'; END IF;
  INSERT INTO mentorships(request_id,student_id,mentor_id,term_id,status,start_date)
    VALUES(req.id,req.student_id,req.mentor_id,req.term_id,'Active',now()) RETURNING * INTO relationship;
  UPDATE mentorship_requests SET status='Accepted',updated_at=now() WHERE id=p_request_id RETURNING * INTO req;
  RETURN jsonb_build_object('request',to_jsonb(req),'mentorship',to_jsonb(relationship));
END; $$;

REVOKE ALL ON FUNCTION public.create_mentorship_request(uuid,uuid,text,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.decide_mentorship_request(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_mentorship_request(uuid,uuid,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.decide_mentorship_request(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.replace_student_career_goals(p_user_id uuid,p_goals jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE student_profile_id uuid; goal jsonb; output jsonb;
BEGIN
  SELECT id INTO student_profile_id FROM student_profiles WHERE user_id=p_user_id;
  IF student_profile_id IS NULL THEN RAISE EXCEPTION 'student_profile_not_found'; END IF;
  IF jsonb_typeof(p_goals) <> 'array' THEN RAISE EXCEPTION 'goals_must_be_array'; END IF;
  DELETE FROM career_goals WHERE student_id=student_profile_id;
  FOR goal IN SELECT value FROM jsonb_array_elements(p_goals) LOOP
    INSERT INTO career_goals(student_id,goal_title,target_timeline,status)
    VALUES(student_profile_id,goal->>'goal_title',NULLIF(goal->>'target_timeline',''),COALESCE(NULLIF(goal->>'status',''),'In Progress'));
  END LOOP;
  SELECT COALESCE(jsonb_agg(to_jsonb(cg) ORDER BY cg.created_at),'[]'::jsonb) INTO output
  FROM career_goals cg WHERE cg.student_id=student_profile_id;
  RETURN output;
END; $$;
REVOKE ALL ON FUNCTION public.replace_student_career_goals(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_student_career_goals(uuid,jsonb) TO service_role;
