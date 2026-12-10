import { useState } from 'react'
import { CalendarDays, Clock, Megaphone, Plus, Trash2 } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, formatDateTimeIST } from '../lib/api'
import { useAuth } from '../context/AuthContext'

export function NoticesHolidaysPage() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const isAdmin = user?.role === 'admin'

  const [annForm, setAnnForm] = useState({ title: '', body: '', category: 'general' })
  const [holForm, setHolForm] = useState({
    holiday_date: '',
    title: '',
    holiday_type: 'holiday',
    custom_hours: 'Closed',
    note: '',
  })
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const { data: holData } = useQuery({
    queryKey: ['library-holidays'],
    queryFn: () => api<any>('/api/community/holidays'),
    refetchInterval: 30000,
  })

  const { data: annData } = useQuery({
    queryKey: ['announcements-all'],
    queryFn: () => api<{ items: any[] }>('/api/community/announcements'),
    refetchInterval: 15000,
  })

  const createAnnMut = useMutation({
    mutationFn: () =>
      api('/api/community/announcements', { method: 'POST', body: JSON.stringify(annForm) }),
    onSuccess: () => {
      setAnnForm({ title: '', body: '', category: 'general' })
      setMsg({ ok: true, text: 'Announcement published! Every member will see it once as a login popup.' })
      qc.invalidateQueries({ queryKey: ['announcements-all'] })
      qc.invalidateQueries({ queryKey: ['unseen-announcements'] })
    },
    onError: (e: any) => setMsg({ ok: false, text: e.message }),
  })

  const toggleAnnMut = useMutation({
    mutationFn: (id: number) => api(`/api/community/announcements/${id}/toggle`, { method: 'PATCH' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['announcements-all'] }),
  })

  const delAnnMut = useMutation({
    mutationFn: (id: number) => api(`/api/community/announcements/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['announcements-all'] }),
  })

  const createHolMut = useMutation({
    mutationFn: () =>
      api('/api/community/holidays', { method: 'POST', body: JSON.stringify(holForm) }),
    onSuccess: () => {
      setHolForm({ holiday_date: '', title: '', holiday_type: 'holiday', custom_hours: 'Closed', note: '' })
      setMsg({ ok: true, text: 'Library holiday / schedule updated across all accounts!' })
      qc.invalidateQueries({ queryKey: ['library-holidays'] })
    },
    onError: (e: any) => setMsg({ ok: false, text: e.message }),
  })

  const delHolMut = useMutation({
    mutationFn: (id: number) => api(`/api/community/holidays/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['library-holidays'] }),
  })

  const statusCardClass =
    holData?.status_tone === 'open'
      ? 'card-success'
      : holData?.status_tone === 'holiday'
        ? 'card-danger'
        : 'card-warning'

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">
          Library Timings, Holidays & Announcements
        </h1>
        <p className="mt-0.5 text-xs text-[#786B53]">
          Check live open/holiday status before visiting PVPSIT Central Library and browse all past notices
        </p>
      </div>

      {msg && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${
            msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Live Library Open / Holiday Status Hero */}
      {holData && (
        <div className={`${statusCardClass} flex flex-wrap items-center justify-between gap-4 p-5`}>
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/90 text-[#1F1A11] shadow-sm">
              <Clock className="h-6 w-6 text-amber-600" />
            </div>
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-wider opacity-80">
                Live Library Status · Today ({holData.today_ist})
              </p>
              <p className="font-serif text-2xl font-bold text-[#1F1A11]">{holData.status_label}</p>
              <p className="text-xs opacity-85">
                Regular Hours: <strong>{holData.regular_hours}</strong> · Weekly Off: <strong>{holData.weekly_off}</strong>
              </p>
            </div>
          </div>
          {holData.next_holiday && (
            <div className="rounded-2xl border border-amber-200/80 bg-white/90 px-4 py-2.5 text-xs">
              <p className="text-[10px] font-extrabold uppercase text-rose-700">Next Upcoming Holiday</p>
              <p className="font-bold text-[#1F1A11]">{holData.next_holiday.title}</p>
              <p className="text-[11px] text-[#786B53]">
                {holData.next_holiday.holiday_date} ({holData.next_holiday.day_name})
              </p>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Holidays & Special Timings Calendar */}
        <div className="card space-y-4 p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#1F1A11]">
              <CalendarDays className="h-4 w-4 text-amber-600" /> Holidays & Special Timings
            </h2>
            <span className="text-[11px] font-semibold text-[#786B53]">
              {(holData?.upcoming || []).length} upcoming · {(holData?.holidays || []).filter((h: any) => h.is_past).length} past
            </span>
          </div>

          {isAdmin && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                createHolMut.mutate()
              }}
              className="space-y-2.5 rounded-2xl border border-amber-200 bg-[#FFFBEB] p-3.5 text-xs"
            >
              <p className="font-extrabold text-[#1F1A11]">Add Holiday or Exam Schedule</p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  required
                  value={holForm.holiday_date}
                  onChange={(e) => setHolForm({ ...holForm, holiday_date: e.target.value })}
                  className="input bg-white py-1.5 text-xs"
                />
                <select
                  value={holForm.holiday_type}
                  onChange={(e) =>
                    setHolForm({
                      ...holForm,
                      holiday_type: e.target.value,
                      custom_hours:
                        e.target.value === 'holiday'
                          ? 'Closed'
                          : e.target.value === 'half_day'
                            ? '09:00 – 13:00 IST'
                            : '08:00 – 22:00 IST',
                    })
                  }
                  className="input bg-white py-1.5 text-xs"
                >
                  <option value="holiday">Full Holiday (Closed)</option>
                  <option value="half_day">Half Day</option>
                  <option value="exam_extended">Exam Extended Hours</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={holForm.title}
                  onChange={(e) => setHolForm({ ...holForm, title: e.target.value })}
                  placeholder="Holiday / Event name"
                  className="input bg-white py-1.5 text-xs"
                />
                <input
                  value={holForm.custom_hours}
                  onChange={(e) => setHolForm({ ...holForm, custom_hours: e.target.value })}
                  placeholder="e.g. Closed or 08:00 – 22:00"
                  className="input bg-white py-1.5 text-xs"
                />
              </div>
              <input
                value={holForm.note}
                onChange={(e) => setHolForm({ ...holForm, note: e.target.value })}
                placeholder="Optional note for students…"
                className="input bg-white py-1.5 text-xs"
              />
              <button type="submit" disabled={createHolMut.isPending} className="btn-primary py-1.5 text-xs">
                <Plus className="h-3.5 w-3.5" /> Save Calendar Entry
              </button>
            </form>
          )}

          <div className="divide-y divide-amber-100/80 text-xs">
            {(holData?.holidays || []).map((h: any) => (
              <div key={h.id} className="flex items-start justify-between gap-3 py-3">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#854D0E]">{h.holiday_date}</span>
                    <span className="text-[11px] text-[#786B53]">({h.day_name})</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                        h.holiday_type === 'holiday'
                          ? 'bg-rose-100 text-rose-800'
                          : h.holiday_type === 'exam_extended'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {h.custom_hours}
                    </span>
                    {h.is_past && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-500">
                        Past
                      </span>
                    )}
                  </div>
                  <p className="font-bold text-[#1F1A11]">{h.title}</p>
                  {h.note && <p className="text-[11px] text-[#786B53]">{h.note}</p>}
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => delHolMut.mutate(h.id)}
                    className="btn-ghost p-1.5 text-rose-600"
                    title="Delete holiday entry"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Past & Active Announcements History */}
        <div className="card space-y-4 p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#1F1A11]">
              <Megaphone className="h-4 w-4 text-amber-600" /> Announcements History
            </h2>
            <span className="text-[11px] font-semibold text-[#786B53]">
              {(annData?.items || []).length} total
            </span>
          </div>

          {isAdmin && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                createAnnMut.mutate()
              }}
              className="space-y-2.5 rounded-2xl border border-amber-200 bg-[#FFFBEB] p-3.5 text-xs"
            >
              <p className="font-extrabold text-[#1F1A11]">Publish New Popup Announcement</p>
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  value={annForm.title}
                  onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
                  placeholder="Announcement headline"
                  className="input col-span-2 bg-white py-1.5 text-xs"
                />
                <select
                  value={annForm.category}
                  onChange={(e) => setAnnForm({ ...annForm, category: e.target.value })}
                  className="input bg-white py-1.5 text-xs"
                >
                  <option value="general">General</option>
                  <option value="exam">Exam</option>
                  <option value="holiday">Holiday</option>
                  <option value="event">Event</option>
                </select>
              </div>
              <textarea
                required
                rows={3}
                value={annForm.body}
                onChange={(e) => setAnnForm({ ...annForm, body: e.target.value })}
                placeholder="Write the message every Student & Faculty member will see once on login…"
                className="input bg-white py-2 text-xs"
              />
              <button type="submit" disabled={createAnnMut.isPending} className="btn-primary py-1.5 text-xs">
                <Megaphone className="h-3.5 w-3.5" /> Publish Popup Notice
              </button>
            </form>
          )}

          <div className="space-y-3">
            {(annData?.items || []).map((a) => (
              <div
                key={a.id}
                className={`rounded-2xl border p-3.5 text-xs ${
                  a.is_active ? 'border-amber-300 bg-[#FFFBEB]/80' : 'border-amber-100 bg-white'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#854D0E]">
                      {a.category}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        a.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {a.is_active ? 'Active Popup' : 'Archived'}
                    </span>
                  </div>
                  <span className="text-[10.5px] text-[#786B53]">{formatDateTimeIST(a.created_at)}</span>
                </div>
                <p className="mt-1.5 font-extrabold text-[#1F1A11]">{a.title}</p>
                <p className="mt-1 whitespace-pre-wrap leading-relaxed text-[#5C513D]">{a.body}</p>
                {isAdmin && (
                  <div className="mt-2.5 flex items-center gap-2 border-t border-amber-100 pt-2">
                    <button
                      type="button"
                      onClick={() => toggleAnnMut.mutate(a.id)}
                      className="btn-ghost py-1 text-[11px]"
                    >
                      {a.is_active ? 'Archive Notice' : 'Re-Activate Popup'}
                    </button>
                    <button
                      type="button"
                      onClick={() => delAnnMut.mutate(a.id)}
                      className="btn-ghost py-1 text-[11px] text-rose-600"
                    >
                      Delete
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
