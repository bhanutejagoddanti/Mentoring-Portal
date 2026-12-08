import { useEffect, useState } from 'react'
import { fields, termLabel } from '../data'
import { Panel, Title, DataTable, Chip, input, button, outline, StatCard } from '../ui'
import { apiRequest, apiSetHelpRequestStatus, apiUpdateAcademicTerm, apiAuditLogs, apiModerateCommunityReport, apiAdminReviewMentor, apiUploadHelpDocument, apiMentorIndexStatus, apiReindexAllMentors, apiReindexMentor } from '../api'
import { apiRemoveReportedMessage } from '../api'
import UserProfileDrawer, { RejectMentorModal } from '../components/UserProfileDrawer'

import {
  HELP_OPEN_STATUSES,
  HELP_PRIORITIES,
  HELP_STATUSES,
  HELP_STATUS_TONE,
  formatTicketDate,
  ticketReference,
} from '../helpDomain'

function StatusPill({ status = 'Open' }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${HELP_STATUS_TONE[status] || HELP_STATUS_TONE.Closed}`}>{status}</span>
}

function activityTitle(entry) {
  const action = entry.action_taken || entry.action || 'Activity'
  if (/help status changed to in progress/i.test(action) && String(entry.decision || '').toLowerCase() === 'more information requested') {
    return 'Help status changed to Waiting on Requester'
  }
  return action
}

function Detail({ label, children }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2 last:border-0 last:pb-0">
      <dt className="text-slate-500">{label}</dt>
      <dd className="break-words text-right font-medium text-slate-800">{children}</dd>
    </div>
  )
}

export function AdminDashboard({ data }) {
  const [tickets, setTickets] = useState([])
  const [loadingTickets, setLoadingTickets] = useState(true)
  const [ticketsError, setTicketsError] = useState('')

  useEffect(() => {
    let active = true
    setLoadingTickets(true)
    setTicketsError('')
    apiRequest('/admin/help-requests')
      .then((result) => { if (active) setTickets(result.items || []) })
      .catch((err) => { if (active) setTicketsError(err.message) })
      .finally(() => { if (active) setLoadingTickets(false) })
    return () => { active = false }
  }, [])

  const open = tickets.filter((item) => HELP_OPEN_STATUSES.includes(item.status || 'Open'))
  const listedMentors = data.mentors.filter((mentor) => mentor.approved && fields.includes(mentor.field))
  return (
    <>
      <Title>Admin dashboard</Title>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard label="Students" value={data.students.length} />
        <StatCard label="Mentors" value={listedMentors.length} hint="Approved mentors in the five fields" />
        <StatCard label="Open tickets" value={open.length} hint="Open, in progress or waiting on requester" />
      </div>
      <Panel title="Latest help tickets" subtitle="Live from the help desk queue">
        {loadingTickets && <p className="py-2 text-sm text-slate-500">Loading tickets…</p>}
        {ticketsError && <p className="py-2 text-sm text-rose-700">{ticketsError}</p>}
        {!loadingTickets && !ticketsError && (open.length ? open.slice(0, 4).map((item) => (
          <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm">
            <div>
              <p className="font-medium text-slate-900">{item.subject || item.ticket_type || item.category || 'Support request'}</p>
              <p className="text-xs text-slate-500">{ticketReference(item)} · {item.user_name || 'Requester'}{item.priority ? ` · ${item.priority} priority` : ''}</p>
            </div>
            <StatusPill status={item.status || 'Open'} />
          </div>
        )) : <p className="py-2 text-sm text-slate-500">No open tickets.</p>)}
      </Panel>
    </>
  )
}

export function Approvals({ data, updateData, onActivate }) {
  const [notice, setNotice] = useState('')
  const [drawerMentor, setDrawerMentor] = useState(null)
  const [rejecting, setRejecting] = useState(null)
  const [busy, setBusy] = useState(false)
  const [reviewError, setReviewError] = useState('')

  const mentorKey = (mentor) => String(mentor?.user_id || mentor?.id || '')
  const pending = data.mentors.filter((mentor) => !mentor.approved && mentor.approval_status !== 'rejected')
  const rejected = data.mentors.filter((mentor) => !mentor.approved && mentor.approval_status === 'rejected')

  async function review(mentor, action, comment) {
    setBusy(true)
    setReviewError('')
    try {
      const result = await apiAdminReviewMentor(mentorKey(mentor), { action, comment })
      const mentorProfile = result?.mentor?.mentor_profile || {}
      updateData((current) => ({
        ...current,
        mentors: current.mentors.map((item) => mentorKey(item) === mentorKey(mentor)
          ? { ...item, ...mentorProfile, approved: action === 'approve', active: action === 'approve' ? true : item.active, mentor_profile: mentorProfile }
          : item),
      }))
      setNotice(action === 'approve' ? `${mentor.name} approved and moved to Mentors.` : `${mentor.name} rejected with feedback.`)
      setRejecting(null)
    } catch (err) {
      setReviewError(err.message || 'The review could not be saved')
      throw err
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Title>Account approvals</Title>
      {notice && (
        <div className="mb-3 flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700" role="status">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss message" className="shrink-0 rounded px-1 text-lg leading-none text-slate-400 hover:bg-slate-100">×</button>
        </div>
      )}

      <Panel title={`Pending approvals (${pending.length})`} subtitle="Inspect the full profile before approving or rejecting.">
        <DataTable
          headers={['Name', 'Field', 'Status', 'Actions']}
          rows={pending.map((mentor) => [
            mentor.name,
            mentor.field,
            'Pending',
            <span className="flex flex-wrap gap-1">
              <button className={outline} onClick={() => setDrawerMentor(mentor)}>View Profile</button>
              <button className={button} disabled={busy} onClick={() => review(mentor, 'approve')}>Approve</button>
              <button className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50" disabled={busy} onClick={() => { setReviewError(''); setRejecting(mentor) }}>Reject</button>
            </span>,
          ])}
        />
        {!pending.length && <p className="py-3 text-sm text-slate-500">No pending mentor applications.</p>}
      </Panel>

      {rejected.length > 0 && (
        <Panel title={`Rejected applications (${rejected.length})`}>
          {rejected.map((mentor) => (
            <div key={mentorKey(mentor)} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm">
              <span>{mentor.name} · <span className="text-slate-500">{mentor.rejection_comment || 'No comment recorded'}</span></span>
              <button className={outline} onClick={() => setDrawerMentor(mentor)}>View Profile</button>
            </div>
          ))}
        </Panel>
      )}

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

      {drawerMentor && (
        <UserProfileDrawer
          userId={mentorKey(drawerMentor)}
          onClose={() => setDrawerMentor(null)}
          onReview={(id, action, comment) => review(drawerMentor, action, comment)}
        />
      )}
      {rejecting && (
        <RejectMentorModal
          name={rejecting.name}
          busy={busy}
          error={reviewError}
          onCancel={() => setRejecting(null)}
          onSubmit={(comment) => review(rejecting, 'reject', comment)}
        />
      )}
    </>
  )
}

function ConfirmAccountModal({ pending, busy, onConfirm, onCancel }) {
  if (!pending) return null
  const isActivate = pending.action === 'activate'
  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="confirm-account-title">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-card">
        <h2 id="confirm-account-title" className="text-lg font-semibold text-slate-900">
          {isActivate ? 'Activate account?' : 'Blacklist account?'}
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          {isActivate
            ? `Restore portal access for ${pending.name} (${pending.role})?`
            : `Deactivate and blacklist ${pending.name} (${pending.role})? They will lose portal access until reactivated.`}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={outline} disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={button} disabled={busy} onClick={onConfirm}>
            {busy ? 'Saving…' : isActivate ? 'Confirm activate' : 'Confirm blacklist'}
          </button>
        </div>
      </div>
    </div>
  )
}

function blacklistAction(data, name, role, onRequestConfirm) {
  const inactive = data.blacklisted.some((item) => item.name === name && (!item.role || item.role === role))
  return (
    <button
      className={outline}
      onClick={() => onRequestConfirm({ name, role, action: inactive ? 'activate' : 'blacklist' })}
    >
      {inactive ? 'Activate' : 'Blacklist'}
    </button>
  )
}

function messageAction(item, role, onMessage) {
  if (!onMessage) return null
  return (
    <button
      className={outline}
      onClick={() => onMessage({ user_id: item.user_id || item.id, name: item.name, role })}
    >
      Message
    </button>
  )
}

export function AdminStudents({ data, onBlacklist, onActivate, onMessage }) {
  const [pendingAction, setPendingAction] = useState(null)
  const [busy, setBusy] = useState(false)
  const [drawerUser, setDrawerUser] = useState(null)

  async function handleConfirm() {
    if (!pendingAction) return
    setBusy(true)
    try {
      if (pendingAction.action === 'activate') await onActivate(pendingAction.name, pendingAction.role)
      else await onBlacklist(pendingAction.name, pendingAction.role)
      setPendingAction(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Title>Students</Title>
      <Panel>
        <DataTable
          headers={['Name', 'Program', 'Mentor', 'Feedback', 'Profile', 'Message', 'Action']}
          rows={data.students.map((item) => [
            item.name,
            item.program,
            item.mentor || 'None',
            item.feedback,
            <button className={outline} onClick={() => setDrawerUser(item)}>View Profile</button>,
            messageAction(item, 'student', onMessage),
            blacklistAction(data, item.name, 'student', setPendingAction),
          ])}
        />
      </Panel>
      <ConfirmAccountModal pending={pendingAction} busy={busy} onConfirm={handleConfirm} onCancel={() => setPendingAction(null)} />
      {drawerUser && <UserProfileDrawer userId={drawerUser.id} onClose={() => setDrawerUser(null)} />}
    </>
  )
}

export function AdminMentors({ data, onBlacklist, onActivate, onMessage }) {
  const [field, setField] = useState('')
  const [pendingAction, setPendingAction] = useState(null)
  const [busy, setBusy] = useState(false)
  const [drawerUser, setDrawerUser] = useState(null)
  const [indexStatus, setIndexStatus] = useState(null)
  const [indexMessage, setIndexMessage] = useState('')
  const [indexing, setIndexing] = useState(false)
  const mentors = data.mentors.filter((item) => item.approved && fields.includes(item.field) && (!field || item.field === field))

  async function loadIndexStatus() {
    try {
      setIndexStatus(await apiMentorIndexStatus())
    } catch (err) {
      setIndexMessage(err.message || 'Unable to read the mentor index status')
    }
  }

  useEffect(() => { loadIndexStatus() }, [])

  async function reindexAll() {
    setIndexing(true)
    setIndexMessage('')
    try {
      const result = await apiReindexAllMentors()
      setIndexMessage(`Indexed ${result.indexed}, skipped ${result.skipped}, failed ${result.failed} of ${result.total}.`)
      await loadIndexStatus()
    } catch (err) {
      setIndexMessage(err.message || 'Re-index failed')
    } finally {
      setIndexing(false)
    }
  }

  async function reindexOne(mentor) {
    setIndexing(true)
    setIndexMessage('')
    try {
      const result = await apiReindexMentor(mentor.user_id || mentor.id)
      setIndexMessage(result.has_embedding ? `Vector updated for ${mentor.name}.` : `No embedding for ${mentor.name}: ${result.error || 'OpenRouter embedding unavailable'}.`)
      await loadIndexStatus()
    } catch (err) {
      setIndexMessage(err.message || 'Re-index failed')
    } finally {
      setIndexing(false)
    }
  }

  async function handleConfirm() {
    if (!pendingAction) return
    setBusy(true)
    try {
      if (pendingAction.action === 'activate') await onActivate(pendingAction.name, pendingAction.role)
      else await onBlacklist(pendingAction.name, pendingAction.role)
      setPendingAction(null)
    } finally {
      setBusy(false)
    }
  }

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
          headers={['Name', 'Field', 'Max students', 'Assigned', 'Profile', 'Message', 'Action']}
          rows={mentors.map((item) => [
            item.name,
            item.field,
            item.slots,
            data.requests.filter((request) => request.mentor === item.name && request.status === 'Accepted').length,
            <button className={outline} onClick={() => setDrawerUser(item)}>View Profile</button>,
            messageAction(item, 'mentor', onMessage),
            blacklistAction(data, item.name, 'mentor', setPendingAction),
          ])}
        />
      </Panel>
      <ConfirmAccountModal pending={pendingAction} busy={busy} onConfirm={handleConfirm} onCancel={() => setPendingAction(null)} />
      {drawerUser && <UserProfileDrawer userId={drawerUser.user_id || drawerUser.id} onClose={() => setDrawerUser(null)} />}
    </>
  )
}

export function HelpTickets({ data, updateData }) {
  const [tickets, setTickets] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [category, setCategory] = useState('')
  const [priority, setPriority] = useState('')
  const [date, setDate] = useState('')
  const [banner, setBanner] = useState('')
  const [replyNotice, setReplyNotice] = useState('')
  const [statusDialog, setStatusDialog] = useState(null)
  const [savingTicket, setSavingTicket] = useState(false)
  const [sendingReply, setSendingReply] = useState(false)
  const [deletingMessageId, setDeletingMessageId] = useState(null)
  const [deletingMessage, setDeletingMessage] = useState(false)
  const [uploadingAttachment, setUploadingAttachment] = useState(false)
  const [loadingError, setLoadingError] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadingError('')
    apiRequest('/admin/help-requests')
      .then((result) => { if (active) setTickets(result.items || []) })
      .catch((err) => { if (active) setLoadingError(err.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  function notify(text) {
    setBanner(text)
    window.setTimeout(() => setBanner(''), 5000)
  }

  function notifyReply(text) {
    setReplyNotice(text)
    window.setTimeout(() => setReplyNotice(''), 5000)
  }

  function patchTicket(id, patch) {
    setTickets((items) => items.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  async function openTicket(ticket) {
    try { setSelected(await apiRequest(`/help-requests/${ticket.id}`)) }
    catch (err) { notify(err.message) }
  }

  function changeStatus(ticket, nextStatus, decision = null) {
    setStatusDialog({ ticket, status: nextStatus, decision, notes: '' })
  }

  async function saveStatus(event) {
    event.preventDefault()
    const dialog = statusDialog
    if (!dialog) return
    setSavingTicket(true)
    try {
      const result = await apiSetHelpRequestStatus(dialog.ticket.id, { status: dialog.status, decision: dialog.decision, resolution_notes: dialog.notes })
      const note = (dialog.notes || '').trim()
      const closesTicket = ['resolve', 'close'].includes(dialog.decision) || ['Resolved', 'Closed'].includes(dialog.status)
      if (note && closesTicket) {
        await apiRequest(`/help-requests/${dialog.ticket.id}/messages`, { method: 'POST', body: JSON.stringify({ message: note, is_internal: false }) })
      }
      patchTicket(dialog.ticket.id, result.ticket)
      setStatusDialog(null)
      await openTicket(result.ticket)
      notify(`Ticket status changed to ${result.ticket.status}`)
    } catch (err) {
      notify(err.message)
    } finally {
      setSavingTicket(false)
    }
  }

  async function sendReply(event, ticket) {
    event.preventDefault()
    // Capture the form before awaiting: React clears event.currentTarget once
    // the synchronous part of the handler finishes, so using it after the API
    // call throws and makes a successfully-sent reply look like a failure.
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const message = String(form.get('message') || '').trim()
    if (!message) return
    const internal = Boolean(form.get('is_internal'))
    setReplyNotice('')
    setSendingReply(true)
    try {
      await apiRequest(`/help-requests/${ticket.id}/messages`, { method: 'POST', body: JSON.stringify({ message, is_internal: internal }) })
      formElement.reset()
      await openTicket(ticket)
      notifyReply(internal ? 'Internal note added to the activity trail.' : 'Reply sent to the requester.')
    } catch (err) {
      notifyReply(err.message)
    } finally {
      setSendingReply(false)
    }
  }

  async function deleteMessage(ticket, message) {
    setDeletingMessage(true)
    try {
      await apiRequest(`/help-requests/${ticket.id}/messages/${message.id}`, { method: 'DELETE' })
      setDeletingMessageId(null)
      await openTicket(ticket)
      notifyReply('Message deleted.')
    } catch (err) {
      notifyReply(err.message)
    } finally {
      setDeletingMessage(false)
    }
  }

  async function downloadAttachment(file) {
    try {
      const result = await apiRequest(`/help-request-documents/${file.id}/download`)
      window.location.assign(result.signed_url)
    } catch (err) {
      notify(err.message)
    }
  }

  async function uploadAttachment(event, ticket) {
    const file = event.target.files?.[0]
    if (!file) return
    setUploadingAttachment(true)
    try {
      await apiUploadHelpDocument(ticket.id, file)
      await openTicket(ticket)
      notify('Attachment uploaded.')
    } catch (err) {
      notify(err.message)
    } finally {
      event.target.value = ''
      setUploadingAttachment(false)
    }
  }

  const query = search.trim().toLowerCase()
  const filtered = tickets.filter((item) => {
    const haystack = [item.reference, item.subject, item.ticket_type, item.category, item.description, item.user_name, item.user_email, item.assigned_admin_name].filter(Boolean).join(' ').toLowerCase()
    return (!query || haystack.includes(query)) &&
      (!status || item.status === status) &&
      (!category || (item.ticket_type || item.category || '') === category) &&
      (!priority || (item.priority || '') === priority) &&
      (!date || String(item.created_at || '').slice(0, 10) === date)
  })
  const counts = Object.fromEntries(HELP_STATUSES.map((name) => [name, tickets.filter((item) => (item.status || 'Open') === name).length]))
  const openCount = tickets.filter((item) => HELP_OPEN_STATUSES.includes(item.status || 'Open')).length
  const categories = [...new Set(tickets.map((item) => item.ticket_type || item.category).filter(Boolean))].sort()

  if (selected) {
    const t = selected
    const messages = (t.messages || []).slice().sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))
    const activity = (t.interventions || []).slice().sort((a, b) => String(a.performed_at || '').localeCompare(String(b.performed_at || '')))
    const attachments = t.attachments || []
    const isResolved = t.status === 'Resolved'
    const isClosed = t.status === 'Closed'
    const isActive = !isResolved && !isClosed
    return (
      <>
        <div className="mb-5 border-b border-slate-200 pb-4">
          <button className={outline} onClick={() => setSelected(null)}>Back to all tickets</button>
          <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-wide text-slate-500">{ticketReference(t)}</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{t.subject || t.ticket_type || t.category || 'Support ticket'}</h1>
              <p className="mt-1 text-sm text-slate-500">Opened {formatTicketDate(t.created_at)} by {t.user_name || t.name || 'the requester'} · Last activity {formatTicketDate(t.last_activity_at || t.updated_at)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={t.status || 'Open'} />
              {t.priority && <Chip>{t.priority} priority</Chip>}
              {t.confidential && <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">Confidential</span>}
            </div>
          </div>
        </div>
        {banner && <div className="mb-4 rounded-xl bg-indigo-50 p-3 text-sm text-indigo-800" role="status">{banner}</div>}
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="grid content-start gap-4 lg:col-span-2">
            <Panel title="Request details">
              <p className="whitespace-pre-wrap text-sm text-slate-700">{t.description || 'No description provided.'}</p>
              <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                {t.current_mentor && <Detail label="Current mentor">{t.current_mentor}</Detail>}
                {t.reason_change && <Detail label="Reason for change">{t.reason_change}</Detail>}
                {t.student_involved && <Detail label="Student involved">{t.student_involved}</Detail>}
                {t.mentorship_related && <Detail label="Related mentorship">{t.mentorship_related}</Detail>}
                {t.incident_category && <Detail label="Incident category">{t.incident_category}</Detail>}
                {t.incident_date && <Detail label="Incident date">{formatTicketDate(t.incident_date, false)}</Detail>}
                {t.urgency && <Detail label="Urgency">{t.urgency}</Detail>}
                {t.confidential && <Detail label="Visibility">Confidential — IIC administrators only</Detail>}
              </dl>
              {attachments.length > 0 && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <b className="text-xs font-semibold uppercase tracking-wide text-slate-500">Attachments</b>
                  <div className="mt-2 grid gap-1">
                    {attachments.map((file) => (
                      <button key={file.id} type="button" className="text-left text-sm text-indigo-700 underline" onClick={() => downloadAttachment(file)}>
                        {file.file_name}{file.file_size ? ` · ${Math.ceil(file.file_size / 1024)} KB` : ''}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <label className="mt-4 block border-t border-slate-100 pt-3 text-xs font-medium text-slate-600">
                Add attachment
                <input
                  className={`${input} mt-1`}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx"
                  disabled={uploadingAttachment}
                  onChange={(event) => uploadAttachment(event, t)}
                />
              </label>
            </Panel>

            <Panel title={`Conversation (${messages.length})`} subtitle="Public replies are visible to the requester. Internal notes stay with the IIC team.">
              <div className="grid gap-3">
                {messages.length ? messages.map((message, index) => (
                  <article key={message.id || index} className={`rounded-xl border p-3 ${message.is_internal ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-white'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">
                        {message.sender_name || 'User'} <span className="font-normal text-slate-500">· {message.sender_role || 'user'}</span>
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs text-slate-500">{formatTicketDate(message.created_at)}</p>
                        {deletingMessageId === message.id ? (
                          <>
                            <button type="button" className="text-xs font-semibold text-rose-700 disabled:opacity-50" disabled={deletingMessage} onClick={() => deleteMessage(t, message)}>Delete</button>
                            <button type="button" className="text-xs text-slate-500" onClick={() => setDeletingMessageId(null)}>Cancel</button>
                          </>
                        ) : (
                          <button type="button" className="text-xs text-slate-400 transition hover:text-rose-700" onClick={() => setDeletingMessageId(message.id)}>Delete</button>
                        )}
                      </div>
                    </div>
                    {message.is_internal && <span className="mt-1 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800">Internal note</span>}
                    <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{message.message}</p>
                  </article>
                )) : <p className="text-sm text-slate-500">No messages yet. Start the conversation below.</p>}
              </div>
              {replyNotice && <div className="mt-3 rounded-xl bg-indigo-50 p-2 text-xs text-indigo-800" role="status">{replyNotice}</div>}
              <form className="mt-4 grid gap-2 border-t border-slate-200 pt-4" onSubmit={(event) => sendReply(event, t)}>
                <label className="text-sm font-medium text-slate-700" htmlFor="ticket-reply">Reply to requester</label>
                <textarea id="ticket-reply" className={input} name="message" rows={3} placeholder="Write a reply or internal note…" required />
                <label className="flex items-center gap-2 text-xs text-slate-600">
                  <input type="checkbox" name="is_internal" /> Internal note (not shown to the requester)
                </label>
                <div className="flex justify-end">
                  <button className={button} type="submit" disabled={sendingReply}>{sendingReply ? 'Sending…' : 'Send reply'}</button>
                </div>
              </form>
            </Panel>

            <Panel title="Activity trail" subtitle="Status changes and internal decisions are recorded automatically for audit.">
              {activity.length ? (
                <ol className="grid gap-3">
                  {activity.map((entry, index) => (
                    <li key={entry.id || index} className="border-l-2 border-indigo-200 pl-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <b className="text-sm text-slate-800">{activityTitle(entry)}</b>
                        <span className="text-xs text-slate-500">{formatTicketDate(entry.performed_at || entry.created_at)}</span>
                      </div>
                      <p className="text-xs text-slate-500">By {entry.performed_by_name || entry.actor?.name || entry.performed_by || 'IIC Admin'}</p>
                      {(entry.notes || entry.decision || entry.resolution) && (
                        <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">
                          {entry.notes}
                          {entry.notes && (entry.decision || entry.resolution) ? ' · ' : ''}
                          {entry.decision || entry.resolution || ''}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              ) : <p className="text-sm text-slate-500">No activity recorded yet.</p>}
            </Panel>
          </div>

          <div className="grid content-start gap-4">
            <Panel title="Ticket details">
              <dl className="grid gap-2 text-sm">
                <Detail label="Ticket">{ticketReference(t)}</Detail>
                <Detail label="Status"><StatusPill status={t.status || 'Open'} /></Detail>
                <Detail label="Priority">{t.priority || '—'}</Detail>
                <Detail label="Category">{t.ticket_type || t.category || '—'}</Detail>
                <Detail label="Assignee">{t.assigned_admin_name || 'IIC Admin'}</Detail>
                <Detail label="Requester">{t.user_name || t.name || '—'}</Detail>
                <Detail label="Email">{t.user_email || '—'}</Detail>
                <Detail label="Role">{t.role || '—'}</Detail>
                <Detail label="Created">{formatTicketDate(t.created_at)}</Detail>
                <Detail label="Last activity">{formatTicketDate(t.last_activity_at || t.updated_at)}</Detail>
              </dl>
            </Panel>

            <Panel title="Update status" subtitle="Tickets route to the single IIC administrator automatically.">
              <label className="text-sm font-medium text-slate-700" htmlFor="ticket-status">Status</label>
              <select
                id="ticket-status"
                className={`${input} mt-1`}
                value={t.status || 'Open'}
                onChange={(event) => { if (event.target.value !== t.status) changeStatus(t, event.target.value) }}
              >
                {HELP_STATUSES.map((name) => <option key={name}>{name}</option>)}
              </select>
              <div className="mt-3 flex flex-wrap gap-2">
                {t.status !== 'In Progress' && isActive && <button type="button" className={outline} onClick={() => changeStatus(t, 'In Progress')}>Mark in progress</button>}
                {isActive && <button type="button" className={outline} onClick={() => changeStatus(t, 'Waiting on Requester', 'request_info')}>Ask for information</button>}
                {isActive && <button type="button" className={outline} onClick={() => changeStatus(t, 'Resolved', 'resolve')}>Resolve</button>}
                {!isClosed && <button type="button" className={outline} onClick={() => changeStatus(t, 'Closed', 'close')}>Close</button>}
                {(isResolved || isClosed) && <button type="button" className={outline} onClick={() => changeStatus(t, 'Open', 'reopen')}>Reopen</button>}
              </div>
              {statusDialog?.ticket.id === t.id && (
                <form className="mt-3 grid gap-2 rounded-xl bg-slate-50 p-3" onSubmit={saveStatus}>
                  <b className="text-sm">Confirm status: {statusDialog.status}</b>
                  <textarea
                    className={input}
                    value={statusDialog.notes}
                    onChange={(event) => setStatusDialog((value) => ({ ...value, notes: event.target.value }))}
                    placeholder="Add a note for the activity trail"
                    maxLength={4000}
                    required={['request_info', 'resolve'].includes(statusDialog.decision)}
                  />
                  <div className="flex gap-2">
                    <button className={button} disabled={savingTicket}>Save status</button>
                    <button className={outline} type="button" onClick={() => setStatusDialog(null)}>Cancel</button>
                  </div>
                </form>
              )}
            </Panel>

            {t.confidential && (
              <Panel title="Confidential handling">
                <p className="text-sm text-slate-600">This report is visible only to authorised IIC administrators. Record findings through status updates and internal notes; every action is retained in the activity trail.</p>
              </Panel>
            )}
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <Title>Help desk</Title>
      {banner && <div className="mb-4 rounded-xl bg-indigo-50 p-3 text-sm text-indigo-800" role="status">{banner}</div>}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Open tickets" value={openCount} hint="Open, in progress or waiting on requester" />
        <StatCard label="In progress" value={counts['In Progress'] || 0} hint="Being worked on by the IIC" />
        <StatCard label="Waiting on requester" value={counts['Waiting on Requester'] || 0} hint="Requester action needed" />
        <StatCard label="Resolved" value={counts.Resolved || 0} hint="Completed tickets" />
      </div>
      <Panel title="Ticket queue" subtitle="Search, filter and open a ticket to reply, update its status or review the audit trail.">
        {loadingError && (
          <div className="mb-3">
            <p role="alert" className="text-sm text-rose-700">{loadingError}</p>
            <button className={outline} onClick={() => { setLoadingError(''); setLoading(true); apiRequest('/admin/help-requests').then((result) => setTickets(result.items || [])).catch((err) => setLoadingError(err.message)).finally(() => setLoading(false)) }}>Retry</button>
          </div>
        )}
        <div className="mb-3 grid gap-2 lg:grid-cols-5">
          <input className={input} aria-label="Search tickets" placeholder="Search tickets, requesters or keywords" value={search} onChange={(event) => setSearch(event.target.value)} />
          <select className={input} aria-label="Filter by category" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">All categories</option>
            {categories.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <select className={input} aria-label="Filter by priority" value={priority} onChange={(event) => setPriority(event.target.value)}>
            <option value="">All priorities</option>
            {HELP_PRIORITIES.map((name) => <option key={name}>{name}</option>)}
          </select>
          <select className={input} aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            {HELP_STATUSES.map((name) => <option key={name}>{name}</option>)}
          </select>
          <input className={input} aria-label="Filter by date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </div>
        <div className="mb-3 flex flex-wrap gap-2">
          <button type="button" className={status === '' ? button : outline} onClick={() => setStatus('')}>All tickets · {tickets.length}</button>
          {HELP_STATUSES.map((name) => (
            <button key={name} type="button" className={status === name ? button : outline} onClick={() => setStatus(name)}>
              {name} · {counts[name] || 0}
            </button>
          ))}
        </div>
        {loading && <p className="mb-3 text-sm text-slate-500">Loading support tickets…</p>}
        <DataTable
          headers={['Ticket', 'Subject', 'Requester', 'Priority', 'Status', 'Updated', '']}
          rows={filtered.map((item) => [
            <span className="font-mono text-xs font-semibold text-slate-500">{ticketReference(item)}</span>,
            <div>
              <p className="font-medium text-slate-900">{item.subject || item.ticket_type || item.category || 'Support ticket'}</p>
              <p className="mt-0.5 max-w-xs truncate text-xs text-slate-500">{item.description}</p>
            </div>,
            <div>
              <p>{item.user_name || item.name || '—'}</p>
              <p className="text-xs text-slate-500">{item.user_email || ''}</p>
            </div>,
            item.priority || '—',
            <StatusPill status={item.status || 'Open'} />,
            <span className="whitespace-nowrap text-xs text-slate-500">{formatTicketDate(item.last_activity_at || item.updated_at || item.created_at)}</span>,
            <button className={outline} onClick={() => openTicket(item)} aria-label={`View ticket ${ticketReference(item)}`}>View</button>,
          ])}
        />
        {!loading && !filtered.length && <p className="py-3 text-sm text-slate-500">No tickets match these filters.</p>}
      </Panel>
    </>
  )
}

export function Statistics({ data }) {
  const derivedLabel = termLabel(data.term)
  const canonicalTerm = data.term?.name || derivedLabel
  const termAliases = new Set([derivedLabel, canonicalTerm].filter(Boolean))
  const termOptions = [
    ...new Set(
      [canonicalTerm, ...data.requests.map((item) => item.term), ...data.history.map((item) => item.term)]
        .filter(Boolean),
    ),
  ]
  const [term, setTerm] = useState(canonicalTerm)
  const inTerm = (item) => item.term === term || (termAliases.has(term) && termAliases.has(item.term))
  const termRequests = data.requests.filter(inTerm)
  const termHistory = data.history.filter(inTerm)
  const termStudents = new Set([
    ...termRequests.map((item) => item.student),
    ...termHistory.filter((item) => item.role === 'student').map((item) => item.person),
  ]).size
  const termMentorNames = new Set([
    ...termRequests.filter((item) => ['Accepted', 'Ended'].includes(item.status)).map((item) => item.mentor),
    ...termHistory.filter((item) => item.role === 'student').map((item) => item.person),
  ])
  const termMentors = termMentorNames.size
  const fieldCounts = fields.map((field) => [
    field,
    data.mentors.filter(
      (mentor) => mentor.field === field && (term === canonicalTerm || termMentorNames.has(mentor.name)),
    ).length,
  ])
  const ratings = data.students.map((item) => Number.parseFloat(item.feedback)).filter(Number.isFinite)
  const average = ratings.length
    ? `${(ratings.reduce((sum, item) => sum + item, 0) / ratings.length).toFixed(1)} / 5`
    : '—'

  function downloadStats() {
    const rows = [
      ['Term', term],
      ['Students this term', termStudents],
      ['Mentors assigned', termMentors],
      ['Average feedback (all time)', average],
      [],
      ['Field', 'Mentors'],
      ...fieldCounts,
    ]
    const csv = rows
      .map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `mentoring-statistics-${term.replace(/\s+/g, '-').toLowerCase() || 'term'}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <>
      <Title>Statistics</Title>
      <div className="mb-3 flex gap-2">
        <select className={`${input} max-w-xs`} value={term} onChange={(event) => setTerm(event.target.value)}>
          {termOptions.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <button className={outline} onClick={downloadStats}>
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
        <div className="grid gap-3">
          {fields.map((field) => {
            const count = data.mentors.filter(
              (mentor) => mentor.field === field && (term === termLabel(data.term) || termMentorNames.has(mentor.name)),
            ).length
            const maxCount = Math.max(
              1,
              ...fields.map((f) =>
                data.mentors.filter(
                  (mentor) => mentor.field === f && (term === canonicalTerm || termMentorNames.has(mentor.name)),
                ).length,
              ),
            )
            return (
              <div key={field}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-700">{field}</span>
                  <span className="text-slate-500">{count}</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-500"
                    style={{ width: `${(count / maxCount) * 100}%` }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </Panel>
    </>
  )
}

export function TermSettings({ data, updateData }) {
  const [term, setTerm] = useState(data.term || {})
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    let active = true
    apiRequest('/terms/current').then((res) => { if (active && res.term) setTerm(res.term) })
      .catch((err) => { if (active) setError(err.message || 'Unable to load term settings') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])
  async function save(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (!term.id) { setError('The current term has no database ID.'); return }
    const changes = {
      name: form.get('name'), start_date: form.get('start_date'), close_date: form.get('close_date'), end_date: form.get('end_date'),
      registration_start_date: form.get('registration_start_date') || null, registration_end_date: form.get('registration_end_date') || null,
      mentorship_deadline: form.get('mentorship_deadline') || null, min_meetings: Number(form.get('min_meetings')),
    }
    setBusy(true); setError(''); setSaved(false)
    try {
      const result = await apiUpdateAcademicTerm(term.id, changes)
      const next = result.term || { ...term, ...changes }
      setTerm(next)
      updateData((current) => ({ ...current, term: { ...next, start: next.registration_start_date || next.start_date, close: next.registration_end_date || next.close_date, end: next.end_date, minMeetings: next.min_meetings } }))
      setSaved(true)
    } catch (err) { setError(err.message || 'Term settings could not be saved') }
    finally { setBusy(false) }
  }
  return (
    <>
      <Title>Term settings</Title>
      <Panel>
        {loading && <p className="text-sm text-slate-500">Loading term settings…</p>}
        {error && <p role="alert" className="mb-3 text-sm text-rose-700">{error}</p>}
        <form key={term.id || 'loading'} className="grid gap-3 sm:grid-cols-2" onSubmit={save}>
          <label className="text-sm sm:col-span-2">Term name<input className={`${input} mt-1`} name="name" required defaultValue={term.name || ''} /></label>
          <label className="text-sm">
            Term starts
            <input className={`${input} mt-1`} name="start_date" type="date" required defaultValue={term.start_date || term.start || ''} />
          </label>
          <label className="text-sm">
            Term closes
            <input className={`${input} mt-1`} name="close_date" type="date" required defaultValue={term.close_date || term.close || ''} />
          </label>
          <label className="text-sm">
            Term ends
            <input className={`${input} mt-1`} name="end_date" type="date" required defaultValue={term.end_date || term.end || ''} />
          </label>
          <label className="text-sm">Registration opens<input className={`${input} mt-1`} name="registration_start_date" type="date" defaultValue={term.registration_start_date || ''} /></label>
          <label className="text-sm">Registration closes<input className={`${input} mt-1`} name="registration_end_date" type="date" defaultValue={term.registration_end_date || ''} /></label>
          <label className="text-sm">Mentorship deadline<input className={`${input} mt-1`} name="mentorship_deadline" type="date" defaultValue={term.mentorship_deadline || ''} /></label>
          <label className="text-sm">Minimum meetings
            <input className={`${input} mt-1`} name="min_meetings" type="number" min="0" max="100" defaultValue={term.min_meetings ?? term.minMeetings ?? 3} />
          </label>
          <button className={`${button} sm:col-span-2`} disabled={busy || loading || !term.id}>{busy ? 'Saving…' : 'Save settings'}</button>
          {saved && <p className="text-sm text-indigo-700 sm:col-span-2">Settings saved.</p>}
        </form>
      </Panel>
    </>
  )
}

export function AuditLogViewer() {
  const [filters, setFilters] = useState({ actor_id: '', action: '', entity_type: '', from: '', to: '' }); const [items, setItems] = useState([]); const [page, setPage] = useState(1); const [pagination, setPagination] = useState({ total: 0, page_size: 20 }); const [loading, setLoading] = useState(false); const [error, setError] = useState('')
  async function load(nextPage = page) { setLoading(true); setError(''); try { const params = Object.fromEntries(Object.entries({ ...filters, page: String(nextPage), page_size: '20' }).filter(([, value]) => value)); const res = await apiAuditLogs(params); setItems(res.items || []); setPagination(res.pagination || { total: 0, page_size: 20 }); setPage(nextPage) } catch (err) { setError(err.message || 'Unable to load audit history') } finally { setLoading(false) } }
  useEffect(() => { load(1) }, [])
  const pages = Math.max(1, Math.ceil((pagination.total || 0) / (pagination.page_size || 20)))
  return <><Title>Audit logs</Title><Panel title="Filter audit history"><form className="grid gap-2 sm:grid-cols-3" onSubmit={(event) => { event.preventDefault(); load(1) }}><input className={input} placeholder="Actor user UUID" value={filters.actor_id} onChange={(e) => setFilters({ ...filters, actor_id: e.target.value })} /><input className={input} placeholder="Action" value={filters.action} onChange={(e) => setFilters({ ...filters, action: e.target.value })} /><input className={input} placeholder="Entity type" value={filters.entity_type} onChange={(e) => setFilters({ ...filters, entity_type: e.target.value })} /><label className="text-xs text-slate-600">From<input className={`${input} mt-1`} type="datetime-local" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} /></label><label className="text-xs text-slate-600">To<input className={`${input} mt-1`} type="datetime-local" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></label><button className={button}>Apply filters</button></form></Panel>{error && <p role="alert" className="my-3 text-sm text-rose-700">{error}</p>}<Panel title={`Audit entries · ${pagination.total || 0}`}><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="bg-slate-50"><th className="p-2">Time</th><th className="p-2">Actor</th><th className="p-2">Action</th><th className="p-2">Entity</th><th className="p-2">Details</th></tr></thead><tbody>{items.map((item) => <tr key={item.id} className="border-t"><td className="whitespace-nowrap p-2">{item.created_at ? new Date(item.created_at).toLocaleString() : '—'}</td><td className="p-2">{item.actor?.name || item.actor_id || 'System'}</td><td className="p-2">{item.action}</td><td className="p-2">{item.entity_type}{item.entity_id ? ` · ${item.entity_id}` : ''}</td><td className="max-w-sm break-words p-2 text-xs">{JSON.stringify(item.metadata || {})}</td></tr>)}</tbody></table>{loading && <p className="p-3 text-sm text-slate-500">Loading audit logs…</p>}{!loading && items.length === 0 && <p className="p-3 text-sm text-slate-500">No matching audit entries.</p>}</div><div className="mt-3 flex items-center justify-between text-sm"><span>Page {page} of {pages}</span><div className="flex gap-2"><button className={outline} disabled={loading || page <= 1} onClick={() => load(page - 1)}>Previous</button><button className={outline} disabled={loading || page >= pages} onClick={() => load(page + 1)}>Next</button></div></div></Panel></>
}

export function CommunityReportModeration() {
  const [reports, setReports] = useState([])
  const [filter, setFilter] = useState('Pending')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState(null)
  const [busyId, setBusyId] = useState('')
  const [notes, setNotes] = useState({})

  async function load() {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ limit: '100' })
      if (filter) params.set('status', filter)
      const result = await apiRequest('/admin/community-moderation/reports?' + params)
      setReports(result.items || [])
    } catch (err) {
      setError(err.message || 'Unable to load reports')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [filter])

  async function moderate(report, status) {
    setBusyId(report.id)
    setError('')
    try {
      const note = notes[report.id] || ''
      if (status === 'remove') await apiRemoveReportedMessage(report.community_id, report.id, note)
      else await apiModerateCommunityReport(report.community_id, report.id, status, note)
      setConfirmation(null)
      await load()
    } catch (err) {
      setError(err.message || 'Report moderation failed')
    } finally {
      setBusyId('')
    }
  }

  return <>
    <Title>Community reports</Title>
    <Panel title="Moderation queue" subtitle="Review reports and record an outcome.">
      <div className="mb-3 flex flex-wrap gap-2">
        <select aria-label="Filter reports by status" className={input + ' max-w-xs'} value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option>Pending</option><option>Reviewed</option><option>Actioned</option><option>Dismissed</option><option value="">All statuses</option>
        </select>
        <button className={outline} onClick={load}>Refresh</button>
      </div>
      {error && <p role="alert" className="mb-3 text-sm text-rose-700">{error}</p>}
      {loading && <p className="text-sm text-slate-500">Loading reports…</p>}
      {!loading && !reports.length && <p className="text-sm text-slate-500">No reports in this queue.</p>}
      <div className="grid gap-3">
        {reports.map((report) => (
          <article key={report.id} className="rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <b>{report.community?.name || 'Community'} · {report.message?.sender_name || 'Message'}</b>
              <Chip>{report.status}</Chip>
              {report.message?.removed_at && <Chip>Message removed</Chip>}
            </div>
            <p className="mt-2 break-words text-sm">{report.reason}</p>
            {report.message?.content && <blockquote className="mt-2 break-words rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{report.message.content}</blockquote>}
            <p className="mt-2 break-all text-xs text-slate-500">{report.reporter?.name || report.reported_by} · {report.created_at ? new Date(report.created_at).toLocaleString() : ''}</p>
            <textarea className={input + ' mt-3'} placeholder="Resolution note (optional)" maxLength={4000} value={notes[report.id] ?? report.resolution_note ?? ''} onChange={(e) => setNotes((current) => ({ ...current, [report.id]: e.target.value }))} />
            <div className="mt-3 flex flex-wrap gap-2">
              <button className={outline} disabled={Boolean(busyId)} onClick={() => moderate(report, 'reviewed')}>Mark reviewed</button>
              <button className={button} disabled={Boolean(busyId)} onClick={() => moderate(report, 'resolved')}>Mark actioned</button>
              <button className={outline} disabled={Boolean(busyId)} onClick={() => moderate(report, 'rejected')}>Dismiss</button>
              {report.message?.id && !report.message.removed_at && <button className={outline} disabled={Boolean(busyId)} onClick={() => setConfirmation(report.id)}>Remove message</button>}
            </div>
            {confirmation === report.id && <div className="mt-3 rounded-lg bg-rose-50 p-3 text-sm">
              <p>Remove this message from the community chat? The report will retain the message for review.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button className={button} disabled={Boolean(busyId)} onClick={() => moderate(report, 'remove')}>Confirm removal</button>
                <button className={outline} onClick={() => setConfirmation(null)}>Cancel</button>
              </div>
            </div>}
          </article>
        ))}
      </div>
    </Panel>
  </>
}
