import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Armchair,
  BookOpen,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  IndianRupee,
  Search,
  Users,
} from 'lucide-react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api, downloadFile } from '../../lib/api'
import { PVPSIT_RACKS, RackView3D } from '../../components/RackView3D'
import { Analytics3DChart } from '../../components/Analytics3DChart'
import type { Book } from '../../types'

const PIE_COLORS = ['#EAB308', '#F59E0B', '#EA580C', '#10B981', '#CA8A04', '#F43F5E', '#78716C']

export function AdminDashboard() {
  const [days, setDays] = useState(30)
  const [userQ, setUserQ] = useState('')
  const [selectedRack, setSelectedRack] = useState<number | null>(null)

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['admin-analytics', days],
    queryFn: () => api<any>(`/api/analytics/admin?days=${days}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30000,
  })

  const { data: rackBooks } = useQuery({
    queryKey: ['admin-rack-books', selectedRack],
    queryFn: () => api<{ total: number; items: Book[] }>(`/api/books?rack_no=${selectedRack}&limit=20`),
    enabled: selectedRack !== null,
  })

  // Instant client-side filtering for Per-Student Time Spent (zero reload / scroll jump / focus loss!)
  const filteredStudentTime = useMemo(() => {
    const list: any[] = data?.per_student_time || []
    const q = userQ.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (u) =>
        String(u.name || '').toLowerCase().includes(q) ||
        String(u.roll_no || '').toLowerCase().includes(q) ||
        String(u.department || '').toLowerCase().includes(q)
    )
  }, [data?.per_student_time, userQ])

  if (isLoading && !data) {
    return <div className="card p-10 text-center text-sm text-slate-500">Loading live analytics from database…</div>
  }
  if (!data) return null

  const k = data.kpis
  const seatStats = data.seat_stats

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">Library Admin Analytics & 3D Insights</h1>
          <p className="mt-0.5 text-xs text-[#786B53]">Real-time SQL metrics across inventory, circulation, attendance, seats, and EasyPrint</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isFetching && (
            <span className="text-[11px] font-semibold text-amber-700">Updating…</span>
          )}
          <button
            type="button"
            onClick={() =>
              downloadFile(
                `/api/analytics/admin/export?days=${days}&fmt=xlsx`,
                `PVPSIT_Library_Analytics_${days}d.xlsx`
              )
            }
            className="btn-secondary py-1.5 text-xs"
            title="Download full multi-sheet Excel workbook with KPIs, trends, department usage, peak hours, top borrowers, and rack heatmap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" /> Export Excel
          </button>
          <button
            type="button"
            onClick={() =>
              downloadFile(
                `/api/analytics/admin/export?days=${days}&fmt=csv`,
                `PVPSIT_Library_Analytics_${days}d.csv`
              )
            }
            className="btn-ghost py-1.5 text-xs"
            title="Download analytics summary as CSV"
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <div className="flex items-center gap-1.5 rounded-full border border-amber-200 bg-white p-1 shadow-sm">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                onClick={() => setDays(d)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                  days === d ? 'bg-[#FACC15] text-[#1F1A11] shadow-sm' : 'text-[#5C513D] hover:bg-amber-50'
                }`}
              >
                Last {d}d
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Big Inventory & Operations KPI Cards (Semantic State Washes) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <div className="card p-4">
          <div className="flex items-center justify-between text-[#786B53]">
            <span className="text-[11px] font-bold uppercase">Total Books</span>
            <BookOpen className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-1.5 font-serif text-3xl font-bold text-[#1F1A11]">{k.total_copies}</p>
          <p className="text-[11px] text-[#786B53]">{k.total_titles} distinct titles</p>
        </div>

        <div className="card-success p-4">
          <div className="flex items-center justify-between text-emerald-800">
            <span className="text-[11px] font-bold uppercase">Available</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 font-serif text-3xl font-bold text-emerald-900">{k.available_copies}</p>
          <p className="text-[11px] text-emerald-800/80">{k.issued_copies} currently issued</p>
        </div>

        <div className={`${k.overdue_count > 0 ? 'card-danger' : 'card-success'} p-4`}>
          <div className={`flex items-center justify-between ${k.overdue_count > 0 ? 'text-rose-800' : 'text-emerald-800'}`}>
            <span className="text-[11px] font-bold uppercase">Overdue</span>
            <AlertTriangle className={`h-4 w-4 ${k.overdue_count > 0 ? 'text-rose-600' : 'text-emerald-600'}`} />
          </div>
          <p className={`mt-1.5 font-serif text-3xl font-bold ${k.overdue_count > 0 ? 'text-rose-700' : 'text-emerald-800'}`}>
            {k.overdue_count}
          </p>
          <p className={`text-[11px] ${k.overdue_count > 0 ? 'text-rose-800/80' : 'text-emerald-800/80'}`}>
            ₹{k.total_fines_outstanding} unpaid fines
          </p>
        </div>

        <div className="card-info p-4">
          <div className="flex items-center justify-between text-sky-900">
            <span className="text-[11px] font-bold uppercase">Inside Now</span>
            <Users className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-1.5 font-serif text-3xl font-bold text-sky-900">{k.inside_now}</p>
          <p className="text-[11px] text-sky-800/80">{k.active_members_period} active ({days}d)</p>
        </div>

        <div className={`${seatStats.occupancy_rate_pct >= 60 ? 'card-warning' : 'card'} p-4`}>
          <div className="flex items-center justify-between text-[#786B53]">
            <span className="text-[11px] font-bold uppercase">Seats Busy</span>
            <Armchair className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-1.5 font-serif text-3xl font-bold text-[#1F1A11]">{seatStats.occupancy_rate_pct}%</p>
          <p className="text-[11px] text-[#786B53]">
            {seatStats.total_bookings_period} bks ({days}d) · {seatStats.no_show_rate_pct}% no-show
          </p>
        </div>

        <div className="card-success p-4">
          <div className="flex items-center justify-between text-emerald-800">
            <span className="text-[11px] font-bold uppercase">Print Revenue</span>
            <IndianRupee className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 font-serif text-3xl font-bold text-emerald-900">₹{k.period_print_revenue ?? k.total_print_revenue}</p>
          <p className="text-[11px] text-emerald-800/80">Last {days}d · ₹{k.total_print_revenue} all-time</p>
        </div>
      </div>

      {/* 3D Visualizations Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="card p-4">
          <h2 className="mb-3 text-sm font-bold text-slate-900">3D Bar Chart: Books Borrowed by Subject × Month</h2>
          <Analytics3DChart
            subjects={data.bars_3d.subjects}
            months={data.bars_3d.months}
            cells={data.bars_3d.cells}
          />
        </div>
        <div className="card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#1F1A11]">3D Library Rack Activity Heat-Map</h2>
            <span className="text-[11px] text-[#786B53]">Click any rack to inspect books</span>
          </div>
          <RackView3D
            mode="heatmap"
            selectedRack={selectedRack}
            heatmapCells={data.rack_heatmap}
            heightClass="h-[360px]"
            onSelectBay={(rackNo) => setSelectedRack(rackNo)}
          />
          <div className="flex flex-wrap gap-1.5">
            {PVPSIT_RACKS.map((r) => (
              <button
                key={r.rack}
                type="button"
                onClick={() => setSelectedRack(r.rack)}
                className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold transition ${
                  selectedRack === r.rack
                    ? 'bg-[#FACC15] text-[#1F1A11]'
                    : 'bg-white border border-amber-200 text-[#5C513D] hover:bg-amber-50'
                }`}
              >
                R{r.rack} · {r.label}
              </button>
            ))}
          </div>
          {selectedRack !== null && (
            <div className="rounded-2xl border border-amber-200 bg-[#FFFBEB] p-3.5 text-xs">
              <div className="mb-2 flex items-center justify-between">
                <p className="font-extrabold text-[#1F1A11]">
                  Rack {selectedRack} — {PVPSIT_RACKS.find((r) => r.rack === selectedRack)?.label} ({rackBooks?.total ?? '…'} titles)
                </p>
                <button onClick={() => setSelectedRack(null)} className="btn-ghost px-2 py-0.5 text-[11px]">
                  Close
                </button>
              </div>
              <div className="max-h-44 divide-y divide-amber-200/60 overflow-y-auto">
                {(rackBooks?.items || []).map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-2 py-1.5">
                    <div className="min-w-0">
                      <p className="truncate font-bold text-[#1F1A11]">{b.title}</p>
                      <p className="truncate text-[11px] text-[#786B53]">
                        {b.author} · Col {b.column_no}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                      {b.available_copies}/{b.total_copies} free
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2D Charts Row 1 */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Borrow & Overdue Trend (Last {days}d{days > 31 ? ' · Weekly' : ' · Daily'})
            </h2>
            <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-bold text-[#854D0E]">
              {k.period_borrows ?? 0} issued
            </span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.borrow_trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F3E8CC" />
                <XAxis dataKey="date" fontSize={11} stroke="#8C7E65" />
                <YAxis fontSize={11} stroke="#8C7E65" allowDecimals={false} />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="borrows" name="Books Issued" stroke="#D97706" strokeWidth={2.5} dot={days !== 30} />
                <Line type="monotone" dataKey="overdue" name="Overdue" stroke="#E11D48" strokeWidth={2} dot={days !== 30} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-900">Most Borrowed Books (Last {days}d)</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.most_borrowed} layout="vertical" margin={{ left: 10 }}>
                <XAxis type="number" fontSize={11} />
                <YAxis type="category" dataKey="title" width={150} fontSize={10} />
                <Tooltip />
                <Bar dataKey="count" fill="#EAB308" radius={[0, 8, 8, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* 2D Charts Row 2 */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="card p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-900">Department-Wise Borrowing ({days}d)</h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={data.department_usage} dataKey="borrows" nameKey="department" outerRadius={72} label>
                  {data.department_usage.map((_: any, i: number) => (
                    <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-900">Peak Library Hours (IST · {days}d)</h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.peak_hours}>
                <XAxis dataKey="hour" fontSize={10} />
                <YAxis fontSize={11} />
                <Tooltip />
                <Bar dataKey="visits" fill="#F59E0B" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-900">
            Avg. Time Spent ({days > 31 ? `Weekly · ${days}d` : `Daily · ${days}d`})
          </h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.time_spent_daily}>
                <XAxis dataKey="date" fontSize={10} />
                <YAxis fontSize={11} />
                <Tooltip />
                <Bar dataKey="avg_minutes" name="Avg Minutes" fill="#D97706" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Searchable Per-Student Time Spent & Top Borrowers */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="card p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Per-Student Time Spent ({days}d)</h2>
            <div className="relative w-52">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={userQ}
                onChange={(e) => setUserQ(e.target.value)}
                placeholder="Filter student name / roll…"
                className="input py-1.5 pl-8 text-xs"
              />
            </div>
          </div>
          <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto text-xs">
            {filteredStudentTime.length === 0 ? (
              <p className="py-6 text-center text-slate-400">
                No matching student attendance records for "{userQ}" in the last {days} days.
              </p>
            ) : (
              filteredStudentTime.map((u: any) => (
                <div key={u.user_id} className="flex items-center justify-between py-2">
                  <div>
                    <p className="font-semibold text-slate-800">{u.name}</p>
                    <p className="text-slate-500">{u.roll_no} · {u.department} · {u.visits} visits</p>
                  </div>
                  <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 font-bold text-[#854D0E]">
                    {u.total_minutes} min
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="card p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-900">Top Borrowers ({days}d)</h2>
          <div className="divide-y divide-slate-100 text-xs">
            {data.top_borrowers.map((u: any, idx: number) => (
              <div key={u.roll_no} className="flex items-center justify-between py-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#FEF08A] text-[11px] font-extrabold text-[#713F12]">
                    {idx + 1}
                  </span>
                  <div>
                    <p className="font-bold text-[#1F1A11]">{u.name}</p>
                    <p className="text-[#786B53]">{u.roll_no} · {u.department}</p>
                  </div>
                </div>
                <span className="font-extrabold text-[#854D0E]">{u.borrows} borrows</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
