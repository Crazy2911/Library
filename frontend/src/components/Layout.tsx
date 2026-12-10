import React, { useEffect, useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import {
  Armchair,
  BarChart3,
  BookMarked,
  BookOpen,
  Bot,
  CalendarDays,
  FileSearch,
  Home,
  LogOut,
  Mail,
  MessageSquare,
  MonitorSmartphone,
  Printer,
  QrCode,
  Repeat,
  Settings,
  Trophy,
  Users,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { getTabAccessToken } from '../lib/api'
import { NotificationBell } from './NotificationBell'
import { AnnouncementPopupModal } from './AnnouncementPopupModal'
import { ProfileAvatarModal } from './ProfileAvatarModal'

interface NavItem {
  to: string
  label: string
  short: string
  icon: React.ComponentType<{ className?: string }>
}

const MEMBER_NAV: NavItem[] = [
  { to: '/', label: 'Home', short: 'Home', icon: Home },
  { to: '/catalogue', label: 'Catalogue & 3D', short: 'Books', icon: BookOpen },
  { to: '/my-library', label: 'My Library', short: 'Loans', icon: BookMarked },
  { to: '/seats', label: 'Seats', short: 'Seats', icon: Armchair },
  { to: '/attendance', label: 'Attendance', short: 'Scan', icon: QrCode },
  { to: '/easyprint', label: 'EasyPrint', short: 'Print', icon: Printer },
  { to: '/chatbot', label: 'Concierge', short: 'AI', icon: Bot },
  { to: '/papers', label: 'Papers', short: 'Papers', icon: FileSearch },
  { to: '/doubts', label: 'Dept Doubts', short: 'Doubts', icon: MessageSquare },
  { to: '/leaderboard', label: 'Top Performers', short: 'Top 10', icon: Trophy },
  { to: '/notices', label: 'Notices & Holidays', short: 'Notices', icon: CalendarDays },
]

const ADMIN_NAV: NavItem[] = [
  { to: '/admin', label: 'Analytics', short: 'Stats', icon: BarChart3 },
  { to: '/admin/catalogue', label: 'Catalogue', short: 'Books', icon: BookOpen },
  { to: '/admin/circulation', label: 'Requests & Fines', short: 'Loans', icon: Repeat },
  { to: '/admin/seats', label: 'Seats', short: 'Seats', icon: Armchair },
  { to: '/admin/print', label: 'EasyPrint', short: 'Print', icon: Printer },
  { to: '/admin/emails', label: 'Emails', short: 'Mail', icon: Mail },
  { to: '/admin/notices', label: 'Notices & Holidays', short: 'Notices', icon: CalendarDays },
  { to: '/admin/users', label: 'Members', short: 'Users', icon: Users },
  { to: '/admin/settings', label: 'Settings', short: 'Config', icon: Settings },
  { to: '/kiosk/attendance', label: 'Kiosk QR', short: 'Kiosk', icon: MonitorSmartphone },
]

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [avatarOpen, setAvatarOpen] = useState(false)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [avatarTick, setAvatarTick] = useState(0)

  // Strictly private avatar loader: fetches ONLY /api/auth/me/avatar using this tab's Bearer token
  useEffect(() => {
    let cancelled = false
    let objectUrl: string | null = null
    if (!user?.has_avatar) {
      setAvatarUrl(null)
      return
    }
    ;(async () => {
      try {
        const headers = new Headers()
        const tok = getTabAccessToken()
        if (tok) headers.set('Authorization', `Bearer ${tok}`)
        const res = await fetch(`/api/auth/me/avatar?v=${avatarTick}`, {
          credentials: 'include',
          headers,
          cache: 'no-store',
        })
        if (!res.ok || cancelled) {
          if (!cancelled) setAvatarUrl(null)
          return
        }
        const blob = await res.blob()
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setAvatarUrl(objectUrl)
      } catch {
        if (!cancelled) setAvatarUrl(null)
      }
    })()
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [user?.id, user?.has_avatar, avatarTick])

  if (!user) return null

  const navItems = user.role === 'admin' ? ADMIN_NAV : MEMBER_NAV
  const mobileQuick = navItems.slice(0, 5)

  return (
    <div className="flex min-h-screen flex-col pb-24 lg:pb-10">
      {/* Sleek Sunlit Floating Top Header */}
      <header className="sticky top-0 z-30 border-b border-amber-200/70 bg-[#FFFDF5]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          {/* Brand */}
          <button
            onClick={() => navigate(user.role === 'admin' ? '/admin' : '/')}
            className="flex items-center gap-2.5 text-left"
          >
            <img
              src="/pvpsit-logo.jpg"
              alt="PVPSIT Logo"
              className="h-11 w-11 rounded-2xl border border-amber-300/90 bg-white object-contain p-0.5 shadow-sm"
            />
            <div>
              <p className="font-serif text-xl font-bold leading-none text-[#1F1A11]">Smart Library</p>
              <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-[#8C7A5B]">
                PVPSIT Central Hub
              </p>
            </div>
          </button>

          {/* Right User Controls */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setAvatarOpen(true)}
              className="flex items-center gap-2.5 rounded-full border border-amber-200/80 bg-white px-2.5 py-1.5 shadow-sm hover:border-amber-400 transition sm:px-3.5"
              title="Click to upload or update your private profile photo (visible only to you)"
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={user.name}
                  className="h-7 w-7 rounded-full border border-amber-300 object-cover"
                />
              ) : (
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-100 text-xs font-extrabold text-amber-900">
                  {user.name.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="hidden leading-tight text-left sm:block">
                <p className="text-xs font-bold text-[#1F1A11]">{user.name}</p>
                <p className="text-[10px] text-[#786B53]">
                  {user.roll_no} · {user.department}
                </p>
              </div>
              <span className="hidden rounded-full bg-[#FEF08A] px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-[#713F12] sm:inline">
                {user.role}
              </span>
            </button>

            <NotificationBell />

            <button
              onClick={async () => {
                await logout()
                navigate('/login')
              }}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-amber-200/90 bg-white px-3 py-2 text-xs font-bold text-[#473D2B] hover:bg-amber-50 transition"
              title="Sign Out"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden md:inline">Sign Out</span>
            </button>
          </div>
        </div>

        {/* Clean Horizontal Sunlit Pill Navigation Bar */}
        <div className="border-t border-amber-100/90 bg-[#FFFBEB]/75">
          <nav className="mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto px-4 py-2 sm:px-6 md:flex-wrap md:overflow-visible no-scrollbar">
            {navItems.map((item) => {
              const Icon = item.icon
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/' || item.to === '/admin'}
                  className={({ isActive }) =>
                    `inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-bold transition ${
                      isActive
                        ? 'bg-[#FACC15] text-[#1F1A11] shadow-[0_2px_10px_-2px_rgba(234,179,8,0.5)]'
                        : 'text-[#5C513D] hover:bg-amber-100/70 hover:text-[#1F1A11]'
                    }`
                  }
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              )
            })}
          </nav>
        </div>
      </header>

      {/* Main Canvas */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 sm:px-6 lg:pt-8">{children}</main>

      {/* Floating Mobile Pill Dock */}
      <nav className="fixed bottom-3 left-3 right-3 z-30 flex items-center justify-around rounded-3xl border border-amber-200 bg-white/95 px-2 py-2 shadow-[0_10px_30px_-8px_rgba(180,130,20,0.28)] backdrop-blur-lg md:hidden">
        {mobileQuick.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/' || item.to === '/admin'}
              className={({ isActive }) =>
                `flex flex-col items-center gap-0.5 rounded-2xl px-3 py-1.5 text-[10px] font-bold transition ${
                  isActive ? 'bg-[#FEF08A] text-[#1F1A11]' : 'text-[#786B53]'
                }`
              }
            >
              <Icon className="h-4 w-4" />
              <span>{item.short}</span>
            </NavLink>
          )
        })}
      </nav>
      {/* Once-per-user Admin Announcement Popup */}
      <AnnouncementPopupModal />

      {/* Private Profile Photo Modal (Strictly Visible Only to Logged-In User) */}
      {avatarOpen && (
        <ProfileAvatarModal
          avatarUrl={avatarUrl}
          onUpdated={() => setAvatarTick((t) => t + 1)}
          onClose={() => setAvatarOpen(false)}
        />
      )}
    </div>
  )
}
