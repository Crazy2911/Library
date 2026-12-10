import { useEffect, useRef, useState } from 'react'
import { Barcode, Camera, ImageUp, Keyboard, X } from 'lucide-react'
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode'

interface Props {
  title: string
  placeholder?: string
  mode?: 'qr' | 'isbn'
  onScan: (value: string) => void
  onClose: () => void
}

const SAMPLE_ISBNS = [
  { label: 'CLRS 4th Ed', isbn: '9780262046305' },
  { label: 'Pragmatic Programmer', isbn: '9780135957059' },
  { label: 'Python Crash Course', isbn: '9781718502703' },
]

export function QRScannerModal({
  title,
  placeholder = 'Paste or type QR code...',
  mode = 'qr',
  onScan,
  onClose,
}: Props) {
  const [manual, setManual] = useState('')
  const [camError, setCamError] = useState<string | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [scanningPhoto, setScanningPhoto] = useState(false)
  const [cameraActive, setCameraActive] = useState(false)
  const scannerRef = useRef<Html5Qrcode | null>(null)
  const onScanRef = useRef(onScan)
  onScanRef.current = onScan
  const decodedOnceRef = useRef(false)
  const regionId = useRef(`qr-reader-${Math.random().toString(36).slice(2, 8)}`).current
  const fileRegionId = useRef(`qr-file-${Math.random().toString(36).slice(2, 8)}`).current

  useEffect(() => {
    let mounted = true
    const formats =
      mode === 'isbn'
        ? [
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.QR_CODE,
          ]
        : [Html5QrcodeSupportedFormats.QR_CODE, Html5QrcodeSupportedFormats.CODE_128]

    const startCamera = async () => {
      try {
        const scanner = new Html5Qrcode(regionId, { formatsToSupport: formats, verbose: false })
        scannerRef.current = scanner
        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 12,
            qrbox: mode === 'isbn' ? { width: 270, height: 130 } : { width: 230, height: 230 },
          },
          (decoded) => {
            if (!mounted || decodedOnceRef.current) return
            decodedOnceRef.current = true
            scanner.stop().catch(() => {})
            onScanRef.current(decoded)
          },
          () => {}
        )
        if (mounted) setCameraActive(true)
      } catch {
        if (mounted) {
          setCamError(
            mode === 'isbn'
              ? 'Live camera unavailable on this device. Upload/capture a photo of the back-cover barcode or enter the ISBN below.'
              : 'Camera unavailable (HTTPS required on mobile devices, or no camera attached). You can still paste or enter the QR token below.'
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
  }, [mode, regionId])

  const handlePhotoScan = async (file: File) => {
    setPhotoError(null)
    setScanningPhoto(true)
    try {
      const formats =
        mode === 'isbn'
          ? [
              Html5QrcodeSupportedFormats.EAN_13,
              Html5QrcodeSupportedFormats.EAN_8,
              Html5QrcodeSupportedFormats.UPC_A,
              Html5QrcodeSupportedFormats.CODE_128,
              Html5QrcodeSupportedFormats.QR_CODE,
            ]
          : [Html5QrcodeSupportedFormats.QR_CODE]
      const decoder = new Html5Qrcode(fileRegionId, { formatsToSupport: formats, verbose: false })
      const decoded = await decoder.scanFile(file, false)
      try {
        decoder.clear()
      } catch {
        // ignore
      }
      onScanRef.current(decoded)
    } catch {
      setPhotoError('Could not read a barcode from that photo. Ensure the ISBN barcode is sharp & well-lit, or type the digits below.')
    } finally {
      setScanningPhoto(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1A11]/45 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-3xl border border-amber-200 bg-[#FFFDF7] p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FEF08A] text-[#713F12]">
              {mode === 'isbn' ? <Barcode className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
            </div>
            <h3 className="font-serif text-xl font-bold text-[#1F1A11]">{title}</h3>
          </div>
          <button onClick={onClose} className="rounded-full bg-amber-100/70 p-1.5 text-[#473D2B] hover:bg-amber-200">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-hidden rounded-2xl border border-amber-200 bg-[#1F1A11]">
          <div id={regionId} className="min-h-[220px] w-full" />
        </div>
        {/* Hidden mount used strictly for image-file barcode decoding */}
        <div id={fileRegionId} className="hidden" />

        {camError && (
          <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{camError}</p>
        )}
        {cameraActive && (
          <p className="mt-2 text-center text-xs text-slate-500">
            {mode === 'isbn'
              ? 'Hold the book back-cover ISBN barcode horizontally inside the box…'
              : 'Point your camera at the QR code…'}
          </p>
        )}

        {mode === 'isbn' && (
          <div className="mt-3 flex flex-col gap-2">
            <label className="btn-secondary w-full cursor-pointer justify-center py-2 text-xs">
              <ImageUp className="h-4 w-4 text-amber-700" />
              {scanningPhoto ? 'Reading Barcode from Photo…' : 'Scan Barcode from Photo / Camera Snap'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) handlePhotoScan(f)
                  e.target.value = ''
                }}
              />
            </label>
            {photoError && (
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-700">{photoError}</p>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (manual.trim()) onScan(manual.trim())
          }}
          className="mt-4 border-t border-amber-100 pt-3"
        >
          <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#5C513D]">
            <Keyboard className="h-3.5 w-3.5" />{' '}
            {mode === 'isbn' ? 'USB Barcode Gun / Manual ISBN Entry' : 'Manual / Demo Token Entry'}
          </label>
          <div className="flex gap-2">
            <input
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder={placeholder}
              className="input text-xs"
              autoFocus={Boolean(camError)}
            />
            <button type="submit" disabled={!manual.trim()} className="btn-primary whitespace-nowrap text-xs">
              {mode === 'isbn' ? 'Fetch Book' : 'Submit'}
            </button>
          </div>
        </form>

        {mode === 'isbn' && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase text-[#8C7A5B]">Quick Test ISBN:</span>
            {SAMPLE_ISBNS.map((s) => (
              <button
                key={s.isbn}
                type="button"
                onClick={() => onScan(s.isbn)}
                className="rounded-full border border-amber-200 bg-[#FFFBEB] px-2.5 py-0.5 text-[10.5px] font-bold text-[#713F12] hover:bg-[#FEF08A]"
              >
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
