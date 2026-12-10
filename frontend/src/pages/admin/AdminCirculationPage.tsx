import { useState } from 'react'
import { Check, CheckCircle2, IndianRupee, Mail, Play, QrCode, Search, X } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, formatDateIST, formatDateTimeIST } from '../../lib/api'
import { QRScannerModal } from '../../components/QRScannerModal'
import type { BookRequest, Loan } from '../../types'

interface PendingFinePayment {
  id: number
  loan_id: number
  book_title: string
  accession_no: string
  user_name: string
  user_roll_no: string
  user_department: string
  amount: number
  utr_ref: string
  status: string
  submitted_at: string
}

export function AdminCirculationPage() {
  const qc = useQueryClient()
  const [loanFilter, setLoanFilter] = useState<'active' | 'overdue' | 'returned' | 'all'>('active')
  const [loanQ, setLoanQ] = useState('')
  const [scanMode, setScanMode] = useState<'return' | 'issue' | null>(null)
  const [issueUserIdent, setIssueUserIdent] = useState('')
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null)

  const { data: reqData } = useQuery({
    queryKey: ['admin-requests'],
    queryFn: () => api<{ items: BookRequest[] }>('/api/circulation/admin/requests?status=pending'),
    refetchInterval: 8000,
  })

  const { data: finePayData } = useQuery({
    queryKey: ['admin-fine-payments'],
    queryFn: () => api<{ items: PendingFinePayment[] }>('/api/circulation/admin/fine-payments?status=pending'),
    refetchInterval: 6000,
  })

  const { data: loansData } = useQuery({
    queryKey: ['admin-loans', loanFilter, loanQ],
    queryFn: () =>
      api<{ items: Loan[] }>(`/api/circulation/admin/loans?status=${loanFilter}&q=${encodeURIComponent(loanQ)}`),
    refetchInterval: 8000,
  })

  const approveMut = useMutation({
    mutationFn: (id: number) => api<Loan>(`/api/circulation/admin/requests/${id}/approve`, { method: 'POST' }),
    onSuccess: (loan) => {
      setBanner({
        ok: true,
        text: `Approved! Issued copy ${loan.accession_no} (Rack ${loan.rack_no} → Col ${loan.column_no}) to ${loan.user_name}. Due ${loan.due_date}.`,
      })
      qc.invalidateQueries({ queryKey: ['admin-requests'] })
      qc.invalidateQueries({ queryKey: ['admin-loans'] })
    },
    onError: (e: any) => setBanner({ ok: false, text: e.message }),
  })

  const rejectMut = useMutation({
    mutationFn: (id: number) =>
      api(`/api/circulation/admin/requests/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Declined by librarian' }),
      }),
    onSuccess: () => {
      setBanner({ ok: true, text: 'Request declined and student notified in-app.' })
      qc.invalidateQueries({ queryKey: ['admin-requests'] })
    },
  })

  const returnMut = useMutation({
    mutationFn: (loanId: number) => api<Loan>(`/api/circulation/admin/loans/${loanId}/return`, { method: 'POST' }),
    onSuccess: (l) => {
      setBanner({ ok: true, text: `Returned ${l.accession_no} (${l.book_title}). Copy is now available.` })
      qc.invalidateQueries({ queryKey: ['admin-loans'] })
    },
    onError: (e: any) => setBanner({ ok: false, text: e.message }),
  })

  const returnQrMut = useMutation({
    mutationFn: (acc: string) =>
      api<Loan>('/api/circulation/admin/return-qr', {
        method: 'POST',
        body: JSON.stringify({ accession_no: acc }),
      }),
    onSuccess: (l) => {
      setScanMode(null)
      setBanner({ ok: true, text: `QR Return complete: ${l.accession_no} (${l.book_title}) from ${l.user_name}.` })
      qc.invalidateQueries({ queryKey: ['admin-loans'] })
    },
    onError: (e: any) => {
      setScanMode(null)
      setBanner({ ok: false, text: e.message })
    },
  })

  const directIssueMut = useMutation({
    mutationFn: (acc: string) =>
      api<Loan>('/api/circulation/admin/direct-issue', {
        method: 'POST',
        body: JSON.stringify({ accession_no: acc, user_identifier: issueUserIdent }),
      }),
    onSuccess: (l) => {
      setScanMode(null)
      setIssueUserIdent('')
      setBanner({ ok: true, text: `QR Issued ${l.accession_no} to ${l.user_name}. Due ${l.due_date}.` })
      qc.invalidateQueries({ queryKey: ['admin-loans'] })
    },
    onError: (e: any) => {
      setScanMode(null)
      setBanner({ ok: false, text: e.message })
    },
  })

  const reminderMut = useMutation({
    mutationFn: (loanId: number) =>
      api<{ recipient_email: string; status: string; error?: string }>(
        `/api/circulation/admin/loans/${loanId}/send-reminder`,
        { method: 'POST' }
      ),
    onSuccess: (res) => {
      setBanner({
        ok: true,
        text: `Due reminder (${res.status.toUpperCase()}) for ${res.recipient_email}. Check Sent Emails screen for full log.`,
      })
    },
    onError: (e: any) => setBanner({ ok: false, text: e.message }),
  })

  const runJobMut = useMutation({
    mutationFn: () => api<{ checked: number; processed: number }>('/api/circulation/admin/run-reminder-job', { method: 'POST' }),
    onSuccess: (res) => {
      setBanner({ ok: true, text: `Daily 3-day reminder job ran: checked ${res.checked} eligible loan(s), sent/logged ${res.processed}.` })
    },
  })

  const settleMut = useMutation({
    mutationFn: ({ id, waive }: { id: number; waive: boolean }) =>
      api(`/api/circulation/admin/loans/${id}/settle-fine`, {
        method: 'POST',
        body: JSON.stringify({ waive }),
      }),
    onSuccess: () => {
      setBanner({ ok: true, text: 'Fine cleared.' })
      qc.invalidateQueries({ queryKey: ['admin-loans'] })
    },
  })

  const verifyFineMut = useMutation({
    mutationFn: ({ id, approve, note }: { id: number; approve: boolean; note?: string }) =>
      api(`/api/circulation/admin/fine-payments/${id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ approve, note }),
      }),
    onSuccess: (_res, vars) => {
      setBanner({
        ok: true,
        text: vars.approve
          ? 'UTR verified! Student fine is now cleared (₹0) and student notified.'
          : 'UTR payment rejected and student notified to resubmit.',
      })
      qc.invalidateQueries({ queryKey: ['admin-fine-payments'] })
      qc.invalidateQueries({ queryKey: ['admin-loans'] })
      qc.invalidateQueries({ queryKey: ['my-loans'] })
    },
    onError: (e: any) => setBanner({ ok: false, text: e.message }),
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">Book Requests, QR Desk, Overdue & Fines</h1>
          <p className="mt-0.5 text-xs text-[#786B53]">Approve requests (+30d auto due), scan book QR to issue/return, trigger live due-date emails</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setScanMode('return')}
            className="btn-primary text-xs"
            title="Scan a physical book copy QR label to return it immediately"
          >
            <QrCode className="h-4 w-4" /> Scan Return
          </button>
          <button
            onClick={() => runJobMut.mutate()}
            disabled={runJobMut.isPending}
            className="btn-secondary text-xs"
            title="Runs the automated 3-days-before-due email reminder job now"
          >
            <Play className="h-3.5 w-3.5 text-amber-600" /> Run Reminder Job
          </button>
        </div>
      </div>

      {banner && (
        <div className={`rounded-xl px-4 py-3 text-xs font-semibold ${banner.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
          {banner.text}
        </div>
      )}

      {/* Quick QR Direct Issue Bar */}
      <div className="card flex flex-wrap items-center gap-3 p-4">
        <span className="text-xs font-bold text-slate-700">Walk-in QR Direct Issue:</span>
        <input
          value={issueUserIdent}
          onChange={(e) => setIssueUserIdent(e.target.value)}
          placeholder="Student Roll No. (e.g. 24501A4204)"
          className="input w-64 py-2 text-xs"
        />
        <button
          onClick={() => setScanMode('issue')}
          disabled={!issueUserIdent.trim()}
          className="btn-secondary py-2 text-xs"
          title="Scan a physical book copy QR label to issue directly to this member"
        >
          <QrCode className="h-3.5 w-3.5" /> Scan to Issue
        </button>
      </div>

      {/* Pending Student Fine UPI UTR Verifications */}
      <div className={`${(finePayData?.items.length || 0) > 0 ? 'card-warning' : 'card'} p-5`}>
        <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-[#1F1A11]">
          <IndianRupee className="h-4 w-4 text-amber-700" />
          Pending Fine UPI / UTR Verifications ({finePayData?.items.length || 0})
        </h2>
        {(finePayData?.items.length || 0) === 0 ? (
          <p className="py-3 text-center text-xs text-[#786B53]">No pending student fine UTR submissions right now.</p>
        ) : (
          <div className="divide-y divide-amber-200/70">
            {finePayData!.items.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-[#1F1A11]">{p.user_name}</span>
                    <span className="text-[#786B53]">
                      ({p.user_roll_no} · {p.user_department})
                    </span>
                    <span className="rounded-full bg-rose-100 px-2.5 py-0.5 font-extrabold text-rose-800">
                      ₹{p.amount}
                    </span>
                    <span className="rounded-full border border-amber-300 bg-white px-2.5 py-0.5 font-mono font-bold text-[#1F1A11]">
                      UTR: {p.utr_ref}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[#5C513D]">
                    {p.book_title} ({p.accession_no}) · Submitted {formatDateTimeIST(p.submitted_at)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => verifyFineMut.mutate({ id: p.id, approve: true })}
                    disabled={verifyFineMut.isPending}
                    className="btn-approve"
                    title="Verify UPI UTR receipt and clear student's fine to ₹0"
                  >
                    <Check className="h-3.5 w-3.5" /> Verify & Clear Fine
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      verifyFineMut.mutate({
                        id: p.id,
                        approve: false,
                        note: 'UTR not found in bank statement',
                      })
                    }
                    disabled={verifyFineMut.isPending}
                    className="btn-danger"
                    title="Reject invalid UTR and ask student to resubmit"
                  >
                    <X className="h-3.5 w-3.5" /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pending Book Requests Queue */}
      <div className={`${(reqData?.items.length || 0) > 0 ? 'card-warning' : 'card'} p-5`}>
        <h2 className="mb-3 text-sm font-bold text-[#1F1A11]">
          Incoming Book Requests Queue ({reqData?.items.length || 0} pending)
        </h2>
        {(reqData?.items.length || 0) === 0 ? (
          <p className="py-4 text-center text-xs text-[#786B53]">No pending student requests right now.</p>
        ) : (
          <div className="divide-y divide-amber-200/70">
            {reqData!.items.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                <div>
                  <p className="font-bold text-[#1F1A11]">{r.book_title}</p>
                  <p className="text-[#5C513D]">
                    Requested by <strong>{r.user_name}</strong> ({r.user_roll_no} · {r.user_department} · {r.user_role}) ·{' '}
                    Rack {r.rack_no}→C{r.column_no} · {r.available_copies} free · {formatDateTimeIST(r.requested_at)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => approveMut.mutate(r.id)}
                    disabled={approveMut.isPending}
                    className="btn-approve"
                    title="Approve request and auto-issue an available copy (+30d due)"
                  >
                    <Check className="h-3.5 w-3.5" /> Accept
                  </button>
                  <button
                    onClick={() => rejectMut.mutate(r.id)}
                    disabled={rejectMut.isPending}
                    className="btn-danger"
                    title="Decline this request and notify the student"
                  >
                    <X className="h-3.5 w-3.5" /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Overdue, Issued Loans & Live Email Demo Trigger */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            {(['active', 'overdue', 'returned', 'all'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setLoanFilter(tab)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold capitalize ${
                  loanFilter === tab ? 'bg-[#FACC15] text-[#1F1A11]' : 'bg-[#FFFBEB] border border-amber-200 text-[#5C513D]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
          <div className="relative w-72">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={loanQ}
              onChange={(e) => setLoanQ(e.target.value)}
              placeholder="Search student name, roll #, book, copy…"
              className="input py-2 pl-9 text-xs"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="pb-2">Member</th>
                <th className="pb-2">Book / Copy</th>
                <th className="pb-2">Due Date</th>
                <th className="pb-2">Fine</th>
                <th className="pb-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-amber-100/80">
              {(loansData?.items || []).map((l) => (
                <tr
                  key={l.id}
                  className={
                    l.status === 'overdue'
                      ? 'bg-rose-50/55'
                      : l.status === 'returned'
                        ? 'bg-emerald-50/30'
                        : ''
                  }
                >
                  <td className="py-3 pl-2">
                    <p className="font-bold text-[#1F1A11]">{l.user_name}</p>
                    <p className="text-[#786B53]">{l.user_roll_no} · {l.user_department}</p>
                  </td>
                  <td className="py-3">
                    <p className="font-semibold text-[#1F1A11]">{l.book_title}</p>
                    <p className="font-mono text-[11px] text-[#8C7E65]">{l.accession_no}</p>
                  </td>
                  <td className="py-3">
                    <p className={`font-semibold ${l.status === 'overdue' ? 'text-rose-700' : 'text-[#473D2B]'}`}>
                      {formatDateIST(l.due_date)}
                    </p>
                    <p className={`text-[11px] ${l.status === 'overdue' ? 'font-bold text-rose-600' : 'text-[#786B53]'}`}>
                      {l.status === 'overdue' ? `${l.days_overdue}d overdue` : l.status}
                    </p>
                  </td>
                  <td className="py-3">
                    {l.fine_outstanding > 0 ? (
                      <span className="rounded-full bg-rose-100 px-2.5 py-0.5 font-bold text-rose-800">
                        ₹{l.fine_outstanding}
                      </span>
                    ) : (
                      <span className="font-semibold text-emerald-700">₹0</span>
                    )}
                  </td>
                  <td className="py-3 pr-2 text-right whitespace-nowrap space-x-1">
                    {l.status !== 'returned' && (
                      <>
                        <button
                          onClick={() => reminderMut.mutate(l.id)}
                          disabled={reminderMut.isPending}
                          className="btn-ghost"
                          title="Send due-date reminder email immediately"
                        >
                          <Mail className="h-3.5 w-3.5 text-amber-700" /> Remind
                        </button>
                        <button
                          onClick={() => returnMut.mutate(l.id)}
                          className="btn-secondary px-2.5 py-1.5 text-xs"
                          title="Mark copy returned and make available"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Return
                        </button>
                      </>
                    )}
                    {l.fine_outstanding > 0 && (
                      <button
                        onClick={() => settleMut.mutate({ id: l.id, waive: false })}
                        className="btn-approve"
                        title="Record fine payment and clear balance"
                      >
                        Settle ₹{l.fine_outstanding}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {scanMode && (
        <QRScannerModal
          title={scanMode === 'return' ? 'Scan Book Copy QR to Return' : `Scan Book Copy QR to Issue to ${issueUserIdent}`}
          placeholder="e.g. COPY:PVPSIT-0001-01 or PVPSIT-0001-01"
          onScan={(code) => {
            if (scanMode === 'return') returnQrMut.mutate(code)
            else directIssueMut.mutate(code)
          }}
          onClose={() => setScanMode(null)}
        />
      )}
    </div>
  )
}
