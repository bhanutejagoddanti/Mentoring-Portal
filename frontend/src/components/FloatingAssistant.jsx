import { useEffect, useRef, useState } from 'react'
import { input, button } from '../ui'
import { apiRequest, apiMentorRecommendations } from '../api'

const SUGGESTIONS = [
  'Hi',
  'How do I request a mentor?',
  'Where do I submit end-of-term feedback?',
  'How do I schedule a meeting?',
  'How do I raise a help ticket?',
  'What is deep learning?',
  'How do I become an ML engineer?',
  '/find ML engineer mentor',
]

function initials(name = '') {
  return name.split(' ').map((part) => part[0]).slice(0, 2).join('')
}

function expertiseOf(mentor) {
  const ai = mentor.ai_profile || {}
  const seen = new Set()
  const bits = [...(ai.skills || []), ...(ai.mentoring_topics || [])]
    .map((item) => String(item || '').trim())
    .filter((item) => item && !seen.has(item.toLowerCase()) && seen.add(item.toLowerCase()))
    .slice(0, 3)
  return bits.length ? bits.join(' · ') : [mentor.field, mentor.industry].filter(Boolean).join(' · ')
}

// --- lightweight markdown rendering (bold, inline code, links, lists) --------
function renderInline(text, prefix) {
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g
  const nodes = []
  let last = 0
  let match
  let index = 0
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index))
    const token = match[0]
    const key = `${prefix}-${index++}`
    if (token.startsWith('**')) nodes.push(<b key={key}>{token.slice(2, -2)}</b>)
    else if (token.startsWith('`')) nodes.push(<code key={key} className="rounded bg-slate-100 px-1 py-0.5 text-[0.85em] text-slate-800">{token.slice(1, -1)}</code>)
    else {
      const link = token.match(/\[([^\]]+)\]\(([^)]+)\)/)
      nodes.push(<a key={key} href={link[2]} target="_blank" rel="noreferrer" className="font-medium text-indigo-700 underline">{link[1]}</a>)
    }
    last = match.index + token.length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

function RichText({ text }) {
  const blocks = []
  let list = null
  for (const line of String(text || '').split('\n')) {
    const trimmed = line.trim()
    const bullet = trimmed.match(/^[•\-*]\s+(.*)$/)
    const numbered = trimmed.match(/^\d+[.)]\s+(.*)$/)
    if (bullet || numbered) {
      const type = bullet ? 'ul' : 'ol'
      if (!list || list.type !== type) { list = { type, items: [] }; blocks.push(list) }
      list.items.push(bullet ? bullet[1] : numbered[1])
    } else {
      list = null
      blocks.push(trimmed ? { type: 'p', text: trimmed } : { type: 'gap' })
    }
  }
  return (
    <div className="space-y-1">
      {blocks.map((block, i) => {
        if (block.type === 'gap') return <div key={i} className="h-1" />
        if (block.type === 'p') return <p key={i}>{renderInline(block.text, i)}</p>
        const Tag = block.type
        return (
          <Tag key={i} className={block.type === 'ol' ? 'list-decimal space-y-0.5 pl-5' : 'list-disc space-y-0.5 pl-5'}>
            {block.items.map((item, j) => <li key={j}>{renderInline(item, `${i}-${j}`)}</li>)}
          </Tag>
        )
      })}
    </div>
  )
}

function MentorCard({ mentor, onMentor, featured = false }) {
  const reason = mentor.matchReason || mentor.match_explanation || mentor.reason || ''
  return (
    <div className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left ${featured ? 'border-indigo-300 bg-indigo-50/60' : 'border-slate-200 bg-white'}`}>
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-indigo-100 text-xs font-semibold text-indigo-900">{initials(mentor.name)}</span>
      <span className="min-w-0 flex-1">
        <b className="block truncate text-sm">{mentor.name}{featured ? ' · Best match' : ''}</b>
        <span className="block truncate text-xs text-slate-500">{mentor.title || mentor.role}{mentor.field ? ` · ${mentor.field}` : ''}</span>
        {expertiseOf(mentor) && <span className="mt-1 block text-[11px] font-medium text-slate-600">{expertiseOf(mentor)}</span>}
        {reason && <span className="mt-1 block text-[11px] leading-4 text-slate-600">{reason}</span>}
        <button onClick={() => onMentor(mentor)} className="mt-2 inline-flex rounded-lg border border-indigo-200 bg-white px-3 py-1 text-[11px] font-semibold text-indigo-700 transition hover:border-indigo-600 hover:bg-indigo-50">
          View Profile
        </button>
      </span>
    </div>
  )
}

function AssistantChat({ onMentor, onClose }) {
  const welcome = { role: 'assistant', text: 'Hi! I’m your AI Career Assistant. Ask me a question, or type `/find ...` to search for mentors.', suggestions: SUGGESTIONS.slice(0, 4) }
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(false)
  const [phase, setPhase] = useState('')
  const [messages, setMessages] = useState([welcome])
  const feed = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => { inputRef.current?.focus() }, [])

  useEffect(() => {
    const el = feed.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, loading])

  async function sendMessage(value) {
    const message = (value ?? text).trim()
    if (!message || loading) return
    const history = messages.map((m) => ({ role: m.role, text: m.text })).filter((m) => m.text)
    setMessages((current) => [...current, { role: 'student', text: message }])
    setText('')
    setLoading(true)
    setPhase(message.toLowerCase().startsWith('/find') ? 'Finding mentors that fit your goals…' : 'Thinking…')
    try {
      const finding = message.toLowerCase().startsWith('/find')
      const result = finding
        ? await apiMentorRecommendations(message.replace(/^\/find\s*/i, ''), {}, 5)
        : await apiRequest('/mentors/chat', { method: 'POST', body: JSON.stringify({ message, history: history.slice(-8), limit: 5 }) })
      if (finding || result.mode === 'find') {
        const recommendations = (result.items || []).map((item) => ({ ...item.mentor, matchReason: item.match_explanation || item.reason }))
        const matchNote = result.mode === 'keyword'
          ? 'Keyword matching only — the AI embedding service is unavailable right now.'
          : result.mode === 'hybrid'
            ? 'AI similarity ranking, with profile matches filling the remaining slots.'
            : ''
        setMessages((current) => [...current, {
          role: 'assistant',
          text: result.reply || result.message || (recommendations.length ? `Here are ${recommendations.length} mentors that fit “${message.replace(/^\/find\s*/i, '')}”.` : 'No suitable mentor found. Try broadening your question.'),
          mentors: recommendations,
          topExplanation: result.top_explanation || '',
          matchNote,
          mode: 'find',
          suggestions: recommendations.length ? ['/find data science mentor', 'How do I request a mentor?'] : ['/find software engineer mentor', 'How do I request a mentor?'],
        }])
      } else {
        setMessages((current) => [...current, {
          role: 'assistant',
          text: result.reply || 'I’m here to help with career guidance.',
          suggestions: result.suggestions || SUGGESTIONS.slice(1, 4),
        }])
      }
    } catch (error) {
      setMessages((current) => [...current, {
        role: 'assistant',
        text: `Sorry, that didn’t go through (${error.message}). Please try again.`,
        suggestions: ['Try again', 'How do I raise a help ticket?'],
      }])
    } finally {
      setLoading(false)
      setPhase('')
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
      <div className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3">
        <div className="grid size-9 place-items-center rounded-lg bg-indigo-600 text-xs font-semibold text-white">AI</div>
        <div className="min-w-0 flex-1">
          <b className="block text-sm text-slate-900">AI Career Assistant</b>
          <span className="flex items-center gap-1.5 text-[11px] text-slate-500"><span className="size-1.5 rounded-full bg-emerald-500" />Online · career guidance · `/find`</span>
        </div>
        <button type="button" className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-slate-50" onClick={() => { setMessages([welcome]); setText(''); setPhase('') }}>Clear</button>
        <button type="button" aria-label="Close assistant" className="rounded-lg border border-slate-200 px-2 py-1 text-sm text-slate-500 transition hover:bg-slate-50" onClick={onClose}>✕</button>
      </div>

      <div ref={feed} className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-slate-50 p-3.5" aria-live="polite">
        {messages.map((message, index) => (
          message.role === 'student' ? (
            <div key={index} className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl bg-indigo-600 px-3.5 py-2 text-sm text-white shadow-sm">{message.text}</div>
            </div>
          ) : (
            <div key={index} className="flex justify-start">
              <div className="max-w-[95%]">
                <span className="mb-1 block text-[11px] text-slate-500">Career Assistant</span>
                <div className="rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm leading-6 text-slate-700 shadow-sm">
                  <RichText text={message.text} />
                  {message.mode === 'find' && message.topExplanation && (
                    <div className="mt-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3">
                      <b className="block text-xs font-semibold text-indigo-900">Our top recommendation</b>
                      <p className="mt-1 text-xs leading-5 text-indigo-950">{message.topExplanation}</p>
                    </div>
                  )}
                  {message.mentors?.length > 0 && (
                    <div className="mt-3 grid gap-2">
                      {message.mentors.map((mentor, i) => <MentorCard key={`${mentor.id}-${i}`} mentor={mentor} onMentor={onMentor} featured={i === 0} />)}
                    </div>
                  )}
                  {message.matchNote && <p className="mt-2 text-[11px] text-slate-400">{message.matchNote}</p>}
                </div>
                {message.suggestions?.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {message.suggestions.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => sendMessage(suggestion)}
                        className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 transition hover:border-indigo-300 hover:text-indigo-800"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )
        ))}
        {loading && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="flex gap-1">
              {[0, 150, 300].map((delay) => <span key={delay} className="size-1.5 animate-bounce rounded-full bg-indigo-400" style={{ animationDelay: `${delay}ms` }} />)}
            </span>
            {phase || 'Thinking…'}
          </div>
        )}
      </div>

      <form className="border-t border-slate-200 bg-white p-3" onSubmit={(event) => { event.preventDefault(); sendMessage() }}>
        <div className="flex gap-2">
          <input ref={inputRef} className={input} value={text} onChange={(event) => setText(event.target.value)} placeholder="Ask a career question or type `/find ...`" aria-label="Message to Career Assistant" />
          <button className={button} type="submit" disabled={!text.trim() || loading}>Send</button>
        </div>
        <p className="mt-1.5 text-[10px] text-slate-400">Career chat · portal help · `/find` mentor search</p>
      </form>
    </div>
  )
}

function SparkleIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
      <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" />
    </svg>
  )
}

export default function FloatingAssistant({ onMentor }) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return undefined
    function onKey(event) { if (event.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      {open && (
        <div
          className="fixed inset-x-3 bottom-24 z-40 h-[min(72vh,600px)] sm:inset-x-auto sm:right-5 sm:w-[400px]"
          role="dialog"
          aria-modal="false"
          aria-label="AI Career Assistant"
        >
          <AssistantChat
            onClose={() => setOpen(false)}
            onMentor={(mentor) => { setOpen(false); onMentor?.(mentor) }}
          />
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? 'Close AI assistant' : 'Open AI assistant'}
        aria-expanded={open}
        className="fixed bottom-5 right-5 z-40 grid size-14 place-items-center rounded-full bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-900/30 transition hover:scale-105 hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:ring-offset-2"
      >
        {open ? <span className="text-lg">✕</span> : <SparkleIcon />}
      </button>
    </>
  )
}
