import { useEffect, useState } from 'react'
import { Copy, Database, Mail, RefreshCw, Save, ShieldCheck, Upload, Zap } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'

export function AdminSettingsPage() {
  const qc = useQueryClient()
  const [form, setForm] = useState<any>(null)
  const [smtpPassword, setSmtpPassword] = useState('')
  const [razorpaySecret, setRazorpaySecret] = useState('')
  const [razorpayWebhookSecret, setRazorpayWebhookSecret] = useState('')
  const [testEmail, setTestEmail] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const { data } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => api<any>('/api/admin/settings'),
  })

  const { data: sysStatus, refetch: refetchStatus } = useQuery({
    queryKey: ['admin-system-status'],
    queryFn: () => api<any>('/api/admin/system-status'),
  })

  const resetMut = useMutation({
    mutationFn: () => api('/api/admin/reset-demo', { method: 'POST' }),
    onSuccess: () => {
      setMsg({ ok: true, text: 'Demo database reset to clean seeded state!' })
      qc.invalidateQueries()
      refetchStatus()
    },
    onError: (e: any) => setMsg({ ok: false, text: e.message }),
  })

  useEffect(() => {
    if (data && !form) setForm(data)
  }, [data, form])

  const saveMut = useMutation({
    mutationFn: () => {
      const updates: any = {
        fine_per_day: Number(form.fine_per_day),
        print_price_bw: Number(form.print_price_bw),
        print_price_color: Number(form.print_price_color),
        upi_vpa: form.upi_vpa,
        upi_payee_name: form.upi_payee_name,
        no_show_minutes: Number(form.no_show_minutes),
        smtp_host: form.smtp_host || 'smtp-relay.brevo.com',
        smtp_port: Number(form.smtp_port || 587),
        smtp_user: form.smtp_user,
        smtp_from_email: form.smtp_from_email,
        smtp_from_name: form.smtp_from_name,
        razorpay_key_id: (form.razorpay_key_id || '').trim(),
        borrow_limit: {
          student: Number(form.borrow_limit?.student ?? 3),
          faculty: Number(form.borrow_limit?.faculty ?? 5),
          admin: 10,
        },
        loan_days: {
          student: Number(form.loan_days?.student ?? 30),
          faculty: Number(form.loan_days?.faculty ?? 45),
          admin: 45,
        },
      }
      if (smtpPassword.trim()) updates.smtp_password = smtpPassword.trim()
      if (razorpaySecret.trim()) updates.razorpay_key_secret = razorpaySecret.trim()
      if (razorpayWebhookSecret.trim()) updates.razorpay_webhook_secret = razorpayWebhookSecret.trim()
      return api('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ updates }) })
    },
    onSuccess: (updated) => {
      setForm(updated)
      setSmtpPassword('')
      setRazorpaySecret('')
      setRazorpayWebhookSecret('')
      setMsg({ ok: true, text: 'Settings saved!' })
      qc.invalidateQueries({ queryKey: ['admin-settings'] })
      qc.invalidateQueries({ queryKey: ['razorpay-status'] })
    },
    onError: (e: any) => setMsg({ ok: false, text: e.message }),
  })

  const testEmailMut = useMutation({
    mutationFn: () =>
      api<{ status: string; recipient_email: string; error?: string }>('/api/admin/test-email', {
        method: 'POST',
        body: JSON.stringify({ to_email: testEmail.trim() }),
      }),
    onSuccess: (res) => {
      if (res.status === 'sent') {
        setMsg({ ok: true, text: `Live test email SENT to ${res.recipient_email}! Check your inbox.` })
      } else {
        setMsg({ ok: false, text: `Email ${res.status}: ${res.error || 'Check Brevo/SMTP credentials'}` })
      }
      qc.invalidateQueries({ queryKey: ['admin-emails'] })
    },
    onError: (e: any) => setMsg({ ok: false, text: e.message }),
  })

  const uploadQr = async (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    const res = await api<{ upi_qr_image_url: string }>('/api/admin/upload-upi-qr', { method: 'POST', body: fd })
    setForm((f: any) => ({ ...f, upi_qr_image_url: res.upi_qr_image_url }))
    setMsg({ ok: true, text: 'Library static UPI QR image uploaded — now shown at every student EasyPrint checkout.' })
  }

  if (!form) return <div className="card p-8 text-center text-xs text-slate-500">Loading settings…</div>

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">Library Policy, EasyPrint & Email Settings</h1>
        <p className="mt-0.5 text-xs text-[#786B53]">Configure borrowing limits, ₹ fine rate, EasyPrint pricing, UPI QR image, and Gmail App Password</p>
      </div>

      {msg && (
        <div className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Circulation & Seat Rules */}
        <div className="card space-y-4 p-5">
          <h2 className="text-sm font-bold text-slate-900">Circulation & Seat Policy</h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Overdue Fine (₹/day)</label>
              <input type="number" value={form.fine_per_day} onChange={(e) => setForm({ ...form, fine_per_day: e.target.value })} className="input text-xs" />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Seat No-Show Auto-Release (min)</label>
              <input type="number" value={form.no_show_minutes} onChange={(e) => setForm({ ...form, no_show_minutes: e.target.value })} className="input text-xs" />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Student Borrow Limit</label>
              <input
                type="number"
                value={form.borrow_limit?.student ?? 3}
                onChange={(e) => setForm({ ...form, borrow_limit: { ...form.borrow_limit, student: e.target.value } })}
                className="input text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Faculty Borrow Limit</label>
              <input
                type="number"
                value={form.borrow_limit?.faculty ?? 5}
                onChange={(e) => setForm({ ...form, borrow_limit: { ...form.borrow_limit, faculty: e.target.value } })}
                className="input text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Student Loan Period (days)</label>
              <input
                type="number"
                value={form.loan_days?.student ?? 30}
                onChange={(e) => setForm({ ...form, loan_days: { ...form.loan_days, student: e.target.value } })}
                className="input text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Faculty Loan Period (days)</label>
              <input
                type="number"
                value={form.loan_days?.faculty ?? 45}
                onChange={(e) => setForm({ ...form, loan_days: { ...form.loan_days, faculty: e.target.value } })}
                className="input text-xs"
              />
            </div>
          </div>

          <h2 className="border-t border-slate-100 pt-4 text-sm font-bold text-slate-900">
            Email Delivery — Brevo (Recommended) or Gmail SMTP
          </h2>
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="mb-1 block font-semibold text-slate-600">SMTP Host</label>
                <input
                  value={form.smtp_host || 'smtp-relay.brevo.com'}
                  onChange={(e) => setForm({ ...form, smtp_host: e.target.value })}
                  placeholder="smtp-relay.brevo.com"
                  className="input text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-600">Port</label>
                <input
                  type="number"
                  value={form.smtp_port ?? 587}
                  onChange={(e) => setForm({ ...form, smtp_port: e.target.value })}
                  className="input text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">
                Verified Sender Email (From)
              </label>
              <input
                value={form.smtp_from_email || ''}
                onChange={(e) => setForm({ ...form, smtp_from_email: e.target.value })}
                placeholder="your-verified-email@gmail.com"
                className="input text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">
                SMTP Login / User <span className="font-normal text-slate-400">(optional if using Brevo xkeysib- API key)</span>
              </label>
              <input
                value={form.smtp_user || ''}
                onChange={(e) => setForm({ ...form, smtp_user: e.target.value })}
                placeholder="e.g. 8a12b3001@smtp-brevo.com"
                className="input text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">
                Brevo API Key (xkeysib-…) or SMTP Key / Password{' '}
                {form.smtp_password_configured && <span className="text-emerald-700">(Configured ✓)</span>}
              </label>
              <input
                type="password"
                value={smtpPassword}
                onChange={(e) => setSmtpPassword(e.target.value)}
                placeholder="Paste Brevo xkeysib-... or xsmtpsib-... key"
                className="input text-xs"
              />
            </div>
            <div className="flex gap-2 pt-1">
              <input
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="Send test email to…"
                className="input flex-1 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() => testEmailMut.mutate()}
                disabled={!testEmail.trim() || testEmailMut.isPending}
                className="btn-secondary shrink-0 py-2 text-xs"
                title="Save settings first, then send a live test email"
              >
                <Mail className="h-3.5 w-3.5" /> {testEmailMut.isPending ? 'Sending…' : 'Send Test'}
              </button>
            </div>
          </div>
        </div>

        {/* EasyPrint Pricing & UPI QR */}
        <div className="card space-y-4 p-5">
          <h2 className="text-sm font-bold text-slate-900">EasyPrint Pricing & UPI Payment QR</h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="mb-1 block font-semibold text-slate-600">B/W Price per A4 Sheet (₹)</label>
              <input type="number" value={form.print_price_bw} onChange={(e) => setForm({ ...form, print_price_bw: e.target.value })} className="input text-xs" />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Colour Price per A4 Sheet (₹)</label>
              <input type="number" value={form.print_price_color} onChange={(e) => setForm({ ...form, print_price_color: e.target.value })} className="input text-xs" />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">Library UPI ID (for dynamic QR)</label>
              <input value={form.upi_vpa || ''} onChange={(e) => setForm({ ...form, upi_vpa: e.target.value })} placeholder="pvpsitlibrary@sbi" className="input text-xs" />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-600">UPI Payee Name</label>
              <input value={form.upi_payee_name || ''} onChange={(e) => setForm({ ...form, upi_payee_name: e.target.value })} className="input text-xs" />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs font-bold text-slate-800">Static Library UPI Payment QR Image (Optional)</p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Upload the library's official UPI QR once here — shown to every student alongside the dynamic exact-amount QR.
            </p>
            <div className="mt-3 flex items-center gap-4">
              {form.upi_qr_image_url && (
                <img src={form.upi_qr_image_url} alt="Uploaded UPI QR" className="h-24 w-24 rounded-xl border bg-white p-1 object-contain" />
              )}
              <label className="btn-secondary cursor-pointer text-xs" title="Upload static library UPI QR image">
                <Upload className="h-4 w-4" /> Upload QR
                <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && uploadQr(e.target.files[0])} />
              </label>
            </div>
          </div>

          {/* Razorpay Instant Auto-Verification Config */}
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-extrabold text-emerald-950">
                <Zap className="h-4 w-4 text-emerald-600" /> Razorpay Instant Auto-Verification (EasyPrint)
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                  form.razorpay_configured
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {form.razorpay_configured
                  ? `Active (${form.razorpay_mode === 'test' ? 'Test Mode' : 'Live'})`
                  : 'Not Configured'}
              </span>
            </div>
            <p className="text-[11px] text-emerald-900/80">
              Paste your free <strong>Razorpay Test Keys</strong> (<code>rzp_test_…</code> — zero KYC needed!) or Live Keys to auto-verify EasyPrint jobs in ~2 seconds with HMAC cryptographic verification. Library Fines remain manual UPI QR + UTR verified by the librarian.
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Razorpay Key ID</label>
                <input
                  value={form.razorpay_key_id || ''}
                  onChange={(e) => setForm({ ...form, razorpay_key_id: e.target.value })}
                  placeholder="rzp_test_xxxxxxxxxxxx"
                  className="input bg-white font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Razorpay Key Secret{' '}
                  {form.razorpay_secret_configured && <span className="text-emerald-700">(Saved ✓)</span>}
                </label>
                <input
                  type="password"
                  value={razorpaySecret}
                  onChange={(e) => setRazorpaySecret(e.target.value)}
                  placeholder="Paste Razorpay Key Secret"
                  className="input bg-white font-mono text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Webhook Secret <span className="font-normal text-slate-500">(optional, for server-to-server webhook)</span>{' '}
                {form.razorpay_webhook_configured && <span className="text-emerald-700">(Saved ✓)</span>}
              </label>
              <input
                type="password"
                value={razorpayWebhookSecret}
                onChange={(e) => setRazorpayWebhookSecret(e.target.value)}
                placeholder="Optional Razorpay webhook secret"
                className="input bg-white font-mono text-xs"
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-[11px]">
              <span className="truncate font-mono text-slate-600">
                Webhook URL: {typeof window !== 'undefined' ? `${window.location.origin}/api/payments/razorpay/webhook` : '/api/payments/razorpay/webhook'}
              </span>
              <button
                type="button"
                onClick={() => {
                  const url = `${window.location.origin}/api/payments/razorpay/webhook`
                  navigator.clipboard?.writeText(url)
                  setMsg({ ok: true, text: `Copied webhook URL: ${url}` })
                }}
                className="btn-ghost shrink-0 px-2 py-1 text-[11px]"
              >
                <Copy className="h-3 w-3" /> Copy
              </button>
            </div>
          </div>

          <button onClick={() => saveMut.mutate()} disabled={saveMut.isPending} className="btn-primary w-full py-3">
            <Save className="h-4 w-4" /> {saveMut.isPending ? 'Saving…' : 'Save Settings'}
          </button>
        </div>
      </div>

      {/* Deployment & Persistent State Monitor */}
      {sysStatus && (
        <div className="card-warm p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FEF08A] text-[#713F12]">
                <Database className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold text-[#1F1A11]">Deployment & Persistent State Health</h2>
                <p className="text-xs text-[#786B53]">
                  Engine: <strong className="uppercase text-[#1F1A11]">{sysStatus.database_dialect}</strong> · Uploads:{' '}
                  <strong className="text-[#1F1A11]">DB-Backed ({sysStatus.stored_files_count} blobs)</strong> · Scheduler:{' '}
                  <strong className="text-emerald-700">{sysStatus.scheduler_enabled ? 'Running' : 'Off'}</strong> · Env:{' '}
                  <strong className="uppercase">{sysStatus.app_env}</strong>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {sysStatus.default_secret_warning && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-[11px] font-bold text-amber-900">
                  <ShieldCheck className="h-3.5 w-3.5" /> Set SECRET_KEY in prod
                </span>
              )}
              {sysStatus.demo_mode && (
                <button
                  onClick={() => {
                    if (window.confirm('Reset all demo tables back to initial seeded data?')) {
                      resetMut.mutate()
                    }
                  }}
                  disabled={resetMut.isPending}
                  className="btn-ghost"
                  title="Reset all demo tables back to initial seeded data"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> {resetMut.isPending ? 'Resetting…' : 'Reset Demo'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
