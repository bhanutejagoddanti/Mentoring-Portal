import { useState, useEffect } from 'react'
import { Panel, Title, Chip, input, button, outline } from '../ui'
import { apiRequest, apiSendCommunityMessage, apiReactCommunity, apiCreateCommunityEvent, apiUploadCommunityResource, apiCommunityReplies } from '../api'

const EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏']

const defaultCommunities = []

export default function CommunityPage({ user, data, updateData, onMessage }) {
  const [communities, setCommunities] = useState([])
  const [activeCommunity, setActiveCommunity] = useState(null)
  const [messages, setMessages] = useState([])
  const [communityMembers, setCommunityMembers] = useState([])
  const [events, setEvents] = useState([])
  const upcomingEvents = events.filter((evt) => { const when = new Date(evt.event_date); return Number.isNaN(when.getTime()) || when.getTime() >= Date.now() })
  const [resources, setResources] = useState([])
  const [communityLoading, setCommunityLoading] = useState(true)
  const [communityError, setCommunityError] = useState('')
  const [messageText, setMessageText] = useState('')
  const [replyTo, setReplyTo] = useState(null)
  const [creating, setCreating] = useState(false)
  const [reportModal, setReportModal] = useState(null)
  const [reportReason, setReportReason] = useState('')
  const [statusMsg, setStatusMsg] = useState('')
  const [communityRequests, setCommunityRequests] = useState([])
  const [requestsLoading, setRequestsLoading] = useState(true)
  const [requestsError, setRequestsError] = useState('')
  const [reviewingId, setReviewingId] = useState(null)
  const [approveModerators, setApproveModerators] = useState({})
  const [decisionNotes, setDecisionNotes] = useState({})
  const [eventFormOpen, setEventFormOpen] = useState(false)
  const [resourceFormOpen, setResourceFormOpen] = useState(false)
  const [contentBusy, setContentBusy] = useState(false)
  const [senderProfile, setSenderProfile] = useState(null)
  const [reactFor, setReactFor] = useState(null)
  const [expandedReplies, setExpandedReplies] = useState({})

  useEffect(() => {
    loadCommunities()
    loadRequests()
  }, [])

  async function loadRequests() {
    setRequestsLoading(true)
    setRequestsError('')
    try {
      const res = await apiRequest('/community-requests')
      setCommunityRequests(res.items || res.requests || [])
    } catch (error) {
      setRequestsError(error.message || 'Unable to load community requests')
    } finally {
      setRequestsLoading(false)
    }
  }

  async function loadCommunities() {
    try {
      const res = await apiRequest('/communities')
      const items = Array.isArray(res?.items) ? res.items : []
      setCommunities(items)
      setActiveCommunity((current) => items.find((item) => item.id === current?.id) || items[0] || null)
      setCommunityError('')
    } catch (error) {
      setCommunities([])
      setActiveCommunity(null)
      setCommunityError(error.message || 'Unable to load communities')
    } finally {
      setCommunityLoading(false)
    }
  }

  useEffect(() => {
    if (activeCommunity) {
      loadMessages(activeCommunity.id)
      loadCommunityMembers(activeCommunity.id)
      loadCommunityContent(activeCommunity.id)
    }
  }, [activeCommunity])

  async function loadCommunityContent(cid) {
    try {
      const [eventRes,resourceRes]=await Promise.all([apiRequest(`/communities/${cid}/events`),apiRequest(`/communities/${cid}/resources`)])
      setEvents(eventRes.items||[])
      setResources(resourceRes.items||[])
    } catch (error) {
      setEvents([]);setResources([]);setCommunityError(error.message||'Unable to load community resources')
    }
  }

  async function loadMessages(cid) {
    try {
      const res = await apiRequest(`/communities/${cid}/messages`)
      if (res && Array.isArray(res.items)) {
        setMessages(res.items)
      } else {
        setMessages([])
      }
    } catch {
      setMessages([])
    }
  }

  async function toggleReplies(message) {
    if (expandedReplies[message.id]) { setExpandedReplies((items) => ({ ...items, [message.id]: false })); return }
    try {
      const result = await apiCommunityReplies(activeCommunity.id, message.id)
      setMessages((items) => items.map((item) => item.id === message.id ? { ...item, replies: result.items || [] } : item))
      setExpandedReplies((items) => ({ ...items, [message.id]: true }))
    } catch (error) { setCommunityError(error.message || 'Unable to load replies') }
  }

  async function loadCommunityMembers(cid) {
    try {
      const res = await apiRequest(`/communities/${cid}/members?page=1&page_size=50`)
      setCommunityMembers(res.items || [])
    } catch (error) {
      setCommunityMembers([])
      setCommunityError(error.message || 'Unable to load community members')
    }
  }

  function openSenderProfile(m) {
    setSenderProfile(m)
  }

  function closeSenderProfile() {
    setSenderProfile(null)
  }

  function isOwnMessage(m) {
    const senderId = m.sender_id || m.sender?.id
    return Boolean(senderId && user.id && String(senderId) === String(user.id))
  }

  function messageSender(m) {
    setSenderProfile(null)
    if (!onMessage) return
    onMessage({ user_id: m.sender_id || m.sender?.id, name: m.sender_name, role: m.sender?.role })
  }

  async function handleJoinLeave(comm) {
    const nextJoined = !comm.joined
    try {
      await apiRequest(`/communities/${comm.id}/${nextJoined ? 'join' : 'leave'}`, { method: 'POST' })
      await loadCommunities()
    } catch (err) {
      setCommunityError(err.message || 'Membership could not be changed')
    }
  }

  async function handleSendMessage(e) {
    e.preventDefault()
    if (!messageText.trim() || !activeCommunity) return
    const textToSend = messageText.trim()
    try {
      await apiSendCommunityMessage(activeCommunity.id, textToSend, replyTo?.id, [])
      setMessageText('')
      setReplyTo(null)
      await loadMessages(activeCommunity.id)
    } catch (err) {
      setCommunityError(err.message || 'Message could not be sent')
    }
  }

  async function handleToggleReaction(m, reaction) {
    if (!activeCommunity) return
    try {
      await apiReactCommunity(activeCommunity.id, m.id, reaction)
      await loadMessages(activeCommunity.id)
    } catch (err) {
      console.warn('Reaction failed:', err)
    }
  }

  async function handleCreateCommunity(e) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const payload = {
      name: form.get('name'),
      community_name: form.get('name'),
      description: form.get('description'),
      category: form.get('category'),
      visibility: form.get('visibility'),
      purpose: form.get('purpose') || '',
      target_audience: form.get('target_audience') || '',
      community_type: form.get('community_type') || 'Discussion',
      reason: form.get('reason') || '',
      suggested_moderators: (form.get('suggested_moderators') || '').split(',').map((x) => x.trim()).filter(Boolean),
      supporting_info: form.get('supporting_info') || '',
    }
    try {
      if (user.role === 'admin') {
        const created = await apiRequest('/communities', { method: 'POST', body: JSON.stringify(payload) })
        if (!created?.community?.id) throw new Error('Community creation returned no saved record')
        await loadCommunities()
        setCreating(false)
        setStatusMsg('Community created successfully!')
      } else {
        const res = await apiRequest('/community-requests', { method: 'POST', body: JSON.stringify(payload) })
        setCommunityRequests((prev) => [res.request || payload, ...prev])
        setCreating(false)
        setStatusMsg('Community request submitted for IIC approval. Track its status below.')
      }
      setTimeout(() => setStatusMsg(''), 5000)
    } catch (err) {
      setStatusMsg(`Submission failed: ${err.message}`)
    }
  }

  async function handleCommunityDecision(req, decision) {
    const reason = (decisionNotes[req.id] || '').trim()
    if (decision !== 'approved' && !reason) {
      setRequestsError('Enter a reason or note before deciding.')
      return
    }
    setReviewingId(req.id)
    setRequestsError('')
    try {
      if (decision === 'approved') {
        const moderators = (approveModerators[req.id] || '').split(',').map((x) => x.trim()).filter(Boolean).map((user_id) => ({ user_id }))
        await apiRequest(`/community-requests/${req.id}/approve`, { method: 'POST', body: JSON.stringify({ moderators }) })
        setStatusMsg('Community approved and activated!')
      } else if (decision === 'rejected') {
        await apiRequest(`/community-requests/${req.id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) })
        setStatusMsg('Community request rejected.')
      } else {
        await apiRequest(`/community-requests/${req.id}/request-changes`, { method: 'POST', body: JSON.stringify({ note: reason }) })
        setStatusMsg('Modifications requested.')
      }
      await loadRequests()
      await loadCommunities()
      setDecisionNotes((prev) => ({ ...prev, [req.id]: '' }))
      setTimeout(() => setStatusMsg(''), 5000)
    } catch (err) {
      setRequestsError(err.message)
    } finally {
      setReviewingId(null)
    }
  }

  async function submitCommunityEvent(e) {
    e.preventDefault()
    if (!activeCommunity) return
    const form = new FormData(e.currentTarget)
    setContentBusy(true)
    try {
      await apiCreateCommunityEvent(activeCommunity.id, Object.fromEntries(form.entries()))
      await loadCommunityContent(activeCommunity.id)
      setEventFormOpen(false)
      setStatusMsg('Event saved.')
    } catch (error) { setCommunityError(error.message || 'Event could not be saved') }
    finally { setContentBusy(false) }
  }

  async function submitCommunityResource(e) {
    e.preventDefault()
    if (!activeCommunity) return
    const form = new FormData(e.currentTarget)
    setContentBusy(true)
    try {
      await apiUploadCommunityResource(activeCommunity.id, { file: form.get('file'), title: form.get('title'), description: form.get('description') })
      await loadCommunityContent(activeCommunity.id)
      setResourceFormOpen(false)
      setStatusMsg('Resource uploaded.')
    } catch (error) { setCommunityError(error.message || 'Resource could not be uploaded') }
    finally { setContentBusy(false) }
  }

  async function downloadResource(id) {
    try {
      const result = await apiRequest(`/community-resources/${id}/download`)
      if (!result.signed_url) throw new Error('Secure download link was not returned')
      window.location.assign(result.signed_url)
    } catch (error) { setCommunityError(error.message || 'Download could not be started') }
  }

  async function handleReportSubmit(e) {
    e.preventDefault()
    if (!reportModal || !reportReason.trim()) return
    try {
      await apiRequest(`/communities/${activeCommunity?.id}/report`, {
        method: 'POST',
        body: JSON.stringify({ message_id: reportModal.id, reason: reportReason.trim() }),
      })
      setStatusMsg('Content report submitted for admin review.')
    } catch (error) {
      setCommunityError(error.message || 'Report could not be submitted')
      return
    }
    setReportModal(null)
    setReportReason('')
    setTimeout(() => setStatusMsg(''), 4000)
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Title>Communities & Networking</Title>
        <button className={button} onClick={() => setCreating(!creating)}>
          {creating ? 'Cancel' : user.role === 'admin' ? '+ Create Community' : '+ Request New Community'}
        </button>
      </div>

      {statusMsg && (
        <div className="mb-4 rounded-xl bg-indigo-50 p-3 text-sm font-medium text-indigo-800">{statusMsg}</div>
      )}
      {communityError && <div role="alert" className="mb-4 flex items-center justify-between rounded-xl bg-red-50 p-3 text-sm text-red-800"><span>{communityError}</span><button className="underline" onClick={() => { setCommunityError(''); loadCommunities(); loadRequests() }}>Retry</button></div>}

      {creating && (
        <Panel title={user.role === 'admin' ? 'Create a New Community' : 'Request New Community (IIC approval required)'}>
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={handleCreateCommunity}>
            <label className="text-sm">
              Community Name
              <input className={`${input} mt-1`} name="name" placeholder="e.g. Web3 Developers Circle" required />
            </label>
            <label className="text-sm">
              Category
              <select className={`${input} mt-1`} name="category">
                <option>General</option>
                <option>ML</option>
                <option>IT</option>
                <option>Finance</option>
                <option>Business</option>
                <option>Academia</option>
              </select>
            </label>
            <label className="text-sm">
              Visibility
              <select className={`${input} mt-1`} name="visibility">
                <option value="public">Public (Open to all students & mentors)</option>
                <option value="private">Private (Invite & approval only)</option>
              </select>
            </label>
            <label className="text-sm">
              Purpose & Objectives
              <input className={`${input} mt-1`} name="purpose" placeholder="What will members achieve?" />
            </label>
            <label className="text-sm">
              Community Type
              <select className={`${input} mt-1`} name="community_type">
                <option>Discussion</option>
                <option>Study Group</option>
                <option>Project Team</option>
                <option>Club</option>
              </select>
            </label>
            <label className="text-sm sm:col-span-2">
              Description
              <textarea
                className={`${input} mt-1`}
                name="description"
                placeholder="What is this community about?"
                required
              />
            </label>
            <label className="text-sm">
              Target Audience
              <input className={`${input} mt-1`} name="target_audience" placeholder="e.g. BS Data Science students" />
            </label>
            <label className="text-sm">
              Suggested Moderators
              <input className={`${input} mt-1`} name="suggested_moderators" placeholder="Comma-separated names" />
            </label>
            <label className="text-sm">
              Reason for creating
              <input className={`${input} mt-1`} name="reason" placeholder="Why is this community needed?" />
            </label>
            <label className="text-sm">
              Supporting Information
              <input className={`${input} mt-1`} name="supporting_info" placeholder="Optional links or context" />
            </label>
            <button className={`${button} sm:col-span-2`}>{user.role === 'admin' ? 'Create Community' : 'Submit for Approval'}</button>
          </form>
        </Panel>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title={user.role === 'admin' ? 'Community Creation Approvals' : 'My Community Requests'} subtitle={user.role === 'admin' ? 'Review, approve, reject or request changes. Only approved communities appear in discovery.' : 'Track your pending requests — IIC decision updates appear here.'}>
          {requestsLoading && <p className="text-sm text-slate-500">Loading community requests…</p>}
          {requestsError && <div className="mb-3">
            <p role="alert" className="text-sm text-rose-700">{requestsError}</p>
            <button type="button" className={outline} onClick={loadRequests}>Refresh requests</button>
          </div>}
          {communityRequests.length ? communityRequests.map((req) => (
            <div key={req.id} className="border-t py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <b>{req.community_name}</b>
                <Chip>{req.status || 'Pending'}</Chip>
                {req.category && <Chip>{req.category}</Chip>}
              </div>
              <p className="mt-1">{req.description}</p>
              <p className="mt-1 text-xs text-slate-500">{req.requester_name || ''} · {req.purpose || ''}</p>
              {req.rejection_reason && <p className="mt-1 text-xs text-red-700">Rejected: {req.rejection_reason}</p>}
              {req.moderation_note && <p className="mt-1 text-xs text-amber-700">Changes requested: {req.moderation_note}</p>}
              {req.reviewed_by && <p className="mt-1 text-xs text-slate-500">Reviewed by {req.reviewed_by} {req.reviewed_at ? new Date(req.reviewed_at).toLocaleString() : ''}</p>}
              {user.role === 'admin' && req.status === 'Pending' && (
                <div className="mt-2 grid gap-2">
                  <input
                    className={input}
                    placeholder="Moderator user UUIDs (comma-separated, optional)"
                    value={approveModerators[req.id] || ''}
                    onChange={(e) => setApproveModerators((prev) => ({ ...prev, [req.id]: e.target.value }))}
                  />
                  <textarea className={input} placeholder="Rejection reason or requested changes note" maxLength={2000} value={decisionNotes[req.id] || ''} onChange={(e) => setDecisionNotes((prev) => ({ ...prev, [req.id]: e.target.value }))} />
                  <div className="flex flex-wrap gap-2">
                    <button className={button} disabled={reviewingId !== null} onClick={() => handleCommunityDecision(req, 'approved')}>Approve & Activate</button>
                    <button className={outline} disabled={reviewingId !== null} onClick={() => handleCommunityDecision(req, 'rejected')}>Reject</button>
                    <button className={outline} disabled={reviewingId !== null} onClick={() => handleCommunityDecision(req, 'request-changes')}>Request Modifications</button>
                  </div>
                </div>
              )}
            </div>
          )) : !requestsLoading && !requestsError && <p className="text-sm text-slate-500">No community requests.</p>}
        </Panel>
      </div>

      <div className="mt-4 grid gap-6 xl:grid-cols-[280px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Panel title="Browse Groups">
            {communityLoading && <p className="text-sm text-slate-500">Loading communities…</p>}
            {!communityLoading && communities.length === 0 && <p className="text-sm text-slate-500">No communities are available yet.</p>}
            <div className="space-y-2">
              {communities.map((comm) => (
                <div
                  key={comm.id}
                  onClick={() => setActiveCommunity(comm)}
                  className={`cursor-pointer rounded-lg border p-3 transition ${
                    activeCommunity?.id === comm.id ? 'border-indigo-700 bg-indigo-50' : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <b className="text-sm text-slate-800">{comm.name}</b>
                    <Chip>{comm.category}</Chip>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-600">{comm.description}</p>
                  <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                    <span>{comm.member_count || 1} members</span>
                    <button
                      className={`text-xs font-semibold ${comm.joined ? 'text-red-700 hover:underline' : 'text-indigo-700 hover:underline'}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        handleJoinLeave(comm)
                      }}
                    >
                      {comm.joined ? 'Leave' : '+ Join'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Upcoming Events">
            {activeCommunity && (user.role === 'admin' || ['owner', 'admin', 'moderator'].includes(activeCommunity.member_role)) && <button className={`${outline} mb-2`} onClick={() => setEventFormOpen((open) => !open)}>{eventFormOpen ? 'Cancel' : 'Add event'}</button>}
            {eventFormOpen && <form className="mb-3 grid gap-2 border-t pt-2" onSubmit={submitCommunityEvent}><input className={input} name="title" placeholder="Event title" required /><input className={input} name="event_date" type="datetime-local" required /><input className={input} name="meeting_link" type="url" placeholder="Meeting link (optional)" /><input className={input} name="location" placeholder="Location (optional)" /><textarea className={input} name="description" placeholder="Description" /><button className={button} disabled={contentBusy}>Save event</button></form>}
            {upcomingEvents.length === 0 && <p className="text-xs text-slate-500">No upcoming events.</p>}
            <div className="space-y-3">
              {upcomingEvents.map((evt) => (
                <div key={evt.id} className="border-t pt-2 text-xs">
                  <b className="block text-slate-800">{evt.title}</b>
                  <span className="text-slate-500">{new Date(evt.event_date).toLocaleString()}</span>
                  {evt.meeting_link && <a href={evt.meeting_link} target="_blank" rel="noreferrer" className="mt-1 block text-indigo-700 underline">Join Meeting</a>}
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Shared Resources">
            {activeCommunity && (user.role === 'admin' || ['owner', 'admin', 'moderator'].includes(activeCommunity.member_role)) && <button className={`${outline} mb-2`} onClick={() => setResourceFormOpen((open) => !open)}>{resourceFormOpen ? 'Cancel' : 'Upload resource'}</button>}
            {resourceFormOpen && <form className="mb-3 grid gap-2 border-t pt-2" onSubmit={submitCommunityResource}><input className={input} name="title" placeholder="Resource title" required /><input className={input} name="file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx" required /><textarea className={input} name="description" placeholder="Description (optional)" /><button className={button} disabled={contentBusy}>Upload file</button></form>}
            {resources.length === 0 && <p className="text-xs text-slate-500">No shared resources yet.</p>}
            <div className="space-y-2">
              {resources.map((res) => (
                <div key={res.id} className="border-t pt-2 text-xs">
                  <b className="block text-slate-800">{res.title}</b>
                  <button type="button" onClick={() => downloadResource(res.id)} className="text-indigo-700 underline">
                    Download Resource
                  </button>
                </div>
              ))}
            </div>
          </Panel>

          {activeCommunity && <Panel title={`Members (${communityMembers.length})`}>
            {communityMembers.length === 0 ? <p className="text-xs text-slate-500">No visible members.</p> : <ul className="space-y-2">{communityMembers.map((member) => <li key={member.id} className="flex items-center justify-between text-xs"><span>{member.user_profiles?.name || member.user_id}</span><Chip>{member.role}</Chip></li>)}</ul>}
          </Panel>}
        </div>

        <div>
          {activeCommunity ? (
            <Panel
              title={activeCommunity.name}
              action={
                <div className="flex items-center gap-2">
                  <Chip>{activeCommunity.visibility}</Chip>
                  <button
                    className={activeCommunity.joined ? outline : button}
                    onClick={() => handleJoinLeave(activeCommunity)}
                  >
                    {activeCommunity.joined ? 'Leave Group' : 'Join Community'}
                  </button>
                </div>
              }
            >
              <p className="mb-4 text-xs text-slate-600">{activeCommunity.description}</p>

              <div className="mb-4 flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50 p-4 min-h-[360px]">
                <div className="space-y-3 overflow-y-auto max-h-[320px] pr-1">
                  {messages.length === 0 ? (
                    <p className="text-center text-sm text-slate-400 py-10">
                      No messages yet. Start the conversation!
                    </p>
                  ) : (
                    messages.map((m) => (
                      <div
                        key={m.id}
                        data-own-message={isOwnMessage(m)}
                        className={`flex w-fit max-w-[90%] items-start gap-2 ${isOwnMessage(m) ? 'ml-auto flex-row-reverse' : 'mr-auto'}`}
                      >
                        <button
                          type="button"
                          onClick={() => openSenderProfile(m)}
                          className={`grid size-8 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white ${isOwnMessage(m) ? 'bg-indigo-500' : 'bg-slate-400'}`}
                          title={`View ${m.sender_name}`}
                        >
                          {String(m.sender_name || '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
                        </button>
                        <div
                          className={`min-w-0 break-words rounded-2xl border p-2.5 text-sm ${
                            isOwnMessage(m)
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white text-slate-800 border-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] opacity-75 mb-1">
                            <button type="button" onClick={() => openSenderProfile(m)} className="font-bold hover:underline">
                              {m.sender_name}
                            </button>
                            <span>{m.created_at || 'Just now'}</span>
                          </div>
                          {m.reply_to_id && (
                            <div className="mb-1 rounded-lg bg-black/10 px-2 py-1 text-[11px]">
                              Replying to message #{m.reply_to_id}
                            </div>
                          )}
                          <p>{m.content}</p>
                          <button type="button" className="mt-1 text-[10px] underline opacity-80" onClick={() => toggleReplies(m)}>{expandedReplies[m.id] ? 'Hide replies' : `View replies${(m.replies || []).length ? ` (${m.replies.length})` : ''}`}</button>
                          {expandedReplies[m.id] && <div className="mt-1 space-y-1 border-l-2 border-slate-300 pl-2">{(m.replies || []).length ? m.replies.map((reply) => <p key={reply.id} className="text-xs"><b>{reply.sender?.name || reply.sender_name || 'Member'}:</b> {reply.content}</p>) : <p className="text-xs opacity-70">No replies yet.</p>}</div>}
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            {(m.reactions || []).map((r, i) => (
                              <button
                                key={i}
                                type="button"
                                onClick={() => handleToggleReaction(m, r.reaction)}
                                title={`React with ${r.reaction}`}
                                className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-800 transition hover:scale-105"
                              >
                                {r.reaction}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => setReactFor(reactFor === m.id ? null : m.id)}
                              title="Add a reaction"
                              className={`rounded-full border px-2 py-0.5 text-[10px] ${isOwnMessage(m) ? 'border-white/60 text-white' : 'border-slate-300 text-slate-500'}`}
                            >
                              ＋
                            </button>
                            <button
                              type="button"
                              onClick={() => setReplyTo(m)}
                              title="Reply to this message"
                              className={`rounded-full border px-2 py-0.5 text-[10px] ${isOwnMessage(m) ? 'border-white/60 text-white' : 'border-slate-300 text-slate-500'}`}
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
                                    handleToggleReaction(m, emoji)
                                    setReactFor(null)
                                  }}
                                  className="rounded px-1 text-base hover:bg-slate-100"
                                >
                                  {emoji}
                                </button>
                              ))}
                            </div>
                          )}
                          {!isOwnMessage(m) && (
                            <div className="mt-1 text-right">
                              <button
                                onClick={() => setReportModal(m)}
                                className="text-[10px] text-slate-400 hover:text-red-600"
                              >
                                Report
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <form className="mt-4 flex flex-col gap-2 border-t pt-3" onSubmit={handleSendMessage}>
                  {replyTo && (
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-100 px-3 py-2 text-xs">
                      <span className="truncate">
                        Replying to <b>{replyTo.sender_name}</b>: {replyTo.content}
                      </span>
                      <button type="button" className="text-slate-500" onClick={() => setReplyTo(null)}>✕</button>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <input
                      className={`flex-1 ${input}`}
                      value={messageText}
                      onChange={(e) => setMessageText(e.target.value)}
                      placeholder={activeCommunity.joined ? 'Write a message to the community...' : 'Join to participate in chat...'}
                      disabled={!activeCommunity.joined}
                    />
                    <button className={button} disabled={!activeCommunity.joined || !messageText.trim()}>
                      Send
                    </button>
                  </div>
                </form>
              </div>
            </Panel>
          ) : (
            <Panel>
              <p className="text-sm text-slate-500">Select a community from the left to view discussions.</p>
            </Panel>
          )}
        </div>
      </div>

      {reportModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <h3 className="text-base font-semibold text-slate-800">Report Inappropriate Content</h3>
            <p className="mt-1 text-xs text-slate-500">
              Reporting message from <b>{reportModal.sender_name}</b>: &quot;{reportModal.content}&quot;
            </p>
            <form onSubmit={handleReportSubmit} className="mt-4 space-y-3">
              <label className="block text-xs font-medium text-slate-700">
                Reason for report:
                <textarea
                  className={`${input} mt-1`}
                  rows="3"
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  placeholder="Spam, harassment, violation of code of conduct..."
                  required
                />
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" className={outline} onClick={() => setReportModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="rounded-lg bg-red-700 px-4 py-2 text-sm text-white hover:bg-red-800">
                  Submit Report
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {senderProfile && (
        <div className="fixed inset-0 z-30 grid place-items-center bg-slate-950/50 p-4 animate-fade-in">
          <section className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-card">
            <div className="mb-3 flex items-start gap-3">
              <div className="grid size-12 place-items-center rounded-full bg-indigo-600 text-sm font-bold text-white">
                {String(senderProfile.sender_name || '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-lg font-semibold text-slate-900">{senderProfile.sender_name}</h3>
                <span className="text-xs font-semibold capitalize text-slate-500">{senderProfile.sender_role}</span>
              </div>
              <button type="button" onClick={closeSenderProfile} className="rounded-lg border border-slate-200 px-3 py-1 text-sm text-slate-600">✕</button>
            </div>
            <p className="mb-4 text-sm text-slate-600">
              Community member · {senderProfile.content ? senderProfile.content.slice(0, 120) : 'Mentoring community'}
            </p>
            <div className="flex gap-2">
              <button type="button" className={button} onClick={() => messageSender(senderProfile)}>Message</button>
              <button type="button" className={outline} onClick={closeSenderProfile}>Close</button>
            </div>
          </section>
        </div>
      )}
    </>
  )
}

