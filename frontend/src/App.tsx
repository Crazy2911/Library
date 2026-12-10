import React, { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { AuthProvider, useAuth } from './context/AuthContext'
import { subscribeCrossTabSync } from './lib/api'
import { Layout } from './components/Layout'
import { LoginPage } from './pages/LoginPage'
import { StudentDashboard } from './pages/StudentDashboard'
import { CataloguePage } from './pages/CataloguePage'
import { MyLibraryPage } from './pages/MyLibraryPage'
import { SeatReservationPage } from './pages/SeatReservationPage'
import { AttendanceScanPage } from './pages/AttendanceScanPage'
import { EasyPrintPage } from './pages/EasyPrintPage'
import { ChatbotPage } from './pages/ChatbotPage'
import { ResearchPapersPage } from './pages/ResearchPapersPage'
import { KioskAttendancePage } from './pages/KioskAttendancePage'
import { DepartmentDoubtsPage } from './pages/DepartmentDoubtsPage'
import { LeaderboardPage } from './pages/LeaderboardPage'
import { NoticesHolidaysPage } from './pages/NoticesHolidaysPage'
import { AdminDashboard } from './pages/admin/AdminDashboard'
import { AdminCataloguePage } from './pages/admin/AdminCataloguePage'
import { AdminCirculationPage } from './pages/admin/AdminCirculationPage'
import { AdminSeatsPage } from './pages/admin/AdminSeatsPage'
import { AdminPrintPage } from './pages/admin/AdminPrintPage'
import { AdminEmailsPage } from './pages/admin/AdminEmailsPage'
import { AdminUsersPage } from './pages/admin/AdminUsersPage'
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 2000, refetchOnWindowFocus: true },
  },
})

function LiveSyncBridge() {
  const qc = useQueryClient()
  useEffect(() => {
    return subscribeCrossTabSync((topic) => {
      if (topic === 'all') {
        qc.invalidateQueries()
        return
      }
      if (topic === 'seats') {
        qc.invalidateQueries({ queryKey: ['seats'] })
        qc.invalidateQueries({ queryKey: ['my-seat-bookings'] })
        qc.invalidateQueries({ queryKey: ['admin-seats-live'] })
        qc.invalidateQueries({ queryKey: ['admin-seat-bookings'] })
        qc.invalidateQueries({ queryKey: ['admin-analytics'] })
        qc.invalidateQueries({ queryKey: ['notifications'] })
      } else if (topic === 'circulation') {
        qc.invalidateQueries({ queryKey: ['my-loans'] })
        qc.invalidateQueries({ queryKey: ['my-requests'] })
        qc.invalidateQueries({ queryKey: ['admin-requests'] })
        qc.invalidateQueries({ queryKey: ['admin-loans'] })
        qc.invalidateQueries({ queryKey: ['admin-fine-payments'] })
        qc.invalidateQueries({ queryKey: ['books'] })
        qc.invalidateQueries({ queryKey: ['book'] })
        qc.invalidateQueries({ queryKey: ['rack-heatmap'] })
        qc.invalidateQueries({ queryKey: ['admin-analytics'] })
        qc.invalidateQueries({ queryKey: ['study-leaderboard'] })
        qc.invalidateQueries({ queryKey: ['notifications'] })
      } else if (topic === 'community') {
        qc.invalidateQueries({ queryKey: ['doubt-contacts'] })
        qc.invalidateQueries({ queryKey: ['doubt-thread'] })
        qc.invalidateQueries({ queryKey: ['unseen-announcements'] })
        qc.invalidateQueries({ queryKey: ['announcements-all'] })
        qc.invalidateQueries({ queryKey: ['library-holidays'] })
        qc.invalidateQueries({ queryKey: ['study-leaderboard'] })
        qc.invalidateQueries({ queryKey: ['notifications'] })
      } else if (topic === 'books') {
        qc.invalidateQueries({ queryKey: ['books'] })
        qc.invalidateQueries({ queryKey: ['book'] })
        qc.invalidateQueries({ queryKey: ['book-subjects'] })
        qc.invalidateQueries({ queryKey: ['rack-heatmap'] })
        qc.invalidateQueries({ queryKey: ['admin-rack-books'] })
        qc.invalidateQueries({ queryKey: ['admin-analytics'] })
      } else if (topic === 'print') {
        qc.invalidateQueries({ queryKey: ['my-print-jobs'] })
        qc.invalidateQueries({ queryKey: ['admin-print-jobs'] })
        qc.invalidateQueries({ queryKey: ['admin-analytics'] })
        qc.invalidateQueries({ queryKey: ['notifications'] })
      } else if (topic === 'attendance') {
        qc.invalidateQueries({ queryKey: ['kiosk-token'] })
        qc.invalidateQueries({ queryKey: ['my-attendance'] })
        qc.invalidateQueries({ queryKey: ['admin-analytics'] })
      } else if (topic === 'users') {
        qc.invalidateQueries({ queryKey: ['admin-users'] })
        qc.invalidateQueries({ queryKey: ['admin-analytics'] })
        qc.invalidateQueries({ queryKey: ['demo-accounts'] })
      }
    })
  }, [qc])
  return null
}

function Protected({ children, adminOnly = false }: { children: React.ReactNode; adminOnly?: boolean }) {
  const { user, loading } = useAuth()
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm font-semibold text-slate-500">
        Loading Smart Library Hub…
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace />
  if (adminOnly && user.role !== 'admin') return <Navigate to="/" replace />
  return <>{children}</>
}

function HomeRouter() {
  const { user } = useAuth()
  if (user?.role === 'admin') return <Navigate to="/admin" replace />
  return <StudentDashboard />
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, message: '' }
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected display error' }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#FFFDF5] p-6">
          <div className="card max-w-md space-y-3 p-6 text-center">
            <h2 className="font-serif text-2xl font-bold text-[#1F1A11]">Recovered from a display hiccup</h2>
            <p className="text-xs text-[#786B53]">
              Your unsaved form draft and session are preserved. Tap below to continue.
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="btn-primary text-xs"
            >
              Continue
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <LiveSyncBridge />
        <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/kiosk/attendance"
              element={
                <Protected adminOnly>
                  <KioskAttendancePage />
                </Protected>
              }
            />

            {/* Member Routes (Student & Faculty) */}
            <Route path="/" element={<Protected><Layout><HomeRouter /></Layout></Protected>} />
            <Route path="/catalogue" element={<Protected><Layout><CataloguePage /></Layout></Protected>} />
            <Route path="/my-library" element={<Protected><Layout><MyLibraryPage /></Layout></Protected>} />
            <Route path="/seats" element={<Protected><Layout><SeatReservationPage /></Layout></Protected>} />
            <Route path="/attendance" element={<Protected><Layout><AttendanceScanPage /></Layout></Protected>} />
            <Route path="/easyprint" element={<Protected><Layout><EasyPrintPage /></Layout></Protected>} />
            <Route path="/chatbot" element={<Protected><Layout><ChatbotPage /></Layout></Protected>} />
            <Route path="/papers" element={<Protected><Layout><ResearchPapersPage /></Layout></Protected>} />
            <Route path="/doubts" element={<Protected><Layout><DepartmentDoubtsPage /></Layout></Protected>} />
            <Route path="/leaderboard" element={<Protected><Layout><LeaderboardPage /></Layout></Protected>} />
            <Route path="/notices" element={<Protected><Layout><NoticesHolidaysPage /></Layout></Protected>} />

            {/* Admin Routes */}
            <Route path="/admin" element={<Protected adminOnly><Layout><AdminDashboard /></Layout></Protected>} />
            <Route path="/admin/catalogue" element={<Protected adminOnly><Layout><AdminCataloguePage /></Layout></Protected>} />
            <Route path="/admin/circulation" element={<Protected adminOnly><Layout><AdminCirculationPage /></Layout></Protected>} />
            <Route path="/admin/seats" element={<Protected adminOnly><Layout><AdminSeatsPage /></Layout></Protected>} />
            <Route path="/admin/print" element={<Protected adminOnly><Layout><AdminPrintPage /></Layout></Protected>} />
            <Route path="/admin/emails" element={<Protected adminOnly><Layout><AdminEmailsPage /></Layout></Protected>} />
            <Route path="/admin/notices" element={<Protected adminOnly><Layout><NoticesHolidaysPage /></Layout></Protected>} />
            <Route path="/admin/users" element={<Protected adminOnly><Layout><AdminUsersPage /></Layout></Protected>} />
            <Route path="/admin/settings" element={<Protected adminOnly><Layout><AdminSettingsPage /></Layout></Protected>} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
    </AppErrorBoundary>
  )
}
