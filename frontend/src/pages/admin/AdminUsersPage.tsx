import { useState } from 'react'
import { FileSpreadsheet, KeyRound, Plus, Search, Upload } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, downloadFile } from '../../lib/api'

const DEPARTMENTS = ['AI & ML', 'CSE', 'IT', 'ECE', 'EEE', 'MECH', 'CIVIL', 'MBA', 'LIBRARY']

export function AdminUsersPage() {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [form, setForm] = useState({ roll_no: '', name: '', email: '', role: 'student', department: 'AI & ML' })
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null)
  const [importing, setImporting] = useState(false)

  const { data } = useQuery({
    queryKey: ['admin-users', q, roleFilter],
    queryFn: () => api<{ items: any[] }>(`/api/admin/users?q=${encodeURIComponent(q)}&role=${roleFilter}`),
    refetchInterval: 10000,
  })

  const createMut = useMutation({
    mutationFn: () => api('/api/admin/users', { method: 'POST', body: JSON.stringify(form) }),
    onSuccess: (res: any) => {
      setBanner({
        ok: true,
        text: `Added ${res.name} (${res.roll_no}) — login account created automatically (default password is their lowercase roll number, hidden from admin).`,
      })
      setForm({ roll_no: '', name: '', email: '', role: 'student', department: 'AI & ML' })
      qc.invalidateQueries({ queryKey: ['admin-users'] })
    },
    onError: (e: any) => setBanner({ ok: false, text: e.message }),
  })

  const resetPwdMut = useMutation({
    mutationFn: (userId: number) =>
      api<{ ok: boolean; message: string }>(`/api/admin/users/${userId}/reset-password`, { method: 'POST' }),
    onSuccess: (res) => {
      setBanner({ ok: true, text: res.message })
    },
    onError: (e: any) => setBanner({ ok: false, text: e.message || 'Could not reset password' }),
  })

  const importSpreadsheet = async (file: File) => {
    setImporting(true)
    setBanner(null)
    const fd = new FormData()
    fd.append('file', file)
    try {
      const res = await api<{ created: number; skipped: number; total_rows?: number }>('/api/admin/users/import-csv', {
        method: 'POST',
        body: fd,
      })
      setBanner({
        ok: true,
        text: `Import complete (${file.name}): ${res.created} member(s) added, ${res.skipped} duplicate/invalid row(s) skipped.`,
      })
      qc.invalidateQueries({ queryKey: ['admin-users'] })
    } catch (e: any) {
      setBanner({ ok: false, text: e.message || 'Spreadsheet import failed' })
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">Members Directory & Spreadsheet Tools</h1>
          <p className="mt-0.5 text-xs text-[#786B53]">
            Added/imported Students & Faculty automatically get login access (default password = lowercase roll number, never visible to admin)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadFile('/api/admin/users/export?fmt=xlsx', 'PVPSIT_Library_Members.xlsx')}
            className="btn-secondary text-xs"
            title="Export all library members to Excel (.xlsx)"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" /> Export Excel
          </button>
          <label
            className="btn-secondary cursor-pointer text-xs"
            title="Bulk import students or faculty from Excel (.xlsx) or CSV"
          >
            <Upload className="h-4 w-4 text-amber-700" /> {importing ? 'Importing…' : 'Import Excel / CSV'}
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              disabled={importing}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) importSpreadsheet(f)
                e.target.value = ''
              }}
            />
          </label>
        </div>
      </div>

      {banner && (
        <div className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${banner.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
          {banner.text}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          createMut.mutate()
        }}
        className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-6"
      >
        <input required value={form.roll_no} onChange={(e) => setForm({ ...form, roll_no: e.target.value })} placeholder="Roll No * (e.g. 23501A4228)" className="input py-2 text-xs" />
        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Full Name *" className="input py-2 text-xs" />
        <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Email *" className="input py-2 text-xs" />
        <select value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} className="input py-2 text-xs">
          {DEPARTMENTS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="input py-2 text-xs">
          <option value="student">Student</option>
          <option value="faculty">Faculty</option>
          <option value="admin">Admin</option>
        </select>
        <button type="submit" disabled={createMut.isPending} className="btn-primary py-2 text-xs">
          <Plus className="h-4 w-4" /> {createMut.isPending ? 'Adding…' : 'Add Member'}
        </button>
      </form>

      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1.5">
            {['all', 'student', 'faculty', 'admin'].map((r) => (
              <button
                key={r}
                onClick={() => setRoleFilter(r)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold capitalize ${
                  roleFilter === r ? 'bg-[#FACC15] text-[#1F1A11]' : 'bg-[#FFFBEB] border border-amber-200 text-[#5C513D]'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search roll, name, email…" className="input py-2 pl-9 text-xs" />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="pb-2">Roll / ID</th>
                <th className="pb-2">Name</th>
                <th className="pb-2">Email</th>
                <th className="pb-2">Department</th>
                <th className="pb-2">Role</th>
                <th className="pb-2 text-right">Account</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.items || []).map((u) => (
                <tr key={u.id}>
                  <td className="py-2.5 font-mono font-bold text-slate-800">{u.roll_no}</td>
                  <td className="py-2.5 font-semibold text-slate-900">{u.name}</td>
                  <td className="py-2.5 text-slate-600">{u.email}</td>
                  <td className="py-2.5">{u.department}</td>
                  <td className="py-2.5">
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                      {u.role}
                    </span>
                  </td>
                  <td className="py-2.5 text-right">
                    <button
                      type="button"
                      disabled={resetPwdMut.isPending}
                      onClick={() => {
                        if (window.confirm(`Reset password for ${u.name} (${u.roll_no}) back to their default roll number?`)) {
                          resetPwdMut.mutate(u.id)
                        }
                      }}
                      className="btn-ghost px-2.5 py-1 text-[11px]"
                      title="Reset member's password to their default lowercase roll number (password stays hidden)"
                    >
                      <KeyRound className="h-3.5 w-3.5 text-amber-700" /> Reset Password
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
