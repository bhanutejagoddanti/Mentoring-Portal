import { useState } from 'react'
import { Panel, input, button } from '../ui'

const prompts = [
  'I want to work in machine learning',
  'I am exploring product roles',
  'I am considering higher studies',
]

function getMatches(query, mentors) {
  const words = query
    .toLowerCase()
    .split(' ')
    .filter((word) => word.length > 2)
  return mentors
    .filter((mentor) => {
      const details = `${mentor.field} ${mentor.industry} ${mentor.role} ${mentor.title} ${mentor.bio}`.toLowerCase()
      return words.some((word) => details.includes(word))
    })
    .slice(0, 2)
}

export default function RecommendationChat({ mentors, onMentor }) {
  const [text, setText] = useState('')
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: 'What kind of career guidance are you looking for?',
    },
  ])

  function sendMessage(value) {
    const message = value.trim()
    if (!message) return

    const recommendations = getMatches(message, mentors)
    setMessages((current) => [
      ...current,
      { role: 'student', text: message },
      {
        role: 'assistant',
        text: recommendations.length ? 'These mentors may fit your interests.' : 'No match yet. Try another question.',
        mentors: recommendations,
      },
    ])
    setText('')
  }

  function submit(event) {
    event.preventDefault()
    sendMessage(text)
  }

  return (
    <Panel title="AI Mentor Finder">
      <div className="overflow-hidden rounded-xl border border-slate-200">
        <div className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3">
          <div className="grid size-9 place-items-center rounded-lg bg-emerald-800 text-xs font-semibold text-white">
            AI
          </div>
          <div>
            <b className="block text-sm">Mentor recommendations</b>
            <span className="text-xs text-slate-500">Career guidance</span>
          </div>
          <span className="ml-auto size-2 rounded-full bg-emerald-500" />
        </div>

        <div className="max-h-[420px] min-h-64 space-y-4 overflow-y-auto bg-slate-50 p-4" aria-live="polite">
          {messages.map((message, index) => (
            <div key={index} className={`flex ${message.role === 'student' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[92%] ${message.role === 'student' ? 'text-right' : ''}`}>
                <span className="mb-1 block text-[11px] text-slate-500">
                  {message.role === 'student' ? 'You' : 'Mentor Finder'}
                </span>
                <p
                  className={`inline-block rounded-xl px-3 py-2 text-left text-sm leading-5 ${message.role === 'student' ? 'bg-emerald-800 text-white' : 'border border-slate-200 bg-white text-slate-700'}`}
                >
                  {message.text}
                </p>
                {message.mentors?.length > 0 && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {message.mentors.map((mentor) => (
                      <button
                        key={mentor.id}
                        onClick={() => onMentor(mentor)}
                        className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 text-left hover:border-emerald-600 hover:bg-emerald-50"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-emerald-100 text-xs font-semibold text-emerald-900">
                          {mentor.name
                            .split(' ')
                            .map((part) => part[0])
                            .slice(0, 2)
                            .join('')}
                        </span>
                        <span className="min-w-0 flex-1">
                          <b className="block truncate text-sm">{mentor.name}</b>
                          <span className="block truncate text-xs text-slate-500">
                            {mentor.title} · {mentor.field}
                          </span>
                        </span>
                        <span className="text-xs text-emerald-800">View</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-slate-200 bg-white p-3">
          {messages.length === 1 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {prompts.map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => sendMessage(prompt)}
                  className="rounded-full border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:border-emerald-600 hover:text-emerald-800"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}
          <form onSubmit={submit} className="flex gap-2">
            <input
              className={input}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Type a message"
              aria-label="Message to mentor finder"
            />
            <button className={button} type="submit" disabled={!text.trim()}>
              Send
            </button>
          </form>
        </div>
      </div>
    </Panel>
  )
}
