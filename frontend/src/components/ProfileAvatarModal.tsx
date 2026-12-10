import { useState } from 'react'
import { Camera, KeyRound, Lock, Trash2, Upload, X } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'

interface Props {
  avatarUrl: string | null
  onUpdated: () => void
  onClose: () => void
}

export function ProfileAvatarModal({ avatarUrl, onUpdated, onClose }: Props) {
  const { user, refresh } = useAuth()
  const [tab, setTab] = useState<'photo' | 'password'>('photo')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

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

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setMsg(null)
    if (newPassword.trim().length < 4) {
      setMsg({ ok: false, text: 'New password must be at least 4 characters.' })
      return
    }
    if (newPassword !== confirmPassword) {
      setMsg({ ok: false, text: 'New password and confirmation do not match.' })
      return
    }
    setBusy(true)
    try {
      const res = await api<{ ok: boolean; message: string }>('/api/auth/me/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword.trim(),
        }),
      })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setMsg({ ok: true, text: res.message || 'Password updated successfully!' })
    } catch (err: any) {
      setMsg({ ok: false, text: err.message || 'Could not update password' })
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
              {tab === 'photo' ? <Camera className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}
            </div>
            <h3 className="font-serif text-xl font-bold text-[#1F1A11]">
              {tab === 'photo' ? 'My Profile Photo' : 'Change Password'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="rounded-full bg-amber-100/70 p-1.5 text-[#473D2B] hover:bg-amber-200">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Clean 2-tab switcher */}
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-2xl border border-amber-200 bg-white p-1">
          <button
            type="button"
            onClick={() => {
              setTab('photo')
              setMsg(null)
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-bold transition ${
              tab === 'photo' ? 'bg-[#FACC15] text-[#1F1A11] shadow-xs' : 'text-[#786B53] hover:text-[#1F1A11]'
            }`}
          >
            <Camera className="h-3.5 w-3.5" /> Photo
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('password')
              setMsg(null)
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-bold transition ${
              tab === 'password' ? 'bg-[#FACC15] text-[#1F1A11] shadow-xs' : 'text-[#786B53] hover:text-[#1F1A11]'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" /> Password
          </button>
        </div>

        {tab === 'photo' ? (
          <>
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
          </>
        ) : (
          <form onSubmit={handleChangePassword} className="space-y-3 text-xs">
            <div className="rounded-xl border border-amber-200 bg-[#FFFBEB] px-3 py-2 text-[11px] text-[#5C4918]">
              Your password is encrypted (bcrypt) and <strong>never visible to the Library Admin</strong>.
            </div>
            <div>
              <label className="mb-1 block font-bold text-[#473D2B]">Current Password</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password (or default roll no.)"
                className="input text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold text-[#473D2B]">New Password</label>
              <input
                type="password"
                required
                minLength={4}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 4 characters"
                className="input text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold text-[#473D2B]">Confirm New Password</label>
              <input
                type="password"
                required
                minLength={4}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="input text-xs"
              />
            </div>

            {msg && (
              <p
                className={`rounded-xl px-3 py-2 text-center text-xs font-semibold ${
                  msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'
                }`}
              >
                {msg.text}
              </p>
            )}

            <button type="submit" disabled={busy} className="btn-primary w-full justify-center py-2.5 text-xs">
              <KeyRound className="h-4 w-4" /> {busy ? 'Updating…' : 'Update Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
