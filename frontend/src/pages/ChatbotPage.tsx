import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bot, Send, Sparkles, User as UserIcon } from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import { api } from '../lib/api'

interface Message {
  role: 'user' | 'assistant'
  text: string
  agent?: string
  powered_by?: string
  actions?: { label: string; to: string }[]
}

const SUGGESTIONS = [
  'Where is Operating System Concepts?',
  'Show my borrowed books and fines',
  'Are quiet zone seats free right now?',
  'What is the overdue fine and EasyPrint price?',
  'Recommend books on Machine Learning',
]

export function ChatbotPage() {
  const navigate = useNavigate()
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      agent: 'Library Director',
      text: "Hello! I'm the **PVPSIT Smart Library Concierge** (Multi-Agent Router: Catalog · Circulation · Membership · Reference). Ask me to locate any book, check your fines, find free seats, or explain library rules.",
    },
  ])

  const sendMut = useMutation({
    mutationFn: (msg: string) =>
      api<{ agent: string; reply: string; powered_by: string; actions: { label: string; to: string }[] }>('/api/chat', {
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

  return (
    <div className="flex h-[calc(100vh-9rem)] flex-col space-y-4">
      <div>
        <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">AI Library Concierge</h1>
        <p className="mt-0.5 text-xs text-[#786B53]">
          Multi-agent assistant wired live to PVPSIT's catalogue, circulation, seat & attendance database
        </p>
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
              className={`max-w-[82%] rounded-3xl px-4 py-3 text-xs leading-relaxed ${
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
              {m.actions && m.actions.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {m.actions.map((a) => (
                    <button
                      key={a.to + a.label}
                      onClick={() => navigate(a.to)}
                      className="rounded-full bg-[#FACC15] px-3 py-1 text-[11px] font-bold text-[#1F1A11] hover:bg-[#F5B800]"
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
          placeholder="Ask about book rack location, your loans/fines, free seats, or policies…"
          className="input flex-1"
        />
        <button type="submit" disabled={!input.trim() || sendMut.isPending} className="btn-primary px-5">
          <Send className="h-4 w-4" /> Send
        </button>
      </form>
    </div>
  )
}
