import { useEffect, useMemo, useState } from 'react'
import { Armchair, CheckCircle2, Clock, QrCode, XCircle } from 'lucide-react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { api, formatDateTimeIST, formatTimeIST, notifyCrossTabSync, subscribeCrossTabSync } from '../lib/api'
import { QRScannerModal } from '../components/QRScannerModal'
import type { Seat, SeatBooking } from '../types'

const PRESET_SLOTS = [
  { label: '09:00 – 11:00', startH: 9, endH: 11 },
  { label: '11:00 – 13:00', startH: 11, endH: 13 },
  { label: '13:00 – 15:00', startH: 13, endH: 15 },
  { label: '15:00 – 17:00', startH: 15, endH: 17 },
  { label: '17:00 – 19:00', startH: 17, endH: 19 },
]

function getDefaultISTSlot(): { dateStr: string; startH: number; endH: number } {
  // Compute current IST (+05:30) date & hour so default slot is ALWAYS active or upcoming (never in the past!)
  const nowUtc = new Date()
  const istMs = nowUtc.getTime() + 5.5 * 60 * 60 * 1000
  const ist = new Date(istMs)
  const hr = ist.getUTCHours()
  const matching = PRESET_SLOTS.find((p) => hr < p.endH)
  if (matching) {
    return {
      dateStr: ist.toISOString().slice(0, 10),
      startH: matching.startH,
      endH: matching.endH,
    }
  }
  // After 19:00 IST, default cleanly to tomorrow morning's first slot
  const tomorrow = new Date(istMs + 24 * 60 * 60 * 1000)
  return {
    dateStr: tomorrow.toISOString().slice(0, 10),
    startH: 9,
    endH: 11,
  }
}

function buildSlotISO(dateStr: string, hour: number, minute = 0): string {
  // Construct IST (+05:30) timestamp so backend stores accurate UTC range
  const hh = String(hour).padStart(2, '0')
  const mm = String(minute).padStart(2, '0')
  return `${dateStr}T${hh}:${mm}:00+05:30`
}

export function SeatReservationPage() {
  const qc = useQueryClient()
  const defaultSlot = useMemo(() => getDefaultISTSlot(), [])
  const [dateStr, setDateStr] = useState(defaultSlot.dateStr)
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [startHour, setStartHour] = useState(defaultSlot.startH)
  const [endHour, setEndHour] = useState(defaultSlot.endH)
  const [availResult, setAvailResult] = useState<{ results: any[]; all_available: boolean } | null>(null)
  const [scannerOpen, setScannerOpen] = useState(false)
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null)

  const slotStart = buildSlotISO(dateStr, startHour)
  const slotEnd = buildSlotISO(dateStr, endHour)

  const { data: seatsData } = useQuery({
    queryKey: ['seats', slotStart, slotEnd, dateStr],
    queryFn: () =>
      api<{ items: Seat[]; slot_counts?: Record<string, number> }>(
        `/api/seats?slot_start=${encodeURIComponent(slotStart)}&slot_end=${encodeURIComponent(slotEnd)}&date_ist=${encodeURIComponent(dateStr)}`
      ),
    placeholderData: keepPreviousData,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 4000,
  })

  const { data: myBks } = useQuery({
    queryKey: ['my-seat-bookings'],
    queryFn: () => api<{ items: SeatBooking[] }>('/api/seats/my-bookings'),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 4000,
  })

  // Instant cross-tab live sync (e.g. Student reserves in Tab 1 -> Faculty Tab 2 locks that seat immediately!)
  useEffect(() => {
    return subscribeCrossTabSync((topic) => {
      if (topic === 'seats' || topic === 'all') {
        qc.invalidateQueries({ queryKey: ['seats'] })
        qc.invalidateQueries({ queryKey: ['my-seat-bookings'] })
      }
    })
  }, [qc])

  const checkMut = useMutation({
    mutationFn: () =>
      api<{ results: any[]; all_available: boolean }>('/api/seats/availability', {
        method: 'POST',
        body: JSON.stringify({ seat_ids: selectedIds, slot_start: slotStart, slot_end: slotEnd }),
      }),
    onSuccess: (res) => {
      setAvailResult(res)
      setBanner(null)
    },
    onError: (e: any) => setBanner({ ok: false, text: e.message }),
  })

  const bookMut = useMutation({
    mutationFn: () =>
      api<{ bookings: SeatBooking[] }>('/api/seats/book', {
        method: 'POST',
        body: JSON.stringify({ seat_ids: selectedIds, slot_start: slotStart, slot_end: slotEnd }),
      }),
    onSuccess: (res) => {
      setBanner({ ok: true, text: `Confirmed ${res.bookings.length} seat reservation(s)! Scan the desk QR within 10 min of slot start.` })
      setSelectedIds([])
      setAvailResult(null)
      qc.invalidateQueries({ queryKey: ['seats'] })
      qc.invalidateQueries({ queryKey: ['my-seat-bookings'] })
      notifyCrossTabSync('seats')
    },
    onError: (e: any) => {
      setBanner({ ok: false, text: e.message })
      qc.invalidateQueries({ queryKey: ['seats'] })
    },
  })

  const checkInMut = useMutation({
    mutationFn: (token: string) =>
      api<SeatBooking>('/api/seats/check-in', {
        method: 'POST',
        body: JSON.stringify({ token }),
      }),
    onSuccess: (bk) => {
      setScannerOpen(false)
      setBanner({ ok: true, text: `Checked in to seat ${bk.seat_label}! Enjoy your study session.` })
      qc.invalidateQueries({ queryKey: ['my-seat-bookings'] })
      qc.invalidateQueries({ queryKey: ['seats'] })
      notifyCrossTabSync('seats')
    },
    onError: (e: any) => {
      setScannerOpen(false)
      setBanner({ ok: false, text: e.message })
    },
  })

  const cancelMut = useMutation({
    mutationFn: (id: number) => api(`/api/seats/bookings/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-seat-bookings'] })
      qc.invalidateQueries({ queryKey: ['seats'] })
      notifyCrossTabSync('seats')
    },
  })

  const groupedBlocks = useMemo(() => {
    const groups: Record<string, { floor: string; zone: string; seats: Seat[] }> = {}
    for (const s of seatsData?.items || []) {
      const key = `${s.floor} — ${s.block}`
      if (!groups[key]) groups[key] = { floor: s.floor, zone: s.zone, seats: [] }
      groups[key].seats.push(s)
    }
    return groups
  }, [seatsData])

  const toggleSeat = (id: number) => {
    setAvailResult(null)
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-bold text-[#1F1A11]">Seat Reservation</h1>
          <p className="mt-0.5 text-xs text-[#786B53]">
            Step 1: Tap seats to multi-select → Step 2: Pick time slot → Step 3: Check Availability & Confirm
          </p>
        </div>
        <button
          onClick={() => setScannerOpen(true)}
          className="btn-secondary text-xs"
          title="Scan desk QR sticker to check in to your reserved seat"
        >
          <QrCode className="h-4 w-4 text-amber-700" /> Scan Check-In
        </button>
      </div>

      {banner && (
        <div className={`rounded-xl px-4 py-3 text-xs font-semibold ${banner.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
          {banner.text}
        </div>
      )}

      {/* Time Slot Picker & Action Bar */}
      <div className="card p-4 space-y-4">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">Date</label>
            <input
              type="date"
              value={dateStr}
              onChange={(e) => {
                setDateStr(e.target.value)
                setSelectedIds([])
                setAvailResult(null)
              }}
              className="input py-2 text-xs"
            />
          </div>
          <div className="flex-1">
            <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">Quick Time Slots</label>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_SLOTS.map((p) => {
                const slotKey = `${String(p.startH).padStart(2, '0')}:00-${String(p.endH).padStart(2, '0')}:00`
                const bookedCount = seatsData?.slot_counts?.[slotKey] || 0
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setStartHour(p.startH)
                      setEndHour(p.endH)
                      setSelectedIds([])
                      setAvailResult(null)
                    }}
                    className={`rounded-full px-3.5 py-2 text-xs font-bold transition ${
                      startHour === p.startH && endHour === p.endH
                        ? 'bg-[#FACC15] text-[#1F1A11] shadow-sm'
                        : 'bg-[#FFFBEB] border border-amber-200/80 text-[#5C513D] hover:bg-amber-100'
                    }`}
                  >
                    <Clock className="mr-1 inline h-3 w-3" /> {p.label}
                    {bookedCount > 0 && (
                      <span className="ml-1.5 rounded-full bg-amber-900/10 px-1.5 py-0.5 text-[10px] font-extrabold">
                        {bookedCount}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">Start Hr</label>
              <input
                type="number"
                min={8}
                max={19}
                value={startHour}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  setStartHour(v)
                  if (endHour <= v) setEndHour(Math.min(20, v + 1))
                  setAvailResult(null)
                }}
                className="input w-20 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-500">End Hr</label>
              <input
                type="number"
                min={startHour + 1}
                max={20}
                value={endHour}
                onChange={(e) => {
                  setEndHour(Number(e.target.value))
                  setAvailResult(null)
                }}
                className="input w-20 py-2 text-xs"
              />
            </div>
          </div>
        </div>

        {/* Selection summary + Check / Confirm */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-bold text-slate-800">{selectedIds.length} seat(s) selected</span>
            <span className="flex items-center gap-1 text-[#786B53]"><span className="h-3 w-3 rounded bg-emerald-100 border border-emerald-400" /> Free</span>
            <span className="flex items-center gap-1 text-[#786B53]"><span className="h-3 w-3 rounded bg-[#FACC15] border border-amber-500" /> Selected</span>
            <span className="flex items-center gap-1 text-[#786B53]"><span className="h-3 w-3 rounded bg-sky-200 border border-sky-400" /> Yours</span>
            <span className="flex items-center gap-1 text-[#786B53]"><span className="h-3 w-3 rounded bg-orange-200" /> Reserved</span>
            <span className="flex items-center gap-1 text-[#786B53]"><span className="h-3 w-3 rounded bg-rose-200" /> Occupied</span>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => checkMut.mutate()}
              disabled={selectedIds.length === 0 || checkMut.isPending}
              className="btn-secondary text-xs"
            >
              Check Availability
            </button>
            <button
              onClick={() => bookMut.mutate()}
              disabled={selectedIds.length === 0 || bookMut.isPending || (availResult !== null && !availResult.all_available)}
              className="btn-primary text-xs"
            >
              {bookMut.isPending ? 'Booking…' : 'Reserve Seats'}
            </button>
          </div>
        </div>

        {availResult && (
          <div className="flex flex-wrap gap-2 rounded-xl bg-slate-50 p-3">
            {availResult.results.map((r) => (
              <span
                key={r.seat_id}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  r.available ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'
                }`}
              >
                {r.available ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                {r.label}: {r.reason}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Seat Blocks Grid */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {Object.entries(groupedBlocks).map(([title, grp]) => (
          <div key={title} className="card p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Armchair className="h-4 w-4 text-amber-600" />
                <h3 className="text-sm font-extrabold text-[#1F1A11]">{title}</h3>
              </div>
              <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-[#854D0E]">
                {grp.zone} zone
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {grp.seats.map((s) => {
                const isSel = selectedIds.includes(s.id)
                const isBusy = s.current_status !== 'available'
                const isMine = Boolean(s.is_mine)
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!s.is_active || isBusy}
                    onClick={() => toggleSeat(s.id)}
                    className={`rounded-2xl border px-2 py-2.5 text-center text-xs font-bold transition ${
                      isSel
                        ? 'border-amber-500 bg-[#FACC15] text-[#1F1A11] shadow-sm scale-[1.03]'
                        : isMine
                          ? 'border-sky-400 bg-sky-100 text-sky-900 cursor-default'
                          : s.current_status === 'occupied'
                            ? 'border-rose-200 bg-rose-100 text-rose-800 cursor-not-allowed opacity-90'
                            : s.current_status === 'reserved'
                              ? 'border-orange-200 bg-orange-100 text-orange-800 cursor-not-allowed opacity-90'
                              : !s.is_active
                                ? 'border-amber-100 bg-amber-50/40 text-[#A3957B] line-through cursor-not-allowed'
                                : 'border-emerald-200 bg-emerald-50/80 text-emerald-900 hover:border-amber-400 hover:bg-[#FEF9C3]'
                    }`}
                    title={
                      isMine
                        ? `${s.block} ${s.seat_no} — Booked by you (${s.current_status})`
                        : `${s.block} ${s.seat_no} (${s.current_status}) · Desk QR: ${s.desk_qr_token}`
                    }
                  >
                    {s.seat_no}
                    {isBusy && !isSel && (
                      <span className="block text-[9px] font-semibold capitalize">
                        {isMine ? (s.current_status === 'occupied' ? 'Yours · In' : 'Yours') : s.current_status}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      {/* My Seat Reservations & Check-in QR */}
      <div className="card p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900">My Seat Reservations</h2>
        {(myBks?.items.length || 0) === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">No seat bookings yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {myBks!.items.slice(0, 6).map((b) => (
              <div key={b.id} className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-3.5">
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold text-slate-900">{b.seat_label}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        b.status === 'checked_in'
                          ? 'bg-emerald-100 text-emerald-800'
                          : b.status === 'confirmed'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {b.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-slate-500">{b.floor} · {b.zone} zone</p>
                  <p className="font-medium text-slate-700">
                    {formatDateTimeIST(b.slot_start)} – {formatTimeIST(b.slot_end)}
                  </p>
                  <p className="font-mono text-[10px] text-slate-400">Token: {b.checkin_token}</p>
                  {b.status === 'confirmed' && (
                    <div className="flex gap-2 pt-1">
                      <button onClick={() => checkInMut.mutate(b.checkin_token)} className="btn-approve">
                        Check In
                      </button>
                      <button onClick={() => cancelMut.mutate(b.id)} className="btn-ghost">
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
                {(b.status === 'confirmed' || b.status === 'checked_in') && (
                  <div className="shrink-0 rounded-xl border border-slate-100 bg-white p-2">
                    <QRCodeSVG value={b.checkin_token} size={76} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {scannerOpen && (
        <QRScannerModal
          title="Scan Desk QR or Booking Token"
          placeholder="e.g. DESK:A:A01 or SEATBK:..."
          onScan={(tok) => checkInMut.mutate(tok)}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  )
}
