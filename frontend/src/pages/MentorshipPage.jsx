import { useEffect, useState } from 'react'
import { Panel, Title, input, button, outline } from '../ui'
import MeetingCard from '../components/MeetingCard'
import {
  apiMyMentorships, apiCloseMentorship, apiCreateMentorshipTask, apiUpdateTask,
  apiCreateMentorshipMeeting, apiUpdateMeeting, apiSaveMeetingNotes,
  apiSubmitMentorshipFeedback, apiProposeMeeting, apiRespondMeeting,
} from '../api'

export default function MentorshipPage({ user, data, onMessage, onlyMentorshipId = null }) {
  const [relationships, setRelationships] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    apiMyMentorships().then((result) => {
      if (active) setRelationships(result?.items || [])
    })
      .catch((err) => { if (active) setError(err.message || 'Unable to load mentorships') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [user.id, reload])

  function saveMeeting(relationshipId, meeting) {
    setRelationships((rows) => rows.map((row) => {
      if (row.id !== relationshipId) return row
      const meetings = (row.meetings || []).filter((item) => item.id !== meeting.id)
      return { ...row, meetings: [...meetings, meeting].sort((a, b) => new Date(a.start_time || a.scheduled_at) - new Date(b.start_time || b.scheduled_at)) }
    }))
  }

  async function perform(key, operation, onSuccess, successText = 'Saved.') {
    setBusy(key); setMessage(''); setError('')
    try {
      const result = await operation()
      onSuccess?.(result)
      setMessage(successText)
      return result
    } catch (err) {
      setError(err.message || 'The change could not be saved.')
      return null
    } finally { setBusy('') }
  }

  const visible = onlyMentorshipId ? relationships.filter((row) => String(row.id) === String(onlyMentorshipId)) : relationships

  return <>
    <Title>My mentorship</Title>
    {loading && <Panel><p className="text-sm text-slate-500">Loading mentorships…</p></Panel>}
    {error && <Panel><p role="alert" className="text-sm text-rose-700">{error}</p><button className={outline} onClick={() => setReload((count) => count + 1)}>Refresh mentorships</button></Panel>}
    {!loading && !visible.length && <Panel><p className="text-sm">No mentorship relationship is active yet.</p>{(data.requests || []).filter((r) => r.student_id === user.id).map((r) => <p key={r.id} className="mt-2 text-sm">{r.mentor} · {r.status}</p>)}</Panel>}
    {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
    {visible.map((relationship) => {
      const student = relationship.student || {}
      const mentor = relationship.mentor || {}
      const peer = user.role === 'student' ? mentor : student
      const meetings = [...(relationship.meetings || [])].sort((a, b) => new Date(a.start_time || a.scheduled_at) - new Date(b.start_time || b.scheduled_at))
      const tasks = relationship.tasks || []
      const completedCount = meetings.filter((m) => ['completed', 'completed'].includes(String(m.status || '').toLowerCase())).length
      return <div key={relationship.id} className="mb-4 grid gap-4 lg:grid-cols-2">
        <Panel title={`${user.role === 'student' ? 'Mentor' : 'Student'}: ${peer.name || 'Participant'}`}>
          <p className="text-sm">Status: {relationship.status}</p>
          <p className="mt-1 text-sm">Completed meetings: {completedCount} / {data.term?.min_meetings || data.term?.minMeetings || 0}</p>
          {onMessage && <button type="button" className={`${outline} mt-3`} onClick={() => onMessage({ user_id: peer.id, name: peer.name, role: peer.role })}>Open chat</button>}
          {relationship.status === 'Active' && <form className="mt-4 grid gap-2 border-t pt-3" onSubmit={async (event) => {
            event.preventDefault()
            const formElement = event.currentTarget
            const form = new FormData(formElement)
            const start = new Date(form.get('scheduled_at'))
            const duration = Number(form.get('duration_minutes'))
            const end = new Date(start.getTime() + duration * 60000)
            const payload = { mentorship_id: relationship.id, title: form.get('title'), description: form.get('description'), start_time: start.toISOString(), end_time: end.toISOString() }
            const result = await perform(`meeting-${relationship.id}`, async () => {
              try {
                return await apiProposeMeeting(payload)
              } catch (err) {
                if (err.status !== 503) throw err
                // Migration 007 not applied yet: keep direct scheduling usable.
                return await apiCreateMentorshipMeeting(relationship.id, { title: payload.title, description: payload.description, scheduled_at: payload.start_time, duration_minutes: duration, meeting_link: form.get('meeting_link') || null })
              }
            }, (saved) => { const meeting = saved?.meeting || saved; if (meeting?.id) saveMeeting(relationship.id, meeting) }, 'Meeting proposed.')
            if (result) formElement.reset()
          }}>
            <h3 className="font-medium">Schedule a meeting</h3>
            <input className={input} name="title" placeholder="Meeting title" required maxLength={160} />
            <textarea className={input} name="description" placeholder="Description" />
            <div className="grid gap-2 sm:grid-cols-2"><input className={input} aria-label="Meeting date and time" name="scheduled_at" type="datetime-local" required /><input className={input} aria-label="Meeting duration in minutes" name="duration_minutes" type="number" min="5" max="480" defaultValue="30" required /></div>
            <input className={input} name="meeting_link" type="url" placeholder="Meeting link (optional)" />
            <button className={button} disabled={busy === `meeting-${relationship.id}`}>Propose meeting</button>
          </form>}
          {relationship.status === 'Active' && <form className="mt-4 grid gap-2 border-t pt-3" onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const payload = { title: form.get('title'), description: form.get('description'), due_date: form.get('due_date') || null, assigned_user_id: form.get('assigned_user_id') || student.id }
            perform(`task-${relationship.id}`, () => apiCreateMentorshipTask(relationship.id, payload), (result) => setRelationships((rows) => rows.map((r) => r.id === relationship.id ? { ...r, tasks: [...r.tasks, result.task] } : r)))
            event.currentTarget.reset()
          }}>
            <h3 className="font-medium">Add a task</h3>
            <input className={input} name="title" placeholder="Task title" required maxLength={240} />
            <textarea className={input} name="description" placeholder="Description (optional)" />
            <input className={input} name="due_date" type="date" />
            <select className={input} name="assigned_user_id" defaultValue={student.id}><option value={student.id}>{student.name || 'Student'}</option><option value={mentor.id}>{mentor.name || 'Mentor'}</option></select>
            <button className={outline} disabled={busy === `task-${relationship.id}`}>Add task</button>
          </form>}
          {relationship.status === 'Active' && <form className="mt-4 border-t pt-3" onSubmit={(event) => {
            event.preventDefault()
            const reason = new FormData(event.currentTarget).get('reason')
            perform(`close-${relationship.id}`, () => apiCloseMentorship(relationship.id, reason), (result) => setRelationships((rows) => rows.map((r) => r.id === relationship.id ? result.mentorship : r)))
          }}>
            <label className="mb-2 block text-sm">Close reason (optional)<input className={`${input} mt-1`} name="reason" maxLength={2000} /></label>
            <button className={outline} disabled={busy === `close-${relationship.id}`}>Close mentorship</button>
          </form>}
        </Panel>
        <Panel title="Tasks and meetings">
          <h3 className="mb-2 font-medium">Tasks</h3>
          <div className="grid gap-2">{tasks.map((task) => <label key={task.id} className="flex items-start gap-2 border-b py-2 text-sm"><input type="checkbox" checked={task.done} onChange={(event) => perform(`task-update-${task.id}`, () => apiUpdateTask(task.id, { done: event.target.checked }), (result) => setRelationships((rows) => rows.map((r) => r.id === relationship.id ? { ...r, tasks: r.tasks.map((t) => t.id === task.id ? result.task : t) } : r)))} /><span>{task.title}<span className="block text-xs text-slate-500">{task.description || ''} {task.due_date ? `· Due ${task.due_date}` : ''}</span></span></label>)}</div>
          <h3 className="mb-2 mt-5 font-medium">Meetings</h3>
          {!meetings.length && <p className="text-sm text-slate-500">No meetings scheduled.</p>}
          <div className="grid gap-3">{meetings.map((meeting) => (
            <MeetingCard
              key={meeting.id}
              meeting={meeting}
              currentUserId={user.id}
              busy={busy === `respond-${meeting.id}`}
              onRespond={async (action, extra) => {
                const result = await perform(`respond-${meeting.id}`, () => apiRespondMeeting(meeting.id, { action, ...extra }), (saved) => saveMeeting(relationship.id, saved))
                if (result?.warning) setMessage(`Saved. ${result.warning}`)
                return result
              }}
              onUpdate={(changes) => perform(`meeting-update-${meeting.id}`, () => apiUpdateMeeting(meeting.id, changes), (result) => saveMeeting(relationship.id, result.meeting))}
              onSaveNotes={({ notes, outcome }) => perform(`notes-${meeting.id}`, () => apiSaveMeetingNotes(meeting.id, notes, outcome), (result) => saveMeeting(relationship.id, result.meeting))}
            />
          ))}</div>
          {relationship.feedback_eligible && <FeedbackForm showCareerOutcome={user.role === 'student'} busy={busy === `feedback-${relationship.id}`} onSubmit={(values) => perform(`feedback-${relationship.id}`, () => apiSubmitMentorshipFeedback(relationship.id, values), () => setRelationships((rows) => rows.map((r) => r.id === relationship.id ? { ...r, feedback_eligible: false } : r)))} />}
        </Panel>
      </div>
    })}
  </>
}

function FeedbackForm({ busy, onSubmit, showCareerOutcome = false }) {
  const [rating, setRating] = useState('5')
  const [comments, setComments] = useState('')
  const [careerOutcome, setCareerOutcome] = useState('')
  const [submitted, setSubmitted] = useState(false)
  if (submitted) return <p className="mt-5 text-sm text-emerald-700">Feedback submitted.</p>
  return <form className="mt-5 grid gap-2 border-t pt-3" onSubmit={async (event) => { event.preventDefault(); const result = await onSubmit({ rating: Number(rating), comments, career_outcome: showCareerOutcome ? (careerOutcome || null) : null }); if (result) setSubmitted(true) }}>
    <h3 className="font-medium">End-of-term feedback</h3>
    <select className={input} value={rating} onChange={(e) => setRating(e.target.value)} aria-label="Rating">{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} / 5</option>)}</select>
    {showCareerOutcome && (
      <>
        <span className="text-xs font-medium text-slate-600">Career outcome</span>
        <select className={input} value={careerOutcome} onChange={(e) => setCareerOutcome(e.target.value)} aria-label="Career outcome">
          <option value="">Prefer not to say</option>
          <option value="internship">Internship</option>
          <option value="job">Job</option>
          <option value="higher_studies">Higher studies</option>
          <option value="still_looking">Still looking</option>
        </select>
      </>
    )}
    <textarea className={input} value={comments} onChange={(e) => setComments(e.target.value)} placeholder="Comments" />
    <button className={button} disabled={busy}>Submit feedback</button>
  </form>
}
