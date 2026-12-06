import { useEffect, useState } from 'react'
import { fields, termLabel } from '../data'
import { Panel, Title, DataTable, Chip, input, button, outline, StatCard } from '../ui'
import { apiRequest, apiSetHelpRequestStatus, apiAssignHelpRequest, apiUpdateAcademicTerm, apiCreatePreferenceOption, apiPreferenceOptions, apiUpdatePreferenceOption, apiAuditLogs, apiModerateCommunityReport, apiAdminReviewMentor, apiSetUserActive } from '../api'
import { apiRemoveReportedMessage } from '../api'
import UserProfileDrawer, { RejectMentorModal } from '../components/UserProfileDrawer'

export function AdminDashboard({ data }) {
  const open = (data.tickets || []).filter((item) => !['Resolved', 'Closed', 'Approved', 'Rejected'].includes(item.status))
  return (
    <>
      <Title>Admin dashboard</Title>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard label="Students" value={data.students.length} />
        <StatCard label="Mentors" value={data.mentors.length} hint="Total listed mentors" />
        <StatCard label="Open tickets" value={open.length} hint="Awaiting response" />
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
  const [notice, setNotice] = useState('')
  const [drawerMentor, setDrawerMentor] = useState(null)
  const [rejecting, setRejecting] = useState(null)
  const [busy, setBusy] = useState(false)
  const [reviewError, setReviewError] = useState('')

  const mentorKey = (mentor) => String(mentor?.user_id || mentor?.id || '')
  const pending = data.mentors.filter((mentor) => !mentor.approved && mentor.approval_status !== 'rejected')
  const approved = data.mentors.filter((mentor) => mentor.approved)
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

  async function toggleActive(mentor) {
    try {
      await apiSetUserActive(mentorKey(mentor), !mentor.active, mentor.active ? 'Deactivated by IIC administrator' : 'Reactivated by IIC administrator')
      updateData((current) => ({ ...current, mentors: current.mentors.map((item) => mentorKey(item) === mentorKey(mentor) ? { ...item, active: !mentor.active } : item) }))
      setNotice(mentor.active ? 'Mentor deactivated.' : 'Mentor activated.')
    } catch (err) {
      setNotice('Account status could not be saved: ' + err.message)
    }
  }

  const statusOf = (mentor) => data.blacklisted.some((item) => item.name === mentor.name && (!item.role || item.role === 'mentor'))
    ? 'Blacklisted'
    : mentor.approval_status === 'rejected'
      ? 'Rejected'
      : mentor.approved
        ? (mentor.active ? 'Approved' : 'Inactive')
        : 'Pending'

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

      <Panel title={`Mentors (${approved.length})`}>
        <DataTable
          headers={['Name', 'Field', 'Status', 'Actions']}
          rows={approved.map((mentor) => [
            mentor.name,
            mentor.field,
            statusOf(mentor),
            <span className="flex flex-wrap gap-1">
              <button className={outline} onClick={() => setDrawerMentor(mentor)}>View Profile</button>
              {data.blacklisted.some((item) => item.name === mentor.name && (!item.role || item.role === 'mentor'))
                ? <button className={outline} onClick={() => onActivate(mentor.name, 'mentor')}>Activate</button>
                : <button className={outline} onClick={() => toggleActive(mentor)}>{mentor.active ? 'Deactivate' : 'Activate'}</button>}
            </span>,
          ])}
        />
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
  const mentors = data.mentors.filter((item) => item.approved && (!field || item.field === field))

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
  const [admins, setAdmins] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState(null)
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('')
  const [priority, setPriority] = useState('')
  const [date, setDate] = useState('')
  const [banner, setBanner] = useState('')
  const [view, setView] = useState('all')
  const [statusDialog, setStatusDialog] = useState(null)
  const [assignDialog, setAssignDialog] = useState(null)
  const [assignedAdminId, setAssignedAdminId] = useState('')
  const [loadingError, setLoadingError] = useState('')
  const [adminError, setAdminError] = useState('')
  const [savingTicket, setSavingTicket] = useState(false)
  const [reload, setReload] = useState(0)
  const STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed']

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadingError('')
    setAdminError('')
    apiRequest('/admin/help-requests')
      .then((result) => { if (active) setTickets(result.items || []) })
      .catch((err) => { if (active) setLoadingError(err.message) })
      .finally(() => { if (active) setLoading(false) })
    apiRequest('/admin/users?role=admin&page_size=100')
      .then((result) => { if (active) setAdmins((result.items || []).filter((admin) => admin.active)) })
      .catch((err) => { if (active) setAdminError(err.message) })
    return () => { active = false }
  }, [reload])

  function notify(text) {
    setBanner(text)
    setTimeout(() => setBanner(''), 5000)
  }

  function patchTicket(id, patch) {
    setTickets((items) => items.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  async function callApi(path, method, body, successMsg) {
    try {
      await apiRequest(path, { method, body: body ? JSON.stringify(body) : undefined })
      notify(successMsg)
      return true
    } catch (err) {
      notify(err.message)
      return false
    }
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
    setSavingTicket(true)
    try {
      const result = await apiSetHelpRequestStatus(dialog.ticket.id, { status: dialog.status, decision: dialog.decision, resolution_notes: dialog.notes })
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

  async function saveAssignment(event) {
    event.preventDefault()
    if (!assignDialog || !assignedAdminId) return
    setSavingTicket(true)
    try {
      const result = await apiAssignHelpRequest(assignDialog.id, assignedAdminId)
      patchTicket(assignDialog.id, result.ticket)
      setAssignDialog(null)
      await openTicket(result.ticket)
      notify('Ticket assigned')
    } catch (err) {
      notify(err.message)
    } finally {
      setSavingTicket(false)
    }
  }

  async function sendInternal(ticket, message, internal) {
    if (!message?.trim()) return
    const saved=await callApi(`/help-requests/${ticket.id}/messages`, 'POST', { message, is_internal: internal }, internal ? 'Internal note added' : 'Message sent to requester')
    if(!saved)return
    patchTicket(ticket.id, { reply: internal ? ticket.reply : message, messages: [...(ticket.messages || []), { sender_name: 'IIC Admin', message, is_internal: internal, created_at: new Date().toISOString() }] })
    if (selected?.id === ticket.id) setSelected({ ...selected, reply: internal ? selected.reply : message })
  }

  async function logIntervention(ticket, form) {
    const performed_by = form.get('performed_by') || ''
    const action = form.get('action') || 'Note'
    const notes = form.get('notes') || ''
    const decision = form.get('decision') || ''
    const resolution = form.get('resolution') || ''
    const saved=await callApi(`/admin/help-requests/${ticket.id}/interventions`, 'POST', { performed_by, action, notes, decision, resolution }, 'Intervention logged')
    if(!saved)return
    patchTicket(ticket.id, { interventions: [...(ticket.interventions || []), { performed_by, action, notes, decision, resolution, performed_at: new Date().toISOString() }] })
  }

  const base = tickets
  const byView = view === 'mentor-change'
    ? base.filter((t) => /mentor change/i.test(t.ticket_type || t.category || ''))
    : view === 'disciplinary'
      ? base.filter((t) => /conduct|disciplinary|misconduct/i.test(t.ticket_type || t.category || '') || t.confidential)
      : base
  const filtered = byView.filter(
    (item) =>
      (!category || (item.ticket_type || item.category || '').toLowerCase().includes(category.toLowerCase())) &&
      (!status || item.status === status) &&
      (!priority || (item.priority || '') === priority) &&
      (!date || String(item.created_at || '').slice(0, 10) === date),
  )

  if (selected) {
    const t = selected
    return (
      <>
        <Title>Help request detail</Title>
        {banner && <div className="mb-4 rounded-xl bg-indigo-50 p-3 text-sm text-indigo-800">{banner}</div>}
        <Panel title={`${t.user_name || t.name} · ${t.ticket_type || t.type}`}>
          <button className={outline} onClick={() => setSelected(null)}>Back</button>
          {t.confidential && <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><b>Confidential disciplinary report.</b> Only authorized administrators may review. No automatic punishment — record your decision and intervention history.</div>}
          <dl className="mt-3 grid gap-2 text-sm">
            <div>Status: <Chip>{t.status || 'Open'}</Chip> {t.priority ? <Chip>{t.priority}</Chip> : null}</div>
            <div>Requester: {t.user_name || t.name} ({t.role || ''}) · {t.user_email || ''}</div>
            <div>Reported: {t.created_at ? new Date(t.created_at).toLocaleString() : '—'}</div>
            <div>Assigned: {t.assigned_admin_name || t.assigned_admin || 'Unassigned'}</div>
            <div>Description: {t.description}</div>
            {t.current_mentor && <div>Current mentor: {t.current_mentor}</div>}
            {t.reason_change && <div>Reason: {t.reason_change}</div>}
            {t.student_involved && <div>Student involved: {t.student_involved} · Mentorship: {t.mentorship_related || '—'}</div>}
            {t.incident_category && <div>Incident: {t.incident_category} on {t.incident_date || '—'}</div>}
            {t.supporting_info && <div>Supporting info: {t.supporting_info}</div>}
            {t.reply && <div>IIC reply: {t.reply}</div>}
            {t.resolution_notes && <div>Resolution: {t.resolution_notes}</div>}
          </dl>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-sm">Change status
                <select className={`${input} mt-1`} value={t.status || 'Open'} onChange={(e) => changeStatus(t, e.target.value)}>
                  {STATUSES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </label>
              <div className="mt-2 flex flex-wrap gap-2">
                <button className={outline} onClick={() => changeStatus(t, 'In Progress', 'approve')}>Approve</button>
                <button className={outline} onClick={() => changeStatus(t, 'Closed', 'reject')}>Reject</button>
                <button className={outline} onClick={() => changeStatus(t, 'In Progress', 'request_info')}>Request more info</button>
                <button className={outline} onClick={() => changeStatus(t, 'Resolved', 'resolve')}>Resolve</button>
                <button className={outline} onClick={() => changeStatus(t, 'Closed', 'close')}>Close</button>
                <button className={button} onClick={() => { setAssignDialog(t); setAssignedAdminId(t.assigned_admin || '') }}>Assign admin</button>
              </div>
              {statusDialog?.ticket.id === t.id && <form className="mt-3 grid gap-2 rounded-lg bg-slate-50 p-3" onSubmit={saveStatus}>
                <b className="text-sm">Confirm status: {statusDialog.decision || statusDialog.status}</b>
                <textarea className={input} value={statusDialog.notes} onChange={(e)=>setStatusDialog((v)=>({...v,notes:e.target.value}))} placeholder="Resolution or reviewer notes" maxLength={4000} required={statusDialog.decision === 'request_info'} />
                <div className="flex gap-2"><button className={button} disabled={savingTicket}>Save status</button><button className={outline} type="button" onClick={()=>setStatusDialog(null)}>Cancel</button></div>
              </form>}
              {assignDialog?.id === t.id && <form className="mt-3 grid gap-2 rounded-lg bg-slate-50 p-3" onSubmit={saveAssignment}>
                <label className="text-sm">Assign to administrator<select className={`${input} mt-1`} value={assignedAdminId} onChange={(e)=>setAssignedAdminId(e.target.value)} required><option value="">Choose an administrator</option>{admins.map((admin)=><option key={admin.id} value={admin.id}>{admin.name} · {admin.email}</option>)}</select></label>
                <div className="flex gap-2"><button className={button} disabled={savingTicket || !admins.length}>Save assignment</button><button className={outline} type="button" onClick={()=>setAssignDialog(null)}>Cancel</button></div>
              </form>}
            </div>
            <form onSubmit={(e) => { e.preventDefault(); sendInternal(t, new FormData(e.currentTarget).get('message'), e.currentTarget.is_internal?.checked) }}>
              <label className="text-sm">Communicate with requester
                <textarea className={`${input} mt-1`} name="message" rows={2} placeholder="Reply or internal note" required />
              </label>
              <label className="mt-2 flex items-center gap-2 text-xs">
                <input type="checkbox" name="is_internal" /> Internal note (not shown to requester)
              </label>
              <button className={`${button} mt-2`} type="submit">Send</button>
            </form>
          </div>

          <form className="mt-4 grid gap-2 rounded-xl border p-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); logIntervention(t, new FormData(e.currentTarget)); e.currentTarget.reset() }}>
            <b className="text-sm sm:col-span-2">Record intervention &amp; decision (audit trail)</b>
            <input className={input} name="performed_by" placeholder="Performed by" />
            <select className={input} name="action"><option>Review</option><option>Note</option><option>Decision</option><option>Reassignment</option></select>
            <input className={input} name="decision" placeholder="Decision (e.g. Warning issued, Mentor reassigned)" />
            <input className={input} name="resolution" placeholder="Resolution summary" />
            <textarea className={`${input} sm:col-span-2`} name="notes" placeholder="Intervention notes" rows={2} />
            <button className={`${button} sm:col-span-2`}>Log intervention</button>
          </form>

          {(t.messages || []).length > 0 && (
            <div className="mt-4">
              <b className="text-sm">Conversation</b>
              {(t.messages || []).map((m, i) => (
                <p key={i} className="text-sm">{m.sender_name}: {m.message} {m.is_internal ? '(internal)' : ''}</p>
              ))}
            </div>
          )}
          {(t.interventions || []).length > 0 && (
            <div className="mt-4">
              <b className="text-sm">Intervention history</b>
              {(t.interventions || []).map((iv, i) => (
                <p key={i} className="text-sm">{iv.performed_at ? new Date(iv.performed_at).toLocaleString() : ''} · {iv.action} · {iv.performed_by} · {iv.notes} · {iv.decision || iv.resolution || ''}</p>
              ))}
            </div>
          )}
        </Panel>
      </>
    )
  }

  return (
    <>
      <Title>Help Request Management</Title>
      {banner && <div className="mb-4 rounded-xl bg-indigo-50 p-3 text-sm text-indigo-800">{banner}</div>}
      {loading && <p className="mb-3 text-sm text-slate-500">Loading support requests…</p>}
      <div className="mb-3 flex flex-wrap gap-2">
        {[['all', 'All requests'], ['mentor-change', 'Mentor change approvals'], ['disciplinary', 'Disciplinary reports']].map(([key, label]) => (
          <button key={key} className={view === key ? button : outline} onClick={() => setView(key)}>{label}</button>
        ))}
      </div>
      <Panel subtitle="Unified support dashboard: filter by category, status, priority and date; assign, communicate, decide and log interventions.">
        {(loadingError || adminError) && <div className="mb-3">
          <p role="alert" className="text-sm text-rose-700">{loadingError || adminError}</p>
          <button className={outline} onClick={() => setReload((count) => count + 1)}>Reload tickets and administrators</button>
        </div>}
        <div className="mb-3 grid gap-2 sm:grid-cols-4">
          <select className={input} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            <option value="Mentor change">Mentor change</option>
            <option value="Conduct">Conduct</option>
            <option value="Technical">Technical</option>
            <option value="Scheduling">Scheduling</option>
            <option value="Other">Other</option>
          </select>
          <select className={input} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className={input} value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="">All priorities</option>
            <option>Low</option><option>Medium</option><option>High</option><option>Urgent</option>
          </select>
          <input className={input} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <DataTable
          headers={['Requester', 'Type', 'Priority', 'Description', 'Status', 'Assigned', '']}
          rows={filtered.map((item) => [
            item.user_name || item.name,
            item.ticket_type || item.type,
            item.priority || '—',
            item.description,
            item.status || 'Open',
            item.assigned_admin_name || item.assigned_admin || '—',
            <button className={outline} onClick={() => openTicket(item)}>Open</button>,
          ])}
        />
        {!filtered.length && <p className="py-3 text-sm text-slate-500">No requests match.</p>}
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

export function PreferenceTaxonomy() {
  const [items, setItems] = useState([]); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [saved, setSaved] = useState('')
  async function load() { setLoading(true); try { const res = await apiPreferenceOptions({ include_inactive: 'true' }); setItems(res.items || []); setError('') } catch (err) { setError(err.message || 'Unable to load taxonomy') } finally { setLoading(false) } }
  useEffect(() => { load() }, [])
  async function create(event) { event.preventDefault(); const element = event.currentTarget; const form = new FormData(element); setBusy(true); setError(''); setSaved(''); try { await apiCreatePreferenceOption({ category: form.get('category'), label: form.get('label'), value: form.get('value') }); element.reset(); await load(); setSaved('Preference option created.') } catch (err) { setError(err.message || 'Could not create preference option') } finally { setBusy(false) } }
  async function toggle(item) { setBusy(true); setError(''); try { const res = await apiUpdatePreferenceOption(item.id, { is_active: !item.is_active }); const updated = res.option || { ...item, is_active: !item.is_active }; setItems((rows) => rows.map((row) => row.id === item.id ? updated : row)) } catch (err) { setError(err.message || 'Could not update option') } finally { setBusy(false) } }
  return <><Title>Preference taxonomy</Title>{error && <p role="alert" className="mb-3 text-sm text-rose-700">{error}</p>}{saved && <p role="status" className="mb-3 text-sm text-emerald-700">{saved}</p>}<Panel title="Add preference option" subtitle="Options are stored in the shared preference taxonomy."><form className="grid gap-3 sm:grid-cols-3" onSubmit={create}><input className={input} name="category" placeholder="Category (e.g. field)" required /><input className={input} name="label" placeholder="Display label" required /><input className={input} name="value" placeholder="Stored value" required /><button className={`${button} sm:col-span-3`} disabled={busy}>Add option</button></form></Panel><Panel title="Existing options"><div className="overflow-x-auto"><table className="mt-2 w-full text-left text-sm"><thead><tr className="bg-slate-50"><th className="p-2">Category</th><th className="p-2">Label</th><th className="p-2">Value</th><th className="p-2">Status</th><th className="p-2">Action</th></tr></thead><tbody>{items.map((item) => <tr key={item.id} className="border-t"><td className="p-2">{item.category}</td><td className="p-2">{item.label}</td><td className="p-2">{item.value}</td><td className="p-2">{item.is_active ? 'Active' : 'Inactive'}</td><td className="p-2"><button className={outline} disabled={busy} onClick={() => toggle(item)}>{item.is_active ? 'Deactivate' : 'Activate'}</button></td></tr>)}</tbody></table>{loading && <p className="p-3 text-sm text-slate-500">Loading options…</p>}{!loading && items.length === 0 && <p className="p-3 text-sm text-slate-500">No options found.</p>}</div></Panel></>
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
