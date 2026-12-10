import { useState } from 'react'
import { AlertCircle, BookMarked, CheckCircle2, Clock, IndianRupee, QrCode, RefreshCw, ShieldCheck, X, Zap } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, formatDateIST, formatDateTimeIST } from '../lib/api'
import { openRazorpayCheckout } from '../lib/razorpay'
import type { BookRequest, Loan } from '../types'

interface FineQrInfo {
  loan_id: number
  book_title: string
  accession_no: string
  days_overdue: number
  fine_outstanding: number
  upi_vpa: string
  upi_payee_name: string
  dynamic_upi_qr: string
  static_upi_qr_url: string
}

export function MyLibraryPage() {
  const qc = useQueryClient()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [payLoanId, setPayLoanId] = useState<number | null>(null)
  const [utrRef, setUtrRef] = useState('')
  const [payErr, setPayErr] = useState<string | null>(null)
  const [rzpBusy, setRzpBusy] = useState(false)

  const { data: rzpStatus } = useQuery({
    queryKey: ['razorpay-status'],
    queryFn: () => api<{ enabled: boolean; mode: string; key_id: string }>('/api/payments/razorpay/status'),
    staleTime: 30000,
  })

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

  const { data: fineQrInfo, isLoading: qrLoading } = useQuery({
    queryKey: ['fine-qr', payLoanId],
    queryFn: () => api<FineQrInfo>(`/api/circulation/loans/${payLoanId}/fine-qr`),
    enabled: payLoanId !== null,
  })

  const payFineMut = useMutation({
    mutationFn: () =>
      api(`/api/circulation/loans/${payLoanId}/pay-fine`, {
        method: 'POST',
        body: JSON.stringify({ utr_ref: utrRef.trim() }),
      }),
    onSuccess: () => {
      setMsg({
        ok: true,
        text: `UPI UTR "${utrRef.trim().toUpperCase()}" submitted! Once the librarian verifies your UTR, your fine will clear to ₹0.`,
      })
      setPayLoanId(null)
      setUtrRef('')
      setPayErr(null)
      qc.invalidateQueries({ queryKey: ['my-loans'] })
    },
    onError: (e: any) => setPayErr(e.message || 'Could not submit fine payment'),
  })

  const payViaRazorpay = async (loanId: number) => {
    setPayErr(null)
    setRzpBusy(true)
    try {
      const order = await api<any>(`/api/payments/razorpay/fine-order/${loanId}`, { method: 'POST' })
      await openRazorpayCheckout({
        key: order.key_id,
        amount: order.amount_paise,
        currency: order.currency,
        name: 'PVPSIT Central Library',
        description: order.description,
        order_id: order.order_id,
        prefill: order.prefill,
        onSuccess: async (resp) => {
          try {
            const res = await api<any>(`/api/payments/razorpay/fine-verify/${loanId}`, {
              method: 'POST',
              body: JSON.stringify(resp),
            })
            setMsg({
              ok: true,
              text: `Fine auto-verified via Razorpay (${resp.razorpay_payment_id})! Balance is now ₹${res.fine_outstanding ?? 0} — zero admin wait.`,
            })
            setPayLoanId(null)
            setPayErr(null)
            qc.invalidateQueries({ queryKey: ['my-loans'] })
            qc.invalidateQueries({ queryKey: ['notifications'] })
          } catch (err: any) {
            setPayErr(err.message || 'Signature verification failed')
          } finally {
            setRzpBusy(false)
          }
        },
        onDismiss: () => setRzpBusy(false),
        onError: (errText) => {
          setPayErr(errText)
          setRzpBusy(false)
        },
      })
    } catch (e: any) {
      setPayErr(e.message || 'Could not initialize Razorpay checkout')
      setRzpBusy(false)
    }
  }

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

                <div className="flex flex-wrap items-center gap-2.5">
                  {l.fine_outstanding > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 border border-rose-200">
                        <AlertCircle className="h-3.5 w-3.5" /> Fine ₹{l.fine_outstanding}
                      </div>
                      {l.latest_fine_payment?.status === 'pending' ? (
                        <span className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-[#FEF3C7] px-3 py-1.5 text-[11px] font-bold text-[#854D0E]">
                          <Clock className="h-3.5 w-3.5" /> UTR {l.latest_fine_payment.utr_ref} · Pending Admin Verification
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setPayLoanId(l.id)
                            setUtrRef('')
                            setPayErr(null)
                          }}
                          className="btn-primary py-1.5 text-xs"
                          title="Scan PVPSIT Library UPI QR and submit your UTR reference"
                        >
                          <IndianRupee className="h-3.5 w-3.5" /> Pay Fine (₹{l.fine_outstanding})
                        </button>
                      )}
                    </div>
                  )}
                  {l.fine_outstanding === 0 && l.latest_fine_payment?.status === 'verified' && (
                    <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-800 border border-emerald-200">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Fine Cleared (UTR {l.latest_fine_payment.utr_ref})
                    </span>
                  )}
                  <button
                    onClick={() => renewMut.mutate(l.id)}
                    disabled={l.renewed_count >= 1 || l.fine_outstanding > 0 || renewMut.isPending}
                    className="btn-secondary py-1.5 text-xs"
                    title={
                      l.fine_outstanding > 0
                        ? `Pay and clear your ₹${l.fine_outstanding} overdue fine before renewing`
                        : 'Extend due date by 15 days'
                    }
                  >
                    <RefreshCw className="h-3.5 w-3.5" />{' '}
                    {l.renewed_count >= 1 ? 'Renewed' : l.fine_outstanding > 0 ? 'Pay Fine to Renew' : 'Renew'}
                  </button>
                </div>
                {l.fine_outstanding > 0 && l.latest_fine_payment?.status === 'rejected' && (
                  <p className="w-full rounded-xl bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700">
                    Previous UTR ({l.latest_fine_payment.utr_ref}) was declined by librarian
                    {l.latest_fine_payment.note ? `: ${l.latest_fine_payment.note}` : '. Please pay again with a valid UTR.'}
                  </p>
                )}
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
      {/* UPI Fine Payment Modal */}
      {payLoanId !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1A11]/50 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl border border-amber-200 bg-[#FFFDF7] p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FEF08A] text-[#713F12]">
                  <QrCode className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-serif text-xl font-bold text-[#1F1A11]">Pay Library Fine via UPI</h3>
                  <p className="text-[11px] text-[#786B53]">Scan QR, pay exact fine, then enter your unique UTR</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPayLoanId(null)
                  setPayErr(null)
                }}
                className="rounded-full bg-amber-100/70 p-1.5 text-[#473D2B] hover:bg-amber-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {qrLoading || !fineQrInfo ? (
              <p className="py-8 text-center text-xs text-[#786B53]">Generating exact-amount UPI QR…</p>
            ) : (
              <>
                <div className="rounded-2xl border border-amber-200 bg-[#FFFBEB] p-3.5 text-xs">
                  <p className="font-bold text-[#1F1A11]">{fineQrInfo.book_title}</p>
                  <p className="text-[#786B53]">
                    Copy <span className="font-mono">{fineQrInfo.accession_no}</span> · {fineQrInfo.days_overdue} day(s) overdue
                  </p>
                  <div className="mt-2 flex items-center justify-between border-t border-amber-200/70 pt-2">
                    <span className="font-semibold text-[#5C4918]">Amount Payable</span>
                    <span className="font-serif text-2xl font-bold text-rose-700">₹{fineQrInfo.fine_outstanding}</span>
                  </div>
                </div>

                {/* Instant Auto-Verified Razorpay Checkout (Clears fine in ~2s with zero manual admin verification!) */}
                {rzpStatus?.enabled && (
                  <div className="rounded-2xl border-2 border-emerald-300 bg-emerald-50/75 p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-900">
                        <Zap className="h-4 w-4 text-emerald-600" /> Instant Auto-Verify (Razorpay UPI / Cards)
                      </span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-extrabold uppercase text-emerald-800 border border-emerald-200">
                        {rzpStatus.mode === 'test' ? 'Test Mode' : 'Live'}
                      </span>
                    </div>
                    <p className="text-[11px] text-emerald-800/90">
                      Pay in 1 click — cryptographically verified by Razorpay in ~2 seconds and clears your fine to ₹0 automatically (no UTR typing or admin wait!).
                    </p>
                    <button
                      type="button"
                      onClick={() => payViaRazorpay(payLoanId)}
                      disabled={rzpBusy}
                      className="btn-primary w-full justify-center py-2.5 text-xs"
                    >
                      <ShieldCheck className="h-4 w-4" />{' '}
                      {rzpBusy ? 'Opening Razorpay Checkout…' : `Pay ₹${fineQrInfo.fine_outstanding} Instantly (Auto-Verify)`}
                    </button>
                  </div>
                )}

                {rzpStatus?.enabled && (
                  <div className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-wider text-[#A3957B]">
                    <div className="h-px flex-1 bg-amber-200" />
                    <span>Or pay manually via UPI QR & UTR</span>
                    <div className="h-px flex-1 bg-amber-200" />
                  </div>
                )}

                <div className="flex flex-col items-center rounded-2xl border border-amber-200 bg-white p-4">
                  {fineQrInfo.dynamic_upi_qr ? (
                    <img
                      src={fineQrInfo.dynamic_upi_qr}
                      alt="PVPSIT Library Fine UPI QR"
                      className="h-48 w-48 rounded-xl border border-amber-100 object-contain"
                    />
                  ) : fineQrInfo.static_upi_qr_url ? (
                    <img
                      src={fineQrInfo.static_upi_qr_url}
                      alt="Library UPI QR"
                      className="h-48 w-48 rounded-xl border border-amber-100 object-contain"
                    />
                  ) : null}
                  <p className="mt-2 font-mono text-xs font-bold text-[#1F1A11]">{fineQrInfo.upi_vpa}</p>
                  <p className="text-[11px] text-[#786B53]">{fineQrInfo.upi_payee_name}</p>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    setPayErr(null)
                    payFineMut.mutate()
                  }}
                  className="space-y-3"
                >
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#473D2B]">
                      UPI Transaction ID / UTR Number *
                    </label>
                    <input
                      required
                      minLength={4}
                      value={utrRef}
                      onChange={(e) => {
                        setUtrRef(e.target.value)
                        if (payErr) setPayErr(null)
                      }}
                      placeholder="e.g. 432198765432 or UTR-VAS-9901"
                      className="input font-mono text-xs"
                    />
                    <p className="mt-1 text-[10.5px] text-[#786B53]">
                      Duplicate UTRs are automatically blocked. Librarian verifies UTR to clear your fine.
                    </p>
                  </div>

                  {payErr && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
                      {payErr}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPayLoanId(null)}
                      className="btn-secondary text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={payFineMut.isPending || utrRef.trim().length < 4}
                      className="btn-primary text-xs"
                    >
                      {payFineMut.isPending ? 'Submitting…' : 'Submit UTR for Verification'}
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
