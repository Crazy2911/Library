import { useEffect, useMemo, useState } from 'react'
import { Armchair, Plus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, formatDateTimeIST, notifyCrossTabSync, subscribeCrossTabSync } from '../../lib/api'
import type { Seat, SeatBooking } from '../../types'

export function AdminSeatsPage() {
  const qc = useQueryClient()
  const [blockForm, setBlockForm] = useState({ floor: 'Second Floor', block: 'Block C', zone: 'quiet', rows: 3, cols: 5 })
  const [msg, setMsg] = useState<string | null>(null)

  const { data: seatsData } = useQuery({
    queryKey: ['admin-seats-live'],
    queryFn: () => api<{ items: Seat[] }>('/api/seats'),
    staleTime: 0,
    refetchInterval: 4000,
  })

  const { data: bookingsData } = useQuery({
    queryKey: ['admin-seat-bookings'],
    queryFn: () => api<{ items: SeatBooking[] }>('/api/seats/admin/bookings'),
    staleTime: 0,
    refetchInterval: 4000,
  })

  useEffect(() => {
    return subscribeCrossTabSync((topic) => {
      if (topic === 'seats' || topic === 'all') {
        qc.invalidateQueries({ queryKey: ['admin-seats-live'] })
        qc.invalidateQueries({ queryKey: ['admin-seat-bookings'] })
      }
    })
  }, [qc])

  const createBlockMut = useMutation({
    mutationFn: () => api('/api/seats/admin/blocks', { method: 'POST', body: JSON.stringify(blockForm) }),
    onSuccess: (r: any) => {
      setMsg(`Created ${r.created_count} new seats in ${blockForm.block}.`)
      qc.invalidateQueries({ queryKey: ['admin-seats-live'] })
      notifyCrossTabSync('seats')
    },
  })

  const toggleSeatMut = useMutation({
    mutationFn: (id: number) => api(`/api/seats/admin/seats/${id}/toggle`, { method: 'PATCH' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-seats-live'] })
      notifyCrossTabSync('seats')
    },
  })

  const grouped = useMemo(() => {
    const g: Record<string, Seat[]> = {}
    for (const s of seatsData?.items || []) {
      const k = `${s.floor} — ${s.block} (${s.zone})`
      ;(g[k] ||= []).push(s)
    }
    return g
  }, [seatsData])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">Seat Layout Editor & Live Occupancy</h1>
        <p className="mt-0.5 text-xs text-[#786B53]">Click any seat to toggle maintenance mode · Auto-refreshes every 5s</p>
      </div>

      {msg && <div className="rounded-xl bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">{msg}</div>}

      {/* Add Block Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          createBlockMut.mutate()
        }}
        className="card flex flex-wrap items-end gap-3 p-4"
      >
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600">Floor</label>
          <input value={blockForm.floor} onChange={(e) => setBlockForm({ ...blockForm, floor: e.target.value })} className="input py-2 text-xs" />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600">Block Name</label>
          <input value={blockForm.block} onChange={(e) => setBlockForm({ ...blockForm, block: e.target.value })} className="input py-2 text-xs" />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600">Zone</label>
          <select value={blockForm.zone} onChange={(e) => setBlockForm({ ...blockForm, zone: e.target.value })} className="input py-2 text-xs">
            <option value="general">General</option>
            <option value="quiet">Quiet Zone</option>
            <option value="group">Group Study</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600">Rows</label>
          <input type="number" min={1} max={8} value={blockForm.rows} onChange={(e) => setBlockForm({ ...blockForm, rows: Number(e.target.value) })} className="input w-20 py-2 text-xs" />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600">Cols</label>
          <input type="number" min={1} max={8} value={blockForm.cols} onChange={(e) => setBlockForm({ ...blockForm, cols: Number(e.target.value) })} className="input w-20 py-2 text-xs" />
        </div>
        <button type="submit" className="btn-primary py-2 text-xs" title="Create a new grid of seats in this block">
          <Plus className="h-4 w-4" /> Add Block
        </button>
      </form>

      {/* Live Seat Blocks */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {Object.entries(grouped).map(([label, seats]) => {
          const busy = seats.filter((s) => s.current_status === 'occupied' || s.current_status === 'reserved').length
          return (
            <div key={label} className="card p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Armchair className="h-4 w-4 text-amber-600" /> {label}
                </span>
                <span className="text-xs font-semibold text-slate-500">
                  {busy} / {seats.length} active
                </span>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {seats.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => toggleSeatMut.mutate(s.id)}
                    title={`Click to toggle maintenance · Desk QR: ${s.desk_qr_token}`}
                    className={`rounded-xl border px-2 py-2 text-xs font-bold ${
                      !s.is_active
                        ? 'border-slate-300 bg-slate-200 text-slate-500 line-through'
                        : s.current_status === 'occupied'
                          ? 'border-rose-300 bg-rose-100 text-rose-800'
                          : s.current_status === 'reserved'
                            ? 'border-amber-300 bg-amber-100 text-amber-800'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    }`}
                  >
                    {s.seat_no}
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      </div>

      {/* Recent Bookings */}
      <div className="card p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Recent Seat Reservations</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="pb-2">Seat</th>
                <th className="pb-2">Student</th>
                <th className="pb-2">Slot</th>
                <th className="pb-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(bookingsData?.items || []).slice(0, 20).map((b) => (
                <tr key={b.id}>
                  <td className="py-2 font-bold text-slate-900">{b.seat_label}</td>
                  <td className="py-2">{b.user_name} ({b.user_roll_no})</td>
                  <td className="py-2 text-slate-600">{formatDateTimeIST(b.slot_start)}</td>
                  <td className="py-2">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                      {b.status.replace('_', ' ')}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
