import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { HeroPhotoField } from '@/components/HeroPhotoField'
import { motivUrcareEsuata } from '@/lib/upload-error'
import { QUERIES_AFTER_UPLOAD, uploadSinglePhoto, type SinglePlace } from './upload'

export function SinglePhotoUpload({
  place,
  targetId,
  label,
  onUploaded,
  canUpload,
}: {
  place: SinglePlace
  targetId: string
  label: string
  onUploaded: () => void
  canUpload: () => boolean
}) {
  const qc = useQueryClient()
  const [attempt, setAttempt] = useState(0)
  const upload = useMutation({
    mutationFn: (file: File) => uploadSinglePhoto(place, targetId, file),
    onSuccess: () => {
      for (const queryKey of QUERIES_AFTER_UPLOAD[place]) void qc.invalidateQueries({ queryKey })
      onUploaded()
    },
    onError: () => setAttempt((n) => n + 1),
  })

  return (
    <HeroPhotoField
      key={attempt}
      framed={false}
      savedUrl={null}
      inputLabel={label}
      busy={upload.isPending}
      error={upload.error ? motivUrcareEsuata(upload.error) : null}
      onFile={(file) => {
        if (canUpload()) upload.mutate(file)
      }}
    />
  )
}
