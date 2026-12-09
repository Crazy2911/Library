import { useState } from 'react'
import { Mail, Search } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { api, formatDateTimeIST } from '../../lib/api'

interface EmailItem {
  id: number
  recipient_email: string
  user_name: string
  user_roll_no: string
  subject: string
  body: string
  type: string
  status: 'sent' | 'failed' | 'logged'
  error?: string | null
  triggered_by: 'auto' | 'admin_manual'
  sent_at: string
}

export function AdminEmailsPage() {
  const [q, setQ] = useState('')
  const [expanded, setExpanded] = useState<number | null>(null)

  const { data } = useQuery({
    queryKey: ['admin-emails', q],
    queryFn: () => api<{ items: EmailItem[] }>(`/api/admin/emails?q=${encodeURIComponent(q)}`),
    refetchInterval: 15000,
  })

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">Sent Emails & Reminder Audit Log</h1>
          <p className="mt-0.5 text-xs text-[#786B53]">
            Every automated 3-day reminder and manual admin trigger is logged here (zero-risk demo fallback if SMTP is offline)
          </p>
        </div>
        <div className="relative w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search recipient or subject…" className="input py-2 pl-9 text-xs" />
        </div>
      </div>

      <div className="card divide-y divide-slate-100">
        {(data?.items || []).length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-400">No emails recorded yet. Click "Send Due Reminder Now" in Requests & Fines.</p>
        ) : (
          data!.items.map((e) => (
            <div
              key={e.id}
              className={`p-4 text-xs ${
                e.status === 'failed'
                  ? 'bg-rose-50/55'
                  : e.status === 'sent'
                    ? 'bg-emerald-50/35'
                    : ''
              }`}
            >
              <div
                onClick={() => setExpanded(expanded === e.id ? null : e.id)}
                className="flex cursor-pointer flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5">
                  <Mail className="h-4 w-4 text-amber-600" />
                  <div>
                    <p className="font-bold text-slate-900">{e.subject}</p>
                    <p className="text-slate-500">
                      To: <strong>{e.user_name || e.recipient_email}</strong> ({e.recipient_email}) · {formatDateTimeIST(e.sent_at)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                    {e.triggered_by === 'auto' ? 'Auto 3-Day Job' : 'Admin Manual'}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      e.status === 'sent'
                        ? 'bg-emerald-100 text-emerald-800'
                        : e.status === 'logged'
                          ? 'bg-[#FEF3C7] text-[#854D0E]'
                          : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {e.status}
                  </span>
                </div>
              </div>
              {expanded === e.id && (
                <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3">
                  <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700">{e.body}</pre>
                  {e.error && <p className="text-[11px] font-medium text-amber-700">Note: {e.error}</p>}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
