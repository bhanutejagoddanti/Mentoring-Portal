import { useState } from 'react'
import { fields, termLabel } from '../data'
import { Panel, Title, Chip, card, input, button, outline } from '../ui'
import RecommendationChat from './RecommendationChat'

export function StudentHome({ data, user, onMentor }) {
  const [field, setField] = useState('All fields')
  const [industry, setIndustry] = useState('')
  const [role, setRole] = useState('')
  const [mode, setMode] = useState('')
  const availableMentors = data.mentors.filter(
    (item) =>
      item.active &&
      item.approved &&
      !data.blacklisted.some((account) => account.name === item.name && (!account.role || account.role === 'mentor')) &&
      item.slots -
        data.requests.filter((request) => request.mentor === item.name && request.status === 'Accepted').length >
        0,
  )
  const mentors = availableMentors.filter(
    (item) =>
      (field === 'All fields' || item.field.includes(field)) &&
      (!industry || item.industry === industry) &&
      (!role || item.role === role) &&
      (!mode || item.mode === mode),
  )

  return (
    <>
      <Title>Browse mentors</Title>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Panel title="Available mentors">
          <b className="text-2xl">{availableMentors.length}</b>
        </Panel>
        <Panel title="My requests">
          <b className="text-2xl">{data.requests.filter((item) => item.student === user.name).length}</b>
        </Panel>
        <Panel title="Current term">
          <b className="text-base">{termLabel(data.term)}</b>
          <p className="mt-1 text-xs text-slate-500">Request deadline: {data.term.close}</p>
        </Panel>
      </div>
      <RecommendationChat mentors={availableMentors} onMentor={onMentor} />
      <div className="grid gap-4 lg:grid-cols-[180px_1fr]">
        <Panel title="Fields">
          <div className="grid gap-1">
            {['All fields', ...fields].map((item) => (
              <button
                key={item}
                onClick={() => setField(item)}
                className={`rounded px-2 py-1.5 text-left text-sm ${field === item ? 'bg-emerald-50 text-emerald-900' : 'hover:bg-slate-50'}`}
              >
                {item}
              </button>
            ))}
          </div>
        </Panel>
        <div className="grid content-start gap-4">
          <Panel title="Filters">
            <div className="grid gap-2 sm:grid-cols-3">
              <select className={input} value={industry} onChange={(e) => setIndustry(e.target.value)}>
                <option value="">Industry</option>
                {[...new Set(data.mentors.map((item) => item.industry))].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <select className={input} value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">Role</option>
                {[...new Set(data.mentors.map((item) => item.role))].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <select className={input} value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="">Interaction mode</option>
                <option>Online</option>
                <option>Hybrid</option>
                <option>In person</option>
              </select>
            </div>
          </Panel>
          {mentors.length ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {mentors.map((item) => (
                <MentorCard
                  key={item.id}
                  mentor={{
                    ...item,
                    slots:
                      item.slots -
                      data.requests.filter((request) => request.mentor === item.name && request.status === 'Accepted')
                        .length,
                  }}
                  onClick={() => onMentor(item)}
                />
              ))}
            </div>
          ) : (
            <Panel>
              <p className="text-sm text-slate-500">No mentors match these filters.</p>
            </Panel>
          )}
        </div>
      </div>
    </>
  )
}

function MentorCard({ mentor, onClick }) {
  return (
    <article className={card}>
      <div className="flex items-center gap-3">
        <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-50 text-sm font-semibold text-emerald-900">
          {mentor.name
            .split(' ')
            .map((part) => part[0])
            .slice(0, 2)
            .join('')}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">{mentor.name}</h2>
          <p className="text-sm text-slate-500">{mentor.title}</p>
        </div>
        <span className="rounded-full bg-emerald-50 px-2 py-1 text-xs text-emerald-800">{mentor.slots} spots</span>
      </div>
      <div className="my-3 flex flex-wrap gap-1">
        <Chip>{mentor.field}</Chip>
        <Chip>{mentor.industry}</Chip>
        <Chip>{mentor.mode}</Chip>
      </div>
      <p className="mb-4 min-h-10 text-sm leading-5 text-slate-600">{mentor.bio}</p>
      <button className={`${outline} w-full`} onClick={onClick}>
        View profile
      </button>
    </article>
  )
}

export function MentorDetails({ mentor, onClose, onRequest }) {
  const [goal, setGoal] = useState('')
  const [message, setMessage] = useState('')
  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-black/30 p-4">
      <section className="w-full max-w-lg rounded-lg bg-white p-5 shadow-lg">
        <div className="mb-3 flex justify-between">
          <div>
            <h2 className="text-lg font-semibold">{mentor.name}</h2>
            <p className="text-sm text-slate-500">
              {mentor.title} · {mentor.industry}
            </p>
          </div>
          <button onClick={onClose}>Close</button>
        </div>
        <p className="text-sm">{mentor.background}</p>
        <div className="my-3 flex gap-2">
          <Chip>{mentor.field}</Chip>
          <Chip>{mentor.mode}</Chip>
          <Chip>{mentor.slots} slots</Chip>
        </div>
        {mentor.linkedin && (
          <a className="text-sm text-emerald-800 underline" href={mentor.linkedin} target="_blank" rel="noreferrer">
            LinkedIn
          </a>
        )}
        <label className="mt-4 block text-sm">
          What would you like guidance on?
          <textarea className={`${input} mt-1`} value={goal} onChange={(e) => setGoal(e.target.value)} required />
        </label>
        <label className="mt-3 block text-sm">
          Optional message
          <textarea className={`${input} mt-1`} value={message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        <button className={`${button} mt-3`} disabled={!goal.trim()} onClick={() => onRequest(mentor, goal, message)}>
          Send request
        </button>
      </section>
    </div>
  )
}

export function StudentProfile({ user, data, profile = {}, onSave }) {
  const request = data.requests.filter((item) => item.student === user.name)
  const assigned = request.find((item) => item.status === 'Accepted')
  const meetings = data.meetings.filter((item) => item.student === user.name && new Date(item.date) >= new Date())
  const tasks = data.tasks.filter((item) => item.student === user.name && !item.done)
  return (
    <>
      <Title>Student profile</Title>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Your details">
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              onSave(new FormData(event.currentTarget))
            }}
          >
            <label className="text-sm">
              Name
              <input className={`${input} mt-1`} value={user.name} readOnly />
            </label>
            <label className="text-sm">
              Email
              <input className={`${input} mt-1`} value={user.email} readOnly />
            </label>
            <label className="text-sm">
              Program
              <input className={`${input} mt-1`} name="program" defaultValue={profile.program || 'BS Data Science'} />
            </label>
            <label className="text-sm">
              Career goals
              <textarea
                className={`${input} mt-1`}
                name="goals"
                defaultValue={profile.goals || 'Product analytics and data science'}
              />
            </label>
            <button className={button}>Save profile</button>
          </form>
        </Panel>
        <Panel title="Mentor by term">
          <p className="text-sm">
            {termLabel(data.term)}: {assigned?.mentor || 'Not assigned'}
          </p>
          <h3 className="mb-2 mt-5 font-medium">Requests</h3>
          {request.map((item) => (
            <p key={item.id} className="border-t py-2 text-sm">
              {item.term} · {item.mentor} · {item.status}
            </p>
          ))}
        </Panel>
        <Panel title="Notifications">
          {meetings.length ? (
            meetings.map((item, index) => (
              <p key={index} className="border-t py-2 text-sm">
                Meeting: {item.date}
              </p>
            ))
          ) : (
            <p className="text-sm text-slate-500">No upcoming meetings.</p>
          )}
          {tasks.map((item) => (
            <p key={item.id} className="border-t py-2 text-sm">
              Task: {item.title}
            </p>
          ))}
        </Panel>
      </div>
    </>
  )
}

export function MyMentorship({ user, data, updateData, onChat }) {
  const request =
    data.requests.find((item) => item.student === user.name && item.status === 'Accepted') ||
    data.requests.find((item) => item.student === user.name && item.status === 'Ended')
  const tasks = data.tasks.filter((item) => item.student === user.name)
  const meetingsHeld = request
    ? data.meetings.filter(
        (item) => item.student === user.name && item.mentor === request.mentor && new Date(item.date) < new Date(),
      ).length
    : 0
  const messages = data.messages.filter(
    (item) =>
      (item.from === user.name && item.to === request?.mentor) ||
      (item.to === user.name && item.from === request?.mentor),
  )
  if (!request)
    return (
      <>
        <Title>My mentorship</Title>
        <Panel>
          <p className="text-sm">No assigned mentor.</p>
          {data.requests
            .filter((item) => item.student === user.name)
            .map((item) => (
              <p key={item.id} className="mt-2 text-sm">
                {item.mentor} · {item.status}
              </p>
            ))}
        </Panel>
      </>
    )
  return (
    <>
      <Title>My mentorship</Title>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={`Mentor: ${request.mentor}`}>
          <p className="text-sm">
            Meetings held this term: {meetingsHeld} / {data.term.minMeetings}
          </p>
          <h3 className="mb-2 mt-4 font-medium">Chat</h3>
          <div className="mb-2 max-h-36 overflow-auto">
            {messages.map((item, index) => (
              <p key={index} className="text-sm">
                <b>{item.from}:</b> {item.text}
              </p>
            ))}
          </div>
          <form className="flex gap-2" onSubmit={(event) => onChat(event, request.mentor)}>
            <input className={input} name="message" placeholder="Message" required />
            <button className={button}>Send</button>
          </form>
          <form
            className="mt-4 grid gap-2 border-t pt-3 sm:grid-cols-[1fr_auto]"
            onSubmit={(event) => {
              event.preventDefault()
              const date = new FormData(event.currentTarget).get('date')
              updateData((current) => ({
                ...current,
                meetings: [...current.meetings, { student: user.name, mentor: request.mentor, date }],
              }))
              event.currentTarget.reset()
            }}
          >
            <label className="text-sm">
              Schedule meeting
              <input className={`${input} mt-1`} name="date" type="datetime-local" required />
            </label>
            <button className={`${outline} self-end`}>Schedule</button>
          </form>
        </Panel>
        <Panel title="Tasks">
          <div className="grid gap-2">
            {tasks.map((item) => (
              <label key={item.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={item.done}
                  onChange={() =>
                    updateData((current) => ({
                      ...current,
                      tasks: current.tasks.map((task) => (task.id === item.id ? { ...task, done: !task.done } : task)),
                    }))
                  }
                />
                {item.title}
              </label>
            ))}
          </div>
          <h3 className="mb-2 mt-5 font-medium">End of term feedback</h3>
          {request.status === 'Ended' ? (
            <form
              className="grid gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                const form = new FormData(event.currentTarget)
                updateData((current) => ({
                  ...current,
                  students: current.students.map((item) =>
                    item.name === user.name
                      ? {
                          ...item,
                          feedback: `${form.get('rating')} / 5`,
                          feedbackComment: form.get('comment'),
                        }
                      : item,
                  ),
                }))
                alert('Feedback submitted.')
              }}
            >
              <div className="flex gap-2">
                <select className={input} name="rating" aria-label="Rating">
                  <option>5</option>
                  <option>4</option>
                  <option>3</option>
                  <option>2</option>
                  <option>1</option>
                </select>
                <input className={input} name="comment" placeholder="Comment" />
              </div>
              <button className={button}>Submit</button>
            </form>
          ) : (
            <p className="text-sm text-slate-500">Available after the mentorship ends.</p>
          )}
        </Panel>
      </div>
    </>
  )
}

export function HistoryPage({ role, user, data }) {
  const ended = data.requests.filter(
    (item) => item.status === 'Ended' && (role === 'student' ? item.student === user.name : item.mentor === user.name),
  )
  const records = ended.map((item) => {
    const person = role === 'student' ? item.mentor : item.student
    const meetings = data.meetings.filter(
      (meeting) => meeting.student === item.student && meeting.mentor === item.mentor,
    ).length
    const messages = data.messages.filter(
      (message) =>
        (message.from === item.student && message.to === item.mentor) ||
        (message.from === item.mentor && message.to === item.student),
    ).length
    return {
      term: item.term,
      person,
      meetings,
      note: `${messages} chat messages`,
    }
  })
  return (
    <>
      <Title>History</Title>
      <Panel title="Previous terms">
        {[...records, ...data.history.filter((item) => item.role === role)].map((item, index) => (
          <div key={`${item.term}-${item.person}-${index}`} className="border-t py-3 text-sm">
            <b>{item.term}</b>
            <p className="mt-1">
              {role === 'student' ? 'Mentor' : 'Student'}: {item.person} · {item.meetings} meetings
            </p>
            <p className="mt-1 text-slate-500">{item.note}</p>
          </div>
        ))}
      </Panel>
    </>
  )
}

export function HelpPage({ user, data, onSubmit }) {
  const tickets = data.tickets.filter((item) => item.name === user.name && item.role === user.role)
  return (
    <>
      <Title>Help</Title>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Contact IIC">
          <form className="grid gap-3" onSubmit={onSubmit}>
            <select className={input} name="type">
              <option>Mentor change</option>
              <option>Meeting issue</option>
              <option>Account issue</option>
              <option>Other</option>
            </select>
            <textarea className={input} name="description" placeholder="Describe the issue" required />
            <button className={button}>Send ticket</button>
          </form>
        </Panel>
        <Panel title="Your tickets">
          {tickets.length ? (
            tickets.map((item) => (
              <div key={item.id} className="border-t py-2 text-sm">
                <p>
                  {item.type} · {item.status}
                </p>
                {item.reply && <p className="mt-1 text-slate-500">IIC: {item.reply}</p>}
              </div>
            ))
          ) : (
            <p className="text-sm text-slate-500">No tickets yet.</p>
          )}
        </Panel>
      </div>
    </>
  )
}
