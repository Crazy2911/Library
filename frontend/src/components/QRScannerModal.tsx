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

function stopAllVideoTracks(container: HTMLElement | null) {
  if (!container) return
  try {
    const videos = container.querySelectorAll('video')
    videos.forEach((v) => {
      const stream = v.srcObject as MediaStream | null
      if (stream) {
        stream.getTracks().forEach((t) => {
          try {
            t.stop()
          } catch {
            // ignore
          }
        })
        v.srcObject = null
      }
    })
  } catch {
    // ignore
  }
}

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

  // Imperative DOM host so React NEVER conflicts with html5-qrcode DOM mutations (prevents blank screen crash!)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const scannerRef = useRef<Html5Qrcode | null>(null)
  const startedRef = useRef(false)
  const stoppingRef = useRef(false)
  const deliveredRef = useRef(false)
  const onScanRef = useRef(onScan)
  onScanRef.current = onScan
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const safeStopScanner = async () => {
    if (stoppingRef.current) return
    stoppingRef.current = true
    const sc = scannerRef.current
    scannerRef.current = null
    if (sc && startedRef.current) {
      startedRef.current = false
      try {
        await sc.stop()
      } catch {
        // ignore if already stopped
      }
      try {
        sc.clear()
      } catch {
        // ignore
      }
    }
    stopAllVideoTracks(hostRef.current)
  }

  const deliverValue = async (rawValue: string) => {
    const clean = (rawValue || '').trim()
    if (!clean || deliveredRef.current) return
    deliveredRef.current = true
    // Always finish stopping the camera & releasing video tracks BEFORE parent unmounts modal!
    await safeStopScanner()
    window.setTimeout(() => {
      onScanRef.current(clean)
    }, 0)
  }

  const handleClose = async () => {
    await safeStopScanner()
    window.setTimeout(() => {
      onCloseRef.current()
    }, 0)
  }

  useEffect(() => {
    let mounted = true
    const host = hostRef.current
    if (!host) return

    // Create a detached child mount managed purely by html5-qrcode, outside React reconciliation
    host.innerHTML = ''
    const mountEl = document.createElement('div')
    const mountId = `qr-mount-${Math.random().toString(36).slice(2, 9)}`
    mountEl.id = mountId
    mountEl.style.width = '100%'
    host.appendChild(mountEl)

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
        const scanner = new Html5Qrcode(mountId, { formatsToSupport: formats, verbose: false })
        scannerRef.current = scanner
        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: mode === 'isbn' ? { width: 260, height: 120 } : { width: 220, height: 220 },
          },
          (decoded) => {
            if (!mounted || deliveredRef.current) return
            void deliverValue(decoded)
          },
          () => {}
        )
        startedRef.current = true
        if (mounted) setCameraActive(true)
        else void safeStopScanner()
      } catch {
        if (mounted) {
          setCamError(
            mode === 'isbn'
              ? 'Live camera unavailable on this device. Snap/upload a barcode photo or enter the ISBN below.'
              : 'Camera unavailable (HTTPS required on mobile, or no camera attached). Enter the QR token below.'
          )
        }
      }
    }
    void startCamera()

    return () => {
      mounted = false
      void safeStopScanner()
      if (host) {
        try {
          host.innerHTML = ''
        } catch {
          // ignore
        }
      }
    }
  }, [mode])

  const handlePhotoScan = async (file: File) => {
    setPhotoError(null)
    setScanningPhoto(true)
    const tempDiv = document.createElement('div')
    const tempId = `qr-file-${Math.random().toString(36).slice(2, 9)}`
    tempDiv.id = tempId
    tempDiv.style.display = 'none'
    document.body.appendChild(tempDiv)
    try {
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
          : [Html5QrcodeSupportedFormats.QR_CODE]
      const decoder = new Html5Qrcode(tempId, { formatsToSupport: formats, verbose: false })
      const decoded = await decoder.scanFile(file, false)
      try {
        decoder.clear()
      } catch {
        // ignore
      }
      await deliverValue(decoded)
    } catch {
      setPhotoError('Could not detect a barcode in that photo. Make sure the ISBN bars are sharp & horizontal, or type the digits below.')
    } finally {
      setScanningPhoto(false)
      try {
        tempDiv.remove()
      } catch {
        // ignore
      }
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
          <button
            type="button"
            onClick={() => void handleClose()}
            className="rounded-full bg-amber-100/70 p-1.5 text-[#473D2B] hover:bg-amber-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-hidden rounded-2xl border border-amber-200 bg-[#1F1A11]">
          <div ref={hostRef} className="min-h-[220px] w-full" />
        </div>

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
                  if (f) void handlePhotoScan(f)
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
            if (manual.trim()) void deliverValue(manual.trim())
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
                onClick={() => void deliverValue(s.isbn)}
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
