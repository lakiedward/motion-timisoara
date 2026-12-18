import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ArrowUp, X } from 'lucide-react'
import { valid, type Proposal } from './proposal'

function Thumb({ file }: { file: File }) {
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const url = URL.createObjectURL(file)
    if (image.current) image.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  return <img className="size-12 rounded-md object-cover" alt="" ref={image} />
}

export function Files({ draft, change }: { draft: Proposal; change?: (d: Proposal) => void }) {
  const [error, setError] = useState('')
  const { photos, pdf } = draft
  function pick(files: File[], document: boolean) {
    if (!files.length || !change) return
    if (!files.every((file) => valid(file, document)))
      return setError(
        document
          ? 'Alege un PDF de maximum 10 MB.'
          : 'Alege JPEG, PNG sau WebP de maximum 8 MB fiecare.',
      )
    if (!document && photos.length + files.length > 13)
      return setError('Maximum o copertă și 12 poze în galerie.')
    setError('')
    change(
      document
        ? { ...draft, pdf: files[0] }
        : {
            ...draft,
            consent: false,
            photos: [...photos, ...files.map((file) => ({ file, id: crypto.randomUUID() }))],
          },
    )
  }
  return (
    <div className="space-y-2">
      {change && (
        <label className="block">
          Copertă și galerie
          <Input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              pick(Array.from(e.target.files ?? []), false)
              e.target.value = ''
            }}
          />
        </label>
      )}
      {photos.length > 2 && <p>Copertă și {photos.length - 1} poze în galerie · Derulează lista</p>}
      {photos.length > 0 && (
        <div
          role="region"
          aria-label="Fotografii selectate"
          tabIndex={0}
          className="max-h-32 space-y-2 overflow-y-auto rounded-md focus-visible:ring-2 focus-visible:ring-ring"
        >
          {photos.map(({ file, id }, i) => (
            <div key={id} className="flex items-center gap-2">
              <Thumb file={file} />
              <span className="min-w-0 flex-1 truncate">
                {i ? 'Galerie ' + i : 'Copertă'} · {file.name}
              </span>
              {change && (
                <>
                  {i > 0 && (
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label={i === 1 ? 'Fă copertă' : 'Mută mai sus ' + i}
                      onClick={() => {
                        const next = photos.slice()
                        next.splice(i, 1)
                        next.splice(i - 1, 0, photos[i])
                        change({ ...draft, photos: next, consent: false })
                      }}
                    >
                      <ArrowUp />
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={'Elimină ' + file.name}
                    onClick={() =>
                      change({
                        ...draft,
                        consent: false,
                        photos: photos.filter((p) => p.id !== id),
                      })
                    }
                  >
                    <X />
                  </Button>
                </>
              )}
            </div>
          ))}
        </div>
      )}
      {photos.length > 1 && (
        <label className="flex min-h-touch-target items-center gap-2">
          <input
            type="checkbox"
            disabled={!change}
            checked={draft.consent}
            onChange={(e) => change?.({ ...draft, consent: e.target.checked })}
          />
          Pentru fiecare copil din aceste poze, am acordul scris al părinților pentru publicarea în
          galerie.
        </label>
      )}
      {change && (
        <label className="block">
          Regulament PDF {pdf ? '· înlocuiește' : ''}
          <Input
            type="file"
            accept="application/pdf"
            onChange={(e) => {
              pick(Array.from(e.target.files ?? []), true)
              e.target.value = ''
            }}
          />
        </label>
      )}
      {pdf && (
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 break-all">{pdf.name}</span>
          {change && (
            <Button variant="outline" onClick={() => change({ ...draft, pdf: undefined })}>
              Elimină PDF
            </Button>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
