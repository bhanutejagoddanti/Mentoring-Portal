import { useEffect, useState } from 'react'
import { Panel, Title, DataTable, Chip, input, button, outline } from '../ui'
import { apiMentorStudents, apiMentorBulkAction } from '../api'
import MentorshipPage from './MentorshipPage'

function formatWhen(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 16)
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

export default function MentorStudentsPage({ user, data, onMessage }) {
  const [roster, setRoster] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null)
  const [checked, setChecked] = useState([])
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulk, setBulk] = useState({ action: 'task', title: '', description: '', due_date: '', busy: false, message: '' })

  async function load(silent = false) {
    if (!silent) setLoading(true)
    setError('')
    try {
      const result = await apiMentorStudents()
      setRoster(result)
      setSelected((current) => current || result?.items?.[0]?.mentorship_id || null)
    } catch (err) {
      setError(err.message || 'Unable to load your students')
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => { load() }, [user.id])

  const items = roster?.items || []
  const capacity = roster?.capacity || { active: 0, max: 1 }
  const percent = Math.min(100, Math.round((capacity.active / Math.max(1, capacity.max)) * 100))

  function toggleChecked(id) {
    setChecked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  }

  async function submitBulk(event) {
    event.preventDefault()
    if (!checked.length) {
      setBulk((current) => ({ ...current, message: 'Select at least one student.' }))
      return
    }
    setBulk((current) => ({ ...current, busy: true, message: '' }))
    try {
      const result = await apiMentorBulkAction({
        mentorship_ids: checked,
        action: bulk.action,
        title: bulk.title,
        description: bulk.description,
        due_date: bulk.due_date || null,
      })
      setBulk((current) => ({ ...current, busy: false, message: `Applied to ${result.created} student(s).` }))
      setChecked([])
      await load(true)
    } catch (err) {
      setBulk((current) => ({ ...current, busy: false, message: err.message }))
    }
  }

  return (
    <>
      <Title>My students</Title>
      {loading && <Panel><p className="text-sm text-slate-500">Loading your mentees…</p></Panel>}
      {error && <Panel><p role="alert" className="text-sm text-rose-700">{error}</p><button className={outline} onClick={load}>Retry</button></Panel>}
      {roster && (
        <>
          <Panel title="Capacity" subtitle="Active mentees against your configured maximum.">
            <div className="flex items-center justify-between text-sm">
              <b>{capacity.active} / {capacity.max} mentees</b>
              <span className="text-xs text-slate-500">{roster.settings?.open_to_quick_chats ? 'Quick chats open' : 'Quick chats paused'} · {roster.settings?.max_quick_chats_per_week ?? 2}/week</span>
            </div>
            <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
              <div className={`h-full rounded-full transition-all ${percent >= 100 ? 'bg-rose-500' : 'bg-gradient-to-r from-indigo-500 to-violet-500'}`} style={{ width: `${percent}%` }} />
            </div>
          </Panel>

          <Panel title="Mentee roster" subtitle="Next meeting, open tasks and last activity for every active student." action={
            <button className={button} disabled={!checked.length} onClick={() => setBulkOpen(true)}>Bulk action{checked.length ? ` (${checked.length})` : ''}</button>
          }>
            <DataTable
              headers={['', 'Student', 'Next meeting', 'Pending tasks', 'Last active', 'Open']}
              rows={items.map((item) => [
                <input type="checkbox" aria-label={`Select ${item.student.name}`} checked={checked.includes(item.mentorship_id)} onChange={() => toggleChecked(item.mentorship_id)} />,
                <span>
                  <b className="block">{item.student.name}</b>
                  <span className="text-xs text-slate-500">{item.student.email}</span>
                </span>,
                item.next_meeting ? formatWhen(item.next_meeting.start_time || item.next_meeting.scheduled_at) : '—',
                <Chip>{item.pending_tasks}</Chip>,
                <span className={item.inactive ? 'text-rose-700' : ''}>
                  {formatWhen(item.last_active)}
                  {item.inactive && <span className="ml-1 text-[10px] font-semibold uppercase">inactive</span>}
                </span>,
                <button className={outline} onClick={() => setSelected(item.mentorship_id)}>Workspace</button>,
              ])}
            />
            {!items.length && <p className="py-3 text-sm text-slate-500">No active mentees yet.</p>}
          </Panel>

          {selected && (
            <Panel title="Student workspace" subtitle="Switch students without leaving the workspace." action={
              <select className={`${input} max-w-xs`} value={selected} onChange={(event) => setSelected(event.target.value)} aria-label="Student switcher">
                {items.map((item) => <option key={item.mentorship_id} value={item.mentorship_id}>{item.student.name}</option>)}
              </select>
            }>
              <MentorshipPage user={user} data={data} onMessage={onMessage} onlyMentorshipId={selected} onChanged={() => load(true)} />
            </Panel>
          )}
        </>
      )}

      {bulkOpen && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-label="Bulk action">
          <form className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-card" onSubmit={submitBulk}>
            <h2 className="text-lg font-semibold text-slate-900">Bulk action · {checked.length} student(s)</h2>
            <div className="mt-3 flex gap-2">
              {['task', 'announcement'].map((action) => (
                <button key={action} type="button" className={bulk.action === action ? button : outline} onClick={() => setBulk((current) => ({ ...current, action }))}>
                  {action === 'task' ? 'Assign task' : 'Send announcement'}
                </button>
              ))}
            </div>
            <label className="mt-3 block text-sm">Title
              <input className={`${input} mt-1`} value={bulk.title} onChange={(event) => setBulk((current) => ({ ...current, title: event.target.value }))} required maxLength={240} />
            </label>
            <label className="mt-3 block text-sm">Description
              <textarea className={`${input} mt-1`} rows={3} value={bulk.description} onChange={(event) => setBulk((current) => ({ ...current, description: event.target.value }))} maxLength={5000} />
            </label>
            {bulk.action === 'task' && (
              <label className="mt-3 block text-sm">Due date
                <input className={`${input} mt-1`} type="date" value={bulk.due_date} onChange={(event) => setBulk((current) => ({ ...current, due_date: event.target.value }))} />
              </label>
            )}
            {bulk.message && <p role="status" className="mt-3 text-sm text-slate-700">{bulk.message}</p>}
            <div className="mt-4 flex gap-2">
              <button className={button} disabled={bulk.busy}>{bulk.busy ? 'Applying…' : 'Apply to selected'}</button>
              <button type="button" className={outline} onClick={() => setBulkOpen(false)}>Close</button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}
