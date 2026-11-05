import { useState } from 'react'
import { fields, termLabel } from '../data'
import { Panel, Title, DataTable, input, button, outline } from '../ui'

export function AdminDashboard({ data }) {
  const open = data.tickets.filter((item) => item.status === 'Open')
  return (
    <>
      <Title>Admin dashboard</Title>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Panel title="Students">
          <b className="text-2xl">{data.students.length}</b>
        </Panel>
        <Panel title="Mentors">
          <b className="text-2xl">{data.mentors.length}</b>
        </Panel>
        <Panel title="Open tickets">
          <b className="text-2xl">{open.length}</b>
        </Panel>
      </div>
      <Panel title="Latest help tickets">
        {open.slice(0, 4).map((item) => (
          <p key={item.id} className="border-t py-2 text-sm">
            {item.name} · {item.type}
          </p>
        ))}
      </Panel>
    </>
  )
}

export function Approvals({ data, updateData, onActivate }) {
  return (
    <>
      <Title>Account approvals</Title>
      <Panel title="Mentors">
        <DataTable
          headers={['Name', 'Field', 'Status', 'Action']}
          rows={data.mentors.map((mentor) => [
            mentor.name,
            mentor.field,
            data.blacklisted.some((item) => item.name === mentor.name && (!item.role || item.role === 'mentor'))
              ? 'Blacklisted'
              : mentor.approved
                ? mentor.active
                  ? 'Approved'
                  : 'Inactive'
                : 'Pending',
            data.blacklisted.some((item) => item.name === mentor.name && (!item.role || item.role === 'mentor')) ? (
              <button className={outline} onClick={() => onActivate(mentor.name, 'mentor')}>
                Activate
              </button>
            ) : (
              <button
                className={outline}
                onClick={() =>
                  updateData((current) => ({
                    ...current,
                    mentors: current.mentors.map((item) =>
                      item.id === mentor.id
                        ? {
                            ...item,
                            approved: true,
                            active: !item.approved || !item.active,
                          }
                        : item,
                    ),
                  }))
                }
              >
                {mentor.approved ? (mentor.active ? 'Deactivate' : 'Activate') : 'Approve'}
              </button>
            ),
          ])}
        />
      </Panel>
      <Panel title="Blacklisted accounts">
        {data.blacklisted.length ? (
          data.blacklisted.map((item) => (
            <p key={`${item.name}-${item.email}`} className="flex items-center justify-between border-t py-2 text-sm">
              {item.name} · {item.email || 'No email'}
              <button className={outline} onClick={() => onActivate(item.name, item.role)}>
                Activate
              </button>
            </p>
          ))
        ) : (
          <p className="text-sm text-slate-500">No blacklisted accounts.</p>
        )}
      </Panel>
    </>
  )
}

function blacklistAction(data, name, role, onBlacklist, onActivate) {
  const inactive = data.blacklisted.some((item) => item.name === name && (!item.role || item.role === role))
  return (
    <button className={outline} onClick={() => (inactive ? onActivate(name, role) : onBlacklist(name, role))}>
      {inactive ? 'Activate' : 'Blacklist'}
    </button>
  )
}

export function AdminStudents({ data, onBlacklist, onActivate }) {
  return (
    <>
      <Title>Students</Title>
      <Panel>
        <DataTable
          headers={['Name', 'Program', 'Mentor', 'Feedback', 'Action']}
          rows={data.students.map((item) => [
            item.name,
            item.program,
            item.mentor || 'None',
            item.feedback,
            blacklistAction(data, item.name, 'student', onBlacklist, onActivate),
          ])}
        />
      </Panel>
    </>
  )
}

export function AdminMentors({ data, onBlacklist, onActivate }) {
  const [field, setField] = useState('')
  const mentors = data.mentors.filter((item) => !field || item.field === field)
  return (
    <>
      <Title>Mentors</Title>
      <Panel>
        <select className={`${input} mb-3 max-w-xs`} value={field} onChange={(event) => setField(event.target.value)}>
          <option value="">All fields</option>
          {fields.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <DataTable
          headers={['Name', 'Field', 'Max students', 'Assigned', 'Action']}
          rows={mentors.map((item) => [
            item.name,
            item.field,
            item.slots,
            data.requests.filter((request) => request.mentor === item.name && request.status === 'Accepted').length,
            blacklistAction(data, item.name, 'mentor', onBlacklist, onActivate),
          ])}
        />
      </Panel>
    </>
  )
}

export function HelpTickets({ data, updateData }) {
  const [selected, setSelected] = useState(null)
  function reply(event) {
    event.preventDefault()
    const text = new FormData(event.currentTarget).get('reply')
    updateData((current) => ({
      ...current,
      tickets: current.tickets.map((item) =>
        item.id === selected.id ? { ...item, reply: text, status: 'Resolved' } : item,
      ),
    }))
    setSelected(null)
  }
  return (
    <>
      <Title>Help tickets</Title>
      <Panel>
        {selected ? (
          <>
            <div className="mb-3 flex justify-between">
              <h2 className="font-semibold">
                {selected.name} · {selected.type}
              </h2>
              <button onClick={() => setSelected(null)}>Back</button>
            </div>
            <p className="mb-3 text-sm">{selected.description}</p>
            <form className="grid gap-2" onSubmit={reply}>
              <textarea className={input} name="reply" placeholder="Reply" required />
              <button className={button}>Send reply</button>
            </form>
          </>
        ) : (
          <DataTable
            headers={['Name', 'Type', 'Description', 'Status', '']}
            rows={data.tickets.map((item) => [
              item.name,
              item.type,
              item.description,
              item.status,
              <button className={outline} onClick={() => setSelected(item)}>
                Open
              </button>,
            ])}
          />
        )}
      </Panel>
    </>
  )
}

export function Statistics({ data, onDownload }) {
  const [term, setTerm] = useState(termLabel(data.term))
  const termRequests = data.requests.filter((item) => item.term === term)
  const termHistory = data.history.filter((item) => item.term === term)
  const termStudents = new Set([
    ...termRequests.map((item) => item.student),
    ...termHistory.filter((item) => item.role === 'student').map((item) => item.person),
  ]).size
  const termMentorNames = new Set([
    ...termRequests.filter((item) => ['Accepted', 'Ended'].includes(item.status)).map((item) => item.mentor),
    ...termHistory.filter((item) => item.role === 'student').map((item) => item.person),
  ])
  const termMentors = termMentorNames.size
  const ratings = data.students.map((item) => Number.parseFloat(item.feedback)).filter(Number.isFinite)
  const average = ratings.length
    ? `${(ratings.reduce((sum, item) => sum + item, 0) / ratings.length).toFixed(1)} / 5`
    : '—'
  return (
    <>
      <Title>Statistics</Title>
      <div className="mb-3 flex gap-2">
        <select className={`${input} max-w-xs`} value={term} onChange={(event) => setTerm(event.target.value)}>
          {[
            ...new Set([
              termLabel(data.term),
              ...data.requests.map((item) => item.term),
              ...data.history.map((item) => item.term),
            ]),
          ].map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <button className={outline} onClick={onDownload}>
          Download report
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Panel title="Students this term">
          <b className="text-2xl">{termStudents}</b>
        </Panel>
        <Panel title="Mentors assigned">
          <b className="text-2xl">{termMentors}</b>
        </Panel>
        <Panel title="Average feedback">
          <b className="text-2xl">{average}</b>
        </Panel>
      </div>
      <Panel title={`Mentors by field · ${term}`}>
        {fields.map((field) => (
          <p key={field} className="flex justify-between border-b py-2 text-sm">
            <span>{field}</span>
            <span>
              {
                data.mentors.filter(
                  (mentor) =>
                    mentor.field === field && (term === termLabel(data.term) || termMentorNames.has(mentor.name)),
                ).length
              }
            </span>
          </p>
        ))}
      </Panel>
    </>
  )
}

export function TermSettings({ data, updateData }) {
  const [saved, setSaved] = useState(false)
  function save(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    updateData((current) => ({
      ...current,
      term: {
        start: form.get('start'),
        close: form.get('close'),
        end: form.get('end'),
        minMeetings: Number(form.get('minMeetings')),
      },
    }))
    setSaved(true)
  }
  return (
    <>
      <Title>Term settings</Title>
      <Panel>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={save}>
          <label className="text-sm">
            Request window opens
            <input className={`${input} mt-1`} name="start" type="date" defaultValue={data.term.start} />
          </label>
          <label className="text-sm">
            Request window closes
            <input className={`${input} mt-1`} name="close" type="date" defaultValue={data.term.close} />
          </label>
          <label className="text-sm">
            Term end
            <input className={`${input} mt-1`} name="end" type="date" defaultValue={data.term.end} />
          </label>
          <label className="text-sm">
            Minimum meetings
            <input
              className={`${input} mt-1`}
              name="minMeetings"
              type="number"
              min="1"
              defaultValue={data.term.minMeetings}
            />
          </label>
          <button className={`${button} sm:col-span-2`}>Save settings</button>
          {saved && <p className="text-sm text-emerald-800 sm:col-span-2">Settings saved.</p>}
        </form>
      </Panel>
    </>
  )
}
