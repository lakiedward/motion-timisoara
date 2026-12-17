import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'

import { createClubAnnouncement, type AudienceKind, type ClubAudience } from '@/api/club'
import { incarcaAtasamente } from '@/api/attachments'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { FieldMessage, fieldDescription } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { FormSelectMenu } from '@/components/ui/form-select-menu'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { FisierPregatit } from '@/lib/media'
import AnnouncementMediaPicker from './AnnouncementMediaPicker'
import { AnnouncementScheduleFields } from './AnnouncementScheduleFields'
import { PRIORITY_OPTIONS, announcementSchema, withScheduleRules } from './announcement-form'
import { EMPTY_SCHEDULE, scheduleFromFields, scheduleState } from './announcement-schedule'

const WHOLE_CLUB = 'CLUB'

const AUDIENCE_GROUPS: { kind: AudienceKind; label: string }[] = [
  { kind: 'COURSE', label: 'Cursuri' },
  { kind: 'ACTIVITY', label: 'Activități' },
  { kind: 'CAMP', label: 'Tabere' },
]

const schema = withScheduleRules(announcementSchema.extend({ audience: z.string() }))
type Values = z.infer<typeof schema>

const EMPTY_FORM: Values = {
  title: '',
  content: '',
  priority: 'NORMAL',
  audience: WHOLE_CLUB,
  ...EMPTY_SCHEDULE,
}

function readAudience(value: string): { kind: AudienceKind; id: string | null } {
  if (value === WHOLE_CLUB) return { kind: 'CLUB', id: null }
  const [kind, id] = value.split(':')
  return { kind: kind as AudienceKind, id: id ?? null }
}

type Props = {
  clubId: string
  audiences: ClubAudience[]
  onPublished: () => void
  onCancel?: () => void
}

export default function AnnouncementComposeForm({
  clubId,
  audiences,
  onPublished,
  onCancel,
}: Props) {
  const [files, setFiles] = useState<FisierPregatit[]>([])
  const [preparing, setPreparing] = useState(false)
  const [resetari, setResetari] = useState(0)
  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: EMPTY_FORM })

  const create = useMutation({
    mutationFn: async (v: Values) => {
      const audience = readAudience(v.audience)
      const announcement = await createClubAnnouncement({
        club_id: clubId,
        title: v.title.trim(),
        content: v.content.trim(),
        priority: v.priority,
        audience_kind: audience.kind,
        audience_id: audience.id,
        ...scheduleFromFields(v),
      })
      if (files.length) await incarcaAtasamente(announcement.id, files)
      return announcement
    },
    onSuccess: (announcement) => {
      reset(EMPTY_FORM)
      setFiles([])
      setResetari((n) => n + 1)
      onPublished()
      toast.success(
        scheduleState(announcement) === 'scheduled'
          ? 'Anunț programat. Părinții îl văd la data aleasă.'
          : 'Anunț publicat.',
      )
    },
    onError: () => toast.error('Nu am putut publica anunțul.'),
  })
  const canPublish = Boolean(clubId) && !create.isPending && !preparing

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="font-display text-lg">Anunț nou</CardTitle>
        <CardDescription>
          Părinții văd mesajul în „Anunțuri”. Pentru a-i anunța pe web că s-a schimbat ora, modifică
          programul în Motion.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={(event) => {
            if (canPublish) void handleSubmit((values) => create.mutate(values))(event)
            else event.preventDefault()
          }}
          noValidate
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="title">Titlu</Label>
            <Input
              id="title"
              className="md:text-base"
              aria-invalid={!!errors.title}
              aria-describedby={fieldDescription('title', undefined, errors.title?.message)}
              {...register('title')}
            />
            <FieldMessage id="title" error={errors.title?.message} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="content">Conținut</Label>
            <Textarea
              id="content"
              rows={4}
              className="md:text-base"
              aria-invalid={!!errors.content}
              aria-describedby={fieldDescription('content', undefined, errors.content?.message)}
              {...register('content')}
            />
            <FieldMessage id="content" error={errors.content?.message} />
          </div>

          <fieldset className="space-y-1.5">
            <legend className="text-sm leading-none font-medium select-none">
              Poze și filmare
            </legend>
            <AnnouncementMediaPicker
              files={files}
              onChange={setFiles}
              preparing={preparing}
              onPreparingChange={setPreparing}
              disabled={create.isPending}
            />
          </fieldset>

          <div className="space-y-1.5">
            <Label htmlFor="audience">Cine primește</Label>
            <FormSelectMenu
              control={control}
              className="md:text-base"
              name="audience"
              id="audience"
              searchable={audiences.length > 8}
              options={[{ value: WHOLE_CLUB, label: 'Toți părinții clubului' }]}
              groups={AUDIENCE_GROUPS.map(({ kind, label }) => ({
                label,
                options: audiences
                  .filter((a) => a.kind === kind)
                  .map((a) => ({ value: `${a.kind}:${a.id}`, label: a.name })),
              })).filter((group) => group.options.length > 0)}
            />
            <p className="text-muted-foreground text-xs">
              Anunțul ajunge doar la părinții cu un copil înscris activ.
            </p>
          </div>

          <AnnouncementScheduleFields
            key={resetari}
            idPrefix="compose"
            collapsible
            register={register}
            errors={errors}
            disabled={create.isPending}
          />

          <div className="contents sm:flex sm:items-end sm:justify-between sm:gap-4">
            <div className="space-y-1.5 max-sm:mb-3 sm:w-56">
              <Label htmlFor="priority">Prioritate</Label>
              <FormSelectMenu
                control={control}
                className="md:text-base"
                name="priority"
                id="priority"
                options={PRIORITY_OPTIONS}
              />
            </div>

            <div className="flex gap-2 max-sm:sticky max-sm:bottom-0 max-sm:z-20 max-sm:-mx-2 max-sm:border-t max-sm:bg-card max-sm:p-2 max-sm:pb-[max(0.5rem,env(safe-area-inset-bottom))] max-sm:[&>button]:min-h-touch-target max-sm:[&>button]:flex-1">
              {onCancel && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={onCancel}
                  disabled={create.isPending}
                >
                  Anulează
                </Button>
              )}
              <Button type="submit" disabled={!canPublish}>
                {create.isPending ? 'Se publică…' : 'Publică'}
              </Button>
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
