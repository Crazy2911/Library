import { useState } from 'react'
import { CheckCircle2, Download, IndianRupee, Printer } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, downloadPdfFile, formatDateTimeIST } from '../../lib/api'
import type { PrintJob } from '../../types'

export function AdminPrintPage() {
  const qc = useQueryClient()
  const [downloadingId, setDownloadingId] = useState<number | null>(null)

  const handleDownload = async (j: PrintJob) => {
    setDownloadingId(j.id)
    try {
      const safeName = j.file_name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_')
      await downloadPdfFile(j.download_url, `EasyPrint_${j.id}_${safeName}.pdf`)
    } finally {
      setDownloadingId(null)
    }
  }

  const { data } = useQuery({
    queryKey: ['admin-print-jobs'],
    queryFn: () => api<{ items: PrintJob[]; total_revenue: number }>('/api/print/admin/jobs'),
    refetchInterval: 10000,
  })

  const statusMut = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) =>
      api(`/api/print/admin/jobs/${id}/status?status=${status}`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-print-jobs'] }),
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">EasyPrint Queue & Revenue Log</h1>
          <p className="mt-0.5 text-xs text-[#786B53]">Verify student UPI payments, open print-ready PDFs, and mark jobs printed</p>
        </div>
        <div className="card-success flex items-center gap-2.5 px-4 py-2.5">
          <IndianRupee className="h-5 w-5 text-emerald-700" />
          <div>
            <p className="text-[10px] font-bold uppercase text-emerald-800">Collected Print Revenue</p>
            <p className="font-serif text-2xl font-bold text-emerald-900">₹{data?.total_revenue ?? 0}</p>
          </div>
        </div>
      </div>

      <div className="card p-5">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="pb-2">Student</th>
                <th className="pb-2">Document</th>
                <th className="pb-2">Options</th>
                <th className="pb-2">Sheets / Cost</th>
                <th className="pb-2">UTR / Status</th>
                <th className="pb-2">Date</th>
                <th className="pb-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-amber-100/80">
              {(data?.items || []).map((j) => (
                <tr
                  key={j.id}
                  className={
                    j.status === 'awaiting_payment'
                      ? 'bg-amber-50/70'
                      : j.status === 'printed'
                        ? 'bg-emerald-50/35'
                        : ''
                  }
                >
                  <td className="py-3 pl-2">
                    <p className="font-bold text-[#1F1A11]">{j.user_name}</p>
                    <p className="text-[#786B53]">{j.user_roll_no}</p>
                  </td>
                  <td className="py-3 font-semibold text-[#1F1A11]">{j.file_name}</td>
                  <td className="py-3 text-[#5C513D]">
                    {j.options.sided} · {j.options.color ? 'Colour' : 'B/W'} · {j.options.pages_per_sheet}-up × {j.options.copies}
                  </td>
                  <td className="py-3 font-bold">
                    {j.sheets} sh · ₹{j.cost}
                  </td>
                  <td className="py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        j.status === 'printed'
                          ? 'bg-emerald-100 text-emerald-800'
                          : j.status === 'paid'
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {j.status.replace('_', ' ')}
                    </span>
                    {j.payment_ref && <p className="mt-0.5 font-mono text-[10px] text-[#8C7E65]">{j.payment_ref}</p>}
                  </td>
                  <td className="py-3 text-[#786B53]">{formatDateTimeIST(j.created_at)}</td>
                  <td className="py-3 pr-2 text-right whitespace-nowrap space-x-1">
                    {j.status === 'awaiting_payment' && (
                      <button
                        onClick={() => statusMut.mutate({ id: j.id, status: 'paid' })}
                        className="btn-secondary px-2.5 py-1.5 text-xs"
                        title="Confirm UPI transaction received"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Verify Paid
                      </button>
                    )}
                    {j.status !== 'printed' && (
                      <button
                        onClick={() => statusMut.mutate({ id: j.id, status: 'printed' })}
                        className="btn-approve"
                        title="Mark printed and notify student for counter pickup"
                      >
                        <Printer className="h-3.5 w-3.5" /> Mark Printed
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDownload(j)}
                      disabled={downloadingId === j.id}
                      className="btn-ghost"
                      title="Download print-ready A4 PDF"
                    >
                      <Download className="h-3.5 w-3.5" /> {downloadingId === j.id ? '…' : 'PDF'}
                    </button>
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
