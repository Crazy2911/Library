import { useState } from 'react'
import { AlertCircle, BookMarked, Clock, RefreshCw } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, formatDateIST, formatDateTimeIST } from '../lib/api'
import type { BookRequest, Loan } from '../types'

export function MyLibraryPage() {
  const qc = useQueryClient()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const { data: loansData } = useQuery({
    queryKey: ['my-loans'],
    queryFn: () => api<{ items: Loan[]; total_outstanding_fine: number }>('/api/circulation/my/loans'),
    refetchInterval: 8000,
  })

  const { data: reqData } = useQuery({
    queryKey: ['my-requests'],
    queryFn: () => api<{ items: BookRequest[] }>('/api/circulation/my/requests'),
    refetchInterval: 8000,
  })

  const renewMut = useMutation({
    mutationFn: (loanId: number) => api(`/api/circulation/loans/${loanId}/renew`, { method: 'POST' }),
    onSuccess: () => {
      setMsg({ ok: true, text: 'Loan renewed by 15 days!' })
      qc.invalidateQueries({ queryKey: ['my-loans'] })
    },
    onError: (e: any) => setMsg({ ok: false, text: e.message }),
  })

  const activeLoans = (loansData?.items || []).filter((l) => l.status !== 'returned')
  const pastLoans = (loansData?.items || []).filter((l) => l.status === 'returned')

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">My Library</h1>
          <p className="mt-0.5 text-xs text-[#786B53]">Active loans, live overdue fines (₹1/day), renewals, and book request tracker</p>
        </div>
        <div className={`${(loansData?.total_outstanding_fine || 0) > 0 ? 'card-danger' : 'card-success'} px-5 py-2.5 text-right`}>
          <p className={`text-[10px] font-extrabold uppercase ${(loansData?.total_outstanding_fine || 0) > 0 ? 'text-rose-800' : 'text-emerald-800'}`}>
            Outstanding Fine
          </p>
          <p className={`font-serif text-2xl font-bold ${(loansData?.total_outstanding_fine || 0) > 0 ? 'text-rose-700' : 'text-emerald-800'}`}>
            ₹{loansData?.total_outstanding_fine || 0}
          </p>
        </div>
      </div>

      {msg && (
        <div className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
          {msg.text}
        </div>
      )}

      {/* Currently Issued Books */}
      <div className="card p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-[#1F1A11]">
          <BookMarked className="h-4 w-4 text-amber-600" /> Currently Issued Books ({activeLoans.length})
        </h2>
        {activeLoans.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">You have no books currently checked out.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {activeLoans.map((l) => (
              <div
                key={l.id}
                className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl px-3 py-3.5 ${
                  l.status === 'overdue' ? 'bg-rose-50/65' : ''
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-bold text-slate-900">{l.book_title}</p>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        l.status === 'overdue' ? 'bg-rose-100 text-rose-700' : 'bg-[#FEF3C7] text-[#854D0E]'
                      }`}
                    >
                      {l.status === 'overdue' ? `Overdue ${l.days_overdue}d` : 'Issued'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {l.book_author} · Copy <span className="font-mono">{l.accession_no}</span> · Rack {l.rack_no} → Col {l.column_no}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Issued {formatDateIST(l.issued_at)} · <strong className={l.status === 'overdue' ? 'text-rose-600' : ''}>Due {formatDateIST(l.due_date)}</strong>
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  {l.fine_outstanding > 0 && (
                    <div className="flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700">
                      <AlertCircle className="h-3.5 w-3.5" /> Fine ₹{l.fine_outstanding}
                    </div>
                  )}
                  <button
                    onClick={() => renewMut.mutate(l.id)}
                    disabled={l.renewed_count >= 1 || renewMut.isPending}
                    className="btn-secondary py-1.5 text-xs"
                    title="Extend due date by 15 days"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> {l.renewed_count >= 1 ? 'Renewed' : 'Renew'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Book Request Status Tracker */}
      <div className="card p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
          <Clock className="h-4 w-4 text-amber-600" /> Book Requests Tracker
        </h2>
        {(reqData?.items.length || 0) === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">No book requests yet. Request any available book from the Catalogue.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {reqData!.items.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
                <div>
                  <p className="font-bold text-slate-900">{r.book_title}</p>
                  <p className="text-slate-500">
                    Requested {formatDateTimeIST(r.requested_at)}
                    {r.reason ? ` · Note: ${r.reason}` : ''}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
                    r.status === 'approved'
                      ? 'bg-emerald-100 text-emerald-800'
                      : r.status === 'rejected'
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {r.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Return History */}
      {pastLoans.length > 0 && (
        <div className="card p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-900">Borrowing History ({pastLoans.length})</h2>
          <div className="divide-y divide-slate-100 text-xs">
            {pastLoans.slice(0, 10).map((l) => (
              <div key={l.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-semibold text-slate-800">{l.book_title}</p>
                  <p className="text-slate-500">{l.accession_no} · Returned {l.returned_at ? formatDateIST(l.returned_at) : ''}</p>
                </div>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">Returned</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
