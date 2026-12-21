import { useEffect, useRef } from 'react'
import { ImagePlus, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { fieldFocusWithinClassName } from '@/components/ui/field-styles'
import { estePozaValida } from '@/lib/image-signature'
import { cn } from '@/lib/utils'

export function OfferPhotoPicker({
  hasPhoto,
  checking,
  onChecking,
  onError,
  onAttach,
}: {
  hasPhoto: boolean
  checking: boolean
  onChecking: (value: boolean) => void
  onError: (value: boolean) => void
  onAttach: (file: File | null) => void
}) {
  useEffect(() => () => onChecking(false), [onChecking])

  async function choose(input: HTMLInputElement) {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    onChecking(true)
    onError(false)
    const valid =
      /^image\/(jpeg|png|webp)$/i.test(file.type) && (await estePozaValida(file).catch(() => false))
    if (!input.isConnected) return
    onChecking(false)
    onError(!valid)
    onAttach(valid ? file : null)
  }

  return (
    <label
      aria-disabled={checking || undefined}
      title={hasPhoto ? 'Înlocuiește poza' : 'Adaugă o poză'}
      className={cn(
        'text-muted-foreground hover:bg-accent hover:text-accent-foreground min-h-touch-target min-w-touch-target inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors',
        fieldFocusWithinClassName,
        checking && 'pointer-events-none opacity-50',
      )}
    >
      <ImagePlus className="size-5" aria-hidden="true" />
      <input
        type="file"
        className="sr-only"
        aria-label="Poza ofertei"
        accept="image/jpeg,image/png,image/webp"
        disabled={checking}
        onChange={(event) => void choose(event.currentTarget)}
      />
    </label>
  )
}

export function OfferPhotoPreview({
  photo,
  disabled,
  onRemove,
}: {
  photo: File
  disabled: boolean
  onRemove: () => void
}) {
  const image = useRef<HTMLImageElement>(null)

  useEffect(() => {
    if (!image.current) return
    const url = URL.createObjectURL(photo)
    image.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [photo])

  return (
    <div className="flex items-center px-1 pt-1">
      <div className="bg-background inline-flex items-center gap-1 rounded-xl border p-1">
        <img alt="Poza aleasă" className="size-12 shrink-0 rounded-lg object-cover" ref={image} />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="rounded-full"
          aria-label="Elimină poza"
          disabled={disabled}
          onClick={onRemove}
        >
          <X aria-hidden="true" className="size-4" />
        </Button>
      </div>
    </div>
  )
}
