import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bot, Box, MapPin, RotateCcw, Send, Sparkles, User as UserIcon } from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { BookCover } from '../components/BookCover'
import { BookDetailModal } from '../components/BookDetailModal'
import type { Book } from '../types'

interface Message {
  role: 'user' | 'assistant'
  text: string
  agent?: string
  powered_by?: string
  actions?: { label: string; to: string }[]
  books?: Book[]
}

const WELCOME_MSG: Message = {
  role: 'assistant',
  agent: 'Library Director',
  text: "Hello! I'm the PVPSIT Smart Library Concierge (Multi-Agent Router: Catalog · Circulation · Membership · Reference). Ask me naturally to recommend exam books, locate any rack, find research papers, check your fines, or calculate EasyPrint cost.",
}

const SUGGESTIONS = [
  'I have an exam tomorrow for Python, recommend books',
  'Show my borrowed books and fines',
  'Are quiet zone seats free right now?',
  'What books are in Rack 6?',
  'Research papers on Deep Learning',
  'How do I return a borrowed book?',
]

export function ChatbotPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const storageKey = `slh_concierge_history_${user?.id || 'guest'}`

  const [input, setInput] = useState('')
  const [selectedBookId, setSelectedBookId] = useState<number | null>(null)
  const [messages, setMessages] = useState<Message[]>(() => {
    try {
      const saved = sessionStorage.getItem(storageKey)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) return parsed
      }
    } catch {
      // ignore parse errors
    }
    return [WELCOME_MSG]
  })
  const bottomRef = useRef<HTMLDivElement | null>(null)

  // Reload history if logged-in user changes
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed)
          return
        }
      }
    } catch {
      // ignore
    }
    setMessages([WELCOME_MSG])
  }, [storageKey])

  // Persist history in sessionStorage so navigating away & clicking Back restores the exact chat!
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(messages.slice(-40)))
    } catch {
      // ignore quota errors
    }
  }, [messages, storageKey])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  const sendMut = useMutation({
    mutationFn: (msg: string) =>
      api<{
        agent: string
        reply: string
        powered_by: string
        actions: { label: string; to: string }[]
        books?: Book[]
      }>('/api/chat', {
        method: 'POST',
        body: JSON.stringify({ message: msg }),
      }),
    onSuccess: (res) => {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.reply,
          agent: res.agent,
          powered_by: res.powered_by,
          actions: res.actions,
          books: res.books || [],
        },
      ])
    },
  })

  const send = (text: string) => {
    const clean = text.trim()
    if (!clean || sendMut.isPending) return
    setMessages((prev) => [...prev, { role: 'user', text: clean }])
    setInput('')
    sendMut.mutate(clean)
  }

  const clearHistory = () => {
    setMessages([WELCOME_MSG])
    try {
      sessionStorage.removeItem(storageKey)
    } catch {
      // ignore
    }
  }

  return (
    <div className="flex h-[calc(100vh-9rem)] flex-col space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">AI Library Concierge</h1>
          <p className="mt-0.5 text-xs text-[#786B53]">
            Multi-agent assistant wired live to PVPSIT's catalogue, circulation, seat & attendance database · Click any recommended book to inspect & locate in 3D without losing chat history
          </p>
        </div>
        {messages.length > 1 && (
          <button
            type="button"
            onClick={clearHistory}
            className="btn-ghost text-xs"
            title="Start a fresh concierge conversation"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Clear Chat
          </button>
        )}
      </div>

      {/* Suggestions */}
      <div className="flex flex-wrap gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            onClick={() => send(s)}
            className="rounded-full border border-amber-300/80 bg-[#FFFBEB] px-3.5 py-1.5 text-xs font-bold text-[#713F12] hover:bg-[#FEF08A] transition"
          >
            {s}
          </button>
        ))}
      </div>

      {/* Chat Stream */}
      <div className="card flex-1 space-y-4 overflow-y-auto p-4">
        {messages.map((m, idx) => (
          <div key={idx} className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            {m.role === 'assistant' && (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-2xl bg-[#FACC15] text-[#1F1A11] shadow-sm">
                <Bot className="h-4 w-4" />
              </div>
            )}
            <div
              className={`max-w-[86%] rounded-3xl px-4 py-3 text-xs leading-relaxed ${
                m.role === 'user'
                  ? 'bg-[#FEF08A] font-medium text-[#1F1A11] border border-amber-300'
                  : 'border border-amber-200/80 bg-[#FFFDF7] text-[#1F1A11]'
              }`}
            >
              {m.agent && (
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#854D0E]">
                  <Sparkles className="h-3 w-3 text-amber-500" /> {m.agent}
                  {m.powered_by === 'gemini' && <span className="rounded-full bg-[#FEF3C7] px-2 text-[9px]">Gemini</span>}
                </div>
              )}
              <div className="whitespace-pre-wrap">{m.text.replace(/\*\*/g, '').replace(/\*/g, '')}</div>

              {/* Interactive Book Cards for EVERY recommended book (opens modal inline without losing chat!) */}
              {m.books && m.books.length > 0 && (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {m.books.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setSelectedBookId(b.id)}
                      className="flex items-center gap-3 rounded-2xl border border-amber-200/90 bg-white p-2.5 text-left hover:border-amber-400 hover:bg-[#FFFBEB] transition"
                    >
                      <BookCover book={b} className="h-16 w-12" />
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-1 text-xs font-extrabold text-[#1F1A11]">{b.title}</p>
                        <p className="truncate text-[11px] text-[#786B53]">{b.author}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold text-[#854D0E]">
                            <MapPin className="h-2.5 w-2.5" /> R{b.rack_no}·C{b.column_no}
                          </span>
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FACC15]/70 px-2 py-0.5 text-[10px] font-extrabold text-[#1F1A11]">
                            <Box className="h-2.5 w-2.5" /> Inspect & 3D
                          </span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {m.actions && m.actions.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {m.actions.map((a) => (
                    <button
                      key={a.to + a.label}
                      type="button"
                      onClick={() => navigate(a.to)}
                      className="btn-secondary py-1.5 px-3 text-[11px]"
                    >
                      {a.label} →
                    </button>
                  ))}
                </div>
              )}
            </div>
            {m.role === 'user' && (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-2xl bg-[#FEF3C7] text-[#854D0E]">
                <UserIcon className="h-4 w-4" />
              </div>
            )}
          </div>
        ))}
        {sendMut.isPending && (
          <p className="text-xs italic text-slate-400">Routing to specialist librarian agent…</p>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          send(input)
        }}
        className="flex gap-2"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about exam books, rack location, research papers, loans/fines, free seats, or print cost…"
          className="input flex-1"
        />
        <button type="submit" disabled={!input.trim() || sendMut.isPending} className="btn-primary px-5">
          <Send className="h-4 w-4" /> Send
        </button>
      </form>

      {/* Inline Book Inspector + 3D Locator Modal (keeps full chat history right underneath!) */}
      {selectedBookId !== null && (
        <BookDetailModal
          bookId={selectedBookId}
          onClose={() => setSelectedBookId(null)}
          onSelectBook={(id) => setSelectedBookId(id)}
        />
      )}
    </div>
  )
}
