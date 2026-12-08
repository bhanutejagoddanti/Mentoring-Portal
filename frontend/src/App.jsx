import { useEffect, useRef, useState } from 'react'
import { getToken, subscribeToNotifications } from './api'
import { apiLogin, apiRegister, apiResetPassword, apiRequest, setToken, apiLogout, apiMe, apiMarkNotificationRead, apiMarkAllNotificationsRead, apiUnreadNotificationCount, apiNotifications, apiSearchUsers, apiCreateConversation, apiMentorshipRequests, apiCreateMentorshipRequest, apiDecideMentorshipRequest, apiUpdateMyProfile, apiSetUserActive, apiUploadHelpDocument, apiAdminUsers } from './api'
import { emptyState, fields, navByRole, termLabel } from './data'
import { Panel, Title, input, button, outline } from './ui'
import { StudentHome, StudentProfile, MentorDetails } from './pages/StudentPages'
import { HelpPage } from './pages/StudentHelpPage'
import HistoryPage from './pages/HistoryPage'
import MentorshipPage from './pages/MentorshipPage'
import { MentorRequests, MyStudents, MentorProfile } from './pages/MentorPages'
import MentorStudentsPage from './pages/MentorStudentsPage'
import FloatingAssistant from './components/FloatingAssistant'
import CommunityPage from './pages/CommunityPage'
import InboxPage from './pages/InboxPage'
import {
  AdminDashboard,
  Approvals,
  AdminStudents,
  AdminMentors,
  HelpTickets,
  Statistics,
  TermSettings,
  AuditLogViewer,
  CommunityReportModeration,
} from './pages/AdminPages'

export default function App() {
  const [data, setData] = useState(emptyState)
  const [user, setUser] = useState(null)
  const [page, setPage] = useState('Home')
  const [registering, setRegistering] = useState(false)
  const [registerRole, setRegisterRole] = useState('student')
  const [error, setError] = useState('')
  const [selectedMentor, setSelectedMentor] = useState(null)
  const [inboxFocusId, setInboxFocusId] = useState(null)
  const [notifications, setNotifications] = useState([])
  const [unreadNotifs, setUnreadNotifs] = useState(0)
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifLoading, setNotifLoading] = useState(false)
  const [notifError, setNotifError] = useState('')
  const [messageVersion, setMessageVersion] = useState(0)
  const notifRef = useRef(null)
  const notifRequest = useRef(null)

  useEffect(() => {
    async function restoreSession() {
      if (!getToken()) return
      try {
        const me = await apiMe()
        if (me?.user) {
          await login(me.user)
        }
      } catch (err) {
        if (err.status === 401 || err.status === 403) setToken('')
        else setError(err.message || 'Unable to restore your session. Please try again.')
      }
    }
    restoreSession()
  }, [])

  async function loadNotifs() {
    const currentToken = getToken()
    if (!currentToken || notifRequest.current?.token === currentToken) return
    const pending = { token: currentToken }
    notifRequest.current = pending
    setNotifLoading(true)
    try {
      const [listRes, countRes] = await Promise.all([apiNotifications(), apiUnreadNotificationCount()])
      if (notifRequest.current !== pending || getToken() !== currentToken) return
      setNotifications(listRes?.items || [])
      setUnreadNotifs(countRes?.count || 0)
      setNotifError('')
    } catch (err) {
      if (notifRequest.current === pending && getToken() === currentToken) {
        setNotifError(err?.message || 'Failed to load notifications')
      }
    } finally {
      if (notifRequest.current === pending) {
        notifRequest.current = null
        setNotifLoading(false)
      }
    }
  }

  useEffect(() => {
    if (!user) {
      setNotifications([])
      setUnreadNotifs(0)
      return
    }
    loadNotifs()
    function refreshVisible() {
      if (document.visibilityState === 'visible') loadNotifs()
    }
    const timer = setInterval(refreshVisible, 20000)
    document.addEventListener('visibilitychange', refreshVisible)
    window.addEventListener('online', refreshVisible)
    let active = true
    const unsubscribe = subscribeToNotifications(user.id, (notification) => {
      if (!active) return
      loadNotifs()
      if (notification?.type === 'message') setMessageVersion((version) => version + 1)
    })
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshVisible)
      window.removeEventListener('online', refreshVisible)
      unsubscribe?.()
      notifRequest.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role])

  useEffect(() => {
    if (!notifOpen) return
    function onDown(e) {
      if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [notifOpen])

  // Re-fetch requests whenever a mentor opens the Requests page (or My Students)
  // so new/updated requests appear without needing to log out and back in.
  useEffect(() => {
    if (!user || !['Requests', 'My Students'].includes(page)) return
    let active = true
    apiMentorshipRequests()
      .then((result) => {
        if (active) setData((current) => ({ ...current, requests: result?.items || [] }))
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not refresh mentorship requests')
      })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, user?.id])

  async function login(account) {
    setUser(account)
    try {
      const [serverState, requestResult, termResult, adminUserResult] = await Promise.all([
        apiRequest('/state'),
        apiMentorshipRequests(),
        apiRequest('/terms/current'),
        account.role === 'admin' ? apiAdminUsers({ page_size: 100 }) : Promise.resolve({ items: [] }),
      ])
      const adminUsers=adminUserResult?.items||[]
      setData((current) => ({
        ...current,
        ...serverState,
        requests: requestResult?.items || [],
        term: termResult?.term || {},
        users: adminUsers.filter((item) => item.role === 'admin'),
        students: account.role === 'admin' ? adminUsers.filter((item) => item.role === 'student') : current.students,
        mentors: account.role === 'admin' ? adminUsers.filter((item) => item.role === 'mentor').map((item) => ({ ...item, ...(item.mentor_profile || {}), id: item.id, user_id: item.id, mentor_profile_id: item.mentor_profile?.id })) : current.mentors,
      }))
    } catch (err) {
      setError(`Backend connection failed: ${err.message}. Start the Flask server and try again.`)
      setUser(null)
      return
    }
    setPage(account.role === 'student' ? 'Home' : account.role === 'mentor' ? 'Requests' : 'Dashboard')
    setRegistering(false)
    setError('')
  }

  async function submitLogin(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      const account = await apiLogin(form.get('email'), form.get('password'))
      await login(account)
    } catch (err) {
      setError(err.message)
    }
  }

  // Accounts come from the state loaded from Supabase, never from a local list.
  function findAccount(name, role) {
    const groups = role === 'mentor'
      ? [data.mentors]
      : role === 'student'
        ? [data.students]
        : [data.users, data.mentors, data.students]
    for (const group of groups) {
      const found = (group || []).find((item) => item.name === name)
      if (found) return found
    }
    return null
  }

  async function blacklistAccount(name, role) {
    const account = findAccount(name, role)
    if (!account?.id) { setError('This account has no database user ID; refresh the admin roster.'); return }
    try {
      await apiSetUserActive(account?.id, false, 'Deactivated by IIC administrator')
    } catch (err) {
      setError('Account could not be blacklisted: ' + err.message)
      return
    }
    setData((current) => ({
      ...current,
      blacklisted: current.blacklisted.some((item) => item.name === name && (!item.role || item.role === role))
        ? current.blacklisted
        : [...current.blacklisted, { name, email: account?.email || '', role }],
    }))
  }

  async function activateAccount(name, role) {
    const account = findAccount(name, role)
    if (!account?.id) { setError('This account has no database user ID; refresh the admin roster.'); return }
    try {
      await apiSetUserActive(account?.id, true, 'Reactivated by IIC administrator')
    } catch (err) {
      setError('Account could not be activated: ' + err.message)
      return
    }
    setData((current) => ({
      ...current,
      blacklisted: current.blacklisted.filter((item) => item.name !== name || (item.role && item.role !== role)),
    }))
  }

  async function submitRegistration(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const account = {
      name: form.get('name'), email: form.get('email'), password: form.get('password'), role: registerRole,
      program: form.get('program'), level: form.get('level'), goals: form.get('goals'),
      job: form.get('job'), industry: form.get('industry'), field: form.get('field'),
      linkedin: form.get('linkedin'), slots: Number(form.get('slots') || 0),
      background: form.get('background'), mode: form.get('mode'),
    }
    try {
      await apiRegister(account)
      if (registerRole === 'mentor') {
        setError('Mentor registration submitted. Your profile is pending IIC Admin approval. You can sign in after approval.')
        setRegistering(false)
        return
      }
      const signedIn = await apiLogin(account.email, account.password)
      await login(signedIn)
    } catch (err) {
      setError(err.message)
    }
  }

  async function createRequest(mentor, goal, message, preferences = []) {
    const res = await apiCreateMentorshipRequest({
      mentor_id: mentor.id,
      goal,
      message,
      preferences: preferences.length ? preferences : [mentor.id],
    })
    const serverRequest = res.request || res
    setData((current) => ({
      ...current,
      requests: [serverRequest, ...current.requests.filter((item) => item.id !== serverRequest.id)],
    }))
    return serverRequest
  }

  function finishMentorshipRequest() {
    setSelectedMentor(null)
    setPage('My Mentorship')
  }

  async function setRequestStatus(id, status) {
    try {
      const result = await apiDecideMentorshipRequest(id, status)
      const updated = result.request
      if (updated) setData((current) => ({ ...current, requests: current.requests.map((item) => item.id === id ? { ...item, ...updated } : item) }))
    } catch (err) {
      setError(`Request status was not changed: ${err.message}`)
    }
  }

  async function sendHelp(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const files = Array.from(form.getAll('supporting_files') || []).filter((f) => f instanceof File && f.size)
    const payload = {
      type: form.get('type'),
      description: form.get('description'),
      priority: form.get('priority') || 'Medium',
      urgency_level: form.get('urgency') || form.get('priority') || 'Medium',
      current_mentor: form.get('current_mentor') || '',
      reason_change: form.get('reason_change') || '',
      student_involved: form.get('student_involved') || '',
      mentorship_related: form.get('mentorship_related') || '',
      incident_category: form.get('incident_category') || '',
      incident_date: form.get('incident_date') || '',
    }
    try {
      const res = await apiRequest('/help-requests', { method: 'POST', body: JSON.stringify(payload) })
      const ticket = res.ticket || res
      const failedUploads = []
      for (const file of files) {
        try { await apiUploadHelpDocument(ticket.id, file) }
        catch { failedUploads.push(file.name) }
      }
      setData((current) => ({
        ...current,
        tickets: [
          {
            ...ticket,
            name: ticket.name || ticket.user_name || user.name,
            role: ticket.role || user.role,
            type: ticket.type || ticket.ticket_type || payload.type,
            status: ticket.status || 'Submitted',
            reply: ticket.reply || '',
          },
          ...current.tickets,
        ],
      }))
      return failedUploads.length ? { ...ticket, upload_warnings: failedUploads } : ticket
    } catch (err) {
      throw err
    }
  }

  function sendChat(event, peer) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setData((current) => ({
      ...current,
      messages: [
        ...current.messages,
        {
          from: user.name,
          to: peer,
          text: form.get('message'),
          date: new Date().toLocaleDateString(),
        },
      ],
    }))
    event.currentTarget.reset()
  }

  async function startDm(peer) {
    try {
      const rawRole = String(peer?.role || '').toLowerCase()
      const role = ['student', 'mentor', 'admin'].includes(rawRole) ? rawRole : undefined
      const name = (peer?.name || '').trim()
      let res = await apiSearchUsers(name, role)
      let items = res?.items || []
      if (!items.length && role) {
        // Peer came from a source whose "role" is not an account role (e.g. a mentor job title).
        res = await apiSearchUsers(name)
        items = res?.items || []
      }
      const found = (peer?.user_id && items.find((u) => u.id === peer.user_id)) || items[0]
      if (!found) {
        setError('Could not find that user to start a conversation.')
        return
      }
      const conv = await apiCreateConversation(found.id)
      setInboxFocusId(conv?.conversation?.id || null)
      setPage('Chat')
      setSelectedMentor(null)
    } catch (err) {
      setError('Could not start conversation: ' + err.message)
    }
  }

  function navigateToPage(target) {
    const map = {
      inbox: 'Chat',
      mentorship: 'My Mentorship',
      communities: 'Communities',
      help: 'Help',
      meetings: 'My Mentorship',
      requests: 'Requests',
      students: 'My Students',
      mentors: 'Mentors',
      dashboard: 'Dashboard',
      profile: 'Profile',
    }
    const key = String(target || '').toLowerCase().replace(/^\//, '').split('/')[0]
    const next = map[key] || 'Home'
    if (navByRole[user.role]?.includes(next)) setPage(next)
  }

  async function saveProfile(form) {
    try {
      const profile = await apiUpdateMyProfile({
        name: form.get('name'),
        program: form.get('program'),
        level: form.get('level'),
        goals: form.get('goals'),
        phone: form.get('phone'),
        cgpa: form.get('cgpa') || null,
      })
      setData((current) => ({ ...current, profiles: { ...(current.profiles || {}), [user.email]: profile.student_profile || {} } }))
      setUser((current) => ({ ...current, ...(profile.profile || {}), student_profile: profile.student_profile || current.student_profile }))
    } catch (err) {
      setError(`Profile update failed: ${err.message}`)
      throw err
    }
  }

  function pageContent() {
    if (user.role === 'student') {
      if (page === 'Home') return <StudentHome data={data} user={user} onMentor={setSelectedMentor} onRequest={createRequest} onRequested={finishMentorshipRequest} />
      if (page === 'Profile')
        return <StudentProfile user={user} data={data} profile={data.profiles?.[user.email] || user.student_profile} onSave={saveProfile} onMessage={startDm} />
      if (page === 'Chat') return <InboxPage user={user} messageVersion={messageVersion} focusConversationId={inboxFocusId} onConsumeFocus={() => setInboxFocusId(null)} />
      if (page === 'My Mentorship')
        return <MentorshipPage user={user} data={data} onMessage={startDm} />
      if (page === 'Communities')
        return <CommunityPage user={user} data={data} updateData={setData} onMessage={startDm} />
      if (page === 'History') return <HistoryPage role="student" user={user} data={data} />
      if (page === 'Help') return <HelpPage user={user} onSubmit={sendHelp} />
    }
    if (user.role === 'mentor') {
      if (page === 'Requests') return <MentorRequests user={user} data={data} setStatus={setRequestStatus} />
      if (page === 'My Students')
        return <MentorStudentsPage user={user} data={data} onMessage={startDm} />
      if (page === 'Chat') return <InboxPage user={user} messageVersion={messageVersion} focusConversationId={inboxFocusId} onConsumeFocus={() => setInboxFocusId(null)} />
      if (page === 'Profile') return <MentorProfile user={user} />
      if (page === 'Communities')
        return <CommunityPage user={user} data={data} updateData={setData} onMessage={startDm} />
      if (page === 'History') return <HistoryPage role="mentor" user={user} data={data} />
      if (page === 'Help') return <HelpPage user={user} onSubmit={sendHelp} />
    }
    if (user.role === 'admin') {
      if (page === 'Dashboard') return <AdminDashboard data={data} />
      if (page === 'Approvals') return <Approvals data={data} updateData={setData} onActivate={activateAccount} />
      if (page === 'Students')
        return <AdminStudents data={data} onBlacklist={blacklistAccount} onActivate={activateAccount} onMessage={startDm} />
      if (page === 'Mentors')
        return <AdminMentors data={data} onBlacklist={blacklistAccount} onActivate={activateAccount} onMessage={startDm} />
      if (page === 'Chat') return <InboxPage user={user} messageVersion={messageVersion} focusConversationId={inboxFocusId} onConsumeFocus={() => setInboxFocusId(null)} />
      if (page === 'Communities')
        return <CommunityPage user={user} data={data} updateData={setData} onMessage={startDm} />
      if (page === 'Community Reports') return <CommunityReportModeration />
      if (page === 'Help Tickets') return <HelpTickets data={data} updateData={setData} />
      if (page === 'Statistics') return <Statistics data={data} />
      if (page === 'Term Settings') return <TermSettings data={data} updateData={setData} />
      if (page === 'Audit Logs') return <AuditLogViewer />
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

  const navItems = navByRole[user.role] || []

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="flex min-w-0 flex-col gap-3 bg-gradient-to-b from-[#0f172a] via-[#131c33] to-[#1e1b4b] p-4 text-slate-100 lg:sticky lg:top-0 lg:h-screen lg:gap-5 lg:p-5">
        <div className="flex items-center gap-3 px-1">
          <div className="grid size-10 place-items-center rounded-xl bg-indigo-500 text-sm font-bold text-white shadow-lg shadow-indigo-950/60">
            BS
          </div>
          <div>
            <b className="block text-sm">IITM BS</b>
            <span className="text-xs text-slate-400">Mentoring portal</span>
          </div>
        </div>
        <div className="hidden px-1 text-[10px] font-semibold uppercase tracking-widest text-slate-500 lg:block">Menu</div>
        <nav aria-label="Main navigation" className="flex gap-1 overflow-x-auto pb-1 lg:grid lg:overflow-y-auto">
          {navItems.map((item) => (
            <button
              key={item}
              onClick={() => { setPage(item); setSelectedMentor(null); setError('') }}
              className={`whitespace-nowrap rounded-xl border-l-2 px-3 py-2.5 text-left text-sm transition ${
                page === item
                  ? 'border-indigo-400 bg-indigo-500/20 font-semibold text-white'
                  : 'border-transparent text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              {item}
            </button>
          ))}
        </nav>
        <div className="mt-auto hidden rounded-2xl border border-white/10 bg-white/5 p-3 lg:block">
          <span className="text-xs text-slate-400">Current term</span>
          <b className="mt-1 block text-sm text-slate-100">{termLabel(data.term)}</b>
          <span className="mt-1 block text-xs text-indigo-300">Requests close {data.term.close}</span>
        </div>
        <div className="mt-2 flex items-center gap-2 border-t border-white/10 pt-4 md:mt-auto md:pt-4">
          <div className="grid size-9 place-items-center rounded-full bg-indigo-500/20 text-xs font-semibold text-indigo-200">
            {user.name
              .split(' ')
              .map((part) => part[0])
              .slice(0, 2)
              .join('')}
          </div>
          <div className="min-w-0 flex-1">
            <b className="block truncate text-xs text-slate-100">{user.name}</b>
            <span className="text-xs capitalize text-slate-400">{user.role}</span>
          </div>
          <button
            title="Log out"
            className="rounded-lg px-2 py-1 text-xs text-slate-400 transition hover:bg-white/10 hover:text-white"
            onClick={async () => {
              await apiLogout()
              setUser(null)
              setToken('')
              setPage('Home')
            }}
          >
            Log out
          </button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between gap-2 border-b border-slate-200 bg-white/80 px-4 backdrop-blur lg:px-8">
          <div className="text-sm">
            <span className="text-slate-500">Mentoring / </span>
            <b className="text-slate-900">{page}</b>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-800 sm:inline">
              {termLabel(data.term)}
            </span>
            <div className="relative" ref={notifRef}>
            <button
              type="button"
              className="relative grid size-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-indigo-300 hover:text-indigo-700"
              onClick={() => setNotifOpen((v) => !v)}
              title="Notifications"
              aria-expanded={notifOpen}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
              {unreadNotifs > 0 && (
                <span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-red-500 text-[10px] font-bold text-white">
                  {unreadNotifs > 9 ? '9+' : unreadNotifs}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="absolute right-0 z-30 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card">
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                  <b className="text-sm text-slate-900">Notifications</b>
                  <div className="flex items-center gap-3">
                    <button type="button" className="text-xs font-medium text-slate-500 transition hover:text-indigo-700" onClick={() => setNotifOpen(false)}>
                      View all
                    </button>
                    <button
                      type="button"
                      className="text-xs font-medium text-indigo-700 hover:underline"
                      onClick={async () => {
                        try {
                          await apiMarkAllNotificationsRead()
                          setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
                          setUnreadNotifs(0)
                        } catch {
                          /* ignore */
                        }
                      }}
                    >
                      Mark all read
                    </button>
                  </div>
                </div>
                <div className="max-h-80 overflow-y-auto">
                  {notifLoading ? (
                    <div className="flex items-center justify-center px-4 py-6">
                      <p className="text-sm text-slate-500">Loading notifications…</p>
                    </div>
                  ) : notifError ? (
                    <div className="px-4 py-6 text-center">
                      <p className="text-sm text-red-600">{notifError}</p>
                      <button type="button" className={button} onClick={loadNotifs}>Retry</button>
                    </div>
                  ) : notifications.length === 0 ? (
                    <p className="p-4 text-sm text-slate-400">No notifications yet.</p>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        className={`block w-full border-b border-slate-100 px-4 py-3 text-left transition hover:bg-slate-50 ${n.read ? '' : 'bg-indigo-50/60'}`}
                        onClick={async () => {
                          try {
                            await apiMarkNotificationRead(n.id)
                            setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)))
                            if (!n.read) setUnreadNotifs((prev) => Math.max(0, prev - 1))
                          } catch {
                            /* ignore */
                          }
                          setNotifOpen(false)
                          navigateToPage(n.link)
                        }}
                      >
                        <b className="block text-xs text-slate-800">{n.title}</b>
                        <span className="mt-0.5 block text-xs text-slate-500">{n.message}</span>
                        <span className="mt-1 block text-[10px] text-slate-400">{n.created_at ? new Date(n.created_at).toLocaleString() : ''}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
            </div>
          </div>
        </header>
        <main className="w-full min-w-0 flex-1 px-4 py-6 lg:px-8 lg:py-8">
          {error && (
            <div className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
              <span>{error}</span>
              <button type="button" onClick={() => setError('')} aria-label="Dismiss message" className="shrink-0 rounded px-1 text-lg leading-none text-red-500 hover:bg-red-100">×</button>
            </div>
          )}
          {pageContent()}
        </main>
      </div>
      {page !== 'Chat' && <FloatingAssistant onMentor={setSelectedMentor} />}
      {selectedMentor && (
        <MentorDetails mentor={selectedMentor} onClose={() => setSelectedMentor(null)} onRequest={createRequest} onRequested={finishMentorshipRequest} onMessage={startDm} />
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
  const [resetting, setResetting] = useState(false)
  const [resetMessage, setResetMessage] = useState('')
  const [resetBusy, setResetBusy] = useState(false)

  async function handlePasswordReset(event) {
    event.preventDefault()
    const email = new FormData(event.currentTarget).get('email')
    setResetBusy(true)
    setError('')
    setResetMessage('')
    try {
      const res = await apiResetPassword(email)
      setResetMessage(res?.message || 'If an account exists for that email, a password reset link has been sent.')
    } catch (err) {
      setError(err.message || 'Unable to send password reset link.')
    } finally {
      setResetBusy(false)
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-2">
      <section className="auth-panel relative hidden overflow-hidden px-6 py-10 text-white lg:flex lg:min-h-screen lg:flex-col lg:justify-between lg:p-14">
        <div className="hero-grid absolute inset-0 opacity-60" />
        <div className="relative z-10 flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-xl bg-indigo-500 font-bold shadow-lg shadow-indigo-950/60">BS</div>
          <div>
            <b className="block">IITM BS</b>
          </div>
        </div>
        <div className="relative z-10 mt-16 max-w-xl">
          <p className="text-xs font-semibold uppercase tracking-widest text-indigo-300">IIT Madras</p>
          <h1 className="mt-3 text-4xl font-semibold leading-tight tracking-tight xl:text-5xl">Mentoring Portal</h1>
          <p className="mt-4 text-base leading-7 text-slate-300">
            Career mentorship, community and support for BS students — connecting learners with industry mentors,
            guided by the IIC.
          </p>
          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            {['Mentor matching', 'Term tracking', 'Community'].map((item) => (
              <div key={item} className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur">
                <b className="block text-sm">{item}</b>
                <span className="mt-1 block text-xs text-slate-400">IIC managed</span>
              </div>
            ))}
          </div>
        </div>
        <div className="relative z-10 text-xs text-slate-400">BS Degree Programme · Industry Interaction Council</div>
      </section>
      <section className="flex min-h-screen items-center justify-center p-5">
        <div className="w-full max-w-md animate-slide-up rounded-2xl border border-slate-200 bg-white p-7 shadow-card md:p-9">
          <div className="mb-6 lg:hidden">
            <b>IITM BS Mentoring</b>
          </div>
          <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">
            {registering ? 'Registration' : resetting ? 'Password recovery' : 'Account access'}
          </p>
          <h2 className="mt-2 text-2xl font-semibold">
            {registering ? 'Create account' : resetting ? 'Reset password' : 'Sign in'}
          </h2>
          <p className="mb-6 mt-1 text-sm text-slate-500">
            {registering
              ? 'Register as a student or mentor.'
              : resetting
                ? 'Enter your registered email to receive a reset link.'
                : 'Use your registered email address.'}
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
              <form className="grid gap-3" onSubmit={onRegister}>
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
                    <select className={input} name="field" required defaultValue="">
                      <option value="" disabled>Field</option>
                      {fields.map((item) => <option key={item}>{item}</option>)}
                    </select>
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
                {error && <p className="text-sm text-red-600">{error}</p>}
                <button className={button} type="submit">Create account</button>
              </form>
            </>
          ) : resetting ? (
            <form className="grid gap-4" onSubmit={handlePasswordReset}>
              <label className="grid gap-1.5 text-sm font-medium">
                Email
                <input
                  className={input}
                  name="email"
                  type="email"
                  placeholder="name@iitm.ac.in"
                  autoComplete="email"
                  required
                />
              </label>
              {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
              {resetMessage && <p className="text-sm text-emerald-700" role="status">{resetMessage}</p>}
              <button className={`${button} mt-1 w-full`} type="submit" disabled={resetBusy}>
                {resetBusy ? 'Sending…' : 'Send reset link'}
              </button>
              <button
                type="button"
                className="text-left text-sm font-medium text-indigo-700 hover:underline"
                onClick={() => {
                  setResetting(false)
                  setError('')
                  setResetMessage('')
                }}
              >
                Back to sign in
              </button>
            </form>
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
                <div className="flex justify-end">
                  <button
                    type="button"
                    className="text-xs font-medium text-indigo-700 hover:underline"
                    onClick={() => {
                      setResetting(true)
                      setError('')
                      setResetMessage('')
                    }}
                  >
                    Forgot password?
                  </button>
                </div>
                {error && <p className="text-sm text-red-600">{error}</p>}
                <button className={`${button} mt-1 w-full`} type="submit">Sign in</button>
              </form>
            </>
          )}
          <div className="mt-6 border-t border-slate-100 pt-4 text-sm text-slate-500">
            {registering ? 'Already registered?' : 'New student or mentor?'}{' '}
            <button
              className="font-medium text-indigo-700 hover:underline"
              onClick={() => {
                setRegistering(!registering)
                setResetting(false)
                setResetMessage('')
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
