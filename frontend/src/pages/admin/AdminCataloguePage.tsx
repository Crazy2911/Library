import { useState } from 'react'
import { Plus, Printer, Search, Sparkles, Upload } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, downloadPdfFile } from '../../lib/api'
import { PVPSIT_RACKS } from '../../components/RackView3D'
import type { Book } from '../../types'

export function AdminCataloguePage() {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [form, setForm] = useState({
    isbn: '',
    title: '',
    author: '',
    subject: 'CSE',
    publisher: '',
    year: '',
    cover_url: '',
    description: '',
    rack_no: 1,
    column_no: 1,
    total_copies: 3,
  })
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null)
  const [lookingUp, setLookingUp] = useState(false)

  const { data } = useQuery({
    queryKey: ['admin-books', q],
    queryFn: () => api<{ total: number; items: Book[] }>(`/api/books?q=${encodeURIComponent(q)}&limit=40`),
  })

  const createMut = useMutation({
    mutationFn: () =>
      api<Book>('/api/books', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          year: form.year ? Number(form.year) : null,
          rack_no: Number(form.rack_no),
          column_no: Number(form.column_no),
          total_copies: Number(form.total_copies),
        }),
      }),
    onSuccess: (book) => {
      setBanner({
        ok: true,
        text: `Added "${book.title}" at Rack ${book.rack_no} → Col ${book.column_no} with ${book.total_copies} QR-labelled copies! Instantly searchable & in 3D view.`,
      })
      setForm({
        isbn: '',
        title: '',
        author: '',
        subject: 'CSE',
        publisher: '',
        year: '',
        cover_url: '',
        description: '',
        rack_no: 1,
        column_no: 1,
        total_copies: 3,
      })
      qc.invalidateQueries({ queryKey: ['admin-books'] })
      qc.invalidateQueries({ queryKey: ['books'] })
    },
    onError: (e: any) => setBanner({ ok: false, text: e.message }),
  })

  const addCopyMut = useMutation({
    mutationFn: (bookId: number) => api(`/api/books/${bookId}/copies?count=1`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-books'] }),
  })

  const lookupIsbn = async () => {
    if (!form.isbn.trim()) return
    setLookingUp(true)
    setBanner(null)
    try {
      const info = await api<any>(`/api/books/isbn/${encodeURIComponent(form.isbn.trim())}`)
      setForm((f) => ({
        ...f,
        title: info.title || f.title,
        author: info.author || f.author,
        publisher: info.publisher || f.publisher,
        year: info.year ? String(info.year) : f.year,
        subject: info.subject || f.subject,
        cover_url: info.cover_url || f.cover_url,
      }))
      setBanner({ ok: true, text: 'Auto-filled metadata from Open Library!' })
    } catch (e: any) {
      setBanner({ ok: false, text: e.message })
    } finally {
      setLookingUp(false)
    }
  }

  const uploadCover = async (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    const res = await api<{ cover_url: string }>('/api/books/upload-cover', { method: 'POST', body: fd })
    setForm((f) => ({ ...f, cover_url: res.cover_url }))
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">Catalogue & Add New Book</h1>
        <p className="mt-0.5 text-xs text-[#786B53]">
          Add newly released titles with rack/column coordinates and generate printable QR accession stickers
        </p>
      </div>

      {banner && (
        <div className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${banner.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
          {banner.text}
        </div>
      )}

      {/* Add New Book Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          createMut.mutate()
        }}
        className="card space-y-4 p-5"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Add Newly Released Book</h2>
          <div className="flex gap-2">
            <input
              value={form.isbn}
              onChange={(e) => setForm({ ...form, isbn: e.target.value })}
              placeholder="ISBN (optional)"
              className="input w-44 py-1.5 text-xs"
            />
            <button type="button" onClick={lookupIsbn} disabled={lookingUp} className="btn-secondary py-1.5 text-xs">
              <Sparkles className="h-3.5 w-3.5 text-amber-600" /> {lookingUp ? 'Looking up…' : 'ISBN Auto-Fill'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Book Title *</label>
            <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="input text-xs" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Author(s) *</label>
            <input required value={form.author} onChange={(e) => setForm({ ...form, author: e.target.value })} className="input text-xs" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Subject / Department *</label>
            <input required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="input text-xs" />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Rack Section (1–10) *</label>
            <select
              value={form.rack_no}
              onChange={(e) => setForm({ ...form, rack_no: Number(e.target.value) })}
              className="input text-xs"
            >
              {PVPSIT_RACKS.map((r) => (
                <option key={r.rack} value={r.rack}>
                  Rack {r.rack} — {r.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Column / Subject Group (1–5) *</label>
            <select
              value={form.column_no}
              onChange={(e) => setForm({ ...form, column_no: Number(e.target.value) })}
              className="input text-xs"
            >
              {[1, 2, 3, 4, 5].map((c) => {
                const colLabel = PVPSIT_RACKS.find((r) => r.rack === Number(form.rack_no))?.columns[c] || `Column ${c}`
                return (
                  <option key={c} value={c}>
                    Col {c} — {colLabel}
                  </option>
                )
              })}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Total Physical Copies *</label>
            <input
              type="number"
              min={1}
              max={30}
              required
              value={form.total_copies}
              onChange={(e) => setForm({ ...form, total_copies: Number(e.target.value) })}
              className="input text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Cover URL or Upload</label>
            <div className="flex gap-1.5">
              <input
                value={form.cover_url}
                onChange={(e) => setForm({ ...form, cover_url: e.target.value })}
                placeholder="https://…"
                className="input text-xs"
              />
              <label className="btn-secondary cursor-pointer px-2.5 py-2" title="Upload cover image">
                <Upload className="h-3.5 w-3.5" />
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && uploadCover(e.target.files[0])}
                />
              </label>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={createMut.isPending}
            className="btn-primary text-xs"
            title="Save book, generate QR copies, and map it instantly in 3D"
          >
            <Plus className="h-4 w-4" /> {createMut.isPending ? 'Saving…' : 'Add Book'}
          </button>
          <span className="text-[11px] text-[#786B53]">Instantly searchable and mapped to the 3D rack view</span>
        </div>
      </form>

      {/* Catalogue Table */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-900">Catalogue Inventory ({data?.total ?? 0} titles)</h2>
          <div className="relative w-72">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, author, ISBN…" className="input py-2 pl-9 text-xs" />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="pb-2">Title / Author</th>
                <th className="pb-2">Subject</th>
                <th className="pb-2">Location</th>
                <th className="pb-2">Copies</th>
                <th className="pb-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.items || []).map((b) => (
                <tr key={b.id}>
                  <td className="py-2.5">
                    <p className="font-bold text-slate-900">{b.title}</p>
                    <p className="text-slate-500">{b.author}</p>
                  </td>
                  <td className="py-2.5">{b.subject}</td>
                  <td className="py-2.5 font-bold text-[#854D0E]">
                    Rack {b.rack_no} → Col {b.column_no}
                  </td>
                  <td className="py-2.5">
                    <span className="font-bold text-emerald-700">{b.available_copies}</span> / {b.total_copies} free
                  </td>
                  <td className="py-2.5 text-right space-x-1 whitespace-nowrap">
                    <button
                      onClick={() => addCopyMut.mutate(b.id)}
                      className="btn-ghost"
                      title="Mint one more QR-labelled physical copy"
                    >
                      +1 Copy
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadPdfFile(`/api/books/${b.id}/labels.pdf`, `QR_Labels_Book_${b.id}.pdf`)}
                      className="btn-secondary px-2.5 py-1.5 text-xs"
                      title="Download printable A4 QR accession labels PDF"
                    >
                      <Printer className="h-3.5 w-3.5" /> QR Labels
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
