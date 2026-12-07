import { useEffect, useState } from 'react'
import { fields, termLabel } from '../data'
import { Panel, Title, Chip, card, input, button, outline } from '../ui'
import RecommendationChat from './RecommendationChat'
import { apiBrowseMentors, apiCareerGoals, apiReplaceCareerGoals } from '../api'

export function StudentHome({ data, user, onMentor }) {
  const [field, setField] = useState('All fields')
  const [industry, setIndustry] = useState('')
  const [role, setRole] = useState('')
  const [mode, setMode] = useState('')
  const [mentors, setMentors] = useState([])
  const [mentorError, setMentorError] = useState('')
  useEffect(() => {
    let active = true
    setMentorError('')
    apiBrowseMentors({ field: field === 'All fields' ? '' : field, industry, role, mode, available: 'true' })
      .then((result) => { if (active) setMentors(result?.items || []) })
      .catch((error) => { if (active) setMentorError(error.message || 'Could not load mentors') })
    return () => { active = false }
  }, [field, industry, role, mode])
  const availableMentors = mentors

  return (
    <>
      <Title>Browse mentors</Title>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Panel title="Available mentors">
          <b className="text-3xl font-semibold text-slate-900">{availableMentors.length}</b>
          <p className="mt-1 text-xs text-slate-500">Approved & active mentors</p>
        </Panel>
        <Panel title="My requests">
          <b className="text-3xl font-semibold text-slate-900">{data.requests.filter((item) => item.student_id === user.id || item.student === user.name).length}</b>
          <p className="mt-1 text-xs text-slate-500">Submitted this workspace</p>
        </Panel>
        <Panel title="Current term">
          <b className="text-base">{termLabel(data.term)}</b>
          <p className="mt-1 text-xs text-slate-500">Request deadline: {data.term.close}</p>
        </Panel>
      </div>
      <RecommendationChat mentors={availableMentors} onMentor={onMentor} />
      {mentorError && <p className="text-sm text-rose-700" role="alert">{mentorError}</p>}
      <div className="grid gap-4 lg:grid-cols-[180px_1fr]">
        <Panel title="Fields">
          <div className="grid gap-1">
            {['All fields', ...fields].map((item) => (
              <button
                key={item}
                onClick={() => setField(item)}
                className={`rounded px-2 py-1.5 text-left text-sm ${field === item ? 'bg-indigo-50 text-indigo-900' : 'hover:bg-slate-50'}`}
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
                {[...new Set(mentors.map((item) => item.industry).filter(Boolean))].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <select className={input} value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">Role</option>
                {[...new Set(mentors.map((item) => item.role).filter(Boolean))].map((item) => (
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
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {mentors.map((item) => (
                <MentorCard
                  key={item.id}
                  mentor={{
                    ...item,
                    slots: Math.max(
                      0,
                      item.slots -
                        data.requests.filter((request) => (request.mentor_id === item.id || request.mentor === item.name) && request.status === 'Accepted')
                          .length,
                    ),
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
    <article className={`${card} flex flex-col p-5 transition duration-200 hover:-translate-y-0.5 hover:shadow-card-hover`}>
      <div className="flex items-start gap-3">
        <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-indigo-50 text-sm font-semibold text-indigo-900">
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
        <span className="rounded-full bg-indigo-50 px-2 py-1 text-xs font-semibold text-indigo-800">{mentor.slots} spots</span>
      </div>
      <div className="my-3 flex flex-wrap gap-1">
        <Chip>{mentor.field}</Chip>
        <Chip>{mentor.industry}</Chip>
        <Chip>{mentor.mode}</Chip>
      </div>
      <p className="mb-4 min-h-10 text-sm leading-5 text-slate-600">{mentor.bio}</p>
      <button className={`${outline} mt-auto w-full`} onClick={onClick}>
        View profile
      </button>
    </article>
  )
}

export function MentorDetails({ mentor, onClose, onRequest, onMessage }) {
  const [goal, setGoal] = useState('')
  const [message, setMessage] = useState('')
  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-slate-950/50 p-4 animate-fade-in">
      <section className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-card">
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
        {mentor.matchReason && (
          <p className="mt-3 rounded-xl bg-indigo-50 p-3 text-xs leading-5 text-indigo-900">{mentor.matchReason}</p>
        )}
        {mentor.ai_profile?.summary && !mentor.matchReason && (
          <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-600">{mentor.ai_profile.summary}</p>
        )}
        {mentor.linkedin && (
          <a className="text-sm text-indigo-700 underline" href={mentor.linkedin} target="_blank" rel="noreferrer">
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
        <div className="mt-4 flex gap-2">
          <button className={`${button} mt-3`} disabled={!goal.trim()} onClick={() => onRequest(mentor, goal, message)}>
            Send request
          </button>
          {onMessage && (
            <button className={`${outline} mt-3`} onClick={() => onMessage(mentor)}>
              Message
            </button>
          )}
        </div>
      </section>
    </div>
  )
}

export function StudentProfile({ user, data, profile = {}, onSave, onMessage }) {
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')
  const [careerGoals, setCareerGoals] = useState([])
  const [goalDraft, setGoalDraft] = useState({ goal_title: '', target_timeline: '' })
  const [goalsLoading, setGoalsLoading] = useState(true)
  const [goalsSaving, setGoalsSaving] = useState(false)
  const [goalsMessage, setGoalsMessage] = useState('')
  useEffect(() => {
    let active = true
    apiCareerGoals().then((result) => { if (active) setCareerGoals(result?.goals || []) })
      .catch((error) => { if (active) setGoalsMessage(error.message || 'Could not load career goals') })
      .finally(() => { if (active) setGoalsLoading(false) })
    return () => { active = false }
  }, [user.id])
  async function saveGoals() {
    setGoalsSaving(true)
    setGoalsMessage('')
    try {
      const result = await apiReplaceCareerGoals(careerGoals.map(({ goal_title, target_timeline, status }) => ({ goal_title, target_timeline, status })))
      setCareerGoals(result.goals || [])
      setGoalsMessage('Career goals saved.')
    } catch (error) {
      setGoalsMessage(error.message || 'Career goals could not be saved.')
    } finally {
      setGoalsSaving(false)
    }
  }
  const request = data.requests.filter((item) => item.student_id === user.id || item.student === user.name)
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
            onSubmit={async (event) => {
              event.preventDefault()
              setSaving(true)
              setSaveMessage('')
              try {
                await onSave(new FormData(event.currentTarget))
                setSaveMessage('Profile saved.')
              } catch (error) {
                setSaveMessage(error.message || 'Profile could not be saved.')
              } finally {
                setSaving(false)
              }
            }}
          >
            <label className="text-sm">
              Name
              <input className={`${input} mt-1`} name="name" defaultValue={user.name} required maxLength={120} />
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
              Academic level
              <input className={`${input} mt-1`} name="level" defaultValue={profile.level || 'Level 1'} />
            </label>
            <label className="text-sm">
              CGPA (out of 10)
              <input className={`${input} mt-1`} name="cgpa" type="number" min="0" max="10" step="0.01" defaultValue={profile.cgpa ?? ''} />
            </label>
            <label className="text-sm">
              Phone
              <input className={`${input} mt-1`} name="phone" type="tel" defaultValue={user.phone || ''} maxLength={40} />
            </label>
            <label className="text-sm">
              Career goals
              <textarea
                className={`${input} mt-1`}
                name="goals"
                defaultValue={profile.goals || ''}
              />
            </label>
            <button className={button} disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button>
            {saveMessage && <p role="status" className="text-sm text-slate-600">{saveMessage}</p>}
          </form>
        </Panel>
        <Panel title="Career goals">
          {goalsLoading ? <p className="text-sm text-slate-500">Loading career goals…</p> : (
            <div className="grid gap-3">
              {careerGoals.map((goal, index) => (
                <div key={goal.id || `${goal.goal_title}-${index}`} className="flex items-start justify-between gap-3 rounded-lg border p-3">
                  <div><p className="text-sm font-medium">{goal.goal_title}</p><p className="text-xs text-slate-500">{goal.target_timeline || 'No target date'} · {goal.status || 'In Progress'}</p></div>
                  <button type="button" className={outline} onClick={() => setCareerGoals((rows) => rows.filter((_, i) => i !== index))}>Remove</button>
                </div>
              ))}
              <form className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(event) => {
                event.preventDefault()
                if (!goalDraft.goal_title.trim()) return
                setCareerGoals((rows) => [...rows, { ...goalDraft, status: 'In Progress' }])
                setGoalDraft({ goal_title: '', target_timeline: '' })
              }}>
                <input className={input} placeholder="Career goal" value={goalDraft.goal_title} onChange={(e) => setGoalDraft((v) => ({ ...v, goal_title: e.target.value }))} required maxLength={500} />
                <input className={input} placeholder="Target timeline" value={goalDraft.target_timeline} onChange={(e) => setGoalDraft((v) => ({ ...v, target_timeline: e.target.value }))} maxLength={120} />
                <button className={outline}>Add goal</button>
              </form>
              <button type="button" className={button} disabled={goalsSaving || goalsLoading} onClick={saveGoals}>{goalsSaving ? 'Saving…' : 'Save career goals'}</button>
              {goalsMessage && <p role="status" className="text-sm text-slate-600">{goalsMessage}</p>}
            </div>
          )}
        </Panel>
        <Panel title="Mentor by term">
          <p className="text-sm">
            {termLabel(data.term)}: {assigned?.mentor || 'Not assigned'}
          </p>
          {assigned?.mentor && onMessage && (
            <button className={`${button} mt-4`} onClick={() => onMessage({ name: assigned.mentor, role: 'mentor' })}>
              Message mentor
            </button>
          )}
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
  const history = [...records, ...data.history.filter((item) => item.role === role)]
  return (
    <>
      <Title>History</Title>
      <Panel title="Previous terms">
        {history.length ? (
          history.map((item, index) => (
            <div key={`${item.term}-${item.person}-${index}`} className="border-t py-3 text-sm">
              <b>{item.term}</b>
              <p className="mt-1">
                {role === 'student' ? 'Mentor' : 'Student'}: {item.person} · {item.meetings} meetings
              </p>
              <p className="mt-1 text-slate-500">{item.note}</p>
            </div>
          ))
        ) : (
          <p className="py-3 text-sm text-slate-500">No previous mentorship terms yet.</p>
        )}
      </Panel>
    </>
  )
}
