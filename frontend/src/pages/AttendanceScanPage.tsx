import { useState } from 'react'
import { CheckCircle2, Clock, QrCode, Users } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, formatDateTimeIST } from '../lib/api'
import { QRScannerModal } from '../components/QRScannerModal'

export function AttendanceScanPage() {
  const qc = useQueryClient()
  const [scannerOpen, setScannerOpen] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  const { data: hist } = useQuery({
    queryKey: ['my-attendance'],
    queryFn: () =>
      api<{
        is_inside: boolean
        total_visits: number
        total_minutes: number
        avg_minutes: number
        daily_heatmap: { date: string; minutes: number }[]
        sessions: { id: number; entry_at: string; exit_at?: string | null; duration_minutes: number; kiosk_id: string }[]
      }>('/api/attendance/my-history?days=30'),
  })

  const { data: live } = useQuery({
    queryKey: ['live-occupancy'],
    queryFn: () => api<{ inside_count: number; by_department: Record<string, number> }>('/api/attendance/live'),
    refetchInterval: 10000,
  })

  const scanMut = useMutation({
    mutationFn: (token: string) =>
      api<{ action: string; message: string }>('/api/attendance/scan', {
        method: 'POST',
        body: JSON.stringify({ token }),
      }),
    onSuccess: (res) => {
      setScannerOpen(false)
      setResult({ ok: true, text: res.message })
      qc.invalidateQueries({ queryKey: ['my-attendance'] })
      qc.invalidateQueries({ queryKey: ['live-occupancy'] })
    },
    onError: (e: any) => {
      setScannerOpen(false)
      setResult({ ok: false, text: e.message })
    },
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">QR Attendance & Time-Spent</h1>
          <p className="mt-0.5 text-xs text-[#786B53]">
            Scan the rotating QR displayed on the library kiosk PC to toggle Entry / Exit automatically.
          </p>
        </div>
        <button
          onClick={() => setScannerOpen(true)}
          className="btn-primary py-3 text-sm"
          title="Scan the rotating QR displayed on the library kiosk screen"
        >
          <QrCode className="h-5 w-5" /> {hist?.is_inside ? 'Scan Check-Out' : 'Scan Check-In'}
        </button>
      </div>

      {result && (
        <div className={`flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold ${result.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span>{result.text}</span>
        </div>
      )}

      {/* Status Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className={`${hist?.is_inside ? 'card-success' : 'card'} p-5`}>
          <p className={`text-xs font-bold ${hist?.is_inside ? 'text-emerald-800' : 'text-[#786B53]'}`}>Your Current Status</p>
          <p className={`mt-1 font-serif text-2xl font-bold ${hist?.is_inside ? 'text-emerald-900' : 'text-[#1F1A11]'}`}>
            {hist?.is_inside ? 'INSIDE Library' : 'Checked Out'}
          </p>
        </div>
        <div className="card-info p-5">
          <p className="text-xs font-bold text-sky-900">Live Campus Occupancy</p>
          <p className="mt-1 flex items-center gap-2 font-serif text-2xl font-bold text-sky-900">
            <Users className="h-5 w-5 text-sky-600" /> {live?.inside_count ?? 0} inside now
          </p>
        </div>
        <div className="card p-5">
          <p className="text-xs font-bold text-[#786B53]">30-Day Study Time</p>
          <p className="mt-1 flex items-center gap-2 font-serif text-2xl font-bold text-[#1F1A11]">
            <Clock className="h-5 w-5 text-amber-600" /> {Math.round(((hist?.total_minutes || 0) / 60) * 10) / 10} hrs ({hist?.total_visits || 0} visits)
          </p>
        </div>
      </div>

      {/* Calendar Heatmap Strip */}
      <div className="card p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Attendance Heatmap (Last 30 Days)</h2>
        <div className="flex flex-wrap gap-1.5">
          {(hist?.daily_heatmap || []).map((d) => {
            const intensity =
              d.minutes >= 120
                ? 'bg-[#EAB308] text-[#1F1A11]'
                : d.minutes >= 60
                  ? 'bg-[#FDE047] text-[#1F1A11]'
                  : 'bg-[#FEF9C3] text-[#713F12] border border-amber-200'
            return (
              <div
                key={d.date}
                title={`${d.date}: ${d.minutes} min`}
                className={`flex h-11 w-14 flex-col items-center justify-center rounded-xl text-[10px] font-bold ${intensity}`}
              >
                <span>{d.date.slice(5)}</span>
                <span className="text-[9px] font-normal">{d.minutes}m</span>
              </div>
            )
          })}
          {(hist?.daily_heatmap.length || 0) === 0 && (
            <p className="text-xs text-slate-400">No visits recorded in the last 30 days.</p>
          )}
        </div>
      </div>

      {/* Time-spent bar chart */}
      <div className="card p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Minutes Spent Per Visit Day</h2>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={(hist?.daily_heatmap || []).slice(-14)}>
              <XAxis dataKey="date" tickFormatter={(v) => v.slice(5)} fontSize={11} />
              <YAxis fontSize={11} />
              <Tooltip />
              <Bar dataKey="minutes" fill="#EAB308" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Session Log */}
      <div className="card p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Recent Entry / Exit Sessions</h2>
        <div className="divide-y divide-slate-100 text-xs">
          {(hist?.sessions || []).slice(0, 12).map((s) => (
            <div key={s.id} className="flex items-center justify-between py-2.5">
              <div>
                <p className="font-semibold text-slate-800">
                  In: {formatDateTimeIST(s.entry_at)} {s.exit_at ? `→ Out: ${formatDateTimeIST(s.exit_at)}` : '→ Currently Inside'}
                </p>
                <p className="text-slate-400">Kiosk: {s.kiosk_id}</p>
              </div>
              <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 font-bold text-[#854D0E]">{s.duration_minutes} min</span>
            </div>
          ))}
        </div>
      </div>

      {scannerOpen && (
        <QRScannerModal
          title="Scan Library Kiosk QR"
          placeholder="Paste ATT:MAIN-KIOSK:... token"
          onScan={(tok) => scanMut.mutate(tok)}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  )
}
