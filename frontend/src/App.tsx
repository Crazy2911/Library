import React from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider, useAuth } from './context/AuthContext'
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
    queries: { retry: 1, staleTime: 10000 },
  },
})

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

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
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

            {/* Admin Routes */}
            <Route path="/admin" element={<Protected adminOnly><Layout><AdminDashboard /></Layout></Protected>} />
            <Route path="/admin/catalogue" element={<Protected adminOnly><Layout><AdminCataloguePage /></Layout></Protected>} />
            <Route path="/admin/circulation" element={<Protected adminOnly><Layout><AdminCirculationPage /></Layout></Protected>} />
            <Route path="/admin/seats" element={<Protected adminOnly><Layout><AdminSeatsPage /></Layout></Protected>} />
            <Route path="/admin/print" element={<Protected adminOnly><Layout><AdminPrintPage /></Layout></Protected>} />
            <Route path="/admin/emails" element={<Protected adminOnly><Layout><AdminEmailsPage /></Layout></Protected>} />
            <Route path="/admin/users" element={<Protected adminOnly><Layout><AdminUsersPage /></Layout></Protected>} />
            <Route path="/admin/settings" element={<Protected adminOnly><Layout><AdminSettingsPage /></Layout></Protected>} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  )
}
