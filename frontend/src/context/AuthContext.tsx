import React, { createContext, useContext, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, setTabAccessToken } from '../lib/api'
import type { User } from '../types'

export interface RegisterPayload {
  name: string
  roll_no: string
  email: string
  department: string
  role: 'student' | 'faculty'
  phone?: string
  password: string
}

interface AuthContextValue {
  user: User | null
  loading: boolean
  login: (identifier: string, password: string) => Promise<User>
  register: (payload: RegisterPayload) => Promise<User>
  logout: () => Promise<void>
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient()
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = async () => {
    try {
      const me = await api<User>('/api/auth/me')
      setUser(me)
    } catch {
      setUser(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    refresh()
    const onUnauth = () => {
      setTabAccessToken(null)
      qc.clear()
      setUser(null)
    }
    window.addEventListener('slh:unauthorized', onUnauth)
    return () => window.removeEventListener('slh:unauthorized', onUnauth)
  }, [qc])

  const login = async (identifier: string, password: string) => {
    const res = await api<{ user: User; access_token?: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    })
    // Store per-tab JWT in sessionStorage so Student, Faculty, and Admin tabs can run side-by-side
    setTabAccessToken(res.access_token || null)
    qc.clear()
    setUser(res.user)
    return res.user
  }

  const register = async (payload: RegisterPayload) => {
    const res = await api<{ user: User; access_token?: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    setTabAccessToken(res.access_token || null)
    qc.clear()
    setUser(res.user)
    return res.user
  }

  const logout = async () => {
    setTabAccessToken(null)
    await api('/api/auth/logout', { method: 'POST' })
    qc.clear()
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
