import { useEffect, useState } from 'react'
import { Panel, Title, Chip, DataTable, input, button, outline } from '../ui'
import { fields } from '../data'
import { apiMentorProfile, apiUpdateMentorProfile, apiMentorSettings, apiUpdateMentorSettings } from '../api'

export function MentorRequests({ user, data, setStatus }) {
  const requests = data.requests.filter((item) => item.mentor === user.name)
  return (
    <>
      <Title>Requests</Title>
      <Panel>
        {requests.length ? (
          <div className="grid gap-3">
            {requests.map((item) => (
              <div key={item.id} className="rounded-xl border border-slate-200 p-4 transition hover:border-slate-300 hover:shadow-card">
                <div className="flex items-center justify-between">
                  <b>{item.student}</b>
                  <Chip>{item.status}</Chip>
                </div>
                <p className="mt-2 text-sm">Goal: {item.goal}</p>
                <p className="mt-1 text-sm text-slate-500">Message: {item.message || '—'}</p>
                {item.status === 'Pending' && (
                  <div className="mt-3 flex gap-2">
                    <button className={button} onClick={() => setStatus(item.id, 'Accepted')}>
                      Accept
                    </button>
                    <button className={outline} onClick={() => setStatus(item.id, 'Declined')}>
                      Decline
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-500">No requests.</p>
        )}
      </Panel>
    </>
  )
}

export function MyStudents({ user, data, updateData, onChat, setStatus }) {
  const students = data.requests.filter(
    (item) => item.mentor === user.name && ['Accepted', 'Ended'].includes(item.status),
  )
  const [selected, setSelected] = useState('')
  const [task, setTask] = useState('')
  const messages = data.messages.filter((item) => item.from === selected || item.to === selected)

  function assignTask(event) {
    event.preventDefault()
    if (!task.trim()) return
    updateData((current) => ({
      ...current,
      tasks: [...current.tasks, { id: Date.now(), student: selected, title: task, done: false }],
    }))
    setTask('')
  }

  return (
    <>
      <Title>My students</Title>
      <div className="grid gap-4 lg:grid-cols-[250px_1fr]">
        <Panel title="This term">
          {students.length ? (
            students.map((item) => (
              <button
                key={item.id}
                onClick={() => setSelected(item.student)}
                className={`mb-2 w-full rounded-xl border p-3 text-left text-sm transition ${selected === item.student ? 'border-indigo-600 bg-indigo-50' : 'border-slate-200 hover:border-slate-300'}`}
              >
                <b className="block">{item.student}</b>
                <span className="text-slate-500">{item.term}</span>
              </button>
            ))
          ) : (
            <p className="text-sm text-slate-500">No students yet.</p>
          )}
        </Panel>
        {selected ? (
          <div className="grid gap-4">
            <Panel title="Tasks">
              <div className="grid gap-2">
                {data.tasks
                  .filter((item) => item.student === selected)
                  .map((item) => (
                    <p key={item.id} className="text-sm">
                      {item.done ? '✓' : '○'} {item.title}
                    </p>
                  ))}
              </div>
              <form className="mt-3 flex gap-2" onSubmit={assignTask}>
                <input
                  className={input}
                  value={task}
                  onChange={(event) => setTask(event.target.value)}
                  placeholder="New task"
                />
                <button className={button}>Assign</button>
              </form>
            </Panel>
            <Panel title="Chat">
              <div className="mb-3 max-h-36 overflow-auto">
                {messages.map((item, index) => (
                  <p key={index} className="text-sm">
                    <b>{item.from}:</b> {item.text}
                  </p>
                ))}
              </div>
              <form className="flex gap-2" onSubmit={(event) => onChat(event, selected)}>
                <input className={input} name="message" placeholder="Message" required />
                <button className={button}>Send</button>
              </form>
              <button
                className={`${outline} mt-3`}
                onClick={() => {
                  const request = students.find((item) => item.student === selected)
                  if (request?.status === 'Accepted') setStatus(request.id, 'Ended')
                }}
              >
                End mentorship
              </button>
            </Panel>
          </div>
        ) : (
          <Panel>
            <p className="text-sm text-slate-500">Select a student.</p>
          </Panel>
        )}
      </div>
    </>
  )
}

export function MentorProfile({ user }) {
  const [mentor, setMentor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [settings, setSettings] = useState(null)
  const [settingsMessage, setSettingsMessage] = useState('')
  const [settingsBusy, setSettingsBusy] = useState(false)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const result = await apiMentorProfile()
      setMentor(result.profile)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    apiMentorSettings().then(setSettings).catch((err) => setSettingsMessage(err.message))
  }, [user.id])

  function updateRange(day, index, position, value) {
    setSettings((current) => {
      const ranges = (current.weekly_availability?.[day] || []).map((range, i) => i === index ? (position === 0 ? [value, range[1]] : [range[0], value]) : range)
      return { ...current, weekly_availability: { ...(current.weekly_availability || {}), [day]: ranges } }
    })
  }

  function addRange(day) {
    setSettings((current) => ({ ...current, weekly_availability: { ...(current.weekly_availability || {}), [day]: [...(current.weekly_availability?.[day] || []), ['09:00', '17:00']] } }))
  }

  function removeRange(day, index) {
    setSettings((current) => ({ ...current, weekly_availability: { ...(current.weekly_availability || {}), [day]: (current.weekly_availability?.[day] || []).filter((_, i) => i !== index) } }))
  }

  async function saveSettings(event) {
    event.preventDefault()
    setSettingsBusy(true)
    setSettingsMessage('')
    try {
      const result = await apiUpdateMentorSettings({
        max_mentee_capacity: Number(settings.max_mentee_capacity),
        open_to_quick_chats: Boolean(settings.open_to_quick_chats),
        max_quick_chats_per_week: Number(settings.max_quick_chats_per_week),
        weekly_availability: settings.weekly_availability || {},
      })
      setSettings(result)
      setSettingsMessage('Workspace settings saved.')
    } catch (err) {
      setSettingsMessage(err.message)
    } finally {
      setSettingsBusy(false)
    }
  }

  async function save(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const result = await apiUpdateMentorProfile({
        ...Object.fromEntries(form),
        slots: Number(form.get('slots')),
        available: form.has('available'),
      })
      setMentor(result.profile)
      setMessage('Profile saved.')
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <>
      <Title>Mentor profile</Title>
      <Panel>
        {error && <p role="alert" className="mb-3 text-sm text-rose-700">{error}</p>}
        {loading && <p className="text-sm text-slate-500">Loading profile…</p>}
        {!loading && !mentor && <button className={outline} onClick={load}>Retry</button>}
        {!loading && mentor && <form className="grid gap-4 sm:grid-cols-2" onSubmit={save}>
          <label className="text-sm">
            Name
            <input className={`${input} mt-1`} value={user.name} readOnly />
          </label>
          <label className="text-sm">
            Role
            <input className={`${input} mt-1`} name="title" defaultValue={mentor.title} />
          </label>
          <label className="text-sm">
            Expertise
            <select className={`${input} mt-1`} name="field" defaultValue={mentor.field || ''} required>
              {!fields.includes(mentor.field) && <option value={mentor.field || ''}>{mentor.field || 'Select a field'}</option>}
              {fields.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label className="text-sm">
            Industry
            <input className={`${input} mt-1`} name="industry" defaultValue={mentor.industry} />
          </label>
          <label className="text-sm">
            LinkedIn
            <input className={`${input} mt-1`} type="url" name="linkedin" defaultValue={mentor.linkedin} />
          </label>
          <label className="text-sm">
            GitHub
            <input className={`${input} mt-1`} type="url" name="github_url" defaultValue={mentor.github_url || ''} />
          </label>
          <label className="text-sm">
            Weekly hours
            <select className={`${input} mt-1`} name="hours" defaultValue={mentor.hours || '3-5 hours'}>
              <option>3-5 hours</option>
              <option>1-2 hours</option>
              <option>5+ hours</option>
            </select>
          </label>
          <label className="text-sm">
            Interaction mode
            <select className={`${input} mt-1`} name="mode" defaultValue={mentor.mode || 'Online'}>
              <option>Online</option>
              <option>Hybrid</option>
              <option>In person</option>
            </select>
          </label>
          <label className="text-sm">
            Max students
            <input className={`${input} mt-1`} name="slots" type="number" min="1" max="100" required defaultValue={mentor.slots} />
            <span className="text-xs text-slate-500">{mentor.active_mentees} active mentees</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input name="available" type="checkbox" defaultChecked={mentor.available} />
            Accept new mentorship requests
          </label>
          <label className="text-sm sm:col-span-2">
            Background
            <textarea className={`${input} mt-1`} name="background" defaultValue={mentor.background} />
          </label>
          <button className={button} disabled={saving}>Save profile</button>
          {message && <p role="status" className="self-center text-sm text-emerald-700">{message}</p>}
        </form>}
      </Panel>
      {settings && (
        <Panel title="Workspace settings" subtitle="Capacity, quick chats and weekly availability. Times are UTC.">
          <form className="grid gap-3" onSubmit={saveSettings}>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-sm">Max mentees
                <input className={`${input} mt-1`} type="number" min="1" max="100" value={settings.max_mentee_capacity ?? 5} onChange={(event) => setSettings((current) => ({ ...current, max_mentee_capacity: event.target.value }))} />
              </label>
              <label className="text-sm">Quick chats / week
                <input className={`${input} mt-1`} type="number" min="0" max="50" value={settings.max_quick_chats_per_week ?? 2} onChange={(event) => setSettings((current) => ({ ...current, max_quick_chats_per_week: event.target.value }))} />
              </label>
              <label className="mt-6 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={Boolean(settings.open_to_quick_chats)} onChange={(event) => setSettings((current) => ({ ...current, open_to_quick_chats: event.target.checked }))} />
                Open to quick chats
              </label>
            </div>
            <div className="grid gap-2">
              <b className="text-sm">Weekly availability (UTC)</b>
              {['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => (
                <div key={day} className="flex flex-wrap items-center gap-2">
                  <span className="w-10 text-xs font-semibold uppercase text-slate-500">{day}</span>
                  {(settings.weekly_availability?.[day] || []).map((range, index) => (
                    <span key={index} className="flex items-center gap-1">
                      <input className="w-28 rounded-lg border border-slate-300 px-2 py-1 text-xs" type="time" value={range[0]} onChange={(event) => updateRange(day, index, 0, event.target.value)} />
                      <span className="text-xs">–</span>
                      <input className="w-28 rounded-lg border border-slate-300 px-2 py-1 text-xs" type="time" value={range[1]} onChange={(event) => updateRange(day, index, 1, event.target.value)} />
                      <button type="button" className="text-xs text-rose-600" onClick={() => removeRange(day, index)} aria-label={`Remove ${day} range`}>✕</button>
                    </span>
                  ))}
                  <button type="button" className="text-xs font-medium text-indigo-700 hover:underline" onClick={() => addRange(day)}>+ range</button>
                </div>
              ))}
            </div>
            {settingsMessage && <p role="status" className="text-sm text-slate-700">{settingsMessage}</p>}
            <button className={`${button} justify-self-start`} disabled={settingsBusy}>{settingsBusy ? 'Saving…' : 'Save workspace settings'}</button>
          </form>
        </Panel>
      )}
    </>
  )
}
