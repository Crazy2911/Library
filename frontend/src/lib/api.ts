const TAB_TOKEN_KEY = 'slh_tab_token'

export function setTabAccessToken(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(TAB_TOKEN_KEY, token)
    else sessionStorage.removeItem(TAB_TOKEN_KEY)
  } catch {
    // ignore storage errors in restricted contexts
  }
}

export function getTabAccessToken(): string | null {
  try {
    return sessionStorage.getItem(TAB_TOKEN_KEY)
  } catch {
    return null
  }
}

export type SyncTopic = 'seats' | 'circulation' | 'books' | 'print' | 'attendance' | 'users' | 'community' | 'all'

export function notifyCrossTabSync(topic: SyncTopic = 'all'): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('slh-live-sync')
      ch.postMessage({ topic, ts: Date.now() })
      ch.close()
    }
  } catch {
    // ignore if unsupported
  }
}

function inferSyncTopic(path: string): SyncTopic | null {
  if (path.startsWith('/api/seats')) return 'seats'
  if (path.startsWith('/api/circulation')) return 'circulation'
  if (path.startsWith('/api/payments')) return 'all'
  if (path.startsWith('/api/books')) return 'books'
  if (path.startsWith('/api/print')) return 'print'
  if (path.startsWith('/api/attendance')) return 'attendance'
  if (path.startsWith('/api/community')) return 'community'
  if (path.startsWith('/api/auth/register') || path.startsWith('/api/admin/users')) return 'users'
  if (path.startsWith('/api/admin/settings') || path.startsWith('/api/admin/reset-demo')) return 'all'
  return null
}

export function subscribeCrossTabSync(onTopic: (topic: string) => void): () => void {
  try {
    if (typeof BroadcastChannel === 'undefined') return () => {}
    const ch = new BroadcastChannel('slh-live-sync')
    ch.onmessage = (ev) => {
      const t = ev?.data?.topic
      if (typeof t === 'string') onTopic(t)
    }
    return () => ch.close()
  } catch {
    return () => {}
  }
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {})
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const tabTok = getTabAccessToken()
  if (tabTok && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${tabTok}`)
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
    cache: 'no-store',
  })

  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/')) {
      window.dispatchEvent(new CustomEvent('slh:unauthorized'))
    }
    let detail = `Request failed (${res.status})`
    try {
      const data = await res.json()
      detail = data.detail || data.message || detail
    } catch {
      // ignore non-json error
    }
    throw new ApiError(detail, res.status)
  }

  const method = (init.method || 'GET').toUpperCase()
  const ct = res.headers.get('content-type') || ''
  const parsed = ct.includes('application/json')
    ? ((await res.json()) as T)
    : ((await res.text()) as unknown as T)

  // Automatically synchronize all open tabs/accounts after any state-changing API call
  if (method !== 'GET' && method !== 'HEAD') {
    const topic = inferSyncTopic(path)
    if (topic) notifyCrossTabSync(topic)
  }
  return parsed
}

export function formatDateIST(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })
}

export function parseUtcDate(iso: string | Date): Date {
  if (iso instanceof Date) return iso
  // SQLite returns naive UTC ISO strings without trailing 'Z'; treat timezone-less timestamps as UTC
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso)
  return new Date(hasTz ? iso : `${iso}Z`)
}

export function formatDateTimeIST(iso: string | Date): string {
  const d = parseUtcDate(iso)
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  })
}

export function formatTimeIST(iso: string | Date): string {
  const d = parseUtcDate(iso)
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  })
}

/**
 * Reliable authenticated binary file download that bypasses PWA Service Worker navigation
 * interception and triggers an immediate native browser download on desktop & mobile.
 */
export async function downloadPdfFile(url: string, fallbackFilename: string): Promise<void> {
  const headers = new Headers()
  const tabTok = getTabAccessToken()
  if (tabTok) headers.set('Authorization', `Bearer ${tabTok}`)
  const res = await fetch(url, { credentials: 'include', headers, cache: 'no-store' })
  if (!res.ok) {
    let detail = `Download failed (${res.status})`
    try {
      const data = await res.json()
      detail = data.detail || detail
    } catch {
      // ignore
    }
    throw new Error(detail)
  }
  const blob = await res.blob()
  const blobUrl = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = blobUrl
  a.download = fallbackFilename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000)
}

export const downloadFile = downloadPdfFile
