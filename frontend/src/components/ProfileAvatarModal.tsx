import { useState } from 'react'
import { Camera, Lock, Trash2, Upload, X } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'

interface Props {
  avatarUrl: string | null
  onUpdated: () => void
  onClose: () => void
}

export function ProfileAvatarModal({ avatarUrl, onUpdated, onClose }: Props) {
  const { user, refresh } = useAuth()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const handleUpload = async (file: File) => {
    setBusy(true)
    setMsg(null)
    try {
      const fd = new FormData()
      fd.append('file', file)
      await api('/api/auth/me/avatar', { method: 'POST', body: fd })
      await refresh()
      onUpdated()
      setMsg({ ok: true, text: 'Private profile photo updated! Only visible to you.' })
    } catch (e: any) {
      setMsg({ ok: false, text: e.message || 'Upload failed' })
    } finally {
      setBusy(false)
    }
  }

  const handleRemove = async () => {
    setBusy(true)
    setMsg(null)
    try {
      await api('/api/auth/me/avatar', { method: 'DELETE' })
      await refresh()
      onUpdated()
      setMsg({ ok: true, text: 'Profile photo removed.' })
    } catch (e: any) {
      setMsg({ ok: false, text: e.message || 'Could not remove photo' })
    } finally {
      setBusy(false)
    }
  }

  if (!user) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1A11]/45 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-3xl border border-amber-200 bg-[#FFFDF7] p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FEF08A] text-[#713F12]">
              <Camera className="h-4 w-4" />
            </div>
            <h3 className="font-serif text-xl font-bold text-[#1F1A11]">My Profile Photo</h3>
          </div>
          <button type="button" onClick={onClose} className="rounded-full bg-amber-100/70 p-1.5 text-[#473D2B] hover:bg-amber-200">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col items-center space-y-3">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={user.name}
              className="h-28 w-28 rounded-full border-4 border-[#FACC15] object-cover shadow-md"
            />
          ) : (
            <div className="flex h-28 w-28 items-center justify-center rounded-full border-4 border-amber-200 bg-[#FEF3C7] font-serif text-4xl font-bold text-[#854D0E]">
              {user.name.slice(0, 1).toUpperCase()}
            </div>
          )}

          <div className="text-center">
            <p className="text-sm font-extrabold text-[#1F1A11]">{user.name}</p>
            <p className="text-xs text-[#786B53]">
              {user.roll_no} · {user.department} · {user.role.toUpperCase()}
            </p>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-800">
            <Lock className="h-3 w-3" /> Private — Strictly visible ONLY to you
          </div>
        </div>

        {msg && (
          <p
            className={`mt-4 rounded-xl px-3 py-2 text-center text-xs font-semibold ${
              msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'
            }`}
          >
            {msg.text}
          </p>
        )}

        <div className="mt-5 flex flex-col gap-2">
          <label className="btn-primary w-full cursor-pointer justify-center py-2.5 text-xs">
            <Upload className="h-4 w-4" /> {busy ? 'Uploading…' : avatarUrl ? 'Change Profile Photo' : 'Upload Profile Photo'}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleUpload(f)
                e.target.value = ''
              }}
            />
          </label>
          {avatarUrl && (
            <button type="button" onClick={handleRemove} disabled={busy} className="btn-ghost w-full justify-center text-xs">
              <Trash2 className="h-3.5 w-3.5" /> Remove Photo
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
