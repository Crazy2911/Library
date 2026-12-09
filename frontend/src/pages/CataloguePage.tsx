import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Box, Filter, MapPin } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { SearchBar } from '../components/SearchBar'
import { BookDetailModal } from '../components/BookDetailModal'
import { BookCover } from '../components/BookCover'
import { RackView3D } from '../components/RackView3D'
import type { Book, RackCell } from '../types'

export function CataloguePage() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') || '')
  const [subject, setSubject] = useState('all')
  const [availableOnly, setAvailableOnly] = useState(false)
  const [rackFilter, setRackFilter] = useState<number | null>(null)
  const [selectedBookId, setSelectedBookId] = useState<number | null>(
    params.get('bookId') ? Number(params.get('bookId')) : null
  )
  const [showFloor3D, setShowFloor3D] = useState(false)

  useEffect(() => {
    const bid = params.get('bookId')
    if (bid) setSelectedBookId(Number(bid))
  }, [params])

  const { data: subjectsData } = useQuery({
    queryKey: ['book-subjects'],
    queryFn: () => api<{ items: { subject: string; count: number }[] }>('/api/books/subjects'),
  })

  const { data, isLoading } = useQuery({
    queryKey: ['books', q, subject, availableOnly, rackFilter],
    queryFn: () =>
      api<{ total: number; items: Book[] }>(
        `/api/books?q=${encodeURIComponent(q)}&subject=${encodeURIComponent(subject)}&available=${availableOnly}${rackFilter ? `&rack_no=${rackFilter}` : ''}&limit=48`
      ),
  })

  const { data: heatmapData } = useQuery({
    queryKey: ['rack-heatmap'],
    queryFn: () => api<{ cells: RackCell[] }>('/api/books/rack-heatmap'),
    enabled: showFloor3D,
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">Smart Book Catalogue & 3D Locator</h1>
          <p className="mt-0.5 text-xs text-[#786B53]">
            Typo-tolerant & voice search across {data?.total ?? '…'} titles · Click any book to locate its Rack & Column in 3D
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
        <div className="space-y-2">
          <RackView3D
            mode="heatmap"
            heatmapCells={heatmapData?.cells || []}
            heightClass="h-[400px]"
            onSelectBay={(rackNo) => setRackFilter(rackNo)}
          />
          {rackFilter && (
            <div className="flex items-center justify-between rounded-2xl border border-amber-300 bg-[#FEF9C3] px-4 py-2 text-xs font-bold text-[#1F1A11]">
              <span>Filtering catalogue by Rack {rackFilter} (clicked in 3D map)</span>
              <button onClick={() => setRackFilter(null)} className="underline text-[#854D0E]">
                Clear Rack Filter
              </button>
            </div>
          )}
        </div>
      )}

      {/* Search & Subject Pills */}
      <div className="card-warm p-5 space-y-4">
        <SearchBar
          value={q}
          onChange={(val) => {
            setQ(val)
            setParams(val ? { q: val } : {})
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Filter className="h-3.5 w-3.5 text-[#8C7A5B]" />
          <button
            onClick={() => setSubject('all')}
            className={`rounded-full px-3.5 py-1 text-xs font-bold transition ${
              subject === 'all' ? 'bg-[#FACC15] text-[#1F1A11] shadow-sm' : 'bg-white border border-amber-200 text-[#5C513D] hover:bg-amber-50'
            }`}
          >
            All Subjects
          </button>
          {(subjectsData?.items || []).slice(0, 10).map((s) => (
            <button
              key={s.subject}
              onClick={() => setSubject(s.subject)}
              className={`rounded-full px-3.5 py-1 text-xs font-bold transition ${
                subject === s.subject ? 'bg-[#FACC15] text-[#1F1A11] shadow-sm' : 'bg-white border border-amber-200 text-[#5C513D] hover:bg-amber-50'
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
        <div className="card p-10 text-center">
          <p className="text-sm font-bold text-[#1F1A11]">No books matched "{q}"</p>
          <p className="mt-1 text-xs text-[#786B53]">Try a different title, author surname, or subject filter.</p>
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
                    <h3 className="line-clamp-2 text-sm font-extrabold text-[#1F1A11] group-hover:text-amber-800">
                      {book.title}
                    </h3>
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
