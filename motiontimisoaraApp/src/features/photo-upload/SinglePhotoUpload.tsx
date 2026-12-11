import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { savePhotoToUploadLink } from '@/api/photo-upload-links'
import { HeroPhotoField } from '@/components/HeroPhotoField'
import {
  QUERIES_AFTER_UPLOAD,
  linkClosedBy,
  uploadErrorText,
  type LinkClosed,
  type SinglePlace,
  type UploadTarget,
} from './upload'

export function SinglePhotoUpload({
  link,
  label,
  onSaved,
  onClosed,
  canUpload,
}: {
  link: UploadTarget & { place: SinglePlace }
  label: string
  onSaved: (linkUsed: boolean, warning?: string) => void
  onClosed: (reason: LinkClosed) => void
  canUpload: () => boolean
}) {
  const qc = useQueryClient()
  const [attempt, setAttempt] = useState(0)
  const upload = useMutation({
    mutationFn: (file: File) => savePhotoToUploadLink(link, file),
    onSuccess: (saved) => {
      for (const queryKey of QUERIES_AFTER_UPLOAD[link.place])
        void qc.invalidateQueries({ queryKey })
      onSaved(saved.linkUsed, saved.warning)
    },
    onError: (error) => {
      const closed = linkClosedBy(error)
      if (closed) onClosed(closed)
      else setAttempt((n) => n + 1)
    },
  })

  return (
    <HeroPhotoField
      key={attempt}
      framed={false}
      savedUrl={null}
      inputLabel={label}
      busy={upload.isPending}
      locked={upload.isSuccess}
      error={upload.error ? uploadErrorText(upload.error) : null}
      onFile={(file) => {
        if (canUpload()) upload.mutate(file)
      }}
    />
  )
}
