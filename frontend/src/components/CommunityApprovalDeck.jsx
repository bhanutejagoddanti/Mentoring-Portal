import { useEffect, useRef, useState } from 'react'
import { input, outline } from '../ui'

const STATUS_META = {
  Pending: {
    pill: 'border-amber-200 bg-amber-50 text-amber-800',
    header: 'from-amber-50/80 to-white',
    dot: 'bg-amber-400',
  },
  Approved: {
    pill: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    header: 'from-emerald-50/80 to-white',
    dot: 'bg-emerald-500',
  },
  Rejected: {
    pill: 'border-rose-200 bg-rose-50 text-rose-700',
    header: 'from-rose-50/80 to-white',
    dot: 'bg-rose-500',
  },
  'Requested Changes': {
    pill: 'border-sky-200 bg-sky-50 text-sky-700',
    header: 'from-sky-50/80 to-white',
    dot: 'bg-sky-500',
  },
}

function meta(status) {
  return STATUS_META[status] || STATUS_META.Pending
}

function StatusPill({ status = 'Pending' }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${meta(status).pill}`}>
      <span className={`size-1.5 rounded-full ${meta(status).dot}`} />
      {status}
    </span>
  )
}

function Meta({ label, value }) {
  if (!value) return null
  return (
    <div className="flex items-start justify-between gap-2 border-b border-slate-100 py-1 text-[11px] last:border-0">
      <dt className="shrink-0 font-medium uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="min-w-0 break-words text-right text-slate-700">{value}</dd>
    </div>
  )
}

function Notice({ tone, title, children }) {
  const tones = {
    rose: 'border-rose-200 bg-rose-50 text-rose-800',
    amber: 'border-amber-200 bg-amber-50 text-amber-900',
    sky: 'border-sky-200 bg-sky-50 text-sky-800',
  }
  return (
    <div className={`rounded-lg border px-3 py-2 text-xs ${tones[tone] || tones.amber}`}>
      <b className="block">{title}</b>
      <span className="mt-0.5 block whitespace-pre-wrap">{children}</span>
    </div>
  )
}

export default function CommunityApprovalDeck({
  requests = [], loading, error, onRefresh,
  moderators = {}, onModeratorsChange, notes = {}, onNoteChange,
  reviewingId, onDecision,
}) {
  const total = requests.length
  const [index, setIndex] = useState(0)
  const touchStart = useRef(null)

  useEffect(() => {
    setIndex((current) => Math.min(current, Math.max(0, total - 1)))
  }, [total])

  function goTo(next) {
    setIndex(Math.max(0, Math.min(total - 1, next)))
  }

  function onTouchStart(event) {
    touchStart.current = event.touches?.[0]?.clientX ?? null
  }

  function onTouchEnd(event) {
    if (touchStart.current == null) return
    const delta = (event.changedTouches?.[0]?.clientX ?? touchStart.current) - touchStart.current
    touchStart.current = null
    if (Math.abs(delta) < 40) return
    goTo(delta < 0 ? index + 1 : index - 1)
  }

  const counts = requests.reduce((acc, item) => { const key = item.status || 'Pending'; acc[key] = (acc[key] || 0) + 1; return acc }, {})

  if (loading) return <p className="text-sm text-slate-500">Loading community requests…</p>
  if (error) return (
    <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
      <p role="alert" className="text-sm text-rose-700">{error}</p>
      <button type="button" className={`${outline} mt-2`} onClick={onRefresh}>Refresh requests</button>
    </div>
  )
  if (!total) return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/50 px-6 py-12 text-center">
      <p className="text-sm font-medium text-slate-600">No community requests to review</p>
      <p className="mt-1 text-xs text-slate-400">New requests from students and mentors will appear here as a review deck.</p>
    </div>
  )

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="Community request cards"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') { event.preventDefault(); goTo(index + 1) }
        if (event.key === 'ArrowLeft') { event.preventDefault(); goTo(index - 1) }
      }}
      className="rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
          {Object.entries(counts).map(([status, count]) => (
            <span key={status} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium ${meta(status).pill}`}>
              <span className={`size-1.5 rounded-full ${meta(status).dot}`} />{status} · {count}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <span className="mr-1 text-xs font-semibold tabular-nums text-slate-500">{index + 1} / {total}</span>
          <button type="button" className="grid size-8 place-items-center rounded-lg border border-slate-300 bg-white text-slate-600 transition hover:bg-slate-50 disabled:opacity-40" onClick={() => goTo(index - 1)} disabled={index === 0} aria-label="Previous request">‹</button>
          <button type="button" className="grid size-8 place-items-center rounded-lg border border-slate-300 bg-white text-slate-600 transition hover:bg-slate-50 disabled:opacity-40" onClick={() => goTo(index + 1)} disabled={index >= total - 1} aria-label="Next request">›</button>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className="flex transition-transform duration-300 ease-out" style={{ transform: `translateX(-${index * 100}%)` }}>
          {requests.map((req, i) => {
            const status = req.status || 'Pending'
            const pending = status === 'Pending'
            return (
              <article
                key={req.id}
                aria-hidden={i !== index}
                className="flex h-[320px] w-full shrink-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
              >
                <header className={`border-b border-slate-200 bg-gradient-to-r px-4 py-3 ${meta(status).header}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-slate-900">{req.community_name}</h3>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {req.requester_name || 'Unknown requester'} · {req.category || 'General'} · {new Date(req.created_at || Date.now()).toLocaleDateString()}
                      </p>
                    </div>
                    <StatusPill status={status} />
                  </div>
                </header>

                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-2.5 [scrollbar-width:thin]">
                  <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Description</span>
                    <p className="mt-0.5 whitespace-pre-wrap text-xs leading-5 text-slate-700">{req.description || 'No description provided.'}</p>
                  </div>
                  <dl className="grid gap-0">
                    <Meta label="Purpose" value={req.purpose} />
                    <Meta label="Audience" value={req.target_audience} />
                    <Meta label="Type" value={req.community_type} />
                    <Meta label="Visibility" value={req.visibility} />
                    <Meta label="Reason" value={req.reason} />
                    <Meta label="Supporting" value={req.supporting_info} />
                  </dl>
                  {req.rejection_reason && <Notice tone="rose" title="Rejected">{req.rejection_reason}</Notice>}
                  {req.moderation_note && <Notice tone="amber" title="Changes requested">{req.moderation_note}</Notice>}
                  {req.reviewed_by && <p className="text-[10px] text-slate-500">Reviewed by {req.reviewed_by}{req.reviewed_at ? ` · ${new Date(req.reviewed_at).toLocaleString()}` : ''}</p>}

                  {pending && (
                    <details className="rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2">
                      <summary className="cursor-pointer text-[11px] font-semibold text-slate-600">Review options · moderators &amp; note</summary>
                      <div className="mt-2 grid gap-2">
                        <input className={`${input} text-xs`} value={moderators[req.id] || ''} onChange={(event) => onModeratorsChange?.(req.id, event.target.value)} placeholder="Moderator user UUIDs (optional)" aria-label="Moderator user IDs" />
                        <textarea className={`${input} text-xs`} rows={2} maxLength={2000} value={notes[req.id] || ''} onChange={(event) => onNoteChange?.(req.id, event.target.value)} placeholder="Decision note (required to reject / request changes)" aria-label="Decision note" />
                      </div>
                    </details>
                  )}
                </div>

                {pending && (
                  <footer className="flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-200 bg-white px-3 py-2">
                    <button type="button" className="inline-flex h-7 items-center justify-center rounded-lg border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50" disabled={reviewingId !== null} onClick={() => onDecision?.(req, 'request-changes')}>Changes</button>
                    <button type="button" className="inline-flex h-7 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-2 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50" disabled={reviewingId !== null} onClick={() => onDecision?.(req, 'rejected')}>Reject</button>
                    <button type="button" className="inline-flex h-7 items-center justify-center rounded-lg bg-indigo-600 px-2.5 text-[11px] font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50" disabled={reviewingId !== null} onClick={() => onDecision?.(req, 'approved')}>{reviewingId === req.id ? 'Saving…' : 'Approve'}</button>
                  </footer>
                )}
              </article>
            )
          })}
        </div>
      </div>

      {total > 1 && total <= 12 && (
        <div className="mt-3 flex items-center justify-center gap-1.5">
          {requests.map((req, i) => (
            <button
              key={req.id}
              type="button"
              onClick={() => goTo(i)}
              aria-label={`Go to request ${i + 1}`}
              className={`h-1.5 rounded-full transition-all ${i === index ? 'w-6 bg-indigo-500' : 'w-1.5 bg-slate-300 hover:bg-slate-400'}`}
            />
          ))}
        </div>
      )}
    </div>
  )
}
