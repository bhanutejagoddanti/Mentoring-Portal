import { useEffect, useState } from 'react'
import { Panel, input, button, outline } from '../ui'
import { apiRequest } from '../api'
import {
  HELP_OPEN_STATUSES,
  HELP_PRIORITIES,
  HELP_PRIORITY_TONE,
  HELP_STATUSES,
  HELP_STATUS_GUIDANCE,
  HELP_STATUS_TONE,
  formatTicketDate,
  ticketReference,
  ticketStatus,
} from '../helpDomain'

const STUDENT_HELP_TYPES = [
  'Mentor change request',
  'Mentor not responding',
  'Mentor unavailable or inactive',
  'Scheduling or meeting problems',
  'Mentorship-related complaints',
  'Technical issues',
  'Academic or career guidance concerns',
  'Other issues',
]

const MENTOR_HELP_TYPES = [
  'Student disciplinary or misconduct concerns',
  'Student not attending meetings',
  'Student not responding',
  'Inappropriate behaviour',
  'Mentorship conflicts',
  'Mentee reassignment requests',
  'Scheduling problems',
  'Student participation concerns',
  'Technical issues',
  'Other mentorship-related problems',
]

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'Open', label: 'Open' },
  { value: 'In Progress', label: 'In progress' },
  { value: 'Waiting on Requester', label: 'Waiting on you' },
  { value: 'Resolved', label: 'Resolved' },
  { value: 'Closed', label: 'Closed' },
]

const SUMMARY_TONE = {
  indigo: 'border-indigo-200 bg-indigo-50 text-indigo-950',
  amber: 'border-amber-200 bg-amber-50 text-amber-950',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-950',
}

const PROGRESS_STEPS = ['Submitted', 'In review', 'Waiting on you', 'Resolved']

function statusTone(status) {
  return HELP_STATUS_TONE[status] || HELP_STATUS_TONE.Closed
}

function priorityTone(priority) {
  return HELP_PRIORITY_TONE[priority] || HELP_PRIORITY_TONE.Medium
}

function fileSize(bytes) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function progressIndex(status) {
  if (status === 'In Progress') return 1
  if (status === 'Waiting on Requester') return 2
  if (status === 'Resolved' || status === 'Closed') return 3
  return 0
}

function StatusPill({ status = 'Open' }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${statusTone(status)}`}>
      {status}
    </span>
  )
}

function PriorityPill({ priority }) {
  if (!priority) return null
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${priorityTone(priority)}`}>
      {priority} priority
    </span>
  )
}

function SummaryCard({ label, value, hint, tone = 'indigo' }) {
  return (
    <div className={`rounded-2xl border p-3 sm:p-4 ${SUMMARY_TONE[tone] || SUMMARY_TONE.indigo}`}>
      <p className="text-[10px] font-semibold uppercase tracking-wide opacity-70 sm:text-xs">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{value}</p>
      {hint && <p className="mt-1 hidden text-[11px] opacity-70 sm:block">{hint}</p>}
    </div>
  )
}

function StatusProgress({ status }) {
  const current = progressIndex(status)
  const labels = status === 'Closed'
    ? [...PROGRESS_STEPS.slice(0, 3), 'Closed']
    : PROGRESS_STEPS
  return (
    <div className="grid grid-cols-4 gap-1.5">
      {labels.map((label, index) => (
        <div key={label} className="min-w-0">
          <div className={`h-1.5 rounded-full ${index <= current ? 'bg-indigo-500' : 'bg-slate-200'}`} />
          <p className={`mt-1.5 truncate text-[10px] ${index === current ? 'font-semibold text-indigo-700' : 'text-slate-500'}`}>
            {label}
          </p>
        </div>
      ))}
    </div>
  )
}

function Detail({ label, children }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2 last:border-0 last:pb-0">
      <dt className="text-slate-500">{label}</dt>
      <dd className="break-words text-right font-medium text-slate-800">{children}</dd>
    </div>
  )
}

function TicketDetail({
  ticket,
  user,
  loading,
  error,
  reply,
  setReply,
  sending,
  onReply,
  onBack,
  onRetry,
  onDownload,
}) {
  const messages = (ticket.messages || []).slice().sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))
  const attachments = ticket.attachments || []
  const status = ticketStatus(ticket)
  const canReopen = status === 'Resolved' || status === 'Closed'

  return (
    <div className="grid gap-4">
      <div className="mb-1 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button type="button" className={`${outline} mb-3 lg:hidden`} onClick={onBack}>
            Back to requests
          </button>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-wide text-slate-500">{ticketReference(ticket)}</p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
            {ticket.ticket_type || ticket.category || 'Support request'}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Opened {formatTicketDate(ticket.created_at)} · Last updated {formatTicketDate(ticket.last_activity_at || ticket.updated_at)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill status={status} />
          <PriorityPill priority={ticket.priority} />
          {ticket.confidential && (
            <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
              Confidential
            </span>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          <p>{error}</p>
          <button type="button" className={`${outline} mt-2`} onClick={onRetry}>Retry</button>
        </div>
      )}

      <Panel title="Status" subtitle="A quick view of where this request is in the IIC queue.">
        <StatusProgress status={status} />
        <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
          {HELP_STATUS_GUIDANCE[status] || HELP_STATUS_GUIDANCE.Open}
        </p>
        {ticket.assigned_admin_name && (
          <p className="mt-2 text-xs text-slate-500">Handled by {ticket.assigned_admin_name}</p>
        )}
      </Panel>

      <Panel title={`Conversation (${messages.length})`} subtitle="Public replies between you and IIC. Internal IIC notes are not shown here.">
        {loading ? (
          <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Loading conversation…</p>
        ) : (
          <div className="grid gap-3">
            {messages.length ? messages.map((message, index) => {
              const mine = message.sender_id === user.id || (!message.sender_id && message.sender_name === user.name)
              return (
                <div key={message.id || index} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <article className={`max-w-[88%] rounded-2xl border p-3 ${mine ? 'border-indigo-100 bg-indigo-50' : 'border-slate-200 bg-white'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-800">{mine ? 'You' : message.sender_name || 'IIC'}</p>
                      <p className="text-[10px] text-slate-500">{formatTicketDate(message.created_at)}</p>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{message.message}</p>
                  </article>
                </div>
              )
            }) : (
              <div className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">
                No messages yet. IIC replies will appear here.
              </div>
            )}
          </div>
        )}

        <form className="mt-4 grid gap-2 border-t border-slate-200 pt-4" onSubmit={onReply}>
          <label htmlFor="student-ticket-reply" className="text-sm font-medium text-slate-700">Reply to IIC</label>
          <textarea
            id="student-ticket-reply"
            className={input}
            rows={3}
            value={reply}
            onChange={(event) => setReply(event.target.value)}
            placeholder="Add information or ask a follow-up question…"
            required
          />
          {canReopen && <p className="text-xs font-medium text-amber-700">Replying will reopen this request.</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">Do not share passwords or sensitive personal data.</p>
            <button className={button} type="submit" disabled={sending || !reply.trim()}>
              {sending ? 'Sending…' : 'Send reply'}
            </button>
          </div>
        </form>
      </Panel>

      <Panel title="Request details">
        <p className="whitespace-pre-wrap text-sm text-slate-700">{ticket.description || 'No description provided.'}</p>
        <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
          <Detail label="Type">{ticket.ticket_type || ticket.category || '—'}</Detail>
          <Detail label="Priority">{ticket.priority || '—'}</Detail>
          <Detail label="Assigned to">{ticket.assigned_admin_name || 'IIC Admin'}</Detail>
          <Detail label="Created">{formatTicketDate(ticket.created_at)}</Detail>
          {ticket.current_mentor && <Detail label="Current mentor">{ticket.current_mentor}</Detail>}
          {ticket.reason_change && <Detail label="Reason for change">{ticket.reason_change}</Detail>}
          {ticket.student_involved && <Detail label="Student involved">{ticket.student_involved}</Detail>}
          {ticket.mentorship_related && <Detail label="Related mentorship">{ticket.mentorship_related}</Detail>}
          {ticket.incident_category && <Detail label="Incident category">{ticket.incident_category}</Detail>}
          {ticket.incident_date && <Detail label="Incident date">{formatTicketDate(ticket.incident_date, false)}</Detail>}
          {ticket.confidential && <Detail label="Visibility">Confidential — IIC only</Detail>}
        </dl>

        {ticket.resolution_notes && (
          <div className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
            <b>Resolution:</b> {ticket.resolution_notes}
          </div>
        )}

        {attachments.length > 0 && (
          <div className="mt-4 border-t border-slate-100 pt-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Attachments</p>
            <div className="mt-2 grid gap-1">
              {attachments.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  className="text-left text-sm text-indigo-700 underline"
                  onClick={() => onDownload(file)}
                >
                  {file.file_name}{file.file_size ? ` · ${fileSize(file.file_size)}` : ''}
                </button>
              ))}
            </div>
          </div>
        )}
      </Panel>
    </div>
  )
}

export function HelpPage({ user, onSubmit }) {
  const isMentor = user.role === 'mentor'
  const types = isMentor ? MENTOR_HELP_TYPES : STUDENT_HELP_TYPES
  const [tickets, setTickets] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [priorityFilter, setPriorityFilter] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [selected, setSelected] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [reply, setReply] = useState('')
  const [sending, setSending] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const [formType, setFormType] = useState(types[0])
  const [submitting, setSubmitting] = useState(false)

  const isMentorChange = !isMentor && /mentor change|mentor not responding|mentor unavailable/i.test(formType)
  const isStudentCase = isMentor && /student|mentee|reassignment|disciplinary|misconduct|inappropriate|attendance|responding|participation/i.test(formType)
  const isConfidential = isMentor && /disciplinary|misconduct|inappropriate/i.test(formType)

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError('')
    apiRequest('/help-requests')
      .then((result) => { if (active) setTickets(result?.items || []) })
      .catch((error) => { if (active) setLoadError(error.message || 'Unable to load support requests') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [user.id])

  useEffect(() => {
    if (!composerOpen) return undefined
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function onKeyDown(event) {
      if (event.key === 'Escape') setComposerOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [composerOpen])

  async function refreshTickets() {
    try {
      const result = await apiRequest('/help-requests')
      setTickets(result?.items || [])
    } catch (error) {
      setLoadError(error.message || 'Unable to refresh support requests')
    }
  }

  async function openTicket(ticket) {
    setSelectedId(ticket.id)
    setSelected(ticket)
    setDetailError('')
    setDetailLoading(true)
    setNotice('')
    if (window.innerWidth < 1024) window.scrollTo({ top: 0, behavior: 'smooth' })
    try {
      const detail = await apiRequest(`/help-requests/${ticket.id}`)
      setSelected(detail)
    } catch (error) {
      setDetailError(error.message || 'Could not load this request')
    } finally {
      setDetailLoading(false)
    }
  }

  async function refreshDetail(ticketId) {
    try {
      const detail = await apiRequest(`/help-requests/${ticketId}`)
      setSelected(detail)
      setTickets((current) => current.map((item) => (item.id === ticketId ? { ...item, ...detail } : item)))
      return detail
    } catch (error) {
      setDetailError(error.message || 'Could not refresh this request')
      return null
    }
  }

  async function sendReply(event) {
    event.preventDefault()
    const text = reply.trim()
    if (!text || !selected) return
    setSending(true)
    setDetailError('')
    try {
      await apiRequest(`/help-requests/${selected.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ message: text }),
      })
      setReply('')
      await refreshDetail(selected.id)
      await refreshTickets()
      setNotice('Reply sent to IIC.')
    } catch (error) {
      setDetailError(error.message || 'Could not send your reply')
    } finally {
      setSending(false)
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const formElement = event.currentTarget
    setSubmitting(true)
    setNotice('')
    try {
      const ticket = await onSubmit(event)
      formElement.reset()
      setFormType(types[0])
      setComposerOpen(false)
      await refreshTickets()
      if (ticket?.id) await openTicket(ticket)
      if (ticket?.upload_warnings?.length) {
        setNotice(`Ticket created, but these files could not be uploaded: ${ticket.upload_warnings.join(', ')}`)
      } else {
        setNotice('Ticket submitted. IIC will reply here.')
      }
    } catch (error) {
      setNotice(error.message || 'Ticket could not be submitted.')
    } finally {
      setSubmitting(false)
    }
  }

  async function downloadAttachment(file) {
    try {
      const result = await apiRequest(`/help-request-documents/${file.id}/download`)
      window.location.assign(result.signed_url)
    } catch (error) {
      setNotice(error.message || 'Could not download document')
    }
  }

  function closeDetail() {
    setSelectedId(null)
    setSelected(null)
    setDetailError('')
    setReply('')
  }

  const normalizedQuery = query.trim().toLowerCase()
  const filtered = tickets.filter((item) => {
    const status = ticketStatus(item)
    const haystack = [
      item.reference,
      item.ticket_type,
      item.category,
      item.description,
      item.current_mentor,
      item.reason_change,
      item.student_involved,
      item.incident_category,
    ].filter(Boolean).join(' ').toLowerCase()
    return (!normalizedQuery || haystack.includes(normalizedQuery)) &&
      (!statusFilter || status === statusFilter) &&
      (!priorityFilter || (item.priority || '') === priorityFilter)
  })
  const counts = Object.fromEntries(HELP_STATUSES.map((name) => [
    name,
    tickets.filter((item) => ticketStatus(item) === name).length,
  ]))
  const activeCount = tickets.filter((item) => HELP_OPEN_STATUSES.includes(ticketStatus(item))).length
  const waitingCount = counts['Waiting on Requester'] || 0
  const resolvedCount = (counts.Resolved || 0) + (counts.Closed || 0)
  const hasFilters = Boolean(query.trim() || statusFilter || priorityFilter)

  return (
    <>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">IIC support</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Help center</h1>
          <p className="mt-1 text-sm text-slate-500">Raise a request, reply to IIC and follow progress in one place.</p>
        </div>
        <button type="button" className={button} onClick={() => setComposerOpen(true)}>
          New request
        </button>
      </div>

      {notice && (
        <div className="mb-4 flex items-start justify-between gap-3 rounded-xl bg-indigo-50 p-3 text-sm text-indigo-800" role="status">
          <span>{notice}</span>
          <button type="button" className="shrink-0 text-xs font-semibold text-indigo-700" onClick={() => setNotice('')}>
            Dismiss
          </button>
        </div>
      )}

      {loadError && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800" role="alert">
          <p>{loadError}</p>
          <button type="button" className={`${outline} mt-2`} onClick={refreshTickets}>Retry</button>
        </div>
      )}

      <div className="mb-4 grid grid-cols-3 gap-2 sm:gap-3">
        <SummaryCard label="Active" value={activeCount} hint="Open, in progress or waiting" tone="indigo" />
        <SummaryCard label="Waiting on you" value={waitingCount} hint="IIC needs more information" tone="amber" />
        <SummaryCard label="Resolved" value={resolvedCount} hint="Resolved or closed requests" tone="emerald" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.35fr)]">
        <div className={selectedId ? 'hidden lg:block' : ''}>
          <Panel
            title="Your requests"
            subtitle="Search, filter and open a request to see the full conversation."
            action={<span className="text-xs font-medium text-slate-500">{filtered.length} shown</span>}
          >
            <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_auto]">
              <input
                className={input}
                aria-label="Search requests"
                placeholder="Search tickets, references or keywords"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <select
                className={input}
                aria-label="Filter by priority"
                value={priorityFilter}
                onChange={(event) => setPriorityFilter(event.target.value)}
              >
                <option value="">All priorities</option>
                {HELP_PRIORITIES.map((priority) => <option key={priority}>{priority}</option>)}
              </select>
            </div>

            <div className="-mx-1 mb-3 flex gap-1 overflow-x-auto px-1 pb-1">
              {FILTERS.map((filter) => {
                const count = filter.value ? counts[filter.value] || 0 : tickets.length
                const active = statusFilter === filter.value
                return (
                  <button
                    key={filter.value || 'all'}
                    type="button"
                    onClick={() => setStatusFilter(filter.value)}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${active ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                  >
                    {filter.label}
                    <span className={`ml-1.5 ${active ? 'text-indigo-100' : 'text-slate-400'}`}>{count}</span>
                  </button>
                )
              })}
            </div>

            {loading ? (
              <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Loading requests…</p>
            ) : filtered.length ? (
              <div className="grid gap-2">
                {filtered.map((item) => {
                  const status = ticketStatus(item)
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={`Open ticket ${ticketReference(item)}`}
                      onClick={() => openTicket(item)}
                      className={`w-full scroll-mt-24 rounded-2xl border p-3.5 text-left transition ${selectedId === item.id ? 'border-indigo-300 bg-indigo-50/60 shadow-sm' : 'border-slate-200 bg-white hover:border-indigo-200 hover:bg-slate-50'}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-mono text-[10px] font-semibold uppercase tracking-wide text-slate-500">{ticketReference(item)}</p>
                          <p className="mt-1 truncate text-sm font-semibold text-slate-900">{item.ticket_type || item.category || 'Support request'}</p>
                        </div>
                        <StatusPill status={status} />
                      </div>
                      <p className="mt-2 line-clamp-2 text-xs text-slate-500">{item.description || 'No description provided.'}</p>
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <PriorityPill priority={item.priority} />
                        <span>Updated {formatTicketDate(item.last_activity_at || item.updated_at)}</span>
                        {item.confidential && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">Confidential</span>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
                <p className="text-sm font-semibold text-slate-900">
                  {hasFilters ? 'No requests match these filters' : 'No support requests yet'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {hasFilters ? 'Try clearing the search or filters.' : 'When you contact IIC, your ticket and replies will appear here.'}
                </p>
                {hasFilters ? (
                  <button
                    type="button"
                    className={`${outline} mt-3`}
                    onClick={() => { setQuery(''); setStatusFilter(''); setPriorityFilter('') }}
                  >
                    Clear filters
                  </button>
                ) : (
                  <button type="button" className={`${button} mt-3`} onClick={() => setComposerOpen(true)}>
                    Create a request
                  </button>
                )}
              </div>
            )}
          </Panel>
        </div>

        <div className={selectedId ? '' : 'hidden lg:block'}>
          {selected ? (
            <TicketDetail
              ticket={selected}
              user={user}
              loading={detailLoading}
              error={detailError}
              reply={reply}
              setReply={setReply}
              sending={sending}
              onReply={sendReply}
              onBack={closeDetail}
              onRetry={() => openTicket(selected)}
              onDownload={downloadAttachment}
            />
          ) : (
            <Panel title="Select a request" subtitle="Choose a ticket from the list to see the conversation and details.">
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
                <p className="text-sm font-semibold text-slate-900">No request selected</p>
                <p className="mt-1 text-sm text-slate-500">
                  Your ticket conversation, status and attachments will appear here.
                </p>
              </div>
            </Panel>
          )}
        </div>
      </div>

      {composerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setComposerOpen(false) }}
        >
          <div
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-request-title"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 id="new-request-title" className="text-lg font-semibold text-slate-900">New support request</h2>
                <p className="mt-0.5 text-xs text-slate-500">Send a request to the IIC team. You can track replies here.</p>
              </div>
              <button type="button" className={outline} onClick={() => setComposerOpen(false)}>Close</button>
            </div>

            <form className="grid gap-3" onSubmit={handleSubmit}>
              <label className="text-sm">
                Request type
                <select
                  className={`${input} mt-1`}
                  name="type"
                  value={formType}
                  onChange={(event) => setFormType(event.target.value)}
                >
                  {types.map((type) => <option key={type}>{type}</option>)}
                </select>
              </label>

              <label className="text-sm">
                Priority / urgency
                <select className={`${input} mt-1`} name="priority" defaultValue="Medium">
                  {HELP_PRIORITIES.map((priority) => <option key={priority}>{priority}</option>)}
                </select>
              </label>

              {isMentorChange && (
                <>
                  <label className="text-sm">
                    Current mentor
                    <input className={`${input} mt-1`} name="current_mentor" placeholder="Current mentor name" />
                  </label>
                  <label className="text-sm">
                    Reason for change
                    <input className={`${input} mt-1`} name="reason_change" placeholder="e.g. Mentor unavailable, not responding" />
                  </label>
                </>
              )}

              {isStudentCase && (
                <>
                  {isConfidential && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <b>Confidential:</b> disciplinary reports are reviewed only by authorized IIC administrators. Every action is recorded for audit.
                    </div>
                  )}
                  <label className="text-sm">
                    Student involved
                    <input className={`${input} mt-1`} name="student_involved" placeholder="Student name" required />
                  </label>
                  <label className="text-sm">
                    Related mentorship
                    <input className={`${input} mt-1`} name="mentorship_related" placeholder="Which mentorship / term" />
                  </label>
                  <label className="text-sm">
                    Incident category
                    <input className={`${input} mt-1`} name="incident_category" placeholder="e.g. Missed meetings, misconduct" />
                  </label>
                  <label className="text-sm">
                    Incident date
                    <input className={`${input} mt-1`} type="date" name="incident_date" />
                  </label>
                </>
              )}

              <label className="text-sm">
                Detailed explanation
                <textarea className={`${input} mt-1`} name="description" placeholder="Describe the issue in detail" required rows={5} />
              </label>

              <label className="text-sm">
                Supporting documents / evidence (optional)
                <input className={`${input} mt-1`} type="file" name="supporting_files" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx" />
              </label>
              <p className="text-[11px] text-slate-500">Attachments are private to you and IIC.</p>

              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
                <button type="button" className={outline} onClick={() => setComposerOpen(false)}>Cancel</button>
                <button className={button} type="submit" disabled={submitting}>
                  {submitting ? 'Submitting…' : 'Submit request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
