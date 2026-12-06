import { useEffect, useState } from 'react'
import { apiUserProfile } from '../api'
import { button, outline } from '../ui'

const ROLE_LABELS = { student: 'Student', mentor: 'Mentor', admin: 'Admin' }
const ROLE_STYLES = {
  student: 'bg-blue-50 text-blue-700 border-blue-200',
  mentor: 'bg-green-50 text-green-700 border-green-200',
  admin: 'bg-purple-50 text-purple-700 border-purple-200',
}

export function roleLabel(role) {
  return ROLE_LABELS[String(role || '').toLowerCase()] || 'Member'
}

export function RoleBadge({ role }) {
  const style = ROLE_STYLES[String(role || '').toLowerCase()] || 'bg-slate-100 text-slate-600 border-slate-200'
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${style}`}>{roleLabel(role)}</span>
}

function initials(name = '') {
  return String(name)
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() || '?'
}

export default function UserProfileModal({ userId, fallbackName = '', fallbackRole = '', onClose, onMessage }) {
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    if (!userId) {
      setLoading(false)
      setError('This user has no account id.')
      return () => { active = false }
    }
    apiUserProfile(userId)
      .then((result) => { if (active) setProfile(result?.profile || null) })
      .catch((err) => { if (active) setError(err.message || 'Unable to load profile') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [userId])

  const name = profile?.name || fallbackName || 'User'
  const role = profile?.role || fallbackRole
  const mentor = profile?.mentor_profile || {}
  const student = profile?.student_profile || {}
  const admin = profile?.admin_profile || {}
  const bio = mentor.bio || mentor.background || ''

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-slate-950/50 p-4 animate-fade-in" role="dialog" aria-modal="true" aria-label={`${name} profile`}>
      <section className="w-full max-w-md rounded-2xl bg-white p-6 shadow-card">
        <div className="mb-3 flex items-start gap-3">
          <div className="grid size-12 shrink-0 place-items-center rounded-full bg-indigo-600 text-sm font-bold text-white">
            {initials(name)}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-lg font-semibold text-slate-900">{name}</h3>
            <div className="mt-1 flex items-center gap-2">
              <RoleBadge role={role} />
              {mentor.title && <span className="truncate text-xs text-slate-500">{mentor.title}</span>}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close profile" className="rounded-lg border border-slate-200 px-3 py-1 text-sm text-slate-600 hover:bg-slate-50">✕</button>
        </div>

        {loading && <p className="py-6 text-sm text-slate-500">Loading profile…</p>}
        {error && <p role="alert" className="py-3 text-sm text-rose-700">{error}</p>}
        {!loading && !error && (
          <div className="grid gap-3 text-sm text-slate-600">
            {mentor.industry || mentor.field || mentor.mode ? (
              <div className="flex flex-wrap gap-1.5">
                {mentor.field && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{mentor.field}</span>}
                {mentor.industry && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{mentor.industry}</span>}
                {mentor.mode && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{mentor.mode}</span>}
                {mentor.hours && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{mentor.hours}/week</span>}
              </div>
            ) : null}
            {bio && <p className="whitespace-pre-wrap leading-6">{bio}</p>}
            {profile?.expertise?.length > 0 && (
              <div>
                <b className="text-xs uppercase tracking-wide text-slate-500">Expertise</b>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {profile.expertise.map((item, index) => (
                    <span key={`${item.skill}-${index}`} className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800">
                      {item.skill}{item.years ? ` · ${item.years}y` : ''}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {student.program || student.level ? (
              <p>{[student.program, student.level].filter(Boolean).join(' · ')}</p>
            ) : null}
            {admin.department && <p>Department: {admin.department}</p>}
            {mentor.linkedin && (
              <a className="text-sm font-medium text-indigo-700 underline" href={mentor.linkedin} target="_blank" rel="noreferrer">
                LinkedIn profile
              </a>
            )}
            {!bio && !mentor.linkedin && !student.program && !admin.department && <p className="text-slate-500">No additional profile details have been added yet.</p>}
          </div>
        )}

        <div className="mt-5 flex gap-2">
          {onMessage && userId && (
            <button type="button" className={button} onClick={() => onMessage({ user_id: userId, name, role })}>
              Message
            </button>
          )}
          <button type="button" className={outline} onClick={onClose}>Close</button>
        </div>
      </section>
    </div>
  )
}
