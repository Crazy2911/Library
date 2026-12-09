import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, RefreshCw, ShieldCheck, Users } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { api, formatDateTimeIST } from '../lib/api'

interface KioskData {
  token: string
  kiosk_id: string
  expires_in: number
  step_seconds: number
  qr_data_url: string
  occupancy: {
    inside_count: number
    by_department: Record<string, number>
    currently_inside: {
      session_id: number
      user_name: string
      roll_no: string
      department: string
      entry_at: string
    }[]
  }
}

export function KioskAttendancePage() {
  const [countdown, setCountdown] = useState(30)

  const { data, refetch } = useQuery({
    queryKey: ['kiosk-token'],
    queryFn: () => api<KioskData>('/api/attendance/kiosk/token?kiosk_id=MAIN-KIOSK'),
    refetchInterval: 10000,
  })

  useEffect(() => {
    if (data?.expires_in !== undefined) setCountdown(data.expires_in)
  }, [data?.token, data?.expires_in])

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          refetch()
          return 30
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(timer)
  }, [refetch])

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#FFFDF5] via-[#FEF9C3] to-[#FDE68A] p-6 text-[#1F1A11]">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/pvpsit-logo.jpg"
              alt="PVPSIT Logo"
              className="h-12 w-12 rounded-2xl border border-amber-300 bg-white object-contain p-0.5 shadow-sm"
            />
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-widest text-[#854D0E]">
                PVPSIT Central Library · Attendance Kiosk
              </p>
              <h1 className="font-serif text-3xl font-bold">Scan to Mark Entry / Exit</h1>
            </div>
          </div>
          <Link to="/admin" className="btn-secondary text-xs">
            <ArrowLeft className="h-4 w-4" /> Back to Admin
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* High-Contrast Rotating QR */}
          <div className="flex flex-col items-center justify-center rounded-[2rem] border-2 border-amber-300 bg-white p-8 shadow-xl">
            {data?.qr_data_url ? (
              <img src={data.qr_data_url} alt="Attendance Kiosk QR" className="h-72 w-72 rounded-2xl border border-amber-200 p-2" />
            ) : (
              <div className="h-72 w-72 animate-pulse rounded-2xl bg-amber-50" />
            )}

            <div className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#FEF08A] px-4 py-1.5 text-sm font-extrabold text-[#1F1A11]">
              <RefreshCw className="h-4 w-4 animate-spin" style={{ animationDuration: '4s' }} />
              <span>Refreshes in {countdown}s</span>
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-[#786B53]">
              <ShieldCheck className="h-4 w-4 text-emerald-600" /> Anti-screenshot rotating HMAC token · Multi-phone ready
            </p>
            {data?.token && (
              <div className="mt-3 rounded-xl bg-[#FFFBEB] border border-amber-200 px-3 py-1.5 font-mono text-[11px] text-[#5C513D] select-all">
                {data.token}
              </div>
            )}
          </div>

          {/* Live Occupancy Card */}
          <div className="flex flex-col justify-between rounded-[2rem] border border-amber-200 bg-white/95 p-7 shadow-xl">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#8C7E65]">Live Occupancy</span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-800">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" /> LIVE
                </span>
              </div>
              <div className="mt-4 flex items-baseline gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FEF08A] text-[#713F12]">
                  <Users className="h-6 w-6" />
                </div>
                <span className="font-serif text-6xl font-bold text-[#1F1A11]">{data?.occupancy.inside_count ?? 0}</span>
                <span className="text-sm font-medium text-[#786B53]">inside library right now</span>
              </div>

              <div className="mt-5 flex flex-wrap gap-2">
                {Object.entries(data?.occupancy.by_department || {}).map(([dept, count]) => (
                  <span key={dept} className="rounded-full bg-[#FEF3C7] px-3 py-1 text-xs font-extrabold text-[#854D0E]">
                    {dept}: {count}
                  </span>
                ))}
              </div>

              <h3 className="mt-6 mb-2.5 text-xs font-extrabold uppercase tracking-wider text-[#8C7E65]">Recent Check-Ins</h3>
              <div className="max-h-60 space-y-2 overflow-y-auto">
                {(data?.occupancy.currently_inside || []).map((c) => (
                  <div key={c.session_id} className="flex items-center justify-between rounded-2xl border border-amber-100 bg-[#FFFDF7] px-4 py-2.5 text-xs">
                    <div>
                      <p className="font-bold text-[#1F1A11]">{c.user_name}</p>
                      <p className="text-[#786B53]">{c.roll_no} · {c.department}</p>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                      {formatDateTimeIST(c.entry_at)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
