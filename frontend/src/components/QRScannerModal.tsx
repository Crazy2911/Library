import { useEffect, useRef, useState } from 'react'
import { Camera, Keyboard, X } from 'lucide-react'
import { Html5Qrcode } from 'html5-qrcode'

interface Props {
  title: string
  placeholder?: string
  onScan: (value: string) => void
  onClose: () => void
}

export function QRScannerModal({ title, placeholder = 'Paste or type QR code...', onScan, onClose }: Props) {
  const [manual, setManual] = useState('')
  const [camError, setCamError] = useState<string | null>(null)
  const [cameraActive, setCameraActive] = useState(false)
  const scannerRef = useRef<Html5Qrcode | null>(null)
  const regionId = useRef(`qr-reader-${Math.random().toString(36).slice(2, 8)}`).current

  useEffect(() => {
    let mounted = true
    const startCamera = async () => {
      try {
        const scanner = new Html5Qrcode(regionId)
        scannerRef.current = scanner
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 230, height: 230 } },
          (decoded) => {
            if (!mounted) return
            scanner.stop().catch(() => {})
            onScan(decoded)
          },
          () => {}
        )
        if (mounted) setCameraActive(true)
      } catch (err: any) {
        if (mounted) {
          setCamError(
            'Camera unavailable (HTTPS required on mobile devices, or no camera attached). You can still paste or enter the QR token below.'
          )
        }
      }
    }
    startCamera()
    return () => {
      mounted = false
      if (scannerRef.current) {
        scannerRef.current.stop().catch(() => {})
      }
    }
  }, [onScan, regionId])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1A11]/45 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-3xl border border-amber-200 bg-[#FFFDF7] p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FEF08A] text-[#713F12]">
              <Camera className="h-4 w-4" />
            </div>
            <h3 className="font-serif text-xl font-bold text-[#1F1A11]">{title}</h3>
          </div>
          <button onClick={onClose} className="rounded-full bg-amber-100/70 p-1.5 text-[#473D2B] hover:bg-amber-200">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-hidden rounded-2xl border border-amber-200 bg-[#1F1A11]">
          <div id={regionId} className="min-h-[240px] w-full" />
        </div>

        {camError && (
          <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{camError}</p>
        )}
        {cameraActive && (
          <p className="mt-2 text-center text-xs text-slate-500">Point your camera at the QR code…</p>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (manual.trim()) onScan(manual.trim())
          }}
          className="mt-4 border-t border-slate-100 pt-3"
        >
          <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <Keyboard className="h-3.5 w-3.5" /> Manual / Demo Token Entry
          </label>
          <div className="flex gap-2">
            <input
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder={placeholder}
              className="input text-xs"
            />
            <button type="submit" disabled={!manual.trim()} className="btn-primary whitespace-nowrap text-xs">
              Submit
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
