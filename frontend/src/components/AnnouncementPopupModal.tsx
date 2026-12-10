import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Calendar, Megaphone, Sparkles, X } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, formatDateTimeIST } from '../lib/api'
import { useAuth } from '../context/AuthContext'

interface AnnouncementItem {
  id: number
  title: string
  body: string
  category: string
  author_name: string
  created_at: string
}

export function AnnouncementPopupModal() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [closedIds, setClosedIds] = useState<number[]>([])

  const { data } = useQuery({
    queryKey: ['unseen-announcements', user?.id],
    queryFn: () => api<{ items: AnnouncementItem[] }>('/api/community/announcements/unseen'),
    enabled: Boolean(user && user.role !== 'admin'),
    staleTime: 0,
    refetchInterval: 20000,
  })

  const dismissMut = useMutation({
    mutationFn: (id: number) => api(`/api/community/announcements/${id}/dismiss`, { method: 'POST' }),
    onSuccess: (_, id) => {
      setClosedIds((prev) => [...prev, id])
      qc.invalidateQueries({ queryKey: ['unseen-announcements'] })
      qc.invalidateQueries({ queryKey: ['announcements-all'] })
    },
  })

  const unseen = (data?.items || []).filter((a) => !closedIds.includes(a.id))
  if (!user || user.role === 'admin' || unseen.length === 0) return null

  const active = unseen[0]
  const catStyle =
    active.category === 'holiday'
      ? 'bg-rose-100 text-rose-800'
      : active.category === 'exam'
        ? 'bg-amber-200 text-amber-900'
        : active.category === 'event'
          ? 'bg-sky-100 text-sky-800'
          : 'bg-[#FEF3C7] text-[#854D0E]'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1A11]/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg overflow-hidden rounded-[2rem] border border-amber-300 bg-[#FFFDF7] shadow-2xl">
        <div className="flex items-center justify-between bg-gradient-to-r from-[#FEF08A] via-[#FDE047] to-[#FACC15] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-white/90 text-amber-700 shadow-sm">
              <Megaphone className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#713F12]">
                Library Announcement {unseen.length > 1 ? `(1 of ${unseen.length})` : ''}
              </p>
              <p className="text-xs font-bold text-[#1F1A11]">PVPSIT Central Library Notice</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => dismissMut.mutate(active.id)}
            className="rounded-full bg-white/80 p-1.5 text-[#473D2B] hover:bg-white"
            aria-label="Close announcement"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className={`rounded-full px-2.5 py-0.5 font-extrabold uppercase ${catStyle}`}>
              <Sparkles className="mr-1 inline h-3 w-3" /> {active.category}
            </span>
            <span className="inline-flex items-center gap-1 text-[#786B53]">
              <Calendar className="h-3 w-3" /> {formatDateTimeIST(active.created_at)}
            </span>
            <span className="text-[#8C7A5B]">· {active.author_name}</span>
          </div>

          <h3 className="font-serif text-2xl font-bold leading-snug text-[#1F1A11]">{active.title}</h3>
          <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#473D2B]">{active.body}</p>

          <p className="rounded-xl bg-amber-50/80 px-3 py-2 text-[11px] text-[#786B53]">
            This announcement appears once for your account. You can always review past notices in <strong>Notices & Holidays</strong>.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                dismissMut.mutate(active.id)
                navigate('/notices')
              }}
              className="btn-secondary text-xs"
            >
              Past Announcements
            </button>
            <button
              type="button"
              onClick={() => dismissMut.mutate(active.id)}
              disabled={dismissMut.isPending}
              className="btn-primary text-xs"
            >
              {unseen.length > 1 ? 'Got It · Next Notice' : "Got It · Don't Show Again"}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
