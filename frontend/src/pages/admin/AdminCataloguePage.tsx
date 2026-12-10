import { useEffect, useState } from 'react'
import { AlertCircle, Barcode, CheckCircle2, FileSpreadsheet, MapPin, Plus, Printer, RotateCcw, Search, Sparkles, Upload } from 'lucide-react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, downloadFile, downloadPdfFile } from '../../lib/api'
import { PVPSIT_RACKS } from '../../components/RackView3D'
import { QRScannerModal } from '../../components/QRScannerModal'
import type { Book } from '../../types'

interface ExistingBookNotice {
  id: number
  title: string
  author: string
  rack_no: number
  column_no: number
  total_copies: number
  available_copies: number
}

const EMPTY_FORM = {
  isbn: '',
  title: '',
  author: '',
  subject: 'CSE',
  language: 'English',
  publisher: '',
  year: '',
  cover_url: '',
  description: '',
  rack_no: 1,
  column_no: 1,
  total_copies: 3,
}

const DRAFT_KEY = 'slh_admin_add_book_draft'

export function AdminCataloguePage() {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [form, setForm] = useState<typeof EMPTY_FORM>(() => {
    try {
      const saved = sessionStorage.getItem(DRAFT_KEY)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (parsed?.form) return { ...EMPTY_FORM, ...parsed.form }
      }
    } catch {
      // ignore
    }
    return EMPTY_FORM
  })
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null)
  const [lookingUp, setLookingUp] = useState(false)
  const [scannerOpen, setScannerOpen] = useState(false)
  const [lookupMeta, setLookupMeta] = useState<{
    source: string
    suggestedRack: number
    suggestedCol: number
    existing: ExistingBookNotice | null
  } | null>(() => {
    try {
      const saved = sessionStorage.getItem(DRAFT_KEY)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (parsed?.lookupMeta) return parsed.lookupMeta
      }
    } catch {
      // ignore
    }
    return null
  })
  const [coverPreviewErr, setCoverPreviewErr] = useState(false)

  // Persist scanned ISBN & auto-filled metadata in sessionStorage so mobile camera resume or reload never loses it!
  useEffect(() => {
    try {
      if (form.isbn || form.title || form.author) {
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ form, lookupMeta }))
      } else {
        sessionStorage.removeItem(DRAFT_KEY)
      }
    } catch {
      // ignore
    }
  }, [form, lookupMeta])

  const { data } = useQuery({
    queryKey: ['admin-books', q],
    queryFn: () => api<{ total: number; items: Book[] }>(`/api/books?q=${encodeURIComponent(q)}&limit=40`),
    placeholderData: keepPreviousData,
  })

  const createMut = useMutation({
    mutationFn: () =>
      api<Book>('/api/books', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          isbn: form.isbn.trim() || null,
          publisher: form.publisher.trim() || null,
          description: form.description.trim() || null,
          cover_url: form.cover_url.trim() || null,
          year: form.year ? Number(form.year) : null,
          rack_no: Number(form.rack_no),
          column_no: Number(form.column_no),
          total_copies: Number(form.total_copies),
        }),
      }),
    onSuccess: (book) => {
      setBanner({
        ok: true,
        text: `Added "${book.title}" at Rack ${book.rack_no} → Col ${book.column_no} with ${book.total_copies} QR-labelled copies! Instantly searchable & mapped in 3D.`,
      })
      setForm(EMPTY_FORM)
      setLookupMeta(null)
      setCoverPreviewErr(false)
      try {
        sessionStorage.removeItem(DRAFT_KEY)
      } catch {
        // ignore
      }
      qc.invalidateQueries({ queryKey: ['admin-books'] })
      qc.invalidateQueries({ queryKey: ['books'] })
      qc.invalidateQueries({ queryKey: ['rack-heatmap'] })
    },
    onError: (e: any) => setBanner({ ok: false, text: e.message }),
  })

  const addCopyMut = useMutation({
    mutationFn: (bookId: number) => api(`/api/books/${bookId}/copies?count=1`, { method: 'POST' }),
    onSuccess: () => {
      setBanner({ ok: true, text: 'Added +1 QR-labelled physical copy to existing book!' })
      qc.invalidateQueries({ queryKey: ['admin-books'] })
      qc.invalidateQueries({ queryKey: ['books'] })
    },
    onError: (e: any) => setBanner({ ok: false, text: e.message }),
  })

  const lookupIsbn = async (isbnOverride?: string) => {
    const raw = (isbnOverride ?? form.isbn).trim()
    if (!raw) return
    setLookingUp(true)
    setBanner(null)
    setLookupMeta(null)
    setCoverPreviewErr(false)
    if (isbnOverride) {
      setForm((f) => ({ ...f, isbn: isbnOverride.trim() }))
    }
    try {
      const info = await api<any>(`/api/books/isbn/${encodeURIComponent(raw)}`)
      const sugRack = Number(info.suggested_rack_no || 1)
      const sugCol = Number(info.suggested_column_no || 1)
      setForm((f) => ({
        ...f,
        isbn: info.isbn || raw,
        title: info.title || f.title,
        author: info.author || f.author,
        publisher: info.publisher || f.publisher,
        year: info.year ? String(info.year) : f.year,
        subject: info.subject || f.subject,
        cover_url: info.cover_url || f.cover_url,
        description: info.description || f.description,
        rack_no: sugRack,
        column_no: sugCol,
      }))
      setLookupMeta({
        source: info.source || 'Open Library',
        suggestedRack: sugRack,
        suggestedCol: sugCol,
        existing: info.existing_book || null,
      })
      const rackLabel = PVPSIT_RACKS.find((r) => r.rack === sugRack)?.label || `Rack ${sugRack}`
      setBanner({
        ok: true,
        text: `Auto-filled "${info.title}" from ${info.source} & suggested Rack ${sugRack} (${rackLabel}) → Col ${sugCol}. Confirm shelf placement below and click Add Book.`,
      })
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
    setCoverPreviewErr(false)
    setForm((f) => ({ ...f, cover_url: res.cover_url }))
  }

  const importBooksSpreadsheet = async (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    try {
      const res = await api<{ created: number; skipped: number }>('/api/admin/books/import-spreadsheet', {
        method: 'POST',
        body: fd,
      })
      setBanner({
        ok: true,
        text: `Catalogue import complete (${file.name}): ${res.created} book(s) added, ${res.skipped} skipped.`,
      })
      qc.invalidateQueries({ queryKey: ['admin-books'] })
      qc.invalidateQueries({ queryKey: ['books'] })
    } catch (e: any) {
      setBanner({ ok: false, text: e.message || 'Book spreadsheet import failed' })
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">Catalogue & Add New Book</h1>
        <p className="mt-0.5 text-xs text-[#786B53]">
          Scan an optional ISBN barcode to auto-fill title, author, cover & suggested shelf — just confirm Rack & Column and save
        </p>
      </div>

      {banner && (
        <div
          className={`flex items-start gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold ${
            banner.ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
          }`}
        >
          {banner.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Add New Book Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          createMut.mutate()
        }}
        className="card space-y-5 p-5"
      >
        {/* Fast Optional ISBN Scan & Auto-Fill Strip */}
        <div className="rounded-2xl border border-amber-200/90 bg-[#FFFBEB] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-extrabold text-[#1F1A11]">
                Quick ISBN Scan & Auto-Fill <span className="font-medium text-[#786B53]">(Optional)</span>
              </p>
              <p className="text-[11px] text-[#786B53]">
                Scan the back-cover barcode (camera, photo, or USB scanner) to auto-retrieve book info & cover — then pick Rack & Column below.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="btn-secondary py-1.5 text-xs"
                title="Scan a 1D book ISBN barcode with camera or photo"
              >
                <Barcode className="h-4 w-4 text-amber-700" /> Scan ISBN
              </button>
              <input
                value={form.isbn}
                onChange={(e) => setForm({ ...form, isbn: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && form.isbn.trim()) {
                    e.preventDefault()
                    lookupIsbn()
                  }
                }}
                placeholder="ISBN (optional)"
                className="input w-48 bg-white py-1.5 text-xs font-mono"
              />
              <button
                type="button"
                onClick={() => lookupIsbn()}
                disabled={lookingUp || !form.isbn.trim()}
                className="btn-secondary py-1.5 text-xs"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-600" /> {lookingUp ? 'Fetching…' : 'Auto-Fill'}
              </button>
            </div>
          </div>

          {/* Duplicate ISBN Warning */}
          {lookupMeta?.existing && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-white px-3.5 py-2.5 text-xs">
              <div className="text-[#5C4918]">
                <strong>Already in Catalogue:</strong> "{lookupMeta.existing.title}" is shelved at{' '}
                <strong>
                  Rack {lookupMeta.existing.rack_no} → Col {lookupMeta.existing.column_no}
                </strong>{' '}
                ({lookupMeta.existing.available_copies}/{lookupMeta.existing.total_copies} free).
              </div>
              <button
                type="button"
                onClick={() => addCopyMut.mutate(lookupMeta.existing!.id)}
                disabled={addCopyMut.isPending}
                className="btn-approve text-xs"
              >
                +1 Copy to Existing
              </button>
            </div>
          )}

          {/* Live Auto-Filled Book Preview */}
          {(form.cover_url || form.title) && lookupMeta && (
            <div className="mt-3 flex items-center gap-3.5 rounded-xl border border-amber-200/80 bg-white p-3">
              {form.cover_url && !coverPreviewErr ? (
                <img
                  src={form.cover_url}
                  alt={form.title || 'Book cover'}
                  onError={() => setCoverPreviewErr(true)}
                  className="h-20 w-14 shrink-0 rounded-lg border border-amber-200 object-cover shadow-xs"
                />
              ) : (
                <div className="flex h-20 w-14 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-[#FEF9C3] text-[10px] font-bold text-[#854D0E] text-center p-1">
                  Auto SVG Cover
                </div>
              )}
              <div className="min-w-0 flex-1 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate font-extrabold text-[#1F1A11]">{form.title}</p>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    via {lookupMeta.source}
                  </span>
                </div>
                <p className="truncate text-[#5C513D]">
                  {form.author}
                  {form.publisher ? ` · ${form.publisher}` : ''}
                  {form.year ? ` (${form.year})` : ''}
                </p>
                <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-[#854D0E]">
                  <MapPin className="h-3 w-3" /> Suggested Shelf: Rack {lookupMeta.suggestedRack} → Col {lookupMeta.suggestedCol} (adjust below if needed)
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Core Book Metadata */}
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
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Publisher (optional)</label>
            <input value={form.publisher} onChange={(e) => setForm({ ...form, publisher: e.target.value })} placeholder="e.g. O'Reilly, Pearson" className="input text-xs" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Language</label>
            <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })} className="input text-xs">
              <option value="English">English</option>
              <option value="Telugu">తెలుగు (Telugu)</option>
              <option value="Hindi">Hindi</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Edition Year (optional)</label>
            <input type="number" min={1900} max={2035} value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} placeholder="e.g. 2023" className="input text-xs" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Cover URL or Upload</label>
            <div className="flex gap-1.5">
              <input
                value={form.cover_url}
                onChange={(e) => {
                  setCoverPreviewErr(false)
                  setForm({ ...form, cover_url: e.target.value })
                }}
                placeholder="https://… (or leave blank)"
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

          <div className="sm:col-span-2 lg:col-span-4">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Book Description (optional — auto-filled if available)</label>
            <input
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Short overview shown when students click the book…"
              className="input text-xs"
            />
          </div>
        </div>

        {/* Highlighted Physical Shelf Placement Controls (Admin's Primary Step!) */}
        <div className="rounded-2xl border border-amber-300/80 bg-[#FEF9C3]/45 p-4">
          <p className="mb-2.5 flex items-center gap-1.5 text-xs font-extrabold text-[#1F1A11]">
            <MapPin className="h-3.5 w-3.5 text-amber-700" /> Shelf Placement (Choose Where to Keep This Book)
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#5C4918]">Rack Section (1–10) *</label>
              <select
                value={form.rack_no}
                onChange={(e) => setForm({ ...form, rack_no: Number(e.target.value) })}
                className="input bg-white text-xs"
              >
                {PVPSIT_RACKS.map((r) => (
                  <option key={r.rack} value={r.rack}>
                    Rack {r.rack} — {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#5C4918]">Column / Subject Group (1–5) *</label>
              <select
                value={form.column_no}
                onChange={(e) => setForm({ ...form, column_no: Number(e.target.value) })}
                className="input bg-white text-xs"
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
              <label className="mb-1 block text-[11px] font-semibold text-[#5C4918]">Total Physical Copies *</label>
              <input
                type="number"
                min={1}
                max={30}
                required
                value={form.total_copies}
                onChange={(e) => setForm({ ...form, total_copies: Number(e.target.value) })}
                className="input bg-white text-xs"
              />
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
          {(form.isbn || form.title || form.author) && (
            <button
              type="button"
              onClick={() => {
                setForm(EMPTY_FORM)
                setLookupMeta(null)
                setCoverPreviewErr(false)
                setBanner(null)
                try {
                  sessionStorage.removeItem(DRAFT_KEY)
                } catch {
                  // ignore
                }
              }}
              className="btn-ghost text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset Form
            </button>
          )}
          <span className="text-[11px] text-[#786B53]">Instantly searchable, synchronized across accounts, and mapped to the 3D rack view</span>
        </div>
      </form>

      {/* Catalogue Table */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-900">Catalogue Inventory ({data?.total ?? 0} titles)</h2>
          <div className="flex flex-wrap items-center gap-2">
            <label className="btn-secondary cursor-pointer py-1.5 text-xs" title="Bulk import books from Excel (.xlsx) or CSV">
              <Upload className="h-3.5 w-3.5 text-amber-700" /> Import Excel/CSV
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) importBooksSpreadsheet(f)
                  e.target.value = ''
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => downloadFile('/api/admin/books/export?fmt=xlsx', 'PVPSIT_Library_Catalogue.xlsx')}
              className="btn-secondary py-1.5 text-xs"
              title="Export complete book catalogue to Excel (.xlsx)"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" /> Export Excel
            </button>
            <div className="relative w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, author, ISBN…" className="input py-2 pl-9 text-xs" />
            </div>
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
                    <p className="text-slate-500">
                      {b.author}
                      {b.isbn ? ` · ISBN ${b.isbn}` : ''}
                    </p>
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

      {scannerOpen && (
        <QRScannerModal
          mode="isbn"
          title="Scan Book ISBN Barcode"
          placeholder="e.g. 9780134685991"
          onScan={(code) => {
            setScannerOpen(false)
            lookupIsbn(code)
          }}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  )
}
