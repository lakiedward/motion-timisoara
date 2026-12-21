import { useEffect, useRef, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { fieldFocusWithinClassName } from '@/components/ui/field-styles'
import { estePozaValida, MESAJ_NU_E_POZA } from '@/lib/image-signature'
import { cn } from '@/lib/utils'
import type { OfferChatState } from './useOfferChat'

export function OfferPhoto({
  offer,
  checking,
  setChecking,
}: {
  offer: OfferChatState
  checking: boolean
  setChecking: (value: boolean) => void
}) {
  const [error, setError] = useState(false)
  const image = useRef<HTMLImageElement>(null)
  const { photo, attach } = offer
  useEffect(() => {
    if (!photo || !image.current) return
    const url = URL.createObjectURL(photo)
    image.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [photo])
  async function choose(input: HTMLInputElement) {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    setChecking(true)
    setError(false)
    const valid =
      /^image\/(jpeg|png|webp)$/i.test(file.type) && (await estePozaValida(file).catch(() => false))
    if (!input.isConnected) return
    setChecking(false)
    setError(!valid)
    attach(valid ? file : null)
  }
  return (
    <div className="space-y-1">
      <p>
        Coperta va fi publică. Folosește o poză pe care ai dreptul să o publici, fără copii
        identificabili. Pozele nefolosite, fără rezervare activă, pot fi șterse la curățarea zilnică
        după mai mult de 25 de ore de la încărcare. Coperțile asociate rămân.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {photo && <img alt="Poza aleasă" className="size-14 rounded-lg object-cover" ref={image} />}
        <label
          className={cn(
            'min-h-touch-target inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 font-medium',
            fieldFocusWithinClassName,
          )}
        >
          <ImagePlus className="size-4" aria-hidden="true" />
          {checking ? 'Verific poza…' : photo ? 'Schimbă poza' : 'Alege o poză'}
          <input
            type="file"
            className="sr-only"
            aria-label="Poza ofertei"
            accept="image/jpeg,image/png,image/webp"
            disabled={checking}
            onChange={(event) => void choose(event.currentTarget)}
          />
        </label>
        {photo && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Elimină poza"
            disabled={checking}
            onClick={() => attach(null)}
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {MESAJ_NU_E_POZA} Alege un fișier JPG, PNG sau WebP.
        </p>
      )}
    </div>
  )
}
