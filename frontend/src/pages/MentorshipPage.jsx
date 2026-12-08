import { useEffect, useState } from 'react'
import { Panel, Title, input, button, outline } from '../ui'
import MeetingCard from '../components/MeetingCard'
import UserProfileModal from '../components/UserProfileModal'
import {
  apiMyMentorships, apiCloseMentorship, apiCreateMentorshipTask, apiUpdateTask,
  apiCreateMentorshipMeeting, apiUpdateMeeting, apiSaveMeetingNotes,
  apiSubmitMentorshipFeedback, apiProposeMeeting, apiRespondMeeting, apiAvailableSlots,
  apiSubmitTask, apiDownloadTaskSubmission,
} from '../api'

export default function MentorshipPage({ user, data, onMessage, onlyMentorshipId = null, onChanged }) {
  const [relationships, setRelationships] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)
  const [profileUser, setProfileUser] = useState(null)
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
      onChanged?.()
      return result
    } catch (err) {
      setError(err.message || 'The change could not be saved.')
      return null
    } finally { setBusy('') }
  }

  const visible = onlyMentorshipId ? relationships.filter((row) => String(row.id) === String(onlyMentorshipId)) : relationships
  const primaryRelationship = visible.find((row) => String(row.status || '').toLowerCase() === 'active') || visible[0]
  const primaryMentor = primaryRelationship ? (user.role === 'student' ? primaryRelationship.mentor : primaryRelationship.student) || {} : null
  const primaryCompleted = (primaryRelationship?.meetings || []).filter((meeting) => String(meeting.status || '').toLowerCase() === 'completed').length

  return <>
    <Title>My mentorship</Title>
    {!loading && <div className="mb-3 flex justify-end"><button type="button" className="text-xs font-semibold text-indigo-700 hover:underline" onClick={() => setReload((count) => count + 1)}>Refresh mentorship data</button></div>}
    {loading && <Panel><p className="text-sm text-slate-500">Loading mentorships…</p></Panel>}
    {error && <Panel><p role="alert" className="text-sm text-rose-700">{error}</p><button className={outline} onClick={() => setReload((count) => count + 1)}>Refresh mentorships</button></Panel>}
    {!loading && !visible.length && <Panel><p className="text-sm">No mentorship relationship is active yet.</p>{(data.requests || []).filter((r) => r.student_id === user.id).map((r) => <p key={r.id} className="mt-2 text-sm">{r.mentor} · {r.status}</p>)}</Panel>}
    {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
    {user.role === 'student' && primaryRelationship && primaryMentor && (
      <MentorBanner
        mentor={primaryMentor}
        relationship={primaryRelationship}
        completedCount={primaryCompleted}
        minMeetings={data.term?.min_meetings || data.term?.minMeetings || 0}
        termName={data.term?.name}
        onMessage={onMessage}
        onViewProfile={() => setProfileUser({ userId: primaryMentor.id, name: primaryMentor.name, role: primaryMentor.role })}
      />
    )}
    {visible.map((relationship) => {
      const student = relationship.student || {}
      const mentor = relationship.mentor || {}
      const peer = user.role === 'student' ? mentor : student
      const meetings = [...(relationship.meetings || [])].sort((a, b) => new Date(a.start_time || a.scheduled_at) - new Date(b.start_time || b.scheduled_at))
      const tasks = relationship.tasks || []
      const completedCount = meetings.filter((m) => ['completed', 'completed'].includes(String(m.status || '').toLowerCase())).length
      return <div key={relationship.id} className="mb-6">
        <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={`${user.role === 'student' ? 'Mentor' : 'Student'}: ${peer.name || 'Participant'}`}>
          <p className="text-sm">Status: {relationship.status}</p>
          <p className="mt-1 text-sm">Completed meetings: {completedCount} / {data.term?.min_meetings || data.term?.minMeetings || 0}</p>
          {onMessage && <button type="button" className={`${outline} mt-3`} onClick={() => onMessage({ user_id: peer.id, name: peer.name, role: peer.role })}>Open chat</button>}
          {relationship.status === 'Active' && (
            <ScheduleMeetingForm
              mentorId={mentor.id || user.id}
              busy={busy === `meeting-${relationship.id}`}
              onPropose={async (payload) => {
                const result = await perform(`meeting-${relationship.id}`, async () => {
                  try {
                    return await apiProposeMeeting({ mentorship_id: relationship.id, ...payload })
                  } catch (err) {
                    if (err.status !== 503) throw err
                    // Older database without the proposal workflow: schedule directly.
                    return await apiCreateMentorshipMeeting(relationship.id, { title: payload.title, description: payload.description, scheduled_at: payload.start_time, duration_minutes: Math.round((new Date(payload.end_time) - new Date(payload.start_time)) / 60000), meeting_link: payload.meeting_link })
                  }
                }, (saved) => { const meeting = saved?.meeting || saved; if (meeting?.id) saveMeeting(relationship.id, meeting) }, 'Meeting proposed.')
                return Boolean(result)
              }}
            />
          )}
          {relationship.status === 'Active' && user.role === 'mentor' && <form className="mt-4 grid gap-2 border-t pt-3" onSubmit={(event) => {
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
          <div className="grid gap-2">{tasks.map((task) => (
            <TaskItem
              key={task.id}
              task={task}
              user={user}
              busy={busy === `task-update-${task.id}` || busy === `submit-${task.id}`}
              onToggle={(done) => perform(`task-update-${task.id}`, () => apiUpdateTask(task.id, { done }), (result) => setRelationships((rows) => rows.map((r) => r.id === relationship.id ? { ...r, tasks: r.tasks.map((t) => t.id === task.id ? { ...t, ...result.task } : t) } : r)))}
              onSubmit={(form) => perform(`submit-${task.id}`, () => apiSubmitTask(task.id, form), (submission) => setRelationships((rows) => rows.map((r) => r.id === relationship.id ? { ...r, tasks: r.tasks.map((t) => t.id === task.id ? { ...t, submission, submissions: [submission, ...(t.submissions || [])] } : t) } : r)), 'Task submitted.')}
            />
          ))}</div>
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
          {relationship.feedback_eligible && <FeedbackForm showCareerOutcome={user.role === 'student'} busy={busy === `feedback-${relationship.id}`} onSubmit={(values) => perform(`feedback-${relationship.id}`, () => apiSubmitMentorshipFeedback(relationship.id, values), () => setRelationships((rows) => rows.map((r) => r.id === relationship.id ? { ...r, feedback_eligible: false, feedback_lock_reason: 'Feedback already submitted.' } : r)))} />}
          {!relationship.feedback_eligible && relationship.feedback_lock_reason && <p className="mt-4 text-xs text-slate-500">{relationship.feedback_lock_reason}</p>}
        </Panel>
        </div>
      </div>
    })}
    {profileUser && (
      <UserProfileModal
        userId={profileUser.userId}
        fallbackName={profileUser.name}
        fallbackRole={profileUser.role}
        onClose={() => setProfileUser(null)}
        onMessage={onMessage ? (target) => { setProfileUser(null); onMessage(target) } : undefined}
      />
    )}
  </>
}

function MentorBanner({ mentor = {}, relationship, completedCount = 0, minMeetings = 0, termName, onMessage, onViewProfile }) {
  const name = mentor.name || 'Your mentor'
  const initials = String(name).split(' ').filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase()
  const percent = minMeetings > 0 ? Math.min(100, Math.round((completedCount / minMeetings) * 100)) : 0
  return (
    <div className="mb-4 overflow-hidden rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 p-5 text-white shadow-card">
      <div className="flex flex-wrap items-center gap-4">
        <div className="grid size-14 shrink-0 place-items-center rounded-2xl bg-white/15 text-lg font-bold backdrop-blur">{initials || 'M'}</div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-indigo-100">Your mentor{termName ? ` · ${termName}` : ''}</p>
          <h2 className="truncate text-xl font-semibold">{name}</h2>
          <p className="truncate text-sm text-indigo-100">{mentor.email || 'IITM BS Mentoring'}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          {onMessage && <button type="button" className="rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-50" onClick={() => onMessage({ user_id: mentor.id, name: mentor.name, role: mentor.role })}>Message</button>}
          <button type="button" className="rounded-xl border border-white/30 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/20" onClick={onViewProfile}>View profile</button>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px] text-indigo-100">
        <span className="rounded-full bg-white/15 px-2.5 py-1 font-medium">{relationship.status}</span>
        <span className="rounded-full bg-white/15 px-2.5 py-1 font-medium">Meetings {completedCount} / {minMeetings || '—'}</span>
      </div>
      {minMeetings > 0 && <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/20"><div className="h-full rounded-full bg-white transition-all" style={{ width: `${percent}%` }} /></div>}
    </div>
  )
}


function TaskItem({ task, user, busy, onToggle, onSubmit }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const isStudent = user.role === 'student'
  const submission = task.submission
  const canToggle = !isStudent || Boolean(submission)
  return (
    <div className="border-b py-2 text-sm">
      <div className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-1"
          checked={Boolean(task.done)}
          disabled={!canToggle || busy}
          title={!canToggle ? 'Upload your work before marking the task done' : undefined}
          onChange={(event) => onToggle(event.target.checked)}
        />
        <div className="min-w-0 flex-1">
          <b className={task.done ? 'text-slate-400 line-through' : ''}>{task.title}</b>
          <span className="block text-xs text-slate-500">{task.description || ''}{task.due_date ? ` · Due ${task.due_date}` : ''}{isStudent && !submission ? ' · Upload to complete' : ''}</span>
          {submission && (
            <div className="mt-1 rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-900">
              <b>Submitted {new Date(submission.submitted_at).toLocaleString()}</b>
              {submission.note && <p className="mt-0.5 whitespace-pre-wrap">{submission.note}</p>}
              <div className="mt-1 flex flex-wrap items-center gap-3">
                {submission.file_name && <button type="button" className="font-medium text-indigo-700 underline" onClick={async () => { setError(''); try { const res = await apiDownloadTaskSubmission(submission.id); window.location.assign(res.signed_url) } catch (err) { setError(err.message) } }}>{submission.file_name}</button>}
                {submission.link && <a className="font-medium text-indigo-700 underline" href={submission.link} target="_blank" rel="noreferrer">Work link</a>}
              </div>
            </div>
          )}
          {error && <p role="alert" className="mt-1 text-xs text-rose-700">{error}</p>}
          {isStudent && !task.done && (open ? (
            <form className="mt-2 grid gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2" onSubmit={async (event) => {
              event.preventDefault()
              const formElement = event.currentTarget
              const ok = await onSubmit(new FormData(formElement))
              if (ok) { formElement.reset(); setOpen(false) }
            }}>
              <input className="block w-full text-xs" type="file" name="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx" aria-label="Task file" />
              <textarea className={`${input} text-xs`} name="note" rows={2} placeholder="What did you do? (optional)" maxLength={5000} />
              <input className={`${input} text-xs`} name="link" type="url" placeholder="Work link (optional)" />
              <div className="flex gap-1.5">
                <button className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50" disabled={busy}>Upload / submit</button>
                <button type="button" className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600" onClick={() => setOpen(false)}>Cancel</button>
              </div>
            </form>
          ) : (
            <button type="button" className="mt-1 text-xs font-semibold text-indigo-700 hover:underline" onClick={() => setOpen(true)}>{submission ? 'Submit an update' : 'Upload your work'}</button>
          ))}
        </div>
      </div>
    </div>
  )
}


function ScheduleMeetingForm({ mentorId, busy, onPropose }) {
  const [day, setDay] = useState(() => new Date().toISOString().slice(0, 10))
  const [duration, setDuration] = useState(30)
  const [slots, setSlots] = useState([])
  const [slot, setSlot] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setSlot('')
    apiAvailableSlots(mentorId, day, duration)
      .then((res) => { if (active) setSlots(res?.items || []) })
      .catch((err) => { if (active) { setSlots([]); setError(err.message || 'Could not load availability') } })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [mentorId, day, duration])

  const chosen = slots.find((item) => item.start === slot)
  return (
    <form className="mt-4 grid gap-2 border-t pt-3" onSubmit={async (event) => {
      event.preventDefault()
      if (!chosen) return
      const formElement = event.currentTarget
      const form = new FormData(formElement)
      const ok = await onPropose({ title: form.get('title'), description: form.get('description'), start_time: chosen.start, end_time: chosen.end, meeting_link: form.get('meeting_link') || null })
      if (ok) formElement.reset()
    }}>
      <h3 className="font-medium">Schedule a meeting</h3>
      <input className={input} name="title" placeholder="Meeting title" required maxLength={160} />
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm">Date
          <input className={`${input} mt-1`} type="date" value={day} min={new Date().toISOString().slice(0, 10)} onChange={(event) => setDay(event.target.value)} />
        </label>
        <label className="text-sm">Duration
          <select className={`${input} mt-1`} value={duration} onChange={(event) => setDuration(Number(event.target.value))}>
            <option value={15}>15 minutes</option>
            <option value={30}>30 minutes</option>
            <option value={45}>45 minutes</option>
            <option value={60}>60 minutes</option>
          </select>
        </label>
      </div>
      <label className="text-sm">Available slot <span className="text-xs text-slate-500">(your local time)</span>
        <select className={`${input} mt-1`} value={slot} onChange={(event) => setSlot(event.target.value)} disabled={loading} required>
          <option value="">{loading ? 'Loading availability…' : slots.length ? 'Choose a time' : 'No open slots this day'}</option>
          {slots.map((item) => (
            <option key={item.start} value={item.start}>
              {new Date(item.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} – {new Date(item.end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </option>
          ))}
        </select>
      </label>
      <textarea className={input} name="description" placeholder="Agenda (optional)" maxLength={2000} />
      <input className={input} name="meeting_link" type="url" placeholder="Custom meeting link (optional)" />
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <button className={button} disabled={busy || loading || !chosen}>{busy ? 'Proposing…' : 'Propose meeting'}</button>
    </form>
  )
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
