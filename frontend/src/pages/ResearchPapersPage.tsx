import { useState } from 'react'
import { ExternalLink, FileSearch, Filter, Search } from 'lucide-react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'

interface PaperGroup {
  id: string
  label: string
}

interface Paper {
  id: string
  group?: string
  department?: string
  title: string
  authors: string[]
  year?: number
  venue: string
  cited_by_count: number
  open_access: boolean
  abstract?: string
  pdf_url?: string
  doi?: string
}

export function ResearchPapersPage() {
  const [q, setQ] = useState('')
  const [submittedQ, setSubmittedQ] = useState('')
  const [group, setGroup] = useState('all')
  const [yearFrom, setYearFrom] = useState('')
  const [oaOnly, setOaOnly] = useState(true)

  const { data, isFetching } = useQuery({
    queryKey: ['papers', submittedQ, group, yearFrom, oaOnly],
    queryFn: () =>
      api<{ source: string; groups: PaperGroup[]; items: Paper[] }>(
        `/api/papers?q=${encodeURIComponent(submittedQ)}&group=${encodeURIComponent(group)}&open_access=${oaOnly}${yearFrom ? `&year_from=${yearFrom}` : ''}`
      ),
    placeholderData: keepPreviousData,
  })

  const groups = data?.groups || [{ id: 'all', label: 'All Departments' }]

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">Research Paper Finder</h1>
        <p className="mt-0.5 text-xs text-[#786B53]">
          Curated landmark papers across all 10 PVPSIT department rack groups (CSE → MBA) + live OpenAlex scholarly search
        </p>
      </div>

      {/* Search + Filters */}
      <div className="card-warm p-4 space-y-3.5">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setSubmittedQ(q)
          }}
          className="flex flex-wrap items-center gap-3"
        >
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-[#8C7A5B]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search papers: transformer, smart grid, geopolymer concrete, robotics, supply chain…"
              className="input pl-10"
            />
          </div>
          <input
            type="number"
            value={yearFrom}
            onChange={(e) => setYearFrom(e.target.value)}
            placeholder="Year ≥ 2015"
            className="input w-32"
          />
          <label className="flex items-center gap-1.5 rounded-full border border-amber-200 bg-white px-3 py-2 text-xs font-bold text-[#473D2B]">
            <input type="checkbox" checked={oaOnly} onChange={(e) => setOaOnly(e.target.checked)} className="accent-amber-500" />
            Open Access
          </label>
          <button type="submit" className="btn-primary">
            <FileSearch className="h-4 w-4" /> Search
          </button>
        </form>

        {/* Department / Rack Group Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Filter className="h-3.5 w-3.5 text-[#8C7A5B]" />
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                setGroup(g.id)
                setSubmittedQ('')
                setQ('')
              }}
              className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                group === g.id
                  ? 'bg-[#FACC15] text-[#1F1A11] shadow-sm'
                  : 'bg-white border border-amber-200 text-[#5C513D] hover:bg-amber-50'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      {/* Results */}
      {isFetching ? (
        <div className="card p-8 text-center text-xs text-[#786B53]">Querying scholarly index…</div>
      ) : (data?.items.length || 0) === 0 ? (
        <div className="card p-8 text-center text-xs text-[#786B53]">
          No papers matched your filter. Try selecting "All Departments" or clearing the year filter.
        </div>
      ) : (
        <div className="space-y-3">
          {data!.items.map((p) => (
            <div key={p.id} className="card flex flex-wrap items-start justify-between gap-4 p-5">
              <div className="max-w-3xl space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  {p.group && (
                    <span className="rounded-full bg-[#FEF08A] px-2.5 py-0.5 text-[10px] font-extrabold text-[#713F12]">
                      {p.group} · {p.department || 'Scholarly'}
                    </span>
                  )}
                  {p.open_access && (
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                      Open Access
                    </span>
                  )}
                </div>
                <h3 className="text-sm font-extrabold text-[#1F1A11]">{p.title}</h3>
                <p className="text-xs font-medium text-[#786B53]">{p.authors.join(', ') || 'Various Authors'}</p>
                {p.abstract && <p className="text-xs leading-relaxed text-[#473D2B]">{p.abstract}</p>}
                <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                  {p.year && <span className="rounded-full bg-[#FFFBEB] border border-amber-200 px-2.5 py-0.5 font-bold">{p.year}</span>}
                  <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 font-bold text-[#854D0E]">{p.venue}</span>
                  <span className="rounded-full bg-sky-50 border border-sky-200 px-2.5 py-0.5 font-bold text-sky-900">
                    {p.cited_by_count.toLocaleString()} citations
                  </span>
                </div>
              </div>
              {p.pdf_url && (
                <a
                  href={p.pdf_url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary shrink-0 py-2 text-xs"
                  title="Open full research paper"
                >
                  Read Paper <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
