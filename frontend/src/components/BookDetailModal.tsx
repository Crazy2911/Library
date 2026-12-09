import { useEffect, useState } from 'react'
import { Box, CheckCircle2, MapPin, Sparkles, X } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import type { Book } from '../types'
import { getRackColumnTitle, PVPSIT_RACKS, RackView3D } from './RackView3D'
import { BookCover } from './BookCover'

interface Props {
  bookId: number
  onClose: () => void
  onSelectBook: (id: number) => void
}

export function BookDetailModal({ bookId, onClose, onSelectBook }: Props) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const [show3D, setShow3D] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const { data: book, isLoading } = useQuery({
    queryKey: ['book', bookId],
    queryFn: () => api<Book>(`/api/books/${bookId}`),
  })

  const { data: similar } = useQuery({
    queryKey: ['book-similar', bookId],
    queryFn: () => api<{ items: Book[] }>(`/api/books/${bookId}/similar`),
  })

  const requestMut = useMutation({
    mutationFn: () =>
      api('/api/circulation/requests', {
        method: 'POST',
        body: JSON.stringify({ book_id: bookId }),
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', msg: 'Book request submitted! Track approval in My Library.' })
      qc.invalidateQueries({ queryKey: ['my-requests'] })
    },
    onError: (err: any) => setFeedback({ type: 'err', msg: err.message }),
  })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1A11]/45 p-3 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-amber-200 bg-[#FFFDF7] p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="font-serif text-2xl font-bold text-[#1F1A11]">{isLoading ? 'Loading…' : book?.title}</h2>
          <button onClick={onClose} className="rounded-full bg-amber-100/70 p-2 text-[#473D2B] hover:bg-amber-200">
            <X className="h-4 w-4" />
          </button>
        </div>

        {book && (
          <div className="space-y-5">
            <div className="flex flex-col gap-5 sm:flex-row">
              <BookCover book={book} className="h-56 w-40 shadow-md" />

              <div className="flex-1 space-y-3.5">
                <div>
                  <p className="text-sm font-semibold text-[#5C513D]">by {book.author}</p>
                  <div className="mt-2 flex flex-wrap gap-2 text-xs">
                    <span className="rounded-full bg-[#FEF3C7] px-3 py-1 font-bold text-[#854D0E]">
                      {book.subject}
                    </span>
                    {book.year && (
                      <span className="rounded-full border border-amber-200 bg-white px-3 py-1 text-[#5C513D]">{book.year}</span>
                    )}
                    {book.isbn && (
                      <span className="rounded-full border border-amber-200 bg-white px-3 py-1 font-mono text-[11px] text-[#5C513D]">
                        ISBN {book.isbn}
                      </span>
                    )}
                  </div>
                </div>

                {/* Shelf Location Callout */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/80 bg-[#FEF9C3]/75 p-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FACC15] text-[#1F1A11] shadow-sm">
                      <MapPin className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#854D0E]">
                        Shelf Location · {PVPSIT_RACKS.find((r) => r.rack === book.rack_no)?.label || 'PVPSIT Stack'}
                      </p>
                      <p className="text-base font-extrabold text-[#1F1A11]">
                        Rack {book.rack_no} → Column {book.column_no}
                      </p>
                      <p className="text-[11px] font-semibold text-[#5C4918]">
                        {getRackColumnTitle(book.rack_no, book.column_no)}
                      </p>
                    </div>
                  </div>
                  <button onClick={() => setShow3D((v) => !v)} className="btn-secondary py-2 text-xs" title="Locate this shelf bay in 3D">
                    <Box className="h-4 w-4 text-amber-700" /> {show3D ? 'Hide 3D' : 'View in 3D'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                      book.available_copies > 0
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {book.available_copies} of {book.total_copies} copies available
                  </span>

                  {user && user.role !== 'admin' && book.available_copies > 0 && (
                    <button
                      onClick={() => requestMut.mutate()}
                      disabled={requestMut.isPending}
                      className="btn-primary text-xs"
                      title="Submit a borrow request to the librarian queue"
                    >
                      {requestMut.isPending ? 'Requesting…' : 'Request Book'}
                    </button>
                  )}
                </div>

                {feedback && (
                  <p
                    className={`rounded-2xl px-3.5 py-2.5 text-xs font-semibold ${
                      feedback.type === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    {feedback.msg}
                  </p>
                )}

                {/* Rich Book Description Card */}
                <div className="rounded-2xl border border-amber-200/80 bg-white p-3.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#8C7E65]">
                    About This Book
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#473D2B]">
                    {book.description ||
                      `'${book.title}' by ${book.author} is part of the PVPSIT Central Library ${book.subject} collection, shelved under ${getRackColumnTitle(book.rack_no, book.column_no)} at Rack ${book.rack_no}, Column ${book.column_no}.`}
                  </p>
                  {book.publisher && (
                    <p className="mt-1.5 text-[11px] font-medium text-[#786B53]">
                      Publisher: <strong className="text-[#473D2B]">{book.publisher}</strong>
                      {book.year ? ` · Edition / Year: ${book.year}` : ''}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {show3D && (
              <RackView3D
                mode="locator"
                targetRack={book.rack_no}
                targetColumn={book.column_no}
                targetTitle={book.title}
                heightClass="h-[360px]"
              />
            )}

            {book.copies && book.copies.length > 0 && (
              <div>
                <p className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-[#8C7E65]">Physical Copies</p>
                <div className="flex flex-wrap gap-2">
                  {book.copies.map((c) => (
                    <span
                      key={c.id}
                      className={`rounded-xl border px-3 py-1 font-mono text-[11px] font-semibold ${
                        c.status === 'available'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-amber-300 bg-amber-50 text-amber-900'
                      }`}
                    >
                      {c.accession_no} · {c.status}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {similar && similar.items.length > 0 && (
              <div className="border-t border-amber-200/70 pt-4">
                <div className="mb-3 flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-amber-600" />
                  <h3 className="text-sm font-extrabold text-[#1F1A11]">Recommended & Similar Books</h3>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
                  {similar.items.map((sb) => (
                    <button
                      key={sb.id}
                      onClick={() => {
                        setShow3D(false)
                        setFeedback(null)
                        onSelectBook(sb.id)
                      }}
                      className="rounded-2xl border border-amber-200/80 bg-white p-3 text-left hover:border-amber-400 hover:bg-[#FFFBEB] transition"
                    >
                      <p className="line-clamp-1 text-xs font-bold text-[#1F1A11]">{sb.title}</p>
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-[#786B53]">{sb.author}</p>
                      <div className="mt-2 flex items-center justify-between text-[10px] font-bold">
                        <span className="text-amber-700">R{sb.rack_no}·C{sb.column_no}</span>
                        <span className={sb.available_copies > 0 ? 'text-emerald-700' : 'text-rose-600'}>
                          {sb.available_copies}/{sb.total_copies} free
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
