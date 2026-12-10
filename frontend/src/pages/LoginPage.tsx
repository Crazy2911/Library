import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, GraduationCap, ShieldCheck, Sparkles, UserCheck, UserPlus } from 'lucide-react'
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

const DEPARTMENTS = ['AI & ML', 'CSE', 'IT', 'ECE', 'EEE', 'MECH', 'CIVIL', 'MBA']

const FALLBACK_DEMO_ACCOUNTS: DemoAccount[] = [
  {
    role: 'student',
    name: 'Vasantha',
    roll_no: '24501A4204',
    email: '24501a4204@pvpsit.ac.in',
    department: 'AI & ML',
    password: 'student123',
  },
  {
    role: 'faculty',
    name: 'Dr. A. Madhavi',
    roll_no: 'FAC001',
    email: 'madhavi.aiml@pvpsit.ac.in',
    department: 'AI & ML',
    password: 'faculty123',
  },
  {
    role: 'admin',
    name: 'Dr. S. Venkateswara Rao',
    roll_no: 'ADMIN01',
    email: 'admin@pvpsit.ac.in',
    department: 'LIBRARY',
    password: 'admin123',
  },
]

export function LoginPage() {
  const { login, register } = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')

  // Registration form fields
  const [regName, setRegName] = useState('')
  const [regRoll, setRegRoll] = useState('')
  const [regEmail, setRegEmail] = useState('')
  const [regDept, setRegDept] = useState('AI & ML')
  const [regRole, setRegRole] = useState<'student' | 'faculty'>('student')
  const [regPassword, setRegPassword] = useState('')

  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const { data: demoData } = useQuery({
    queryKey: ['demo-accounts'],
    queryFn: () => api<{ demo_mode: boolean; accounts: DemoAccount[] }>('/api/auth/demo-accounts'),
    retry: 3,
    refetchOnMount: 'always',
  })

  const showDemoAccess = demoData ? demoData.demo_mode : true
  const demoAccounts =
    demoData && demoData.accounts && demoData.accounts.length > 0 ? demoData.accounts : FALLBACK_DEMO_ACCOUNTS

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

  const doRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const u = await register({
        name: regName.trim(),
        roll_no: regRoll.trim().toUpperCase(),
        email: regEmail.trim().toLowerCase(),
        department: regDept,
        role: regRole,
        password: regPassword,
      })
      navigate(u.role === 'admin' ? '/admin' : '/')
    } catch (err: any) {
      setError(err.message || 'Registration failed')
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
            <div className="flex items-center gap-3.5">
              <img
                src="/pvpsit-logo.jpg"
                alt="PVPSIT Crest Logo"
                className="h-16 w-16 shrink-0 rounded-2xl border-2 border-white bg-white object-contain p-1 shadow-md"
              />
              <div>
                <p className="inline-flex items-center rounded-full bg-white/85 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#854D0E] shadow-xs">
                  PVPSIT Central Library
                </p>
                <p className="mt-1 text-xs font-bold text-[#473D2B]">
                  Prasad V. Potluri Siddhartha Institute of Technology
                </p>
              </div>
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
                'Live Multi-Account Seat Reservation, Kiosk QR & AI Concierge',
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
            Installable PWA · Laptop + Mobile Synchronized
          </p>
        </div>

        {/* Sign-in & Register Form Panel */}
        <div className="p-8 sm:p-10">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-3xl font-bold text-[#1F1A11]">
                {mode === 'login' ? 'Welcome back' : 'Create account'}
              </h2>
              <p className="mt-0.5 text-xs text-[#786B53]">
                {mode === 'login'
                  ? 'Sign in with your Roll Number or PVPSIT email.'
                  : 'Register as a PVPSIT Student or Faculty member.'}
              </p>
            </div>
          </div>

          {/* Mode Toggle Pills */}
          <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl border border-amber-200 bg-[#FFFDF5] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login')
                setError(null)
              }}
              className={`rounded-xl py-2 text-xs font-extrabold transition ${
                mode === 'login' ? 'bg-[#FACC15] text-[#1F1A11] shadow-sm' : 'text-[#786B53] hover:text-[#1F1A11]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register')
                setError(null)
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition ${
                mode === 'register' ? 'bg-[#FACC15] text-[#1F1A11] shadow-sm' : 'text-[#786B53] hover:text-[#1F1A11]'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" /> Register
            </button>
          </div>

          {mode === 'login' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                doLogin(identifier, password)
              }}
              className="mt-5 space-y-3.5"
            >
              <div>
                <label className="mb-1.5 block text-xs font-bold text-[#473D2B]">Roll Number or Email</label>
                <input
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="e.g. 24501A4204 or admin@pvpsit.ac.in"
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
                {submitting ? 'Signing in…' : 'Sign In'} <ArrowRight className="h-4 w-4" />
              </button>
              <p className="text-center text-[11px] text-[#786B53]">
                Added by Library Admin? Sign in with your email/roll no. and your <strong>lowercase roll number</strong> as initial password.
              </p>
            </form>
          ) : (
            <form onSubmit={doRegister} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#473D2B]">Full Name</label>
                  <input
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="e.g. Vasantha"
                    className="input py-2 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#473D2B]">Roll No / Staff ID</label>
                  <input
                    value={regRoll}
                    onChange={(e) => setRegRoll(e.target.value)}
                    placeholder="e.g. 24501A4210"
                    className="input py-2 text-xs uppercase"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#473D2B]">College Email</label>
                <input
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="e.g. 24501a4210@pvpsit.ac.in"
                  className="input py-2 text-xs"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#473D2B]">Department</label>
                  <select
                    value={regDept}
                    onChange={(e) => setRegDept(e.target.value)}
                    className="input py-2 text-xs"
                  >
                    {DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#473D2B]">Role</label>
                  <select
                    value={regRole}
                    onChange={(e) => setRegRole(e.target.value as 'student' | 'faculty')}
                    className="input py-2 text-xs"
                  >
                    <option value="student">Student</option>
                    <option value="faculty">Faculty</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#473D2B]">Password (min 6 chars)</label>
                <input
                  type="password"
                  minLength={6}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Create a password"
                  className="input py-2 text-xs"
                  required
                />
              </div>

              {error && <p className="rounded-2xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">{error}</p>}

              <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5 text-sm">
                {submitting ? 'Creating account…' : 'Create Account'} <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}

          {showDemoAccess && demoAccounts.length > 0 && (
            <div className="mt-6 border-t border-amber-100 pt-4">
              <p className="mb-2.5 text-[11px] font-extrabold uppercase tracking-wider text-[#A3957B]">
                Instant One-Click Demo Access
              </p>
              <div className="space-y-2">
                {demoAccounts.map((acc) => {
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
                          <p className="text-[11px] text-[#786B53]">
                            {acc.roll_no} · {acc.department} · {acc.email}
                          </p>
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
