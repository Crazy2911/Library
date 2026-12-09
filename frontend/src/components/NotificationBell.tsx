import { useState } from 'react'
import { Bell, CheckCheck } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { api, formatDateTimeIST } from '../lib/api'

interface NotifItem {
  id: number
  title: string
  body: string
  link?: string | null
  read: boolean
  created_at: string
}

export function NotificationBell() {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const qc = useQueryClient()

  const { data } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ unread_count: number; items: NotifItem[] }>('/api/notifications'),
    refetchInterval: 20000,
  })

  const markRead = useMutation({
    mutationFn: () => api('/api/notifications/mark-read', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })

  const unread = data?.unread_count || 0
  const items = data?.items || []

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-2xl border border-amber-200/90 bg-white p-2 text-[#473D2B] hover:bg-amber-50 transition"
        aria-label="Notifications"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-extrabold text-white shadow">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-2 w-80 max-w-[90vw] rounded-3xl border border-amber-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-amber-100 px-4 py-3">
              <span className="text-sm font-bold text-[#1F1A11]">Notifications</span>
              {unread > 0 && (
                <button
                  onClick={() => markRead.mutate()}
                  className="inline-flex items-center gap-1 text-xs font-bold text-amber-700 hover:underline"
                >
                  <CheckCheck className="h-3.5 w-3.5" /> Mark all read
                </button>
              )}
            </div>
            <div className="max-h-80 divide-y divide-amber-100/70 overflow-y-auto">
              {items.length === 0 ? (
                <p className="p-5 text-center text-xs text-[#8C7E65]">No notifications yet.</p>
              ) : (
                items.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => {
                      setOpen(false)
                      if (n.link) navigate(n.link)
                    }}
                    className={`w-full px-4 py-3 text-left hover:bg-amber-50/60 transition ${!n.read ? 'bg-[#FFFBEB]' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#1F1A11]">{n.title}</span>
                      {!n.read && <span className="h-2 w-2 rounded-full bg-amber-500" />}
                    </div>
                    <p className="mt-0.5 text-xs text-[#5C513D]">{n.body}</p>
                    <p className="mt-1 text-[10px] text-[#A3957B]">{formatDateTimeIST(n.created_at)}</p>
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
