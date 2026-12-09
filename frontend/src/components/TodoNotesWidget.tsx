import { useState } from 'react'
import { CheckSquare, Plus, Square, StickyNote, Trash2 } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import type { TodoItem } from '../types'

export function TodoNotesWidget() {
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const [showNote, setShowNote] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editNote, setEditNote] = useState('')

  const { data: todos = [] } = useQuery({
    queryKey: ['todos'],
    queryFn: () => api<TodoItem[]>('/api/todos'),
  })

  const createMut = useMutation({
    mutationFn: () =>
      api('/api/todos', {
        method: 'POST',
        body: JSON.stringify({ text, note: note.trim() || null }),
      }),
    onSuccess: () => {
      setText('')
      setNote('')
      setShowNote(false)
      qc.invalidateQueries({ queryKey: ['todos'] })
    },
  })

  const updateMut = useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: Partial<TodoItem> }) =>
      api(`/api/todos/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    onSuccess: () => {
      setEditingId(null)
      qc.invalidateQueries({ queryKey: ['todos'] })
    },
  })

  const deleteMut = useMutation({
    mutationFn: (id: number) => api(`/api/todos/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['todos'] }),
  })

  return (
    <div className="card-warm p-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FEF08A] text-[#713F12]">
            <StickyNote className="h-4 w-4" />
          </div>
          <h3 className="text-sm font-extrabold text-[#1F1A11]">Study Sticky Notes</h3>
        </div>
        <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#786B53] border border-amber-200/80">
          Private
        </span>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim()) createMut.mutate()
        }}
        className="space-y-2"
      >
        <div className="flex gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Return OS book, study Ch. 4…"
            className="input py-2 text-xs"
          />
          <button
            type="button"
            onClick={() => setShowNote((v) => !v)}
            className="btn-secondary px-2.5 py-2 text-xs"
            title="Attach note"
          >
            <StickyNote className="h-3.5 w-3.5" />
          </button>
          <button type="submit" disabled={!text.trim()} className="btn-primary px-3 py-2 text-xs">
            <Plus className="h-4 w-4" />
          </button>
        </div>
        {showNote && (
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Sticky note details (e.g. pages 50–75)…"
            className="input py-1.5 text-xs"
          />
        )}
      </form>

      <div className="mt-3.5 max-h-80 space-y-2.5 overflow-y-auto pr-1">
        {todos.length === 0 && (
          <p className="py-6 text-center text-xs text-[#8C7E65]">No study notes yet. Pin your first task above.</p>
        )}
        {todos.map((item) => (
          <div
            key={item.id}
            className={`rounded-2xl border p-3 transition ${
              item.done
                ? 'border-amber-100 bg-white/60'
                : 'border-amber-300/70 bg-[#FEF9C3]/80 shadow-[0_2px_10px_-4px_rgba(202,138,4,0.2)]'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <button
                onClick={() => updateMut.mutate({ id: item.id, patch: { done: !item.done } })}
                className="mt-0.5 text-[#854D0E]"
              >
                {item.done ? <CheckSquare className="h-4 w-4 text-emerald-600" /> : <Square className="h-4 w-4" />}
              </button>
              <div className="min-w-0 flex-1">
                <p className={`text-xs font-bold ${item.done ? 'text-[#A3957B] line-through' : 'text-[#1F1A11]'}`}>
                  {item.text}
                </p>
                {editingId === item.id ? (
                  <div className="mt-1.5 flex gap-1">
                    <input
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      className="input py-1 text-[11px]"
                      placeholder="Edit note…"
                    />
                    <button
                      onClick={() => updateMut.mutate({ id: item.id, patch: { note: editNote } })}
                      className="btn-primary px-2.5 py-1 text-[11px]"
                    >
                      Save
                    </button>
                  </div>
                ) : item.note ? (
                  <p
                    onClick={() => {
                      setEditingId(item.id)
                      setEditNote(item.note || '')
                    }}
                    className="mt-1.5 cursor-pointer rounded-xl bg-white/85 px-2.5 py-1.5 text-[11px] text-[#5C513D] hover:bg-white"
                  >
                    {item.note}
                  </p>
                ) : (
                  <button
                    onClick={() => {
                      setEditingId(item.id)
                      setEditNote('')
                    }}
                    className="mt-1 text-[10px] font-semibold text-[#8C7E65] hover:text-[#1F1A11]"
                  >
                    + add note
                  </button>
                )}
              </div>
              <button
                onClick={() => deleteMut.mutate(item.id)}
                className="text-[#A3957B] hover:text-rose-600"
                title="Delete"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
