import { useEffect, useState } from 'react'
import { Panel, Title, input, button, outline } from '../ui'
import { apiMyMentorships, apiCloseMentorship, apiCreateMentorshipTask, apiUpdateTask, apiCreateMentorshipMeeting, apiUpdateMeeting, apiSaveMeetingNotes, apiSubmitMentorshipFeedback, apiMeetingTranscripts, apiUploadMeetingTranscript, apiDownloadMeetingTranscript } from '../api'

export default function MentorshipPage({ user, data, onMessage }) {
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
      return { ...row, meetings: [...meetings, meeting] }
    }))
  }

  async function perform(key, operation, onSuccess) {
    setBusy(key); setMessage(''); setError('')
    try {
      const result = await operation()
      onSuccess?.(result)
      setMessage('Saved.')
      return result
    } catch (err) {
      setError(err.message || 'The change could not be saved.')
      return null
    } finally { setBusy('') }
  }

  return <>
    <Title>My mentorship</Title>
    {loading && <Panel><p className="text-sm text-slate-500">Loading mentorships…</p></Panel>}
    {error && <Panel><p role="alert" className="text-sm text-rose-700">{error}</p><button className={outline} onClick={() => setReload((count) => count + 1)}>Refresh mentorships</button></Panel>}
    {!loading && !relationships.length && <Panel><p className="text-sm">No mentorship relationship is active yet.</p>{(data.requests || []).filter((r) => r.student_id === user.id).map((r) => <p key={r.id} className="mt-2 text-sm">{r.mentor} · {r.status}</p>)}</Panel>}
    {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
    {relationships.map((relationship) => {
      const student = relationship.student || {}
      const mentor = relationship.mentor || {}
      const peer = user.role === 'student' ? mentor : student
      const meetings = [...(relationship.meetings || [])].sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at))
      const tasks = relationship.tasks || []
      const completedCount = meetings.filter((m) => m.status === 'Completed').length
      return <div key={relationship.id} className="mb-4 grid gap-4 lg:grid-cols-2">
        <Panel title={`${user.role === 'student' ? 'Mentor' : 'Student'}: ${peer.name || 'Participant'}`}>
          <p className="text-sm">Status: {relationship.status}</p>
          <p className="mt-1 text-sm">Completed meetings: {completedCount} / {data.term?.min_meetings || data.term?.minMeetings || 0}</p>
          {onMessage && <button type="button" className={`${outline} mt-3`} onClick={() => onMessage({ user_id: peer.id, name: peer.name, role: peer.role })}>Open chat</button>}
          {relationship.status === 'Active' && <form className="mt-4 grid gap-2 border-t pt-3" onSubmit={async (event) => {
            event.preventDefault()
            const formElement = event.currentTarget
            const form = new FormData(formElement)
            const when = new Date(form.get('scheduled_at')).toISOString()
            const payload = { title: form.get('title'), description: form.get('description'), scheduled_at: when, duration_minutes: Number(form.get('duration_minutes')), meeting_link: form.get('meeting_link') || null }
            const result = await perform(`meeting-${relationship.id}`, () => apiCreateMentorshipMeeting(relationship.id, payload), ({ meeting }) => saveMeeting(relationship.id, meeting))
            if (result) formElement.reset()
          }}>
            <h3 className="font-medium">Schedule a meeting</h3>
            <input className={input} name="title" placeholder="Meeting title" required maxLength={160} />
            <textarea className={input} name="description" placeholder="Description" />
            <div className="grid gap-2 sm:grid-cols-2"><input className={input} aria-label="Meeting date and time" name="scheduled_at" type="datetime-local" required /><input className={input} aria-label="Meeting duration in minutes" name="duration_minutes" type="number" min="5" max="480" defaultValue="30" required /></div>
            <input className={input} name="meeting_link" type="url" placeholder="Meeting link (optional)" />
            <button className={button} disabled={busy === `meeting-${relationship.id}`}>Schedule</button>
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
            <MeetingNotes
              key={meeting.id}
              meeting={meeting}
              onUpdate={(changes) => perform(`meeting-update-${meeting.id}`, () => apiUpdateMeeting(meeting.id, changes), (result) => saveMeeting(relationship.id, result.meeting))}
              onSave={({ notes, outcome }) => perform(`notes-${meeting.id}`, () => apiSaveMeetingNotes(meeting.id, notes, outcome), (result) => saveMeeting(relationship.id, result.meeting))}
            />
          ))}</div>
          {relationship.feedback_eligible && <FeedbackForm busy={busy === `feedback-${relationship.id}`} onSubmit={(values) => perform(`feedback-${relationship.id}`, () => apiSubmitMentorshipFeedback(relationship.id, values), () => setRelationships((rows) => rows.map((r) => r.id === relationship.id ? { ...r, feedback_eligible: false } : r)))} />}
        </Panel>
      </div>
    })}
  </>
}

function MeetingNotes({ meeting, onSave, onUpdate }) {
  const [notes, setNotes] = useState(meeting.notes || '')
  const [outcome, setOutcome] = useState(meeting.outcome || '')
  const [editing, setEditing] = useState(false)
  async function update(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const scheduled = form.get('scheduled_at')
    const result = await onUpdate({ title: form.get('title'), scheduled_at: scheduled ? new Date(scheduled).toISOString() : meeting.scheduled_at, duration_minutes: Number(form.get('duration_minutes')), meeting_link: form.get('meeting_link') || null, status: form.get('status') })
    if (result) setEditing(false)
  }
  return <div className="rounded-lg border p-3">
    <p className="text-sm font-medium">{meeting.title || 'Meeting'} · {new Date(meeting.scheduled_at).toLocaleString()}</p>
    <p className="text-xs text-slate-500">{meeting.status}{meeting.meeting_link && <> · <a href={meeting.meeting_link} target="_blank" rel="noreferrer" className="text-indigo-700 underline">Join meeting</a></>}</p>
    {editing && <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={update}><input className={input} name="title" defaultValue={meeting.title || ''} required /><input className={input} name="scheduled_at" type="datetime-local" defaultValue={meeting.scheduled_at ? new Date(new Date(meeting.scheduled_at).getTime() - new Date(meeting.scheduled_at).getTimezoneOffset() * 60000).toISOString().slice(0,16) : ''} required /><input className={input} name="duration_minutes" type="number" min="5" max="480" defaultValue={meeting.duration_minutes || 30} required /><input className={input} name="meeting_link" type="url" defaultValue={meeting.meeting_link || ''} placeholder="Meeting link" /><select className={input} name="status" defaultValue={meeting.status || 'Scheduled'}><option>Scheduled</option><option>Completed</option><option>Cancelled</option><option>NoShow</option></select><div className="flex gap-2"><button className={button}>Save meeting</button><button className={outline} type="button" onClick={() => setEditing(false)}>Cancel</button></div></form>}
    <form className="mt-3 grid gap-2" onSubmit={(event) => { event.preventDefault(); onSave({ notes, outcome }) }}>
      <label className="text-sm">Shared notes<textarea className={`${input} mt-1`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={10000} /></label>
      <label className="text-sm">Meeting outcome<textarea className={`${input} mt-1`} value={outcome} onChange={(e) => setOutcome(e.target.value)} maxLength={10000} /></label>
      <button className={`${outline} justify-self-start`}>Save notes and outcome</button>
    </form>
    {!editing && <button type="button" className="mt-2 text-xs font-medium text-indigo-700 hover:underline" onClick={() => setEditing(true)}>Edit meeting details</button>}
    <MeetingTranscripts meetingId={meeting.id} />
  </div>
}

function MeetingTranscripts({ meetingId }) {
  const [files, setFiles] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    setError('')
    setBusy(true)
    try {
      const result = await apiMeetingTranscripts(meetingId)
      setFiles(result.items || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function upload(event) {
    event.preventDefault()
    const form = event.currentTarget
    setError('')
    setBusy(true)
    try {
      const result = await apiUploadMeetingTranscript(meetingId, new FormData(form))
      setFiles((items) => [result.transcript, ...(items || [])])
      form.reset()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function download(file) {
    setError('')
    try {
      const result = await apiDownloadMeetingTranscript(meetingId, file.id)
      window.location.assign(result.signed_url)
    } catch (err) {
      setError(err.message)
    }
  }

  return <details className="mt-3 border-t pt-2" onToggle={(event) => { if (event.currentTarget.open && files === null && !busy) load() }}>
    <summary className="cursor-pointer text-sm font-medium">Transcripts</summary>
    {error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}
    {files === null && !busy && error && <button type="button" className={outline} onClick={load}>Retry</button>}
    {files && <ul className="mt-2 space-y-2 text-sm">
      {files.map((file) => <li key={file.id}>
        <button type="button" className="break-all text-left text-indigo-700 underline" onClick={() => download(file)}>{file.file_name}</button>
        {file.summary && <p className="break-words text-slate-600">{file.summary}</p>}
      </li>)}
    </ul>}
    <form className="mt-3 grid gap-2" onSubmit={upload}>
      <label className="text-sm">Transcript (TXT or PDF)<input className={`${input} mt-1`} name="file" type="file" accept=".txt,.pdf" required /></label>
      <label className="text-sm">Summary (optional)<input className={`${input} mt-1`} name="summary" maxLength={2000} /></label>
      <button className={outline} disabled={busy}>Upload transcript</button>
    </form>
  </details>
}

function FeedbackForm({ busy, onSubmit }) {
  const [rating, setRating] = useState('5')
  const [comments, setComments] = useState('')
  const [submitted, setSubmitted] = useState(false)
  if (submitted) return <p className="mt-5 text-sm text-emerald-700">Feedback submitted.</p>
  return <form className="mt-5 grid gap-2 border-t pt-3" onSubmit={async (event) => { event.preventDefault(); const result = await onSubmit({ rating: Number(rating), comments }); if (result) setSubmitted(true) }}>
    <h3 className="font-medium">End-of-term feedback</h3>
    <select className={input} value={rating} onChange={(e) => setRating(e.target.value)}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} / 5</option>)}</select>
    <textarea className={input} value={comments} onChange={(e) => setComments(e.target.value)} placeholder="Comments" />
    <button className={button} disabled={busy}>Submit feedback</button>
  </form>
}
