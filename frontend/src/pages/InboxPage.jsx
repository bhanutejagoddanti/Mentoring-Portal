import { useCallback, useEffect, useMemo, useState } from 'react'
import { Panel, Title, input, button } from '../ui'
import { apiInbox, apiGetConversation, apiSendDm, apiMarkRead, apiReactDm, apiCreateConversation, apiProposeSession, apiRespondSession, apiConversationSessions, apiAvailableSlots, apiCreateMentorshipRequest } from '../api'
import UserProfileModal, { RoleBadge, roleLabel } from '../components/UserProfileModal'
import SessionProposalCard from '../components/SessionProposalCard'

const EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏']

const ROLE_COLORS = {
  student: { badge: 'bg-blue-50 text-blue-700 border-blue-200', text: 'text-blue-600', solid: 'bg-blue-600' },
  mentor: { badge: 'bg-green-50 text-green-700 border-green-200', text: 'text-green-600', solid: 'bg-green-600' },
  admin: { badge: 'bg-purple-50 text-purple-700 border-purple-200', text: 'text-purple-600', solid: 'bg-purple-600' },
}

function initials(name) {
  return String(name || '?')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

function fmtTime(value) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export default function InboxPage({ user, messageVersion, focusConversationId, onConsumeFocus }) {
  const [conversations, setConversations] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [activeId, setActiveId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [sending, setSending] = useState(false)
  const [text, setText] = useState('')
  const [replyTo, setReplyTo] = useState(null)
  const [mobileChatOpen, setMobileChatOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [reactFor, setReactFor] = useState(null)
  const [profileUser, setProfileUser] = useState(null)
  const [sessionsById, setSessionsById] = useState({})
  const [quickCall, setQuickCall] = useState(null)
  const [notice, setNotice] = useState('')

  const loadInbox = useCallback(async () => {
    try {
      const res = await apiInbox()
      const items = res?.items || []
      const sorted = [...items].sort(
        (a, b) =>
          String(b.last_message_at || b.updated_at || b.created_at || '').localeCompare(
            String(a.last_message_at || a.updated_at || a.created_at || ''),
          ),
      )
      setConversations(sorted)
      setError('')
    } catch (err) {
      setError(err.message || 'Failed to load conversations')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadInbox()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadInbox()
    }, 15000)
    return () => clearInterval(timer)
  }, [loadInbox])

  const loadSessions = useCallback(async (cid) => {
    try {
      const res = await apiConversationSessions(cid)
      const map = {}
      for (const item of res?.items || []) map[item.id] = item
      setSessionsById(map)
    } catch {
      // quick-call cards are optional; the thread still works without them
    }
  }, [])

  async function openConversation(cid) {
    setActiveId(cid)
    setMobileChatOpen(true)
    setReplyTo(null)
    setText('')
    setError('')
    try {
      const res = await apiGetConversation(cid)
      if (res?.conversation) {
        setDetail(res)
        const lastId = (res.messages || []).slice(-1)[0]?.id
        await apiMarkRead(cid, lastId)
        loadSessions(cid)
      }
    } catch (err) {
      setDetail(null)
    }
  }

  useEffect(() => {
    if (focusConversationId) {
      openConversation(focusConversationId)
      onConsumeFocus?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusConversationId])

  // Keep the open thread fresh (incoming messages + peer read receipts).
  useEffect(() => {
    if (!activeId) return undefined
    let active = true
    async function refreshThread() {
      if (document.visibilityState !== 'visible') return
      try {
        const res = await apiGetConversation(activeId)
        if (!active || !res?.conversation) return
        setDetail((prev) => {
          const prevLast = (prev?.messages || []).slice(-1)[0]?.id
          const nextLast = (res.messages || []).slice(-1)[0]?.id
          if (prev && prevLast === nextLast) return { ...prev, other: res.other, conversation: res.conversation }
          return res
        })
        const lastId = (res.messages || []).slice(-1)[0]?.id
        if (lastId) await apiMarkRead(activeId, lastId)
      } catch {
        // transient network errors are reported by the next poll/inbox refresh
      }
    }
    if (messageVersion) refreshThread()
    const timer = setInterval(refreshThread, 8000)
    return () => { active = false; clearInterval(timer) }
  }, [activeId, messageVersion])

  useEffect(() => {
    if (messageVersion) loadInbox()
  }, [messageVersion, loadInbox])

  async function sendMessage(e) {
    e.preventDefault()
    if (!text.trim() || !activeId) return
    const content = text.trim()
    const replyId = replyTo?.id || null
    setSending(true)
    const optimisticId = Date.now()
    const optimistic = {
      id: optimisticId,
      conversation_id: activeId,
      sender_id: user.id,
      sender_name: user.name,
      sender_role: user.role,
      content,
      reply_to_id: replyId,
      attachments: [],
      created_at: new Date().toISOString(),
      reactions: [],
    }
    const prev = detail?.messages || []
    setDetail((d) => (d ? { ...d, messages: [...(d.messages || []), optimistic] } : d))
    setText('')
    setReplyTo(null)
    try {
      const res = await apiSendDm(activeId, content, replyId, [])
      setDetail((d) => ({ ...d, messages: (d?.messages || []).map((m) => (m.id === optimisticId ? res?.message || m : m)) }))
      await loadInbox()
    } catch (err) {
      setDetail((d) => ({ ...d, messages: prev }))
      setError(err.message)
    } finally {
      setSending(false)
    }
  }

  async function toggleReaction(message, reaction = '👍') {
    if (!activeId || !message?.id) return
    const mine = (message.reactions || []).some((r) => r.user_id === user.id && r.reaction === reaction)
    try {
      const res = await apiReactDm(activeId, message.id, reaction)
      const reactions = Array.isArray(res?.reactions)
        ? res.reactions
        : mine
          ? (message.reactions || []).filter((r) => !(r.user_id === user.id && r.reaction === reaction))
          : [...(message.reactions || []), { user_id: user.id, user_name: user.name, reaction }]
      setDetail((d) => ({ ...d, messages: (d?.messages || []).map((m) => (m.id === message.id ? { ...m, reactions } : m)) }))
    } catch (err) {
      console.warn('Reaction failed', err)
    }
  }

  async function messageUser(target) {
    setProfileUser(null)
    if (!target?.user_id) return
    try {
      const res = await apiCreateConversation(target.user_id)
      const cid = res?.conversation?.id
      if (cid) await openConversation(cid)
    } catch (err) {
      setError(err.message || 'Could not start conversation')
    }
  }

  async function loadSlots(mentorId, day, duration) {
    try {
      const res = await apiAvailableSlots(mentorId, day, duration)
      setQuickCall((current) => current && ({ ...current, slots: res?.items || [], loading: false, error: '' }))
    } catch (err) {
      setQuickCall((current) => current && ({ ...current, slots: [], loading: false, error: err.message }))
    }
  }

  function openQuickCall(mentorId) {
    const today = new Date().toISOString().slice(0, 10)
    setQuickCall({ mentorId, date: today, duration: 15, slots: [], loading: true, error: '', busy: false })
    loadSlots(mentorId, today, 15)
  }

  async function submitQuickCall(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const slot = String(form.get('slot') || '')
    if (!slot) {
      setQuickCall((current) => current && ({ ...current, error: 'Choose an available slot.' }))
      return
    }
    const [start, end] = slot.split('|')
    setQuickCall((current) => current && ({ ...current, busy: true, error: '' }))
    try {
      await apiProposeSession({ conversation_id: activeId, start_time: start, end_time: end, agenda: form.get('agenda') || '' })
      setQuickCall(null)
      setNotice('Quick call proposed.')
      await loadSessions(activeId)
      const res = await apiGetConversation(activeId)
      if (res?.conversation) setDetail(res)
    } catch (err) {
      setQuickCall((current) => current && ({ ...current, busy: false, error: err.message }))
    }
  }

  async function respondSession(sessionId, action, extra = {}) {
    try {
      const updated = await apiRespondSession(sessionId, { action, ...extra })
      setSessionsById((map) => ({ ...map, [sessionId]: { ...(map[sessionId] || {}), ...updated } }))
      if (updated?.warning) setError(updated.warning)
      if (activeId) await loadSessions(activeId)
    } catch (err) {
      setError(err.message)
    }
  }

  async function convertSession(mentorId, goal) {
    try {
      await apiCreateMentorshipRequest({ mentor_id: mentorId, goal, message: 'Converted from a quick call', preferences: [mentorId] })
      setNotice('Mentorship request submitted. Track it under My Mentorship.')
      setError('')
    } catch (err) {
      setError(err.message)
    }
  }

  function readByPeer(message) {
    const lastRead = detail?.other?.last_read_at
    if (!lastRead) return false
    const readAt = new Date(lastRead).getTime()
    const sentAt = new Date(message.created_at).getTime()
    return Number.isFinite(readAt) && Number.isFinite(sentAt) && readAt >= sentAt
  }

  const messages = detail?.messages || []
  const conversation = detail?.conversation || conversations.find((c) => c.conversation_id === activeId) || null
  const peer = activeId && detail?.other ? detail.other : conversation?.other || null
  const peerColor = peer ? ROLE_COLORS[peer.role] || ROLE_COLORS.student : null

  const filtered = useMemo(
    () =>
      conversations.filter((c) => {
        const name = c?.other?.name || ''
        const q = search.trim().toLowerCase()
        if (!q) return true
        return name.toLowerCase().includes(q) || (c.last_message?.content || '').toLowerCase().includes(q)
      }),
    [conversations, search],
  )

  function ConversationList() {
    if (loading) return <Panel><p className="text-sm text-slate-500">Loading conversations…</p></Panel>
    if (error) return <Panel><p className="text-sm text-red-600">{error}</p><button className={button} onClick={loadInbox}>Retry</button></Panel>
    return (
      <Panel>
        <input className={input} placeholder="Search conversations…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="mt-3 max-h-[520px] overflow-y-auto md:max-h-[560px]">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-400">No conversations found.</p>
          ) : (
            filtered.map((c) => (
              <div
                key={c.conversation_id}
                role="button"
                tabIndex={0}
                onClick={() => openConversation(c.conversation_id)}
                onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openConversation(c.conversation_id) } }}
                className={`flex w-full cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-3 text-left transition last:border-b-0 hover:bg-slate-50 ${c.conversation_id === activeId ? 'bg-indigo-50' : ''}`}
              >
                <div className="grid size-11 shrink-0 place-items-center rounded-full text-xs font-bold text-white" style={{ backgroundColor: (ROLE_COLORS[c.other?.role] || ROLE_COLORS.student).solid }}>
                  {initials(c?.other?.name || 'U')}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={(event) => { event.stopPropagation(); setProfileUser({ userId: c.other?.user_id, name: c.other?.name, role: c.other?.role }) }}
                      className="truncate text-left text-sm font-semibold text-slate-900 hover:text-indigo-700 hover:underline"
                    >
                      {c?.other?.name || 'Conversation'}
                    </button>
                    <span className="shrink-0 text-[10px] text-slate-400">{fmtTime(c.last_message_at || c.updated_at)}</span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <span className="truncate text-xs text-slate-500">
                      {c.last_message ? `${c.last_message.sender_id === user.id ? 'You: ' : ''}${c.last_message.content}` : 'No messages yet'}
                    </span>
                    {c.unread_count > 0 && <span className="shrink-0 rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-semibold text-white">{c.unread_count}</span>}
                  </div>
                  {c.other?.role && (
                    <div className="mt-0.5">
                      <RoleBadge role={c.other.role} />
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </Panel>
    )
  }

  function ChatWindow() {
    const canQuickCall = (user.role === 'mentor' && peer?.role === 'student') || (user.role === 'student' && peer?.role === 'mentor')
    const quickCallMentorId = user.role === 'mentor' ? user.id : peer?.user_id
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card md:h-[640px]">
        <div className="flex items-center gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <button className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm text-slate-600 md:hidden" onClick={() => setMobileChatOpen(false)}>
            ← Back
          </button>
          <div className="grid size-10 place-items-center rounded-full text-xs font-bold text-white" style={{ backgroundColor: peerColor?.solid || '#4f46e5' }}>
            {initials(peer?.name || user.name)}
          </div>
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setProfileUser({ userId: peer?.user_id, name: peer?.name, role: peer?.role })}
              className="block max-w-full truncate text-left text-sm font-semibold text-slate-900 hover:text-indigo-700 hover:underline"
            >
              {peer?.name || conversation?.name || 'Conversation'}
            </button>
            <span className={`text-xs font-semibold ${peerColor?.text || 'text-slate-500'}`}>
              {roleLabel(peer?.role)}
            </span>
          </div>
          {canQuickCall && (
            <button
              type="button"
              onClick={() => openQuickCall(quickCallMentorId)}
              className="shrink-0 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
            >
              Propose quick call
            </button>
          )}
        </div>
        {notice && <p role="status" className="mx-4 mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">{notice}</p>}
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-4">
          {messages.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-400">No messages yet. Say hello 👋</p>
          ) : (
            messages.map((m) => {
              const mine = m.sender_id === user.id
              const original = m.reply_to_id ? messages.find((x) => x.id === m.reply_to_id) : null
              return (
                <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm ${mine ? 'bg-indigo-600 text-white' : 'border border-slate-200 bg-white text-slate-800'}`}>
                    {!mine && <div className="mb-0.5 text-[11px] font-semibold" style={{ color: peerColor?.text || '#4f46e5' }}>{m.sender_name}</div>}
                    {original && (
                      <div className={`mb-1 rounded-lg px-2 py-1 text-[11px] ${mine ? 'bg-indigo-700/40' : 'bg-slate-100'}`}>
                        <b>{original.sender_name}:</b> {original.content}
                      </div>
                    )}
                    <p>{m.content}</p>
                    {(m.attachments || []).filter((a) => a?.type === 'quick_call').map((a) => {
                      const live = sessionsById[a.session_id] || {}
                      return (
                        <SessionProposalCard
                          key={a.session_id || JSON.stringify(a)}
                          session={{ ...a, ...live }}
                          currentUserId={user.id}
                          onRespond={(action, extra) => respondSession(a.session_id, action, extra)}
                          onConvert={user.role === 'student' ? (goal) => convertSession(peer?.user_id, goal) : null}
                        />
                      )
                    })}
                    <div className="mt-1 flex items-center justify-between gap-2 text-[10px] opacity-70">
                      <span>{fmtTime(m.created_at)}</span>
                      {mine && <span>{readByPeer(m) ? '✓✓ Read' : '✓ Sent'}</span>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      {(m.reactions || []).map((r, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => toggleReaction(m, r.reaction)}
                          title={`React with ${r.reaction}`}
                          className={`rounded-full border px-2 py-0.5 text-xs transition ${r.user_id === user.id ? 'border-indigo-400 bg-indigo-50 text-slate-800' : 'border-slate-200 bg-white text-slate-800'}`}
                        >
                          {r.reaction}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setReactFor(reactFor === m.id ? null : m.id)}
                        title="Add a reaction"
                        className={`rounded-full border px-2 py-0.5 text-[10px] ${mine ? 'border-indigo-400 text-white' : 'border-slate-300 text-slate-500'}`}
                      >
                        ＋
                      </button>
                      <button
                        type="button"
                        onClick={() => setReplyTo(m)}
                        title="Reply to this message"
                        className={`rounded-full border px-2 py-0.5 text-[10px] ${mine ? 'border-indigo-400 text-white' : 'border-slate-300 text-slate-500'}`}
                      >
                        ↩
                      </button>
                    </div>
                    {reactFor === m.id && (
                      <div className="mt-1 flex flex-wrap gap-1 rounded-lg bg-white p-1 shadow">
                        {EMOJIS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => {
                              toggleReaction(m, emoji)
                              setReactFor(null)
                            }}
                            className="rounded px-1 text-base hover:bg-slate-100"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>
        <form className="flex items-center gap-2 border-t border-slate-200 p-3" onSubmit={sendMessage}>
          {replyTo && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-100 px-3 py-2 text-xs">
              <span className="truncate">
                Replying to <b>{replyTo.sender_name}</b>: {replyTo.content}
              </span>
              <button type="button" className="text-slate-500" onClick={() => setReplyTo(null)}>✕</button>
            </div>
          )}
          <input className={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message…" />
          <button className={button} disabled={sending || !text.trim()}>Send</button>
        </form>
      </div>
    )
  }

  const chatPanel = (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card md:h-[640px]">
      {activeId ? (
        ChatWindow()
      ) : (
        <div className="flex flex-1 items-center justify-center p-6">
          <p className="max-w-sm text-center text-sm text-slate-400">Select a conversation to start messaging.</p>
        </div>
      )}
    </div>
  )

  return (
    <>
      <Title>Chat</Title>
      {mobileChatOpen && activeId && (
        <div className="flex min-h-[520px] flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card md:hidden" style={{ height: 'calc(100vh - 230px)' }}>
          {ChatWindow()}
        </div>
      )}
      <div className={`${mobileChatOpen && activeId ? 'hidden md:flex' : 'flex'} min-h-[520px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card md:h-[640px] md:flex-row`}>
        {ConversationList()}
        {activeId ? chatPanel : null}
      </div>
      {profileUser && (
        <UserProfileModal
          userId={profileUser.userId}
          fallbackName={profileUser.name}
          fallbackRole={profileUser.role}
          onClose={() => setProfileUser(null)}
          onMessage={messageUser}
        />
      )}
      {quickCall && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-label="Propose a quick call">
          <form className="w-full max-w-md rounded-2xl bg-white p-6 shadow-card" onSubmit={submitQuickCall}>
            <h2 className="text-lg font-semibold text-slate-900">Propose a quick call</h2>
            <p className="mt-1 text-xs text-slate-500">15–30 minute coffee chat. Slots come from the mentor&apos;s availability and avoid every booked meeting. Times are UTC.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="text-sm">Date
                <input className={`${input} mt-1`} type="date" value={quickCall.date} onChange={(event) => {
                  const day = event.target.value
                  setQuickCall((current) => current && ({ ...current, date: day, loading: true }))
                  loadSlots(quickCall.mentorId, day, quickCall.duration)
                }} required />
              </label>
              <label className="text-sm">Duration
                <select className={`${input} mt-1`} value={quickCall.duration} onChange={(event) => {
                  const duration = Number(event.target.value)
                  setQuickCall((current) => current && ({ ...current, duration, loading: true }))
                  loadSlots(quickCall.mentorId, quickCall.date, duration)
                }}>
                  <option value={15}>15 minutes</option>
                  <option value={30}>30 minutes</option>
                </select>
              </label>
            </div>
            <label className="mt-3 block text-sm">Available slot
              <select className={`${input} mt-1`} name="slot" required defaultValue="">
                <option value="">{quickCall.loading ? 'Loading slots…' : quickCall.slots.length ? 'Choose a slot' : 'No open slots that day'}</option>
                {quickCall.slots.map((slot) => (
                  <option key={slot.start} value={`${slot.start}|${slot.end}`}>
                    {new Date(slot.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} – {new Date(slot.end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-3 block text-sm">Agenda / intro
              <textarea className={`${input} mt-1`} name="agenda" rows={3} maxLength={2000} placeholder="What would you like advice on? (50+ characters for a first contact)" />
            </label>
            {quickCall.error && <p role="alert" className="mt-2 text-sm text-rose-700">{quickCall.error}</p>}
            <div className="mt-4 flex gap-2">
              <button className={button} disabled={quickCall.busy || quickCall.loading}>{quickCall.busy ? 'Proposing…' : 'Propose call'}</button>
              <button type="button" className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700" onClick={() => setQuickCall(null)}>Cancel</button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}
