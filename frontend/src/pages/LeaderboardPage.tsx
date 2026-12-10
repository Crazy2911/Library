import { useState } from 'react'
import { Award, BookOpen, Clock, Crown, Flame, Medal, Sparkles, Trophy } from 'lucide-react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'

interface LeaderEntry {
  rank: number
  user_id: number
  name: string
  roll_no: string
  department: string
  visits: number
  study_minutes: number
  study_hours: number
  books_borrowed: number
  on_time_returns: number
  score: number
  badge: string
  is_me: boolean
}

export function LeaderboardPage() {
  const [days, setDays] = useState(90)

  const { data, isLoading } = useQuery({
    queryKey: ['study-leaderboard', days],
    queryFn: () =>
      api<{
        days: number
        total_students: number
        top3: LeaderEntry[]
        rest: LeaderEntry[]
        my_rank: LeaderEntry | null
      }>(`/api/community/leaderboard?days=${days}`),
    placeholderData: keepPreviousData,
  })

  const top3 = data?.top3 || []
  const rest = data?.rest || []
  const myRank = data?.my_rank
  const maxScore = Math.max(top3[0]?.score || 1, 1)

  // Natural DOM order (#1, #2, #3) for mobile vertical stack; desktop md: reorders into #2 (Left) | #1 (Center) | #3 (Right)
  const podiumOrder = top3.slice(0, 3)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">Top Performers & Study Champions</h1>
          <p className="mt-0.5 text-xs text-[#786B53]">
            Ranked by real library study hours, QR check-in visits, books read, and on-time returns — keep climbing!
          </p>
        </div>
        <div className="flex items-center gap-1.5 rounded-full border border-amber-200 bg-white p-1 shadow-sm">
          {[30, 90, 365].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                days === d ? 'bg-[#FACC15] text-[#1F1A11] shadow-sm' : 'text-[#5C513D] hover:bg-amber-50'
              }`}
            >
              {d === 365 ? 'This Year' : `Last ${d}d`}
            </button>
          ))}
        </div>
      </div>

      {/* Logged-in Student Personal Motivation Banner */}
      {myRank && (
        <div className="card-warning flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FACC15] font-serif text-2xl font-bold text-[#1F1A11] shadow-sm">
              #{myRank.rank}
            </div>
            <div>
              <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#854D0E]">
                Your Current Standing · {myRank.badge}
              </p>
              <p className="text-sm font-extrabold text-[#1F1A11]">
                {myRank.name} ({myRank.roll_no} · {myRank.department})
              </p>
              <p className="text-xs text-[#5C4918]">
                {myRank.study_hours} hrs studied · {myRank.visits} visits · {myRank.books_borrowed} books borrowed ·{' '}
                <strong>{myRank.score} pts</strong>
              </p>
            </div>
          </div>
          <div className="text-right text-xs">
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 font-bold text-[#854D0E] shadow-xs">
              <Flame className="h-3.5 w-3.5 text-orange-500" /> Out of {data?.total_students || 0} students
            </span>
          </div>
        </div>
      )}

      {isLoading && !data ? (
        <div className="card p-10 text-center text-xs text-[#786B53]">Calculating live study leaderboard…</div>
      ) : (
        <>
          {/* TOP 3 VISUAL PODIUM GRAPHICS */}
          {podiumOrder.length > 0 && (
            <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-3">
              {podiumOrder.map((st) => {
                const isFirst = st.rank === 1
                const isSecond = st.rank === 2
                const theme = isFirst
                  ? {
                      card: 'md:order-2 border-2 border-[#EAB308] bg-gradient-to-b from-[#FEF9C3] via-[#FFFDF2] to-white shadow-xl md:-mt-4',
                      ring: 'bg-gradient-to-br from-[#FDE047] to-[#D97706] text-white',
                      pedestal: 'bg-gradient-to-r from-[#FACC15] to-[#F59E0B] text-[#1F1A11] h-14',
                      label: '1ST PLACE · GOLD SCHOLAR',
                      Icon: Crown,
                    }
                  : isSecond
                    ? {
                        card: 'md:order-1 border border-slate-300 bg-gradient-to-b from-slate-100/90 via-white to-white shadow-md',
                        ring: 'bg-gradient-to-br from-slate-300 to-slate-500 text-white',
                        pedestal: 'bg-gradient-to-r from-slate-200 to-slate-300 text-slate-800 h-10',
                        label: '2ND PLACE · SILVER',
                        Icon: Trophy,
                      }
                    : {
                        card: 'md:order-3 border border-orange-300/90 bg-gradient-to-b from-orange-50/90 via-white to-white shadow-md',
                        ring: 'bg-gradient-to-br from-amber-600 to-orange-700 text-white',
                        pedestal: 'bg-gradient-to-r from-orange-200 to-amber-300 text-orange-950 h-8',
                        label: '3RD PLACE · BRONZE',
                        Icon: Medal,
                      }

                const Icon = theme.Icon
                return (
                  <div
                    key={st.user_id}
                    className={`overflow-hidden rounded-[2rem] transition hover:-translate-y-1 ${theme.card} ${
                      st.is_me ? 'ring-2 ring-amber-500 ring-offset-2' : ''
                    }`}
                  >
                    <div className="p-5 text-center">
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#713F12] shadow-xs">
                        <Sparkles className="h-3 w-3 text-amber-500" /> {theme.label}
                      </span>

                      <div className={`mx-auto mt-4 flex h-16 w-16 items-center justify-center rounded-full shadow-md ${theme.ring}`}>
                        <Icon className={isFirst ? 'h-8 w-8' : 'h-7 w-7'} />
                      </div>

                      <h3 className="mt-3 font-serif text-2xl font-bold text-[#1F1A11]">
                        {st.name} {st.is_me && <span className="text-xs font-sans text-amber-700">(You)</span>}
                      </h3>
                      <p className="text-xs font-semibold text-[#786B53]">
                        {st.roll_no} · {st.department}
                      </p>

                      <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-amber-100 bg-white/90 p-2.5 text-center">
                        <div>
                          <p className="text-sm font-extrabold text-[#1F1A11]">{st.study_hours}h</p>
                          <p className="text-[10px] text-[#786B53]">Study</p>
                        </div>
                        <div>
                          <p className="text-sm font-extrabold text-[#1F1A11]">{st.books_borrowed}</p>
                          <p className="text-[10px] text-[#786B53]">Books</p>
                        </div>
                        <div>
                          <p className="text-sm font-extrabold text-amber-700">{st.score}</p>
                          <p className="text-[10px] text-[#786B53]">Points</p>
                        </div>
                      </div>
                    </div>

                    <div className={`flex items-center justify-center font-serif text-lg font-bold ${theme.pedestal}`}>
                      #{st.rank} · {st.badge}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* RANKS #4 TO #18+ (AT LEAST 10+ MOTIVATING RUNNERS-UP) */}
          <div className="card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#1F1A11]">
                <Award className="h-4 w-4 text-amber-600" /> Rising Study Leaders (Ranks #4 – #{3 + rest.length})
              </h2>
              <span className="text-[11px] text-[#786B53]">
                Points = Visits × 10 + Study Mins × 0.25 + Books × 22 + On-Time Returns × 15
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-amber-100 text-[11px] uppercase text-[#8C7A5B]">
                  <tr>
                    <th className="pb-2.5 pl-2">Rank</th>
                    <th className="pb-2.5">Student</th>
                    <th className="pb-2.5">Dept</th>
                    <th className="pb-2.5">Study Time</th>
                    <th className="pb-2.5">Books Read</th>
                    <th className="pb-2.5">Progress</th>
                    <th className="pb-2.5 pr-2 text-right">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-amber-100/70">
                  {rest.map((st) => {
                    const pct = Math.max(8, Math.round((st.score / maxScore) * 100))
                    return (
                      <tr key={st.user_id} className={st.is_me ? 'bg-[#FEF9C3]/75 font-bold' : 'hover:bg-amber-50/40'}>
                        <td className="py-3 pl-2 font-extrabold text-[#854D0E]">#{st.rank}</td>
                        <td className="py-3">
                          <p className="font-bold text-[#1F1A11]">
                            {st.name} {st.is_me && <span className="ml-1 rounded-full bg-[#FACC15] px-2 py-0.5 text-[10px]">You</span>}
                          </p>
                          <p className="text-[11px] text-[#786B53]">{st.roll_no}</p>
                        </td>
                        <td className="py-3">
                          <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[10.5px] font-bold text-[#854D0E]">
                            {st.department}
                          </span>
                        </td>
                        <td className="py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 font-semibold text-[#1F1A11]">
                            <Clock className="h-3.5 w-3.5 text-amber-600" /> {st.study_hours} hrs
                          </span>
                          <span className="ml-1 text-[10.5px] text-[#786B53]">({st.visits} visits)</span>
                        </td>
                        <td className="py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 font-semibold text-[#1F1A11]">
                            <BookOpen className="h-3.5 w-3.5 text-emerald-600" /> {st.books_borrowed}
                          </span>
                        </td>
                        <td className="py-3 w-36">
                          <div className="h-2 w-full overflow-hidden rounded-full bg-amber-100">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#FACC15] to-[#D97706]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                        <td className="py-3 pr-2 text-right font-extrabold text-[#1F1A11]">{st.score} pts</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
