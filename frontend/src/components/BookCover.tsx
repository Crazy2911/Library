import { useEffect, useState } from 'react'
import type { Book } from '../types'

interface Props {
  book: Pick<Book, 'id' | 'title' | 'cover_url'>
  className?: string
}

/**
 * Always renders a crisp bookstore-grade SVG book cover immediately (/api/books/{id}/cover.svg),
 * and seamlessly fades in a real photographic cover (admin upload or ISBN cover)
 * if it loads cleanly with naturalWidth > 20.
 */
export function BookCover({ book, className = 'h-28 w-20' }: Props) {
  const [photoLoaded, setPhotoLoaded] = useState(false)
  const [photoFailed, setPhotoFailed] = useState(false)

  useEffect(() => {
    setPhotoLoaded(false)
    setPhotoFailed(false)
  }, [book.id, book.cover_url])

  const svgSrc = `/api/books/${book.id}/cover.svg?v=${encodeURIComponent(book.title)}`

  return (
    <div className={`relative shrink-0 overflow-hidden rounded-2xl border border-amber-200/90 bg-[#FEF9C3] shadow-sm ${className}`}>
      <img
        src={svgSrc}
        alt={book.title}
        className="h-full w-full object-cover"
      />
      {book.cover_url && !photoFailed && (
        <img
          key={`${book.id}-${book.cover_url}`}
          src={book.cover_url}
          alt={book.title}
          loading="lazy"
          onLoad={(e) => {
            const img = e.currentTarget
            if (img.naturalWidth > 20 && img.naturalHeight > 20) {
              setPhotoLoaded(true)
            } else {
              setPhotoFailed(true)
            }
          }}
          onError={() => setPhotoFailed(true)}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
            photoLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  )
}
