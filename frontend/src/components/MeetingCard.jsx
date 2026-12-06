import { useEffect, useState } from 'react'
import { input, button, outline } from '../ui'
import { apiMeetingTranscripts, apiUploadMeetingTranscript, apiDownloadMeetingTranscript } from '../api'

const STATUS_LABELS = {
  pending: 'Pending confirmation',
  confirmed: 'Confirmed',
  cancelled: 'Cancelled',
  completed: 'Completed',
  declined: 'Declined',
}
const STATUS_STYLES = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  confirmed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
  completed: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  declined: 'bg-rose-50 text-rose-700 border-rose-200',
}

export function normalizeMeetingStatus(value) {
  const raw = String(value || '').toLowerCase()
  if (raw === 'scheduled') return 'confirmed'
  if (raw === 'noshow') return 'completed'
  return raw || 'confirmed'
}

export function formatLocal(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

export function StatusChip({ status }) {
  const key = normalizeMeetingStatus(status)
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLES[key] || STATUS_STYLES.cancelled}`}>{STATUS_LABELS[key] || key}</span>
}

function toLocalInput(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export default function MeetingCard({ meeting, currentUserId, busy, onRespond, onUpdate, onSaveNotes }) {
  const status = normalizeMeetingStatus(meeting.status)
  const start = new Date(meeting.start_time || meeting.scheduled_at)
  const end = meeting.end_time ? new Date(meeting.end_time) : new Date(start.getTime() + Number(meeting.duration_minutes || 30) * 60000)
  const now = Date.now()
  const isLive = status === 'confirmed' && now >= start.getTime() && now <= end.getTime()
  const canJoin = status === 'confirmed' && meeting.meet_link && now >= start.getTime() - 10 * 60000
  const isProposer = String(meeting.proposed_by || '') === String(currentUserId || '')
  const [notes, setNotes] = useState(meeting.notes || '')
  const [outcome, setOutcome] = useState(meeting.outcome || '')
  const [editing, setEditing] = useState(false)
  const [rescheduling, setRescheduling] = useState(false)
  const [newStart, setNewStart] = useState(toLocalInput(meeting.start_time || meeting.scheduled_at))
  const closed = ['cancelled', 'completed', 'declined'].includes(status)

  useEffect(() => { setNotes(meeting.notes || ''); setOutcome(meeting.outcome || '') }, [meeting.id, meeting.notes, meeting.outcome])

  async function respond(action, extra = {}) {
    const result = await onRespond(action, extra)
    if (result) { setRescheduling(false); setEditing(false) }
  }

  async function update(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const scheduled = form.get('scheduled_at')
    const result = await onUpdate({
      title: form.get('title'),
      scheduled_at: scheduled ? new Date(scheduled).toISOString() : meeting.scheduled_at,
      duration_minutes: Number(form.get('duration_minutes')),
      meeting_link: form.get('meeting_link') || null,
      status: form.get('status'),
    })
    if (result) setEditing(false)
  }

  return (
    <div className="rounded-lg border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">
            {meeting.title || 'Meeting'} · {formatLocal(start)}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <StatusChip status={meeting.status} />
            <span>{meeting.duration_minutes || Math.round((end - start) / 60000)} min</span>
            {meeting.meet_link && status === 'confirmed' && <span>· Google Meet ready</span>}
          </p>
        </div>
        {isLive && <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white"><span className="size-1.5 animate-pulse rounded-full bg-white" />LIVE</span>}
      </div>

      {status === 'pending' && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {isProposer ? (
            <>
              <span className="text-xs text-amber-700">Awaiting confirmation from the other participant</span>
              <button className={outline} disabled={busy} onClick={() => respond('cancel')}>Cancel</button>
            </>
          ) : (
            <>
              <button className={button} disabled={busy} onClick={() => respond('accept')}>Accept</button>
              <button className={outline} disabled={busy} onClick={() => setRescheduling((value) => !value)}>Reschedule</button>
              <button className={outline} disabled={busy} onClick={() => respond('decline')}>Decline</button>
            </>
          )}
        </div>
      )}

      {status === 'confirmed' && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {meeting.meet_link ? (
            canJoin ? (
              <a className={button} href={meeting.meet_link} target="_blank" rel="noreferrer">Join Google Meet</a>
            ) : (
              <span className={`${outline} cursor-not-allowed opacity-60`} title="The join link opens 10 minutes before the meeting">Join Google Meet · opens 10 min before</span>
            )
          ) : (
            <span className="text-xs text-amber-700">No Meet link yet. Google Calendar is not configured.</span>
          )}
          <button className={outline} disabled={busy} onClick={() => setRescheduling((value) => !value)}>Reschedule</button>
          <button className={outline} disabled={busy} onClick={() => respond('cancel')}>Cancel</button>
          {now > end.getTime() && <button className={outline} disabled={busy} onClick={() => respond('complete')}>Mark completed</button>}
        </div>
      )}

      {rescheduling && !closed && (
        <form className="mt-3 grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-[1fr_auto_auto]" onSubmit={(event) => { event.preventDefault(); if (newStart) respond('reschedule', { new_start_time: new Date(newStart).toISOString() }) }}>
          <input className={input} type="datetime-local" value={newStart} onChange={(event) => setNewStart(event.target.value)} required aria-label="New meeting time" />
          <button className={button} disabled={busy}>Propose new time</button>
          <button type="button" className={outline} onClick={() => setRescheduling(false)}>Cancel</button>
        </form>
      )}

      {editing && (
        <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={update}>
          <input className={input} name="title" defaultValue={meeting.title || ''} required />
          <input className={input} name="scheduled_at" type="datetime-local" defaultValue={toLocalInput(meeting.start_time || meeting.scheduled_at)} required />
          <input className={input} name="duration_minutes" type="number" min="5" max="480" defaultValue={meeting.duration_minutes || 30} required />
          <input className={input} name="meeting_link" type="url" defaultValue={meeting.meeting_link || meeting.meet_link || ''} placeholder="Meeting link" />
          <select className={input} name="status" defaultValue={status === 'confirmed' ? 'confirmed' : status}>
            <option value="pending">pending</option><option value="confirmed">confirmed</option><option value="cancelled">cancelled</option><option value="completed">completed</option>
          </select>
          <div className="flex gap-2">
            <button className={button}>Save meeting</button>
            <button className={outline} type="button" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}

      {!closed && (
        <form className="mt-3 grid gap-2" onSubmit={(event) => { event.preventDefault(); onSaveNotes({ notes, outcome }) }}>
          <label className="text-sm">Shared notes<textarea className={`${input} mt-1`} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={10000} /></label>
          <label className="text-sm">Meeting outcome<textarea className={`${input} mt-1`} value={outcome} onChange={(event) => setOutcome(event.target.value)} maxLength={10000} /></label>
          <button className={`${outline} justify-self-start`} disabled={busy}>Save notes and outcome</button>
        </form>
      )}

      {!editing && <button type="button" className="mt-2 text-xs font-medium text-indigo-700 hover:underline" onClick={() => setEditing(true)}>Edit meeting details</button>}
      <MeetingTranscripts meetingId={meeting.id} />
    </div>
  )
}

export function MeetingTranscripts({ meetingId }) {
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
