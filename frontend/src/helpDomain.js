// Shared help-desk domain vocabulary and formatting helpers.
// Keeping these in one module prevents the requester and admin surfaces from
// drifting apart as the ticket lifecycle evolves.

export const HELP_STATUSES = ['Open', 'In Progress', 'Waiting on Requester', 'Resolved', 'Closed']
export const HELP_OPEN_STATUSES = ['Open', 'In Progress', 'Waiting on Requester']
export const HELP_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent']

export const HELP_STATUS_TONE = {
  Open: 'bg-amber-50 text-amber-800',
  'In Progress': 'bg-blue-50 text-blue-800',
  'Waiting on Requester': 'bg-violet-50 text-violet-800',
  Resolved: 'bg-emerald-50 text-emerald-800',
  Closed: 'bg-slate-100 text-slate-700',
}

export const HELP_PRIORITY_TONE = {
  Low: 'bg-slate-100 text-slate-700',
  Medium: 'bg-blue-50 text-blue-700',
  High: 'bg-amber-50 text-amber-800',
  Urgent: 'bg-rose-50 text-rose-700',
}

export const HELP_STATUS_GUIDANCE = {
  Open: 'Your request is in the IIC queue. You will see replies and status updates on this page.',
  'In Progress': 'The IIC team is reviewing your request and working on a response.',
  'Waiting on Requester': 'IIC needs more information from you. Reply below to continue the conversation.',
  Resolved: 'IIC has marked this request as resolved. Reply below if you need it reopened.',
  Closed: 'This request is closed. Reply below if you need it reopened.',
}

export function ticketStatus(ticket) {
  return ticket?.status || 'Open'
}

export function isOpenTicket(ticket) {
  return HELP_OPEN_STATUSES.includes(ticketStatus(ticket))
}

export function ticketReference(ticket) {
  if (ticket?.reference) return ticket.reference
  const raw = String(ticket?.id || '').replace(/-/g, '')
  return raw ? `TKT-${raw.slice(0, 8).toUpperCase()}` : 'TKT-UNKNOWN'
}

export function formatTicketDate(value, withTime = true) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10)
  return withTime ? date.toLocaleString() : date.toLocaleDateString()
}
