import { useState } from 'react'
import { CheckCircle2, Download, FileText, Printer, QrCode, ShieldCheck, Sparkles, Upload, Zap } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, downloadPdfFile, formatDateTimeIST } from '../lib/api'
import { openRazorpayCheckout } from '../lib/razorpay'
import type { PrintJob } from '../types'

export function EasyPrintPage() {
  const qc = useQueryClient()
  const [activeJob, setActiveJob] = useState<PrintJob | null>(null)
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [sided, setSided] = useState<'single' | 'double'>('single')
  const [color, setColor] = useState(false)
  const [pps, setPps] = useState(1)
  const [copies, setCopies] = useState(1)
  const [autoCrop, setAutoCrop] = useState(true)
  const [enhance, setEnhance] = useState(true)
  const [runOcr, setRunOcr] = useState(false)
  const [paymentRef, setPaymentRef] = useState('')
  const [previewSalt, setPreviewSalt] = useState(0)
  const [downloadingId, setDownloadingId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [rzpBusy, setRzpBusy] = useState(false)

  const { data: rzpStatus } = useQuery({
    queryKey: ['razorpay-status'],
    queryFn: () => api<{ enabled: boolean; mode: string; key_id: string }>('/api/payments/razorpay/status'),
    staleTime: 30000,
  })

  const payPrintViaRazorpay = async (job: PrintJob) => {
    setError(null)
    setRzpBusy(true)
    try {
      const order = await api<any>(`/api/payments/razorpay/print-order/${job.id}`, { method: 'POST' })
      await openRazorpayCheckout({
        key: order.key_id,
        amount: order.amount_paise,
        currency: order.currency,
        name: 'PVPSIT EasyPrint',
        description: order.description,
        order_id: order.order_id,
        prefill: order.prefill,
        onSuccess: async (resp) => {
          try {
            const res = await api<any>(`/api/payments/razorpay/print-verify/${job.id}`, {
              method: 'POST',
              body: JSON.stringify(resp),
            })
            setActiveJob((prev) => (prev ? { ...prev, status: res.status || 'paid', payment_ref: res.payment_ref } : prev))
            qc.invalidateQueries({ queryKey: ['my-print-jobs'] })
          } catch (err: any) {
            setError(err.message || 'Razorpay verification failed')
          } finally {
            setRzpBusy(false)
          }
        },
        onDismiss: () => setRzpBusy(false),
        onError: (errText) => {
          setError(errText)
          setRzpBusy(false)
        },
      })
    } catch (e: any) {
      setError(e.message || 'Could not open Razorpay Checkout')
      setRzpBusy(false)
    }
  }

  const handleDownload = async (job: PrintJob) => {
    setError(null)
    setDownloadingId(job.id)
    try {
      const safeName = job.file_name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_')
      await downloadPdfFile(job.download_url, `EasyPrint_${job.id}_${safeName}.pdf`)
    } catch (e: any) {
      setError(e.message || 'Could not download PDF')
    } finally {
      setDownloadingId(null)
    }
  }

  const { data: cfg } = useQuery({
    queryKey: ['print-config'],
    queryFn: () =>
      api<{
        price_bw: number
        price_color: number
        upi_vpa: string
        upi_payee_name: string
        upi_qr_image_url: string
        ocr_available: boolean
      }>('/api/print/config'),
  })

  const { data: myJobsData } = useQuery({
    queryKey: ['my-print-jobs'],
    queryFn: () => api<{ items: PrintJob[] }>('/api/print/my-jobs'),
  })

  const uploadMut = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData()
      fd.append('file', file)
      return api<PrintJob>('/api/print/jobs', { method: 'POST', body: fd })
    },
    onSuccess: (job) => {
      setError(null)
      setActiveJob(job)
      setSided(job.options.sided || 'single')
      setColor(Boolean(job.options.color))
      setPps(job.options.pages_per_sheet || 1)
      setCopies(job.options.copies || 1)
      setAutoCrop(job.options.auto_crop !== false)
      setEnhance(job.options.enhance_contrast !== false)
      setStep(2)
      setPreviewSalt((s) => s + 1)
      qc.invalidateQueries({ queryKey: ['my-print-jobs'] })
    },
    onError: (e: any) => setError(e.message),
  })

  const updateOptsMut = useMutation({
    mutationFn: (opts: any) =>
      api<PrintJob>(`/api/print/jobs/${activeJob!.id}/options`, {
        method: 'PUT',
        body: JSON.stringify(opts),
      }),
    onSuccess: (job) => {
      setActiveJob(job)
      setPreviewSalt((s) => s + 1)
      qc.invalidateQueries({ queryKey: ['my-print-jobs'] })
    },
    onError: (e: any) => setError(e.message),
  })

  const payMut = useMutation({
    mutationFn: () =>
      api<PrintJob>(`/api/print/jobs/${activeJob!.id}/submit-payment`, {
        method: 'POST',
        body: JSON.stringify({ payment_ref: paymentRef.trim() || `UTR-${Date.now().toString().slice(-8)}` }),
      }),
    onSuccess: (job) => {
      setActiveJob(job)
      qc.invalidateQueries({ queryKey: ['my-print-jobs'] })
    },
  })

  const applyOptions = (overrides: Partial<{
    sided: 'single' | 'double'
    color: boolean
    pages_per_sheet: number
    copies: number
    auto_crop: boolean
    enhance_contrast: boolean
    run_ocr: boolean
  }> = {}) => {
    if (!activeJob) return
    const next = {
      sided: overrides.sided ?? sided,
      color: overrides.color ?? color,
      pages_per_sheet: overrides.pages_per_sheet ?? pps,
      copies: overrides.copies ?? copies,
      auto_crop: overrides.auto_crop ?? autoCrop,
      enhance_contrast: overrides.enhance_contrast ?? enhance,
      run_ocr: overrides.run_ocr ?? runOcr,
    }
    updateOptsMut.mutate(next)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">EasyPrint Studio</h1>
          <p className="mt-0.5 text-xs text-[#786B53]">
            Upload photo or PDF → OpenCV auto-crop & enhance → Flat ₹{cfg?.price_bw ?? 2}/A4 sheet (B/W) · ₹{cfg?.price_color ?? 10} Colour → UPI QR → Print-ready PDF
          </p>
        </div>
        {activeJob && (
          <button
            onClick={() => {
              setActiveJob(null)
              setStep(1)
            }}
            className="btn-secondary text-xs"
            title="Start a new EasyPrint upload"
          >
            + New File
          </button>
        )}
      </div>

      {/* Stepper */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { n: 1, label: '1. Upload / Capture' },
          { n: 2, label: '2. Crop & Print Options' },
          { n: 3, label: '3. UPI Pay & Download PDF' },
        ].map((s) => (
          <button
            key={s.n}
            disabled={s.n > 1 && !activeJob}
            onClick={() => activeJob && setStep(s.n as 1 | 2 | 3)}
            className={`rounded-2xl border px-3 py-2.5 text-xs font-bold transition ${
              step === s.n
                ? 'border-amber-400 bg-[#FACC15] text-[#1F1A11] shadow-sm'
                : s.n < step
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200/70 bg-white text-[#A3957B]'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {error && <p className="rounded-xl bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">{error}</p>}

      {/* Step 1: Upload */}
      {step === 1 && (
        <div className="card-warm p-10 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-[#FEF08A] text-[#713F12] shadow-sm">
            <Upload className="h-7 w-7" />
          </div>
          <h2 className="mt-4 font-serif text-2xl font-bold text-[#1F1A11]">Upload a document photo or PDF</h2>
          <p className="mt-1 text-xs text-slate-500">
            Photos are automatically edge-detected, perspective-cropped, and contrast-enhanced by OpenCV.
          </p>
          <label className="btn-primary mt-5 cursor-pointer">
            <Upload className="h-4 w-4" />
            {uploadMut.isPending ? 'Processing with OpenCV…' : 'Choose Photo or PDF'}
            <input
              type="file"
              accept=".pdf,image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) uploadMut.mutate(file)
              }}
            />
          </label>
          <p className="mt-3 text-[11px] text-slate-400">Supports PDF, JPG, PNG, WEBP up to 25 MB</p>
        </div>
      )}

      {/* Step 2: Preview & Plain-Language Options */}
      {step === 2 && activeJob && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="card p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">
                Processed Preview · {activeJob.file_name} ({activeJob.source_pages} pg)
              </span>
              <div className="flex items-center gap-2">
                {!activeJob.file_name.toLowerCase().endsWith('.pdf') && autoCrop && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                      activeJob.options.auto_cropped
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {activeJob.options.auto_cropped ? 'Page Auto-Cropped' : 'Full Frame Kept (Safe)'}
                  </span>
                )}
                {updateOptsMut.isPending && (
                  <span className="text-[11px] font-medium text-blue-600">Updating preview…</span>
                )}
              </div>
            </div>
            <div className="flex min-h-[300px] items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100 p-3">
              <img
                src={`${activeJob.preview_url}?v=${previewSalt}`}
                alt="Document preview"
                className="max-h-[420px] rounded-lg shadow"
              />
            </div>

            {activeJob.ocr_text && (
              <div className="mt-3 rounded-xl bg-slate-50 p-3">
                <p className="text-[11px] font-bold text-slate-700">Extracted OCR Text</p>
                <pre className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap text-[11px] text-slate-600">
                  {activeJob.ocr_text}
                </pre>
              </div>
            )}
          </div>

          <div className="card space-y-5 p-5">
            <h3 className="text-sm font-bold text-slate-900">Simple Print Options</h3>

            {/* One-sided vs Both-sided */}
            <div>
              <label className="mb-2 block text-xs font-semibold text-slate-600">Paper Sides</label>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { val: 'single' as const, title: 'Print on ONE side', sub: 'Standard single-sided' },
                  { val: 'double' as const, title: 'Print on BOTH sides', sub: 'Saves half the sheets (still ₹2/sheet!)' },
                ].map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => {
                      setSided(opt.val)
                      applyOptions({ sided: opt.val })
                    }}
                    className={`rounded-2xl border p-3 text-left transition ${
                      sided === opt.val
                        ? 'border-amber-400 bg-[#FEF9C3] ring-2 ring-amber-300/40'
                        : 'border-amber-200/80 bg-white hover:bg-amber-50/50'
                    }`}
                  >
                    <p className="text-xs font-bold text-slate-900">{opt.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">{opt.sub}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* B/W vs Colour */}
            <div>
              <label className="mb-2 block text-xs font-semibold text-slate-600">Ink Mode</label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setColor(false)
                    applyOptions({ color: false })
                  }}
                  className={`rounded-2xl border p-3 text-left ${
                    !color ? 'border-amber-400 bg-[#FEF9C3] ring-2 ring-amber-300/40' : 'border-amber-200/80 bg-white'
                  }`}
                >
                  <p className="text-xs font-bold text-slate-900">Black & White</p>
                  <p className="text-[11px] text-slate-500">₹{cfg?.price_bw ?? 2} flat / A4 sheet</p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setColor(true)
                    applyOptions({ color: true })
                  }}
                  className={`rounded-2xl border p-3 text-left ${
                    color ? 'border-amber-400 bg-[#FEF9C3] ring-2 ring-amber-300/40' : 'border-amber-200/80 bg-white'
                  }`}
                >
                  <p className="text-xs font-bold text-slate-900">Colour Print</p>
                  <p className="text-[11px] text-slate-500">₹{cfg?.price_color ?? 10} / A4 sheet</p>
                </button>
              </div>
            </div>

            {/* Pages per sheet + Copies */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="mb-2 block text-xs font-semibold text-slate-600">Pages per Side</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[1, 2, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        setPps(n)
                        applyOptions({ pages_per_sheet: n })
                      }}
                      className={`rounded-xl border py-2 text-xs font-bold ${
                        pps === n ? 'border-amber-400 bg-[#FACC15] text-[#1F1A11]' : 'border-amber-200 bg-white text-[#473D2B]'
                      }`}
                    >
                      {n}-up
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs font-semibold text-slate-600">Copies</label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const c = Math.max(1, copies - 1)
                      setCopies(c)
                      applyOptions({ copies: c })
                    }}
                    className="btn-secondary px-3 py-1.5"
                  >
                    −
                  </button>
                  <span className="flex-1 text-center text-sm font-extrabold">{copies}</span>
                  <button
                    type="button"
                    onClick={() => {
                      const c = Math.min(20, copies + 1)
                      setCopies(c)
                      applyOptions({ copies: c })
                    }}
                    className="btn-secondary px-3 py-1.5"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            {/* Image Enhancement toggles */}
            <div className="flex flex-wrap gap-4 border-t border-slate-100 pt-3 text-xs">
              <label className="flex items-center gap-1.5 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={autoCrop}
                  onChange={(e) => {
                    setAutoCrop(e.target.checked)
                    applyOptions({ auto_crop: e.target.checked })
                  }}
                />
                OpenCV Auto-Crop
              </label>
              <label className="flex items-center gap-1.5 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={enhance}
                  onChange={(e) => {
                    setEnhance(e.target.checked)
                    applyOptions({ enhance_contrast: e.target.checked })
                  }}
                />
                Contrast Enhance
              </label>
              {activeJob.ocr_available && (
                <label className="flex items-center gap-1.5 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={runOcr}
                    onChange={(e) => {
                      setRunOcr(e.target.checked)
                      applyOptions({ run_ocr: e.target.checked })
                    }}
                  />
                  <Sparkles className="h-3.5 w-3.5 text-amber-600" /> Run Tesseract OCR
                </label>
              )}
            </div>

            {/* Live Cost Estimator */}
            <div className="rounded-3xl border border-amber-300 bg-gradient-to-r from-[#FEF9C3] to-[#FDE047] p-5 text-[#1F1A11]">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#854D0E]">Cost Estimator</p>
              <div className="mt-1 flex items-baseline justify-between">
                <p className="text-sm font-bold text-[#473D2B]">{activeJob.cost_formula}</p>
                <p className="font-serif text-3xl font-bold text-[#1F1A11]">₹{activeJob.cost}</p>
              </div>
            </div>

            <button
              onClick={() => setStep(3)}
              className="btn-primary w-full py-3"
              title="Proceed to UPI QR payment and downloadable print-ready PDF"
            >
              Continue to Pay →
            </button>
          </div>
        </div>
      )}

      {/* Step 3: UPI QR Payment & Download Ready PDF */}
      {step === 3 && activeJob && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="card space-y-4 p-6 text-center">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#FEF3C7] px-3.5 py-1 text-xs font-extrabold text-[#854D0E]">
              {rzpStatus?.enabled ? (
                <>
                  <Zap className="h-4 w-4 text-emerald-700" /> Fast Checkout · Instant Auto-Verify
                </>
              ) : (
                <>
                  <QrCode className="h-4 w-4" /> Scan to Pay via any UPI App
                </>
              )}
            </div>
            <p className="text-2xl font-extrabold text-slate-900">₹{activeJob.cost}</p>
            <p className="text-xs text-slate-500">{activeJob.cost_formula} · Job #{activeJob.id}</p>

            {activeJob.status === 'draft' && rzpStatus?.enabled && (
              <div className="mx-auto max-w-sm rounded-2xl border-2 border-emerald-300 bg-emerald-50/75 p-4 text-left space-y-2.5">
                <div className="flex items-center justify-between text-xs font-extrabold text-emerald-900">
                  <span className="inline-flex items-center gap-1.5">
                    <Zap className="h-4 w-4 text-emerald-600" /> Razorpay Instant Pay
                  </span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] uppercase border border-emerald-200">
                    {rzpStatus.mode === 'test' ? 'Test Mode' : 'Live'}
                  </span>
                </div>
                <p className="text-[11px] text-emerald-900/80">
                  Auto-verifies your payment in ~2 seconds and queues your print job immediately — zero UTR typing!
                </p>
                <button
                  type="button"
                  onClick={() => payPrintViaRazorpay(activeJob)}
                  disabled={rzpBusy}
                  className="btn-primary w-full justify-center py-2.5 text-xs"
                >
                  <ShieldCheck className="h-4 w-4" />{' '}
                  {rzpBusy ? 'Opening Razorpay Checkout…' : `Pay ₹${activeJob.cost} Instantly (Razorpay)`}
                </button>
              </div>
            )}

            {activeJob.status === 'draft' && rzpStatus?.enabled && (
              <div className="mx-auto flex max-w-sm items-center gap-2 text-[10.5px] font-bold uppercase tracking-wider text-[#A3957B]">
                <div className="h-px flex-1 bg-amber-200" />
                <span>Or pay manually via UPI QR</span>
                <div className="h-px flex-1 bg-amber-200" />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-6 py-2">
              {activeJob.dynamic_upi_qr && (
                <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
                  <img src={activeJob.dynamic_upi_qr} alt="UPI QR" className="mx-auto h-44 w-44" />
                  <p className="mt-1.5 text-[11px] font-semibold text-slate-700">
                    Exact Amount UPI QR ({activeJob.upi_vpa})
                  </p>
                </div>
              )}
              {activeJob.static_upi_qr_url && (
                <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
                  <img src={activeJob.static_upi_qr_url} alt="Library UPI QR" className="mx-auto h-44 w-44 object-contain" />
                  <p className="mt-1.5 text-[11px] font-semibold text-slate-700">Admin Uploaded Library QR</p>
                </div>
              )}
            </div>

            {activeJob.status === 'draft' ? (
              <div className="mx-auto max-w-sm space-y-2.5">
                <input
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="Enter UPI UTR / Ref # (manual fallback)"
                  className="input text-xs"
                />
                <button
                  onClick={() => payMut.mutate()}
                  disabled={payMut.isPending}
                  className={rzpStatus?.enabled ? 'btn-secondary w-full' : 'btn-primary w-full'}
                  title="Submit your UPI payment reference to the library print queue"
                >
                  <CheckCircle2 className="h-4 w-4" /> Confirm Manual Payment
                </button>
              </div>
            ) : (
              <div className="mx-auto max-w-sm rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                Payment verified ({activeJob.payment_ref}) · Status: <span className="uppercase">{activeJob.status}</span>
              </div>
            )}
          </div>

          <div className="card flex flex-col justify-between p-6">
            <div>
              <div className="flex items-center gap-2 text-amber-700">
                <Printer className="h-5 w-5" />
                <h3 className="font-serif text-xl font-bold text-[#1F1A11]">Print-Ready A4 PDF Output</h3>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                Your file has been formatted with your exact layout ({activeJob.options.sided}-sided,{' '}
                {activeJob.options.pages_per_sheet}-up, {activeJob.options.color ? 'Colour' : 'Black & White'},{' '}
                {activeJob.options.copies} copy/copies). Open or download the PDF below — this is exactly what the library printer receives.
              </p>

              <div className="mt-4 space-y-2 rounded-xl bg-slate-50 p-4 text-xs">
                <div className="flex justify-between"><span className="text-slate-500">File</span><span className="font-semibold">{activeJob.file_name}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Physical A4 Sheets</span><span className="font-semibold">{activeJob.sheets}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Total Cost</span><span className="font-bold text-slate-900">₹{activeJob.cost}</span></div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => handleDownload(activeJob)}
                disabled={downloadingId === activeJob.id}
                className="btn-primary flex-1 py-3"
                title="Generate and download the print-ready A4 PDF"
              >
                <Download className="h-4 w-4" />{' '}
                {downloadingId === activeJob.id ? 'Generating PDF…' : 'Download PDF'}
              </button>
              <button onClick={() => setStep(2)} className="btn-secondary">
                Edit Options
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Recent Print Jobs */}
      <div className="card p-5">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-[#1F1A11]">
          <FileText className="h-4 w-4 text-amber-600" /> Your Print History
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="pb-2">Document</th>
                <th className="pb-2">Layout</th>
                <th className="pb-2">Sheets</th>
                <th className="pb-2">Cost</th>
                <th className="pb-2">Status</th>
                <th className="pb-2">Date</th>
                <th className="pb-2 text-right">PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(myJobsData?.items || []).map((j) => (
                <tr key={j.id}>
                  <td className="py-2.5 font-semibold text-slate-800">{j.file_name}</td>
                  <td className="py-2.5 text-slate-500">
                    {j.options.sided} · {j.options.color ? 'Colour' : 'B/W'} · {j.options.pages_per_sheet}-up
                  </td>
                  <td className="py-2.5">{j.sheets}</td>
                  <td className="py-2.5 font-bold">₹{j.cost}</td>
                  <td className="py-2.5">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                      {j.status.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="py-2.5 text-slate-500">{formatDateTimeIST(j.created_at)}</td>
                  <td className="py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => handleDownload(j)}
                      disabled={downloadingId === j.id}
                      className="btn-ghost px-2 py-1 text-xs font-bold text-[#854D0E]"
                    >
                      {downloadingId === j.id ? '…' : 'Download PDF'}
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
