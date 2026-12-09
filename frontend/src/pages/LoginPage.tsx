import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, GraduationCap, ShieldCheck, Sparkles, Sun, UserCheck } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'

interface DemoAccount {
  role: string
  name: string
  roll_no: string
  email: string
  department: string
  password: string
}

export function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const { data: demoData } = useQuery({
    queryKey: ['demo-accounts'],
    queryFn: () => api<{ demo_mode: boolean; accounts: DemoAccount[] }>('/api/auth/demo-accounts'),
  })

  const doLogin = async (id: string, pwd: string) => {
    setError(null)
    setSubmitting(true)
    try {
      const u = await login(id, pwd)
      navigate(u.role === 'admin' ? '/admin' : '/')
    } catch (err: any) {
      setError(err.message || 'Login failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-[#FFFDF5] via-[#FEF9C3] to-[#FDE68A] p-4">
      {/* Decorative sunlit soft orbs */}
      <div className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-[#FACC15]/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -right-24 h-96 w-96 rounded-full bg-[#F59E0B]/20 blur-3xl" />

      <div className="relative grid w-full max-w-4xl overflow-hidden rounded-[2rem] border border-amber-200/90 bg-white/95 shadow-[0_24px_70px_-20px_rgba(180,120,10,0.28)] backdrop-blur-xl md:grid-cols-2">
        {/* Sunlit Editorial Brand Panel */}
        <div className="flex flex-col justify-between bg-gradient-to-br from-[#FEF9C3] via-[#FEF08A] to-[#FDE047] p-8 sm:p-10 text-[#1F1A11]">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3.5 py-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#854D0E] shadow-sm">
              <Sun className="h-3.5 w-3.5 text-amber-500" /> PVPSIT Central Library
            </div>

            <h1 className="mt-6 font-serif text-4xl font-bold leading-[1.08] tracking-tight sm:text-5xl">
              Smart Library Hub
            </h1>
            <p className="mt-3 text-sm font-medium leading-relaxed text-[#5C4918]">
              A bright, effortless digital library — find books in 3D, print with EasyPrint, book study seats, and scan QR attendance from any device.
            </p>

            <div className="mt-7 space-y-2.5">
              {[
                'Voice & typo-tolerant catalogue + 3D Rack Locator',
                'EasyPrint Studio: OpenCV crop, ₹2/sheet & UPI QR',
                'Block Seat Reservation, Kiosk QR & AI Concierge',
                'Automated 3-day reminders & sunlit 3D Analytics',
              ].map((line) => (
                <div key={line} className="flex items-center gap-2.5 text-xs font-semibold text-[#3F3110]">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/80 text-amber-700">
                    <Sparkles className="h-3 w-3" />
                  </span>
                  <span>{line}</span>
                </div>
              ))}
            </div>
          </div>

          <p className="mt-8 text-[11px] font-bold uppercase tracking-wider text-[#854D0E]/80">
            Installable PWA · Laptop + Mobile Ready
          </p>
        </div>

        {/* Sign-in Form Panel */}
        <div className="p-8 sm:p-10">
          <h2 className="font-serif text-3xl font-bold text-[#1F1A11]">Welcome back</h2>
          <p className="mt-1 text-xs text-[#786B53]">Sign in with your college Roll Number or PVPSIT email.</p>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              doLogin(identifier, password)
            }}
            className="mt-6 space-y-4"
          >
            <div>
              <label className="mb-1.5 block text-xs font-bold text-[#473D2B]">Roll Number or Email</label>
              <input
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="e.g. 22501A0501 or admin@pvpsit.ac.in"
                className="input"
                required
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-bold text-[#473D2B]">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="input"
                required
              />
            </div>

            {error && <p className="rounded-2xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">{error}</p>}

            <button type="submit" disabled={submitting} className="btn-primary w-full py-3 text-sm">
              {submitting ? 'Signing in…' : 'Sign In to Library'} <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {demoData?.demo_mode && demoData.accounts.length > 0 && (
            <div className="mt-7 border-t border-amber-100 pt-5">
              <p className="mb-3 text-[11px] font-extrabold uppercase tracking-wider text-[#A3957B]">
                Instant One-Click Demo Access
              </p>
              <div className="space-y-2">
                {demoData.accounts.map((acc) => {
                  const Icon =
                    acc.role === 'admin' ? ShieldCheck : acc.role === 'faculty' ? GraduationCap : UserCheck
                  return (
                    <button
                      key={acc.roll_no}
                      type="button"
                      onClick={() => doLogin(acc.roll_no, acc.password)}
                      className="group flex w-full items-center justify-between rounded-2xl border border-amber-200/80 bg-[#FFFDF7] px-3.5 py-2.5 text-left hover:border-amber-400 hover:bg-[#FEF9C3]/60 transition"
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#854D0E] group-hover:bg-[#FACC15] group-hover:text-[#1F1A11] transition">
                          <Icon className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-[#1F1A11]">
                            {acc.name}{' '}
                            <span className="ml-1 rounded-full bg-[#FEF08A] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#713F12]">
                              {acc.role}
                            </span>
                          </p>
                          <p className="text-[11px] text-[#786B53]">{acc.roll_no} · {acc.email}</p>
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 text-amber-600 group-hover:translate-x-0.5 transition" />
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
