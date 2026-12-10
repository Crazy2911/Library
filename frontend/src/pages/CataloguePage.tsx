import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Box, Filter, MapPin, X } from 'lucide-react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { SearchBar } from '../components/SearchBar'
import { BookDetailModal } from '../components/BookDetailModal'
import { BookCover } from '../components/BookCover'
import { getRackColumnTitle, PVPSIT_RACKS, RackView3D } from '../components/RackView3D'
import type { Book, RackCell } from '../types'

export function CataloguePage() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') || '')
  const [subject, setSubject] = useState('all')
  const [language, setLanguage] = useState<'all' | 'English' | 'Telugu'>('all')
  const [availableOnly, setAvailableOnly] = useState(false)
  const [rackFilter, setRackFilter] = useState<number | null>(
    params.get('rack') ? Number(params.get('rack')) : null
  )
  const [colFilter, setColFilter] = useState<number | null>(null)
  const [selectedBookId, setSelectedBookId] = useState<number | null>(
    params.get('bookId') ? Number(params.get('bookId')) : null
  )
  const [showFloor3D, setShowFloor3D] = useState(false)
  const resultsRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const bid = params.get('bookId')
    if (bid) setSelectedBookId(Number(bid))
    const rackParam = params.get('rack')
    if (rackParam) setRackFilter(Number(rackParam))
    const qParam = params.get('q')
    if (qParam !== null) setQ(qParam)
  }, [params])

  const { data: subjectsData } = useQuery({
    queryKey: ['book-subjects'],
    queryFn: () => api<{ items: { subject: string; count: number }[] }>('/api/books/subjects'),
  })

  const { data, isLoading } = useQuery({
    queryKey: ['books', q, subject, language, availableOnly, rackFilter, colFilter],
    queryFn: () =>
      api<{ total: number; items: Book[] }>(
        `/api/books?q=${encodeURIComponent(q)}&subject=${encodeURIComponent(subject)}&language=${encodeURIComponent(language)}&available=${availableOnly}` +
          `${rackFilter ? `&rack_no=${rackFilter}` : ''}` +
          `${rackFilter && colFilter ? `&column_no=${colFilter}` : ''}&limit=60`
      ),
    placeholderData: keepPreviousData,
  })

  const { data: heatmapData } = useQuery({
    queryKey: ['rack-heatmap'],
    queryFn: () => api<{ cells: RackCell[] }>('/api/books/rack-heatmap'),
    enabled: showFloor3D,
  })

  const handleSelect3DBay = (rackNo: number, columnNo: number) => {
    // Clear conflicting search/subject filters so clicking ANY rack always displays its books
    setQ('')
    setSubject('all')
    setLanguage('all')
    setAvailableOnly(false)
    setParams({})
    setRackFilter(rackNo)
    setColFilter(null)
    setTimeout(() => {
      resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
  }

  const activeRackMeta = rackFilter ? PVPSIT_RACKS.find((r) => r.rack === rackFilter) : null

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">Smart Book Catalogue & 3D Locator</h1>
          <p className="mt-0.5 text-xs text-[#786B53]">
            Typo-tolerant & voice search across {data?.total ?? '…'} titles · Click any rack in 3D or any book card to inspect
          </p>
        </div>
        <button
          onClick={() => setShowFloor3D((v) => !v)}
          className={showFloor3D ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
          title="Explore all 10 PVPSIT library racks in 3D"
        >
          <Box className="h-4 w-4" /> {showFloor3D ? 'Hide 3D Map' : '3D Rack Map'}
        </button>
      </div>

      {showFloor3D && (
        <div className="space-y-3">
          <RackView3D
            mode="heatmap"
            selectedRack={rackFilter}
            heatmapCells={heatmapData?.cells || []}
            heightClass="h-[400px]"
            onSelectBay={handleSelect3DBay}
          />
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {PVPSIT_RACKS.map((r) => (
              <button
                key={r.rack}
                type="button"
                onClick={() => handleSelect3DBay(r.rack, 0)}
                className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                  rackFilter === r.rack
                    ? 'bg-[#FACC15] text-[#1F1A11] shadow-sm'
                    : 'bg-white border border-amber-200 text-[#5C513D] hover:bg-amber-50'
                }`}
              >
                R{r.rack} · {r.label}
              </button>
            ))}
          </div>
          <p className="text-center text-[11px] font-medium text-[#786B53]">
            Click any 3D rack above or a rack chip to view all department books stored on that rack.
          </p>
        </div>
      )}

      {/* Active Rack Filter Banner with Column Pills */}
      {rackFilter && activeRackMeta && (
        <div ref={resultsRef} className="card-warning p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-extrabold text-[#1F1A11]">
                Showing Rack {rackFilter} — {activeRackMeta.label}{' '}
                {colFilter ? `· Col ${colFilter} (${getRackColumnTitle(rackFilter, colFilter)})` : '· All 5 Columns'}
              </p>
              <p className="text-xs text-[#5C4918]">{data?.total ?? 0} book title(s) on this rack</p>
            </div>
            <button
              onClick={() => {
                setRackFilter(null)
                setColFilter(null)
              }}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              <X className="h-3.5 w-3.5" /> Clear Rack Filter
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setColFilter(null)}
              className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                colFilter === null
                  ? 'bg-[#FACC15] text-[#1F1A11]'
                  : 'bg-white border border-amber-200 text-[#5C513D] hover:bg-amber-50'
              }`}
            >
              All Columns
            </button>
            {[1, 2, 3, 4, 5].map((c) => (
              <button
                key={c}
                onClick={() => setColFilter(c)}
                className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                  colFilter === c
                    ? 'bg-[#FACC15] text-[#1F1A11]'
                    : 'bg-white border border-amber-200 text-[#5C513D] hover:bg-amber-50'
                }`}
              >
                Col {c}: {activeRackMeta.columns[c]}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search & Subject Pills */}
      <div ref={!rackFilter ? resultsRef : undefined} className="card-warm p-5 space-y-4">
        <SearchBar
          value={q}
          onChange={(val) => {
            setQ(val)
            setParams(val ? { q: val } : {}, { replace: true })
          }}
          placeholder="Search English or తెలుగు books: 'Operating Systems', 'మహాప్రస్థానం', 'Sri Sri', 'Telugu'…"
        />
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#8C7A5B]">Language:</span>
          {([
            { id: 'all', label: 'All Languages' },
            { id: 'English', label: 'English' },
            { id: 'Telugu', label: 'తెలుగు (Telugu)' },
          ] as const).map((lang) => (
            <button
              key={lang.id}
              type="button"
              onClick={() => {
                setLanguage(lang.id)
                setRackFilter(null)
                setColFilter(null)
              }}
              className={`rounded-full px-3.5 py-1 text-xs font-bold transition ${
                language === lang.id
                  ? 'bg-[#1F1A11] text-[#FEF08A] shadow-sm'
                  : 'bg-white border border-amber-200 text-[#5C513D] hover:bg-amber-50'
              }`}
            >
              {lang.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Filter className="h-3.5 w-3.5 text-[#8C7A5B]" />
          <button
            onClick={() => setSubject('all')}
            className={`rounded-full px-3.5 py-1 text-xs font-bold transition ${
              subject === 'all'
                ? 'bg-[#FACC15] text-[#1F1A11] shadow-sm'
                : 'bg-white border border-amber-200 text-[#5C513D] hover:bg-amber-50'
            }`}
          >
            All Subjects
          </button>
          {(subjectsData?.items || []).slice(0, 10).map((s) => (
            <button
              key={s.subject}
              onClick={() => {
                setSubject(s.subject)
                setRackFilter(null)
                setColFilter(null)
              }}
              className={`rounded-full px-3.5 py-1 text-xs font-bold transition ${
                subject === s.subject
                  ? 'bg-[#FACC15] text-[#1F1A11] shadow-sm'
                  : 'bg-white border border-amber-200 text-[#5C513D] hover:bg-amber-50'
              }`}
            >
              {s.subject} ({s.count})
            </button>
          ))}
          <label className="ml-auto flex cursor-pointer items-center gap-2 rounded-full border border-amber-200 bg-white px-3 py-1 text-xs font-bold text-[#473D2B]">
            <input
              type="checkbox"
              checked={availableOnly}
              onChange={(e) => setAvailableOnly(e.target.checked)}
              className="accent-amber-500"
            />
            Available only
          </label>
        </div>
      </div>

      {/* Books Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="card h-36 animate-pulse bg-[#FEF9C3]/40" />
          ))}
        </div>
      ) : (data?.items.length || 0) === 0 ? (
        <div className="card p-10 text-center space-y-2">
          <p className="text-sm font-bold text-[#1F1A11]">
            No books matched {q ? `"${q}"` : rackFilter ? `Rack ${rackFilter}` : 'the selected filters'}
          </p>
          <p className="text-xs text-[#786B53]">Try clearing filters or choosing another subject/rack.</p>
          {(q || subject !== 'all' || language !== 'all' || rackFilter || availableOnly) && (
            <button
              onClick={() => {
                setQ('')
                setSubject('all')
                setLanguage('all')
                setRackFilter(null)
                setColFilter(null)
                setAvailableOnly(false)
                setParams({})
              }}
              className="btn-secondary mt-2 text-xs"
            >
              Reset All Filters
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data!.items.map((book) => (
            <button
              key={book.id}
              onClick={() => setSelectedBookId(book.id)}
              className="card group flex gap-4 p-4 text-left hover:border-amber-400 hover:-translate-y-0.5 hover:shadow-lg transition"
            >
              <BookCover book={book} className="h-32 w-24" />

              <div className="flex min-w-0 flex-1 flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-1.5">
                    <h3 className="line-clamp-2 text-sm font-extrabold text-[#1F1A11] group-hover:text-amber-800">
                      {book.title}
                    </h3>
                    {book.language === 'Telugu' && (
                      <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-extrabold text-orange-800">
                        తెలుగు
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-[#786B53]">{book.author}</p>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-extrabold text-[#854D0E]">
                    <MapPin className="h-3 w-3" /> R{book.rack_no} → C{book.column_no}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                      book.available_copies > 0
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {book.available_copies > 0 ? `${book.available_copies}/${book.total_copies} Free` : 'Issued Out'}
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {selectedBookId !== null && (
        <BookDetailModal
          bookId={selectedBookId}
          onClose={() => setSelectedBookId(null)}
          onSelectBook={(id) => setSelectedBookId(id)}
        />
      )}
    </div>
  )
}
