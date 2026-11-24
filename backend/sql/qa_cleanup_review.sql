BEGIN READ ONLY;

WITH qa_accounts AS (
  SELECT id, email FROM auth.users
  WHERE lower(email) IN ('qa.player.20261122@iitm.ac.in', 'qa.mentor.kavya@iitm.ac.in')
), qa_communities AS (
  SELECT id, name FROM public.communities WHERE name = 'QA Test Community'
), candidates AS (
  SELECT 'account' AS kind, id, email AS label FROM qa_accounts
  UNION ALL
  SELECT 'community', id, name FROM qa_communities
  UNION ALL
  SELECT 'ticket', id, ticket_type FROM public.help_requests
  WHERE user_id IN (SELECT id FROM qa_accounts)
  UNION ALL
  SELECT 'community message', id, sender_name FROM public.community_messages
  WHERE sender_id IN (SELECT id FROM qa_accounts) OR community_id IN (SELECT id FROM qa_communities)
  UNION ALL
  SELECT 'direct message', id, sender_name FROM public.direct_messages
  WHERE sender_id IN (SELECT id FROM qa_accounts)
  UNION ALL
  SELECT 'meeting', m.id, coalesce(m.title, 'Meeting') FROM public.meetings m
  JOIN public.mentorships r ON r.id = m.mentorship_id
  WHERE r.student_id IN (SELECT id FROM qa_accounts) OR r.mentor_id IN (SELECT id FROM qa_accounts)
  UNION ALL
  SELECT 'event', id, title FROM public.community_events
  WHERE community_id IN (SELECT id FROM qa_communities)
     OR meeting_link ~* '^https?://([a-z0-9-]+[.])*example[.](com|net|org)([:/?#]|$)'
  UNION ALL
  SELECT 'resource', id, title FROM public.community_resources
  WHERE community_id IN (SELECT id FROM qa_communities)
     OR (storage_path IS NULL AND url ~* '^https?://([a-z0-9-]+[.])*example[.](com|net|org)([:/?#]|$)')
)
SELECT kind, id, label FROM candidates ORDER BY kind, id;

SELECT c.name AS community, e.id, e.title, e.event_date, e.meeting_link
FROM public.community_events e JOIN public.communities c ON c.id = e.community_id
WHERE e.meeting_link ~* '^https?://meet[.]google[.]com/'
ORDER BY c.name, e.event_date;

SELECT collection.key, item.value->>'id' AS id
FROM public.app_state AS state
CROSS JOIN LATERAL jsonb_each(state.payload) AS collection
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(collection.value) = 'array' THEN collection.value ELSE '[]'::jsonb END
) AS item
WHERE collection.key IN ('mentors', 'students', 'tickets', 'messages', 'community_messages', 'meetings', 'communities')
  AND (
    lower(coalesce(item.value->>'email', item.value->>'user_email', item.value->>'sender_email', ''))
      IN ('qa.player.20261122@iitm.ac.in', 'qa.mentor.kavya@iitm.ac.in')
    OR item.value->>'name' = 'QA Test Community'
  )
ORDER BY collection.key, id;

ROLLBACK;
