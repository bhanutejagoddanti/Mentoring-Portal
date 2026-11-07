import { useState } from 'react'
import { button, input } from '../ui'

export default function Inbox({ user, data, onSend, onAddTask, onCompleteTask }) {
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState('')
  const accepted = data.requests.filter(
    (item) =>
      item.status === 'Accepted' && (user.role === 'student' ? item.student === user.name : item.mentor === user.name),
  )
  const peers = [...new Set(accepted.map((item) => (user.role === 'student' ? item.mentor : item.student)))]
  const peer = peers.includes(selected) ? selected : ''
  const student = user.role === 'student' ? user.name : peer
  const messages = data.messages.filter(
    (item) => (item.from === user.name && item.to === peer) || (item.from === peer && item.to === user.name),
  )
  const tasks = data.tasks.filter(
    (item) =>
      item.student === student && (!item.mentor || item.mentor === (user.role === 'student' ? peer : user.name)),
  )

  return (
    <div className="fixed bottom-4 right-4 z-40">
      {open && (
        <section className="mb-3 flex h-[min(520px,calc(100vh-6rem))] w-[min(370px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <header className="flex items-center justify-between bg-[#173746] px-4 py-3 text-white">
            <div>
              <b className="block text-sm">Inbox</b>
              <span className="text-xs text-slate-300">{peers.length} active chats</span>
            </div>
            <button aria-label="Close inbox" className="px-2 text-xl" onClick={() => setOpen(false)}>
              ×
            </button>
          </header>
          {peer ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center gap-2 border-b px-3 py-2">
                <button aria-label="Back to inbox" className="px-2" onClick={() => setSelected('')}>
                  ←
                </button>
                <b className="text-sm">{peer}</b>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                <div className="grid gap-2">
                  {messages.map((item, index) => (
                    <div
                      key={`${item.date}-${index}`}
                      className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${item.from === user.name ? 'ml-auto bg-emerald-800 text-white' : 'bg-slate-100'}`}
                    >
                      <p>{item.text}</p>
                      <span className="mt-1 block text-[10px] opacity-70">{item.date}</span>
                    </div>
                  ))}
                  {!messages.length && <p className="text-sm text-slate-500">Start a conversation.</p>}
                </div>
                <div className="mt-4 border-t pt-3">
                  <b className="text-sm">Tasks</b>
                  {tasks.length ? (
                    <div className="mt-2 grid gap-2">
                      {tasks.map((item) => (
                        <label key={item.id} className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={item.done}
                            disabled={user.role !== 'student'}
                            onChange={() => onCompleteTask(item.id)}
                          />
                          <span className={item.done ? 'text-slate-400 line-through' : ''}>{item.title}</span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 text-xs text-slate-500">No tasks.</p>
                  )}
                  {user.role === 'mentor' && (
                    <form className="mt-2 flex gap-2" onSubmit={(event) => onAddTask(event, peer)}>
                      <input className={input} name="task" placeholder="Assign a task" required />
                      <button className={button}>Add</button>
                    </form>
                  )}
                </div>
              </div>
              <form className="flex gap-2 border-t p-3" onSubmit={(event) => onSend(event, peer)}>
                <input className={input} name="message" placeholder="Message" required />
                <button className={button}>Send</button>
              </form>
            </div>
          ) : peers.length ? (
            <div className="grid content-start gap-1 overflow-y-auto p-2">
              {peers.map((name) => {
                const last = [...data.messages]
                  .reverse()
                  .find(
                    (item) =>
                      (item.from === user.name && item.to === name) || (item.from === name && item.to === user.name),
                  )
                return (
                  <button
                    key={name}
                    className="rounded-lg p-3 text-left hover:bg-slate-50"
                    onClick={() => setSelected(name)}
                  >
                    <b className="block text-sm">{name}</b>
                    <span className="mt-1 block truncate text-xs text-slate-500">
                      {last?.text || 'Open conversation'}
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            <p className="m-auto px-5 text-center text-sm text-slate-500">No active conversations.</p>
          )}
        </section>
      )}
      <button
        aria-expanded={open}
        className={`${button} ml-auto flex items-center gap-2 rounded-full shadow-lg`}
        onClick={() => setOpen(!open)}
      >
        <svg
          aria-hidden="true"
          className="size-5"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M7 8h10M7 12h6m-9 9 3-4H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-7l-4 4Z"
          />
        </svg>
        Inbox <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs">{peers.length}</span>
      </button>
    </div>
  )
}
