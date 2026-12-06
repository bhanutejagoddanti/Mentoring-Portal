import { useState } from 'react'
import { input, button, outline } from '../ui'
import { formatLocal, StatusChip } from './MeetingCard'

const DURATION = (session) => {
  const start = new Date(session.start_time)
  const end = new Date(session.end_time)
  const minutes = Math.round((end - start) / 60000)
  return Number.isFinite(minutes) && minutes > 0 ? minutes : 15
}

export default function SessionProposalCard({ session, currentUserId, busy, onRespond, onConvert }) {
  const [rescheduling, setRescheduling] = useState(false)
  const [newStart, setNewStart] = useState('')
  const [goal, setGoal] = useState('')
  const status = String(session.status || 'pending')
  const start = new Date(session.start_time)
  const end = new Date(session.end_time)
  const now = Date.now()
  const isProposer = String(session.proposed_by || '') === String(currentUserId || '')
  const live = status === 'confirmed' && now >= start.getTime() && now <= end.getTime()
  const joinable = status === 'confirmed' && session.meet_link && now >= start.getTime() - 10 * 60000
  const minutes = DURATION(session)

  return (
    <div className="mt-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 text-left">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className="text-xs text-indigo-950">Quick call · {minutes} min</b>
        <span className="flex items-center gap-2">
          <StatusChip status={status} />
          {live && <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white"><span className="size-1.5 animate-pulse rounded-full bg-white" />LIVE</span>}
        </span>
      </div>
      <p className="mt-1 text-xs text-slate-700">{formatLocal(start)} – {formatLocal(end)} <span className="text-slate-400">(your time)</span></p>
      {session.agenda && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{session.agenda}</p>}
      {session.proposer_name && <p className="mt-1 text-[10px] text-slate-500">Proposed by {session.proposer_name}</p>}

      {status === 'pending' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {isProposer ? (
            <>
              <span className="text-[11px] text-amber-700">Awaiting confirmation</span>
              <button className={outline} disabled={busy} onClick={() => onRespond('cancel')}>Cancel</button>
            </>
          ) : (
            <>
              <button className={button} disabled={busy} onClick={() => onRespond('accept')}>Accept</button>
              <button className={outline} disabled={busy} onClick={() => setRescheduling((value) => !value)}>Reschedule</button>
              <button className={outline} disabled={busy} onClick={() => onRespond('decline')}>Decline</button>
            </>
          )}
        </div>
      )}

      {status === 'confirmed' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {session.meet_link ? (
            joinable
              ? <a className={button} href={session.meet_link} target="_blank" rel="noreferrer">Join Google Meet</a>
              : <span className={`${outline} cursor-not-allowed opacity-60`}>Join opens 10 min before</span>
          ) : <span className="text-[11px] text-amber-700">No Meet link yet</span>}
          <button className={outline} disabled={busy} onClick={() => setRescheduling((value) => !value)}>Reschedule</button>
          <button className={outline} disabled={busy} onClick={() => onRespond('cancel')}>Cancel</button>
          {now > end.getTime() && <button className={outline} disabled={busy} onClick={() => onRespond('complete')}>Mark completed</button>}
        </div>
      )}

      {rescheduling && status !== 'cancelled' && status !== 'declined' && status !== 'completed' && (
        <form className="mt-2 flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); if (newStart) onRespond('reschedule', { new_start_time: new Date(newStart).toISOString() }) }}>
          <input className={`${input} max-w-xs`} type="datetime-local" value={newStart} onChange={(event) => setNewStart(event.target.value)} required aria-label="New quick call time" />
          <button className={button} disabled={busy}>Propose time</button>
        </form>
      )}

      {status === 'completed' && onConvert && (
        <form className="mt-2 grid gap-2 border-t border-indigo-200 pt-2" onSubmit={(event) => { event.preventDefault(); if (goal.trim()) onConvert(goal.trim()) }}>
          <span className="text-[11px] font-medium text-indigo-900">Turn this into a formal mentorship</span>
          <input className={input} value={goal} onChange={(event) => setGoal(event.target.value)} placeholder="What do you want to work on this term?" maxLength={500} />
          <button className={`${outline} justify-self-start`} disabled={busy || !goal.trim()}>Request mentorship</button>
        </form>
      )}
    </div>
  )
}
