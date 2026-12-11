import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { alegeDinGalerie, galeriaSeDeschideNativ } from '@/lib/galerie'
import { esteImagine } from '@/lib/media'
import { MESAJ_NU_E_POZA, estePozaValida } from '@/lib/image-signature'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { FormSection } from '@/components/FormSection'
import { fieldFocusWithinClassName } from '@/components/ui/field-styles'
import { cn } from '@/lib/utils'

export function HeroPhotoField({
  savedUrl,
  error,
  onFile,
  hint = 'Obligatorie. Se vede în banda de deasupra titlului, pe pagina publică. Galeria rămâne separată.',
  framed = true,
  inputLabel = 'Poza din capul paginii',
  busy = false,
  locked = false,
}: {
  savedUrl: string | null
  error: string | null
  onFile: (file: File) => void
  hint?: string
  framed?: boolean
  inputLabel?: string
  busy?: boolean
  locked?: boolean
}) {
  const [preview, setPreview] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview)
    }
  }, [preview])

  const afisat = preview ?? savedUrl

  const primeste = async (ales: File | null) => {
    if (!ales) return
    if (!esteImagine(ales)) {
      toast.error('Poza trebuie să fie o imagine.')
      return
    }
    if (!(await estePozaValida(ales))) {
      toast.error(MESAJ_NU_E_POZA)
      return
    }
    setPreview((veche) => {
      if (veche) URL.revokeObjectURL(veche)
      return URL.createObjectURL(ales)
    })
    onFile(ales)
  }

  const dinGalerie = async () => {
    try {
      const alese = await alegeDinGalerie(1)
      await primeste(alese.find(esteImagine) ?? null)
    } catch {
      toast.error('Nu am putut deschide galeria.')
    }
  }

  const continut = (
    <>
      {afisat && <img src={afisat} alt="" className="mt-3 h-40 w-full rounded-xl object-cover" />}
      {!locked && (
        <div className="mt-3">
          {galeriaSeDeschideNativ() ? (
            <Button
              type="button"
              variant="outline"
              className="h-touch-target min-h-touch-target"
              disabled={busy}
              onClick={() => void dinGalerie()}
            >
              {busy ? 'Se încarcă…' : afisat ? 'Schimbă poza' : 'Alege din galerie'}
            </Button>
          ) : (
            <Label
              className={cn(
                'border-input inline-flex h-touch-target min-h-touch-target cursor-pointer items-center rounded-md border px-4 text-sm font-medium',
                fieldFocusWithinClassName,
                busy && 'pointer-events-none opacity-50',
              )}
            >
              {busy ? 'Se încarcă…' : afisat ? 'Schimbă poza' : 'Alege o poză'}
              <input
                aria-label={inputLabel}
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  void primeste(e.target.files?.[0] ?? null)
                  e.target.value = ''
                }}
              />
            </Label>
          )}
        </div>
      )}
      {error && (
        <p className="text-destructive mt-2 text-sm" role="alert">
          {error}
        </p>
      )}
    </>
  )

  if (!framed) return <div>{continut}</div>

  return (
    <FormSection title="Poza din capul paginii" description={hint}>
      <div>{continut}</div>
    </FormSection>
  )
}
