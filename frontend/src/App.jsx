import { useEffect, useState } from 'react'
import { localAccounts, loadData, navByRole, termLabel } from './data'
import { Panel, Title, input, button, outline } from './ui'
import { StudentHome, StudentProfile, MentorDetails, MyMentorship, HistoryPage, HelpPage } from './pages/StudentPages'
import { MentorRequests, MyStudents, MentorProfile } from './pages/MentorPages'
import Inbox from './pages/Inbox'
import {
  AdminDashboard,
  Approvals,
  AdminStudents,
  AdminMentors,
  HelpTickets,
  Statistics,
  TermSettings,
} from './pages/AdminPages'

function loadAccounts() {
  try {
    return JSON.parse(localStorage.getItem('mentoringAccounts')) || localAccounts
  } catch {
    return localAccounts
  }
}

export default function App() {
  const [data, setData] = useState(loadData)
  const [accounts, setAccounts] = useState(loadAccounts)
  const [user, setUser] = useState(null)
  const [page, setPage] = useState('Home')
  const [registering, setRegistering] = useState(false)
  const [registerRole, setRegisterRole] = useState('student')
  const [error, setError] = useState('')
  const [selectedMentor, setSelectedMentor] = useState(null)

  useEffect(() => localStorage.setItem('mentoringData', JSON.stringify(data)), [data])

  function login(account) {
    setUser(account)
    setPage(account.role === 'student' ? 'Home' : account.role === 'mentor' ? 'Requests' : 'Dashboard')
    setRegistering(false)
    setError('')
  }

  function submitLogin(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const account = accounts.find((item) => item.email === form.get('email') && item.password === form.get('password'))
    if (!account) {
      setError('Email or password is incorrect.')
      return
    }
    if (
      data.blacklisted.some(
        (item) =>
          item.email === account.email || (item.name === account.name && (!item.role || item.role === account.role)),
      )
    ) {
      setError('This account has been deactivated.')
      return
    }
    login(account)
  }

  function blacklistAccount(name, role) {
    const account = accounts.find((item) => item.name === name && item.role === role)
    setData((current) => ({
      ...current,
      blacklisted: current.blacklisted.some((item) => item.name === name && (!item.role || item.role === role))
        ? current.blacklisted
        : [...current.blacklisted, { name, email: account?.email || '', role }],
    }))
  }

  function activateAccount(name, role) {
    setData((current) => ({
      ...current,
      blacklisted: current.blacklisted.filter((item) => item.name !== name || (item.role && item.role !== role)),
    }))
  }

  function submitRegistration(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const account = {
      name: form.get('name'),
      email: form.get('email'),
      password: form.get('password'),
      role: registerRole,
    }
    if (accounts.some((item) => item.email === account.email)) {
      setError('An account with that email already exists.')
      return
    }
    const next = [...accounts, account]
    setAccounts(next)
    localStorage.setItem('mentoringAccounts', JSON.stringify(next))
    if (registerRole === 'mentor') {
      setData((current) => ({
        ...current,
        mentors: [
          ...current.mentors,
          {
            id: Date.now(),
            name: account.name,
            title: form.get('job'),
            field: form.get('field'),
            industry: form.get('industry'),
            role: form.get('job'),
            mode: form.get('mode'),
            slots: Number(form.get('slots')),
            bio: form.get('background'),
            background: form.get('background'),
            linkedin: form.get('linkedin'),
            approved: false,
            active: true,
          },
        ],
      }))
    } else {
      setData((current) => ({
        ...current,
        students: [
          ...current.students,
          {
            name: account.name,
            program: form.get('program'),
            goals: form.get('goals'),
            mentor: '',
            feedback: '—',
          },
        ],
        profiles: {
          ...(current.profiles || {}),
          [account.email]: {
            name: account.name,
            program: form.get('program'),
            goals: form.get('goals'),
          },
        },
      }))
    }
    login(account)
  }

  function createRequest(mentor, goal, message) {
    const currentTerm = termLabel(data.term)
    const today = new Date().toISOString().slice(0, 10)
    if ((data.term.start && today < data.term.start) || (data.term.close && today > data.term.close)) {
      alert('The mentoring request window is closed.')
      return
    }
    if (data.requests.some((item) => item.student === user.name && item.term === currentTerm)) {
      alert('You already sent a request this term.')
      return
    }
    const request = {
      id: Date.now(),
      student: user.name,
      email: user.email,
      mentor: mentor.name,
      goal,
      message,
      status: 'Pending',
      term: currentTerm,
    }
    setData((current) => ({
      ...current,
      requests: [...current.requests, request],
    }))
    setSelectedMentor(null)
    setPage('My Mentorship')
  }

  function setRequestStatus(id, status) {
    const request = data.requests.find((item) => item.id === id)
    if (status === 'Accepted' && request) {
      const mentor = data.mentors.find((item) => item.name === request.mentor)
      const assigned = data.requests.filter(
        (item) => item.mentor === request.mentor && item.status === 'Accepted',
      ).length
      if (mentor && assigned >= mentor.slots) {
        alert('This mentor has reached their student limit.')
        return
      }
    }
    setData((current) => {
      return {
        ...current,
        requests: current.requests.map((item) => (item.id === id ? { ...item, status } : item)),
        students: request
          ? current.students.map((item) =>
              item.name === request.student
                ? {
                    ...item,
                    mentor: status === 'Accepted' ? request.mentor : status === 'Ended' ? '' : item.mentor,
                  }
                : item,
            )
          : current.students,
      }
    })
  }

  function sendHelp(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setData((current) => ({
      ...current,
      tickets: [
        {
          id: Date.now(),
          name: user.name,
          role: user.role,
          type: form.get('type'),
          description: form.get('description'),
          status: 'Open',
          reply: '',
        },
        ...current.tickets,
      ],
    }))
    event.currentTarget.reset()
  }

  function canChat(peer) {
    return data.requests.some(
      (item) =>
        item.status === 'Accepted' &&
        (user.role === 'student'
          ? item.student === user.name && item.mentor === peer
          : user.role === 'mentor' && item.mentor === user.name && item.student === peer),
    )
  }

  function sendChat(event, peer) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const text = form.get('message').trim()
    if (!text || !canChat(peer)) return
    setData((current) => ({
      ...current,
      messages: [
        ...current.messages,
        {
          from: user.name,
          to: peer,
          text,
          date: new Date().toLocaleDateString(),
        },
      ],
    }))
    event.currentTarget.reset()
  }

  function addTask(event, student) {
    event.preventDefault()
    const title = new FormData(event.currentTarget).get('task').trim()
    if (!title || user.role !== 'mentor' || !canChat(student)) return
    setData((current) => ({
      ...current,
      tasks: [...current.tasks, { id: Date.now(), student, mentor: user.name, title, done: false }],
    }))
    event.currentTarget.reset()
  }

  function completeTask(id) {
    const task = data.tasks.find((item) => item.id === id)
    const mentor =
      task?.mentor || data.requests.find((item) => item.student === user.name && item.status === 'Accepted')?.mentor
    if (user.role !== 'student' || task?.student !== user.name || !mentor || !canChat(mentor)) return
    setData((current) => ({
      ...current,
      tasks: current.tasks.map((item) => (item.id === id ? { ...item, done: !item.done } : item)),
    }))
  }

  function saveProfile(form) {
    const profile = {
      name: user.name,
      program: form.get('program'),
      goals: form.get('goals'),
    }
    setData((current) => ({
      ...current,
      profiles: { ...(current.profiles || {}), [user.email]: profile },
      students: current.students.map((item) =>
        item.name === user.name ? { ...item, program: profile.program } : item,
      ),
    }))
  }

  function downloadReport() {
    const rows = [
      'Name,Program,Mentor,Feedback',
      ...data.students.map((item) => `${item.name},${item.program},${item.mentor || 'None'},${item.feedback}`),
    ]
    const url = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'mentoring-report.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function pageContent() {
    if (user.role === 'student') {
      if (page === 'Home') return <StudentHome data={data} user={user} onMentor={setSelectedMentor} />
      if (page === 'Profile')
        return <StudentProfile user={user} data={data} profile={data.profiles?.[user.email]} onSave={saveProfile} />
      if (page === 'My Mentorship') return <MyMentorship user={user} data={data} updateData={setData} />
      if (page === 'History') return <HistoryPage role="student" user={user} data={data} />
      if (page === 'Help') return <HelpPage user={user} data={data} onSubmit={sendHelp} />
    }
    if (user.role === 'mentor') {
      if (page === 'Requests') return <MentorRequests user={user} data={data} setStatus={setRequestStatus} />
      if (page === 'My Students')
        return <MyStudents user={user} data={data} updateData={setData} setStatus={setRequestStatus} />
      if (page === 'Profile') return <MentorProfile user={user} data={data} updateData={setData} />
      if (page === 'History') return <HistoryPage role="mentor" user={user} data={data} />
      if (page === 'Help') return <HelpPage user={user} data={data} onSubmit={sendHelp} />
    }
    if (user.role === 'admin') {
      if (page === 'Dashboard') return <AdminDashboard data={data} />
      if (page === 'Approvals') return <Approvals data={data} updateData={setData} onActivate={activateAccount} />
      if (page === 'Students')
        return <AdminStudents data={data} onBlacklist={blacklistAccount} onActivate={activateAccount} />
      if (page === 'Mentors')
        return <AdminMentors data={data} onBlacklist={blacklistAccount} onActivate={activateAccount} />
      if (page === 'Help Tickets') return <HelpTickets data={data} updateData={setData} />
      if (page === 'Statistics') return <Statistics data={data} onDownload={downloadReport} />
      if (page === 'Term Settings') return <TermSettings data={data} updateData={setData} />
    }
    return null
  }

  if (!user)
    return (
      <AuthPage
        registering={registering}
        setRegistering={setRegistering}
        registerRole={registerRole}
        setRegisterRole={setRegisterRole}
        error={error}
        setError={setError}
        onLogin={submitLogin}
        onRegister={submitRegistration}
      />
    )

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 md:grid md:grid-cols-[248px_1fr]">
      <aside className="flex flex-col bg-[#173746] p-4 text-slate-100 md:sticky md:top-0 md:h-screen">
        <div className="mb-8 flex items-center gap-3 px-2 py-2">
          <div className="grid size-10 place-items-center rounded-lg bg-emerald-600 text-sm font-bold text-white">
            BS
          </div>
          <div>
            <b className="block text-sm">IITM BS</b>
            <span className="text-xs text-slate-300">Mentoring portal</span>
          </div>
        </div>
        <div className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
          {user.role} menu
        </div>
        <nav className="flex gap-1 overflow-auto md:grid">
          {navByRole[user.role].map((item) => (
            <button
              key={item}
              onClick={() => setPage(item)}
              className={`whitespace-nowrap rounded-md border-l-2 px-3 py-2.5 text-left text-sm transition ${page === item ? 'border-emerald-400 bg-white/10 font-medium text-white' : 'border-transparent text-slate-300 hover:bg-white/5 hover:text-white'}`}
            >
              {item}
            </button>
          ))}
        </nav>
        <div className="mt-auto hidden rounded-lg border border-white/10 bg-white/5 p-3 md:block">
          <span className="text-xs text-slate-300">Current term</span>
          <b className="mt-1 block text-sm">{termLabel(data.term)}</b>
          <span className="mt-1 block text-xs text-emerald-300">Requests close {data.term.close}</span>
        </div>
        <div className="mt-4 flex items-center gap-2 border-t border-white/10 pt-4">
          <div className="grid size-9 place-items-center rounded-full bg-emerald-100 text-xs font-semibold text-emerald-900">
            {user.name
              .split(' ')
              .map((part) => part[0])
              .slice(0, 2)
              .join('')}
          </div>
          <div className="min-w-0 flex-1">
            <b className="block truncate text-xs">{user.name}</b>
            <span className="text-xs capitalize text-slate-300">{user.role}</span>
          </div>
          <button
            title="Log out"
            className="rounded px-2 py-1 text-xs text-slate-300 hover:bg-white/10 hover:text-white"
            onClick={() => {
              setUser(null)
              setPage('Home')
            }}
          >
            Log out
          </button>
        </div>
      </aside>
      <div className="min-w-0">
        <header className="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-5 md:px-8">
          <div className="text-sm">
            <span className="text-slate-400">Mentoring / </span>
            <b>{page}</b>
          </div>
          <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-900">
            {termLabel(data.term)}
          </span>
        </header>
        <main className="mx-auto w-full max-w-7xl p-4 md:p-8">{pageContent()}</main>
      </div>
      {selectedMentor && (
        <MentorDetails mentor={selectedMentor} onClose={() => setSelectedMentor(null)} onRequest={createRequest} />
      )}
      {user.role !== 'admin' && !selectedMentor && (
        <Inbox user={user} data={data} onSend={sendChat} onAddTask={addTask} onCompleteTask={completeTask} />
      )}
    </div>
  )
}

function AuthPage({
  registering,
  setRegistering,
  registerRole,
  setRegisterRole,
  error,
  setError,
  onLogin,
  onRegister,
}) {
  return (
    <main className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-2">
      <section className="auth-panel relative overflow-hidden px-5 py-5 text-white lg:flex lg:min-h-screen lg:flex-col lg:justify-between lg:p-12 xl:p-16">
        <div className="relative z-10 flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-lg bg-emerald-500 font-bold">BS</div>
          <div>
            <b className="block">IITM BS</b>
          </div>
        </div>
        <div className="relative z-10 mt-5 max-w-lg lg:mt-0">
          <h1 className="text-xl font-semibold leading-tight lg:text-4xl xl:text-5xl">Mentoring Portal</h1>
          <p className="mt-3 text-sm text-slate-300">IITM BS Degree Programme</p>
        </div>
      </section>
      <section className="flex min-h-screen items-center justify-center p-5">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-7 shadow-sm md:p-9">
          <div className="mb-6 lg:hidden">
            <b>IITM BS Mentoring</b>
          </div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-800">
            {registering ? 'Registration' : 'Account access'}
          </p>
          <h2 className="mt-2 text-2xl font-semibold">{registering ? 'Create account' : 'Sign in'}</h2>
          <p className="mb-6 mt-1 text-sm text-slate-500">
            {registering ? 'Register as a student or mentor.' : 'Use your registered email address.'}
          </p>
          {registering ? (
            <>
              <div className="mb-3 flex gap-2">
                {['student', 'mentor'].map((role) => (
                  <button
                    key={role}
                    className={registerRole === role ? button : outline}
                    onClick={() => {
                      setRegisterRole(role)
                      setError('')
                    }}
                  >
                    {role === 'student' ? 'Student' : 'Mentor'}
                  </button>
                ))}
              </div>
              <form className="grid gap-3 h-80 overflow-y-scroll" onSubmit={onRegister}>
                <input className={input} name="name" placeholder="Name" required />
                <input className={input} name="email" type="email" placeholder="Email" required />
                <input className={input} name="password" type="password" placeholder="Password" required />
                {registerRole === 'student' ? (
                  <>
                    <input className={input} name="program" placeholder="Degree program" required />
                    <select className={input} name="level">
                      <option>Level 1</option>
                      <option>Level 2</option>
                      <option>Level 3</option>
                      <option>Level 4</option>
                    </select>
                    <textarea className={input} name="goals" placeholder="Career goals" />
                  </>
                ) : (
                  <>
                    <input className={input} name="job" placeholder="Current role" required />
                    <input className={input} name="industry" placeholder="Industry" required />
                    <input className={input} name="field" placeholder="Expertise" required />
                    <input className={input} name="linkedin" placeholder="LinkedIn (optional)" />
                    <input className={input} name="slots" type="number" min="1" placeholder="Max students" required />
                    <textarea className={input} name="background" placeholder="Professional background" required />
                    <select className={input} name="mode">
                      <option>Online</option>
                      <option>Hybrid</option>
                      <option>In person</option>
                    </select>
                  </>
                )}
                {error && <p className="text-sm text-red-700">{error}</p>}
                <button className={button}>Create account</button>
              </form>
            </>
          ) : (
            <>
              <form className="grid gap-4" onSubmit={onLogin}>
                <label className="grid gap-1.5 text-sm font-medium">
                  Email
                  <input
                    className={input}
                    name="email"
                    type="email"
                    placeholder="name@iitm.ac.in"
                    autoComplete="username"
                    required
                  />
                </label>
                <label className="grid gap-1.5 text-sm font-medium">
                  Password
                  <input
                    className={input}
                    name="password"
                    type="password"
                    placeholder="Password"
                    autoComplete="current-password"
                    required
                  />
                </label>
                {error && <p className="text-sm text-red-700">{error}</p>}
                <button className={`${button} mt-1 w-full`}>Sign in</button>
              </form>
            </>
          )}
          <div className="mt-6 border-t border-slate-100 pt-4 text-sm text-slate-500">
            {registering ? 'Already registered?' : 'New student or mentor?'}{' '}
            <button
              className="font-medium text-emerald-800 hover:underline"
              onClick={() => {
                setRegistering(!registering)
                setError('')
              }}
            >
              {registering ? 'Sign in' : 'Register'}
            </button>
          </div>
        </div>
      </section>
    </main>
  )
}
