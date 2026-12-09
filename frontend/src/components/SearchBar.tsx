import { useEffect, useRef, useState } from 'react'
import { Mic, MicOff, Search, X } from 'lucide-react'

interface Props {
  value: string
  onChange: (val: string) => void
  onSubmit?: (val: string) => void
  placeholder?: string
}

export function SearchBar({
  value,
  onChange,
  onSubmit,
  placeholder = 'Search books by title, author, subject, or ISBN…',
}: Props) {
  const [listening, setListening] = useState(false)
  const [speechSupported, setSpeechSupported] = useState(false)
  const recogRef = useRef<any>(null)

  useEffect(() => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    setSpeechSupported(Boolean(SpeechRec))
  }, [])

  const toggleVoice = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SpeechRec) return
    if (listening && recogRef.current) {
      recogRef.current.stop()
      setListening(false)
      return
    }
    const rec = new SpeechRec()
    rec.lang = 'en-IN'
    rec.interimResults = false
    rec.maxAlternatives = 1
    rec.onstart = () => setListening(true)
    rec.onend = () => setListening(false)
    rec.onerror = () => setListening(false)
    rec.onresult = (event: any) => {
      let transcript: string = event.results[0][0].transcript || ''
      transcript = transcript
        .replace(/^(where is|find me|find|locate|search for|books by|books on)\s+/i, '')
        .replace(/\?+$/, '')
        .trim()
      onChange(transcript)
      onSubmit?.(transcript)
    }
    recogRef.current = rec
    rec.start()
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit?.(value)
      }}
      className="relative flex items-center"
    >
      <Search className="pointer-events-none absolute left-4 h-4 w-4 text-[#8C7A5B]" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={listening ? 'Listening… speak book title or author' : placeholder}
        className={`input rounded-full bg-white py-3 pl-11 shadow-sm ${speechSupported ? 'pr-20' : 'pr-11'} ${
          listening ? 'border-rose-400 ring-4 ring-rose-300/30' : ''
        }`}
      />
      <div className="absolute right-2.5 flex items-center gap-1">
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="rounded-full p-1.5 text-[#8C7A5B] hover:bg-amber-50 hover:text-[#1F1A11]"
            title="Clear search"
          >
            <X className="h-4 w-4" />
          </button>
        )}
        {speechSupported && (
          <button
            type="button"
            onClick={toggleVoice}
            className={`rounded-full p-2 transition ${
              listening
                ? 'animate-pulse bg-rose-100 text-rose-600'
                : 'bg-[#FEF3C7] text-[#854D0E] hover:bg-[#FDE047] hover:text-[#1F1A11]'
            }`}
            title={listening ? 'Stop voice search' : 'Voice search (Web Speech API)'}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        )}
      </div>
    </form>
  )
}
