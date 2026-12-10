import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  Armchair,
  ArrowUpRight,
  BookMarked,
  BookOpen,
  CalendarDays,
  Clock,
  MessageSquare,
  Printer,
  QrCode,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { SearchBar } from '../components/SearchBar'
import { TodoNotesWidget } from '../components/TodoNotesWidget'
import type { BookRequest, Loan } from '../types'

export function StudentDashboard() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [searchQ, setSearchQ] = useState('')

  const { data: loansData } = useQuery({
    queryKey: ['my-loans'],
    queryFn: () => api<{ items: Loan[]; total_outstanding_fine: number }>('/api/circulation/my/loans'),
  })

  const { data: reqData } = useQuery({
    queryKey: ['my-requests'],
    queryFn: () => api<{ items: BookRequest[] }>('/api/circulation/my/requests'),
  })

  const { data: attData } = useQuery({
    queryKey: ['my-attendance'],
    queryFn: () =>
      api<{
        is_inside: boolean
        total_visits: number
        total_minutes: number
        avg_minutes: number
        daily_heatmap: { date: string; minutes: number }[]
      }>('/api/attendance/my-history?days=30'),
  })

  const { data: deptReqs } = useQuery({
    queryKey: ['dept-requests'],
    queryFn: () => api<{ department: string; items: BookRequest[] }>('/api/circulation/department/requests'),
    enabled: user?.role === 'faculty',
  })

  const { data: holidayStatus } = useQuery({
    queryKey: ['library-holidays'],
    queryFn: () =>
      api<{
        is_open_now: boolean
        status_tone: string
        status_label: string
        today_hours: string
        regular_hours: string
        next_holiday: { holiday_date: string; title: string; day_name: string } | null
      }>('/api/community/holidays'),
    refetchInterval: 60000,
  })

  const activeLoans = (loansData?.items || []).filter((l) => l.status !== 'returned')
  const overdueLoans = activeLoans.filter((l) => l.status === 'overdue')
  const pendingReqs = (reqData?.items || []).filter((r) => r.status === 'pending')

  const quickActions = [
    { to: '/catalogue', label: 'Search & 3D Map', desc: 'English & తెలుగు books', icon: BookOpen, tint: 'bg-[#FEF08A] text-[#713F12]' },
    { to: '/seats', label: 'Reserve Seat', desc: 'Quiet & Group zones', icon: Armchair, tint: 'bg-emerald-100 text-emerald-800' },
    { to: '/easyprint', label: 'EasyPrint', desc: 'Crop, ₹2/sheet, PDF', icon: Printer, tint: 'bg-amber-100 text-amber-900' },
    { to: '/doubts', label: 'Dept Doubts', desc: `${user?.department} Faculty Q&A`, icon: MessageSquare, tint: 'bg-sky-100 text-sky-800' },
    { to: '/leaderboard', label: 'Top Performers', desc: 'Top 3 podium & Top 18', icon: Trophy, tint: 'bg-yellow-100 text-yellow-900' },
    { to: '/notices', label: 'Holidays & Notices', desc: 'Timings & announcements', icon: CalendarDays, tint: 'bg-orange-100 text-orange-800' },
  ]

  return (
    <div className="space-y-6">
      {/* Sunlit Warm-Yellow Hero Banner */}
      <div className="relative overflow-hidden rounded-[2rem] border border-amber-300/70 bg-gradient-to-br from-[#FEF9C3] via-[#FEF08A] to-[#FDE047] p-6 sm:p-8 shadow-[0_12px_36px_-14px_rgba(202,138,4,0.38)]">
        <div className="pointer-events-none absolute -right-14 -top-14 h-56 w-56 rounded-full bg-white/40 blur-2xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-white/80 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#854D0E]">
                <Sparkles className="h-3 w-3 text-amber-500" /> {user?.department} Department
              </span>
              {user?.role === 'faculty' && (
                <span className="rounded-full bg-[#1F1A11] px-3 py-1 text-[11px] font-bold text-[#FEF08A]">
                  FACULTY PRIVILEGES
                </span>
              )}
            </div>
            <h1 className="mt-3 font-serif text-3xl font-bold text-[#1F1A11] sm:text-4xl">
              Good day, {(() => {
                const parts = (user?.name || '').trim().split(/\s+/).filter(Boolean)
                if (parts.length <= 1) return parts[0] || ''
                const first = parts[0].replace(/\.$/, '').toLowerCase()
                if (['dr', 'prof', 'mr', 'mrs', 'ms', 'smt', 'sri'].includes(first) || parts[0].length <= 2) {
                  return parts.join(' ')
                }
                return parts[0]
              })()}
            </h1>
            <p className="mt-1 text-xs font-medium text-[#5C4918] sm:text-sm">
              Borrow up to {user?.borrow_limit} books ({user?.loan_days}-day loan period) · Search any title by text or voice below.
            </p>
          </div>
          {attData?.is_inside && (
            <span className="inline-flex items-center gap-2 rounded-full bg-white/90 px-3.5 py-1.5 text-xs font-extrabold text-emerald-800 shadow-sm">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-500" /> Checked IN at Library
            </span>
          )}
        </div>

        <div className="relative mt-5 max-w-2xl">
          <SearchBar
            value={searchQ}
            onChange={setSearchQ}
            onSubmit={(val) => navigate(`/catalogue?q=${encodeURIComponent(val)}`)}
            placeholder="Search or tap the mic: 'Operating System Concepts', 'Cormen', 'VLSI'…"
          />
        </div>
      </div>

      {/* Live Library Open / Holiday Status Strip */}
      {holidayStatus && (
        <Link
          to="/notices"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs transition hover:brightness-[0.98] ${
            holidayStatus.status_tone === 'holiday'
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : holidayStatus.is_open_now
                ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900'
                : 'border-amber-200 bg-[#FFFBEB] text-[#5C4918]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                holidayStatus.status_tone === 'holiday'
                  ? 'bg-rose-500'
                  : holidayStatus.is_open_now
                    ? 'bg-emerald-500 animate-pulse'
                    : 'bg-amber-500'
              }`}
            />
            <span className="font-extrabold">{holidayStatus.status_label}</span>
            <span className="font-medium opacity-85">· Regular: {holidayStatus.regular_hours}</span>
          </div>
          <span className="inline-flex items-center gap-1 font-bold underline-offset-2 hover:underline">
            <CalendarDays className="h-3.5 w-3.5" />
            {holidayStatus.next_holiday
              ? `Next holiday: ${holidayStatus.next_holiday.title} (${holidayStatus.next_holiday.holiday_date})`
              : 'View Holiday Calendar & Timings →'}
          </span>
        </Link>
      )}

      {/* Airy Bento KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Link to="/my-library" className="card group p-5 hover:border-amber-400 transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#786B53]">Issued Books</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#854D0E]">
              <BookMarked className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 font-serif text-3xl font-bold text-[#1F1A11]">
            {activeLoans.length} <span className="font-sans text-sm font-medium text-[#A3957B]">/ {user?.borrow_limit}</span>
          </p>
          <p className="mt-1 text-[11px] font-medium text-[#786B53]">{pendingReqs.length} pending request(s)</p>
        </Link>

        <Link
          to="/my-library"
          className={`${(loansData?.total_outstanding_fine || 0) > 0 ? 'card-danger' : 'card-success'} group p-5 hover:brightness-[0.98] transition`}
        >
          <div className="flex items-center justify-between">
            <span className={`text-xs font-bold ${(loansData?.total_outstanding_fine || 0) > 0 ? 'text-rose-800' : 'text-emerald-800'}`}>
              Fine Owed
            </span>
            <div className={`flex h-8 w-8 items-center justify-center rounded-xl ${(loansData?.total_outstanding_fine || 0) > 0 ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}>
              <AlertTriangle className="h-4 w-4" />
            </div>
          </div>
          <p className={`mt-3 font-serif text-3xl font-bold ${(loansData?.total_outstanding_fine || 0) > 0 ? 'text-rose-700' : 'text-emerald-800'}`}>
            ₹{loansData?.total_outstanding_fine || 0}
          </p>
          <p className={`mt-1 text-[11px] font-medium ${(loansData?.total_outstanding_fine || 0) > 0 ? 'text-rose-800/80' : 'text-emerald-800/80'}`}>
            {overdueLoans.length} overdue book(s)
          </p>
        </Link>

        <Link to="/attendance" className="card group p-5 hover:border-amber-400 transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#786B53]">Visits (30d)</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FEF08A] text-[#713F12]">
              <QrCode className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 font-serif text-3xl font-bold text-[#1F1A11]">{attData?.total_visits || 0}</p>
          <p className="mt-1 text-[11px] font-medium text-[#786B53]">Avg {attData?.avg_minutes || 0} min/visit</p>
        </Link>

        <Link to="/attendance" className="card group p-5 hover:border-amber-400 transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#786B53]">Time Spent (30d)</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 font-serif text-3xl font-bold text-[#1F1A11]">
            {Math.round(((attData?.total_minutes || 0) / 60) * 10) / 10}h
          </p>
          <p className="mt-1 text-[11px] font-medium text-[#786B53]">{attData?.total_minutes || 0} total minutes</p>
        </Link>
      </div>

      {/* Main Content Bento Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Quick Actions */}
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3">
            {quickActions.map((qa) => {
              const Icon = qa.icon
              return (
                <Link
                  key={qa.to}
                  to={qa.to}
                  className="card group flex flex-col justify-between p-4 hover:border-amber-400 hover:bg-[#FFFDF5] hover:-translate-y-0.5 transition"
                >
                  <div className="flex items-center justify-between">
                    <div className={`flex h-10 w-10 items-center justify-center rounded-2xl ${qa.tint}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <ArrowUpRight className="h-4 w-4 text-[#A3957B] group-hover:text-amber-700 transition" />
                  </div>
                  <div className="mt-3">
                    <p className="text-sm font-bold text-[#1F1A11]">{qa.label}</p>
                    <p className="text-[11px] text-[#786B53]">{qa.desc}</p>
                  </div>
                </Link>
              )
            })}
          </div>

          {/* Warm Honey Time-Spent Chart */}
          <div className="card p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-extrabold text-[#1F1A11]">Your Library Study Rhythm</h2>
                <p className="text-[11px] text-[#786B53]">Minutes spent per day over the last 2 weeks</p>
              </div>
              <Link to="/attendance" className="rounded-full bg-[#FEF3C7] px-3 py-1 text-xs font-bold text-[#854D0E] hover:bg-[#FDE047]">
                Full history →
              </Link>
            </div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={(attData?.daily_heatmap || []).slice(-14)}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F3E8CC" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={(v) => v.slice(5)} fontSize={11} stroke="#8C7E65" />
                  <YAxis fontSize={11} stroke="#8C7E65" />
                  <Tooltip contentStyle={{ borderRadius: '14px', borderColor: '#FDE68A', background: '#FFFDF7' }} />
                  <Bar dataKey="minutes" fill="#EAB308" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {user?.role === 'faculty' && deptReqs && (
            <div className="card p-6">
              <div className="mb-3 flex items-center gap-2">
                <Users className="h-4 w-4 text-amber-600" />
                <h2 className="text-sm font-extrabold text-[#1F1A11]">
                  {deptReqs.department} Department Book Requests (Faculty View)
                </h2>
              </div>
              <div className="divide-y divide-amber-100">
                {deptReqs.items.slice(0, 8).map((r) => (
                  <div key={r.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div>
                      <p className="font-bold text-[#1F1A11]">{r.book_title}</p>
                      <p className="text-[#786B53]">{r.user_name} ({r.user_roll_no})</p>
                    </div>
                    <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#854D0E]">
                      {r.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Notes Sidebar */}
        <div>
          <TodoNotesWidget />
        </div>
      </div>
    </div>
  )
}
