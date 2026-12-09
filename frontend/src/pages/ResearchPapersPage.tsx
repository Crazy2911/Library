import { useState } from 'react'
import { ExternalLink, FileSearch, Search } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'

interface Paper {
  id: string
  title: string
  authors: string[]
  year?: number
  venue: string
  cited_by_count: number
  open_access: boolean
  pdf_url?: string
  doi?: string
}

export function ResearchPapersPage() {
  const [q, setQ] = useState('')
  const [submittedQ, setSubmittedQ] = useState('')
  const [yearFrom, setYearFrom] = useState('')
  const [oaOnly, setOaOnly] = useState(true)

  const { data, isFetching } = useQuery({
    queryKey: ['papers', submittedQ, yearFrom, oaOnly],
    queryFn: () =>
      api<{ source: string; items: Paper[] }>(
        `/api/papers?q=${encodeURIComponent(submittedQ)}&open_access=${oaOnly}${yearFrom ? `&year_from=${yearFrom}` : ''}`
      ),
  })

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">Research Paper Finder</h1>
        <p className="mt-0.5 text-xs text-[#786B53]">
          Inspired by PaperSeek · Searches millions of scholarly papers via OpenAlex with citation counts & Open Access PDFs
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          setSubmittedQ(q)
        }}
        className="card flex flex-wrap items-center gap-3 p-4"
      >
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="e.g. transformer neural network, federated learning, VLSI low power…"
            className="input pl-10"
          />
        </div>
        <input
          type="number"
          value={yearFrom}
          onChange={(e) => setYearFrom(e.target.value)}
          placeholder="Year ≥ 2020"
          className="input w-32"
        />
        <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
          <input type="checkbox" checked={oaOnly} onChange={(e) => setOaOnly(e.target.checked)} />
          Open Access only
        </label>
        <button type="submit" className="btn-primary">
          <FileSearch className="h-4 w-4" /> Search
        </button>
      </form>

      {isFetching ? (
        <div className="card p-8 text-center text-xs text-slate-500">Querying scholarly index…</div>
      ) : (
        <div className="space-y-3">
          {(data?.items || []).map((p) => (
            <div key={p.id} className="card flex flex-wrap items-start justify-between gap-4 p-4">
              <div className="max-w-3xl space-y-1">
                <h3 className="text-sm font-bold text-slate-900">{p.title}</h3>
                <p className="text-xs text-slate-600">{p.authors.join(', ') || 'Various Authors'}</p>
                <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                  {p.year && <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold">{p.year}</span>}
                  <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 font-bold text-[#854D0E]">{p.venue}</span>
                  <span className="rounded bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                    {p.cited_by_count.toLocaleString()} citations
                  </span>
                  {p.open_access && (
                    <span className="rounded bg-emerald-100 px-2 py-0.5 font-bold text-emerald-800">Open Access</span>
                  )}
                </div>
              </div>
              {p.pdf_url && (
                <a
                  href={p.pdf_url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary shrink-0 py-2 text-xs"
                >
                  Open Paper <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
