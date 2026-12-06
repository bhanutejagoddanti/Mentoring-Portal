import { useEffect, useState } from 'react'
import { apiAdminUserProfile } from '../api'
import { RoleBadge } from './UserProfileModal'
import { button, outline, input, Chip, Panel } from '../ui'

function fmt(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function Field({ label, children }) {
  return <div className="grid gap-0.5"><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</span><span className="text-sm text-slate-700">{children || '—'}</span></div>
}

function Link({ href, children }) {
  if (!href) return null
  const url = /^https?:\/\//i.test(href) ? href : null
  return url
    ? <a className="text-sm font-medium text-indigo-700 underline" href={url} target="_blank" rel="noreferrer">{children || url}</a>
    : <span className="break-all text-sm text-slate-600">{children || href}</span>
}

export function RejectMentorModal({ name, busy, error, onCancel, onSubmit }) {
  const [comment, setComment] = useState('')
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-label="Reject mentor">
      <form className="w-full max-w-md rounded-2xl bg-white p-6 shadow-card" onSubmit={(event) => { event.preventDefault(); if (comment.trim().length >= 10) onSubmit(comment.trim()) }}>
        <h2 className="text-lg font-semibold text-slate-900">Reject {name || 'mentor'}?</h2>
        <p className="mt-1 text-sm text-slate-500">The applicant is notified with your feedback. A comment of at least 10 characters is required.</p>
        <textarea
          className={`${input} mt-3`}
          rows={4}
          minLength={10}
          required
          autoFocus
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          placeholder="Reason for rejection (at least 10 characters)"
          maxLength={2000}
        />
        <p className="mt-1 text-xs text-slate-400">{comment.trim().length} / 10 minimum</p>
        {error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={outline} onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="inline-flex items-center justify-center rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50" disabled={busy || comment.trim().length < 10}>
            {busy ? 'Rejecting…' : 'Reject mentor'}
          </button>
        </div>
      </form>
    </div>
  )
}

export default function UserProfileDrawer({ userId, onClose, onReview }) {
  const [detail, setDetail] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [rejecting, setRejecting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reviewError, setReviewError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    apiAdminUserProfile(userId)
      .then((result) => { if (active) setDetail(result) })
      .catch((err) => { if (active) setError(err.message || 'Unable to load this profile') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [userId])

  const user = detail?.user || {}
  const mentor = detail?.mentor_profile || {}
  const student = detail?.student_profile || {}
  const admin = detail?.admin_profile || {}
  const canReview = Boolean(onReview) && user.role === 'mentor' && !user.approved

  async function review(action, comment) {
    setBusy(true)
    setReviewError('')
    try {
      await onReview(userId, action, comment)
      setNotice(action === 'approve' ? 'Mentor approved.' : 'Mentor rejected.')
      setRejecting(false)
      onClose?.()
    } catch (err) {
      setReviewError(err.message || 'The review could not be saved')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose?.() }}>
      <aside className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" role="dialog" aria-modal="true" aria-label="Profile inspection">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-slate-900">{user.name || 'Profile'}</h2>
            <p className="truncate text-xs text-slate-500">{user.email || ''}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <RoleBadge role={user.role} />
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${user.active ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>{user.active ? 'Active' : 'Inactive'}</span>
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${user.approved ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>{user.approved ? 'Approved' : (mentor.approval_status === 'rejected' ? 'Rejected' : 'Pending approval')}</span>
            </div>
          </div>
          <button type="button" className="rounded-lg border border-slate-200 px-3 py-1 text-sm text-slate-600 hover:bg-slate-50" onClick={onClose} aria-label="Close profile">✕</button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading && <p className="py-8 text-sm text-slate-500">Loading profile…</p>}
          {error && <p role="alert" className="py-4 text-sm text-rose-700">{error}</p>}
          {notice && <p className="mb-3 rounded-lg bg-emerald-50 p-2 text-sm text-emerald-800">{notice}</p>}
          {detail && (
            <div className="grid gap-5">
              <section className="grid gap-2 sm:grid-cols-2">
                <Field label="Account role">{user.role}</Field>
                <Field label="Phone">{user.phone}</Field>
                <Field label="Joined">{fmt(user.created_at)}</Field>
                <Field label="Last updated">{fmt(user.updated_at)}</Field>
              </section>

              {user.role === 'mentor' && (
                <section className="grid gap-2">
                  <h3 className="text-sm font-semibold text-slate-800">Mentor profile</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Field label="Title">{mentor.title}</Field>
                    <Field label="Field">{mentor.field}</Field>
                    <Field label="Industry">{mentor.industry}</Field>
                    <Field label="Mode">{mentor.mode}</Field>
                    <Field label="Weekly hours">{mentor.hours}</Field>
                    <Field label="Approval status">{mentor.approval_status || (user.approved ? 'approved' : 'pending')}</Field>
                    <Field label="Reviewed by">{mentor.reviewed_by}</Field>
                    <Field label="Reviewed at">{fmt(mentor.reviewed_at)}</Field>
                  </div>
                  {mentor.rejection_comment && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><b>Rejection comment:</b> {mentor.rejection_comment}</div>}
                  {(mentor.bio || mentor.background) && <div><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Bio</span><p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{mentor.bio || mentor.background}</p></div>}
                  <div className="flex flex-wrap gap-3">
                    {mentor.linkedin && <Link href={mentor.linkedin}>LinkedIn</Link>}
                    {mentor.github_url && <Link href={mentor.github_url}>GitHub</Link>}
                  </div>
                  {detail.capacity && (
                    <div>
                      <div className="flex items-center justify-between text-xs text-slate-600"><span>Capacity</span><b>{detail.capacity.active_mentees} / {detail.capacity.max}</b></div>
                      <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.min(100, Math.round((detail.capacity.active_mentees / Math.max(1, detail.capacity.max)) * 100))}%` }} /></div>
                    </div>
                  )}
                </section>
              )}

              {user.role === 'student' && (
                <section className="grid gap-2">
                  <h3 className="text-sm font-semibold text-slate-800">Student profile</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Field label="Program">{student.program}</Field>
                    <Field label="Level">{student.level}</Field>
                    <Field label="CGPA">{student.cgpa ?? '—'}</Field>
                  </div>
                  {student.goals && <div><span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Career goals</span><p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{student.goals}</p></div>}
                  {student.interests?.length > 0 && <div className="flex flex-wrap gap-1">{student.interests.map((item) => <Chip key={item}>{item}</Chip>)}</div>}
                </section>
              )}

              {user.role === 'admin' && (
                <section className="grid gap-2">
                  <h3 className="text-sm font-semibold text-slate-800">Administrator</h3>
                  <Field label="Department">{admin.department}</Field>
                </section>
              )}

              {detail.expertise?.length > 0 && (
                <section>
                  <h3 className="text-sm font-semibold text-slate-800">Expertise</h3>
                  <div className="mt-1 flex flex-wrap gap-1">{detail.expertise.map((item, index) => <Chip key={`${item.skill}-${index}`}>{item.skill}{item.years ? ` · ${item.years}y` : ''}</Chip>)}</div>
                </section>
              )}

              {detail.credentials?.length > 0 && (
                <section>
                  <h3 className="text-sm font-semibold text-slate-800">Credentials &amp; documents</h3>
                  <ul className="mt-1 grid gap-1 text-sm text-slate-700">
                    {detail.credentials.map((item) => <li key={item.id} className="flex items-center justify-between gap-2 border-b border-slate-100 py-1"><span>{item.title}{item.issuer ? ` · ${item.issuer}` : ''}{item.year ? ` (${item.year})` : ''}</span><span className="flex items-center gap-2"><span className="text-[10px] text-slate-400">{item.verified ? 'verified' : 'unverified'}</span><Link href={item.document_url}>Document</Link></span></li>)}
                  </ul>
                </section>
              )}

              <section>
                <h3 className="text-sm font-semibold text-slate-800">Activity</h3>
                <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {Object.entries(detail.activity || {}).map(([key, value]) => (
                    <div key={key} className="rounded-lg border border-slate-200 p-2 text-center">
                      <b className="block text-lg text-slate-900">{value}</b>
                      <span className="text-[10px] uppercase tracking-wide text-slate-400">{key.replaceAll('_', ' ')}</span>
                    </div>
                  ))}
                </div>
              </section>

              <section>
                <h3 className="text-sm font-semibold text-slate-800">Approval history</h3>
                {detail.approval_history?.length ? (
                  <ul className="mt-1 grid gap-1 text-xs text-slate-600">
                    {detail.approval_history.map((item) => (
                      <li key={item.id} className="border-b border-slate-100 py-1"><b>{item.action}</b> · {fmt(item.created_at)} · {item.actor?.name || item.actor_id || 'system'}</li>
                    ))}
                  </ul>
                ) : <p className="mt-1 text-xs text-slate-400">No recorded approval events.</p>}
              </section>
            </div>
          )}
        </div>

        {canReview && (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
            {reviewError && <span role="alert" className="mr-auto text-sm text-rose-700">{reviewError}</span>}
            <button type="button" className={outline} onClick={() => { setReviewError(''); setRejecting(true) }} disabled={busy}>Reject with comment</button>
            <button type="button" className={button} onClick={() => review('approve')} disabled={busy}>{busy ? 'Saving…' : 'Approve mentor'}</button>
          </footer>
        )}
      </aside>
      {rejecting && (
        <RejectMentorModal
          name={user.name}
          busy={busy}
          error={reviewError}
          onCancel={() => setRejecting(false)}
          onSubmit={(comment) => review('reject', comment)}
        />
      )}
    </div>
  )
}
