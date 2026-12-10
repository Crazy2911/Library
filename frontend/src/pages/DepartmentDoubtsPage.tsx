import { useEffect, useRef, useState } from 'react'
import { GraduationCap, Lock, MessageCircleQuestion, Send, ShieldCheck, UserCheck } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, formatDateTimeIST } from '../lib/api'
import { useAuth } from '../context/AuthContext'

interface DoubtContact {
  id: number
  name: string
  roll_no: string
  email: string
  role: string
  department: string
  unread_count: number
  last_message?: string | null
  last_at?: string | null
}

interface DoubtMessage {
  id: number
  sender_id: number
  is_mine: boolean
  body: string
  is_read: boolean
  created_at: string
}

export function DepartmentDoubtsPage() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const [selectedPeerId, setSelectedPeerId] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  const { data: contactsData, isLoading: loadingContacts } = useQuery({
    queryKey: ['doubt-contacts', user?.id],
    queryFn: () =>
      api<{
        department: string
        my_role: string
        peer_role: string
        total_unread: number
        contacts: DoubtContact[]
      }>('/api/community/doubts/contacts'),
    refetchInterval: 4000,
    staleTime: 0,
  })

  // Auto-select first contact when loaded
  useEffect(() => {
    if (!selectedPeerId && contactsData?.contacts && contactsData.contacts.length > 0) {
      setSelectedPeerId(contactsData.contacts[0].id)
    }
  }, [contactsData, selectedPeerId])

  const { data: threadData } = useQuery({
    queryKey: ['doubt-thread', selectedPeerId],
    queryFn: () =>
      api<{
        department: string
        peer: { id: number; name: string; roll_no: string; role: string; department: string }
        messages: DoubtMessage[]
      }>(`/api/community/doubts/thread/${selectedPeerId}`),
    enabled: selectedPeerId !== null,
    refetchInterval: 4000,
    staleTime: 0,
  })

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [threadData?.messages?.length, selectedPeerId])

  const sendMut = useMutation({
    mutationFn: (body: string) =>
      api(`/api/community/doubts/thread/${selectedPeerId}`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      }),
    onSuccess: () => {
      setDraft('')
      setError(null)
      qc.invalidateQueries({ queryKey: ['doubt-thread', selectedPeerId] })
      qc.invalidateQueries({ queryKey: ['doubt-contacts'] })
    },
    onError: (e: any) => setError(e.message || 'Could not send message'),
  })

  const contacts = contactsData?.contacts || []
  const isStudent = user?.role === 'student'

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">
            {isStudent ? 'Ask Department Faculty' : 'Student Doubt Desk'}
          </h1>
          <p className="mt-0.5 text-xs text-[#786B53]">
            Private academic Q&A strictly scoped between <strong>{user?.department}</strong> students and faculty
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-[#FEF9C3] px-3.5 py-1.5 text-xs font-extrabold text-[#713F12]">
          <Lock className="h-3.5 w-3.5" /> {user?.department} Department Only
        </span>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Contacts List */}
        <div className="card p-4 lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#8C7A5B]">
              {isStudent ? `${user?.department} Faculty (${contacts.length})` : `${user?.department} Students (${contacts.length})`}
            </h2>
            {(contactsData?.total_unread || 0) > 0 && (
              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
                {contactsData?.total_unread} unread
              </span>
            )}
          </div>

          {loadingContacts ? (
            <p className="py-8 text-center text-xs text-[#786B53]">Loading department contacts…</p>
          ) : contacts.length === 0 ? (
            <div className="rounded-2xl bg-amber-50/70 p-4 text-center text-xs text-[#786B53]">
              No {isStudent ? 'faculty' : 'students'} registered in <strong>{user?.department}</strong> yet.
            </div>
          ) : (
            <div className="max-h-[480px] space-y-1.5 overflow-y-auto pr-1">
              {contacts.map((c) => {
                const active = selectedPeerId === c.id
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedPeerId(c.id)}
                    className={`flex w-full items-start gap-3 rounded-2xl border p-3 text-left transition ${
                      active
                        ? 'border-amber-400 bg-[#FEF9C3]/80 shadow-xs'
                        : 'border-amber-100 bg-white hover:border-amber-300 hover:bg-[#FFFDF5]'
                    }`}
                  >
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        c.role === 'faculty' ? 'bg-amber-200 text-amber-900' : 'bg-[#FEF3C7] text-[#854D0E]'
                      }`}
                    >
                      {c.role === 'faculty' ? <GraduationCap className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-extrabold text-[#1F1A11]">{c.name}</p>
                        {c.unread_count > 0 && (
                          <span className="shrink-0 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                            {c.unread_count}
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] font-medium text-[#786B53]">
                        {c.roll_no} · {c.department}
                      </p>
                      {c.last_message && (
                        <p className="mt-1 line-clamp-1 text-[11px] text-[#5C513D]">{c.last_message}</p>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Active Conversation Thread */}
        <div className="card flex h-[540px] flex-col p-4 lg:col-span-8">
          {threadData?.peer ? (
            <>
              <div className="flex items-center justify-between border-b border-amber-100 pb-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FACC15] text-[#1F1A11] shadow-xs">
                    <MessageCircleQuestion className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-extrabold text-[#1F1A11]">{threadData.peer.name}</p>
                    <p className="text-[11px] text-[#786B53]">
                      {threadData.peer.roll_no} · {threadData.peer.department} ({threadData.peer.role.toUpperCase()})
                    </p>
                  </div>
                </div>
                <span className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10.5px] font-bold text-emerald-800 sm:inline-flex">
                  <ShieldCheck className="h-3.5 w-3.5" /> Same-Dept Verified
                </span>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto py-4 pr-1">
                {threadData.messages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center text-center text-xs text-[#786B53]">
                    <MessageCircleQuestion className="mb-2 h-8 w-8 text-amber-400" />
                    <p className="font-bold text-[#1F1A11]">No messages yet with {threadData.peer.name}</p>
                    <p className="mt-0.5 max-w-xs">
                      Ask a subject doubt, request textbook recommendations, or clarify exam topics below.
                    </p>
                  </div>
                ) : (
                  threadData.messages.map((m) => (
                    <div key={m.id} className={`flex ${m.is_mine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[80%] rounded-3xl px-4 py-2.5 text-xs leading-relaxed ${
                          m.is_mine
                            ? 'border border-amber-300 bg-[#FEF08A] text-[#1F1A11]'
                            : 'border border-amber-200/80 bg-[#FFFDF7] text-[#1F1A11]'
                        }`}
                      >
                        <p className="whitespace-pre-wrap">{m.body}</p>
                        <p className="mt-1 text-right text-[10px] text-[#786B53]">
                          {formatDateTimeIST(m.created_at)}
                        </p>
                      </div>
                    </div>
                  ))
                )}
                <div ref={bottomRef} />
              </div>

              {error && (
                <p className="mb-2 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{error}</p>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  if (draft.trim() && !sendMut.isPending) sendMut.mutate(draft.trim())
                }}
                className="flex gap-2 border-t border-amber-100 pt-3"
              >
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={
                    isStudent
                      ? `Ask ${threadData.peer.name} a subject or exam doubt…`
                      : `Reply to ${threadData.peer.name}…`
                  }
                  className="input flex-1 text-xs"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || sendMut.isPending}
                  className="btn-primary px-4 text-xs"
                >
                  <Send className="h-3.5 w-3.5" /> Send
                </button>
              </form>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-xs text-[#786B53]">
              Select a {isStudent ? 'faculty member' : 'student'} from your department to start messaging.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
