import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CircleAlert } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { StatusView } from '@/components/ui/status-view'
import { fetchSports } from '@/api/sports'
import { CreateOwnClubError, createOwnClub } from '@/api/coach-registration/own-club'
import { useAuth } from '@/lib/auth-context'
import { SportsField } from '@/features/auth/wizard-bits'
import { isValidCui, normalizeCui } from '../../../../supabase/functions/_shared/company-cui'
import { rememberPortalView } from './portal-view'
import { ownedClubQueryKey, useOwnedClub } from './use-acting-as'

const compactPhone = (value: string) => value.replace(/[\s.-]/g, '')

const schema = z.object({
  clubName: z.string().trim().min(2, 'Minim 2 caractere'),
  companyCui: z.string().refine(isValidCui, 'CUI invalid. Verifică cifrele.'),
  phone: z
    .string()
    .refine((value) => /^\+?[0-9]{8,15}$/.test(compactPhone(value)), 'Număr de telefon invalid'),
  clubCity: z.string().optional(),
})
type Values = z.infer<typeof schema>

export default function CreateOwnClubPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const owned = useOwnedClub()
  const [sportIds, setSportIds] = useState<string[]>([])
  const [failure, setFailure] = useState<string | null>(null)
  const sportsQuery = useQuery({ queryKey: ['sports'], queryFn: fetchSports })
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    mode: 'onTouched',
    defaultValues: { clubName: '', companyCui: '', phone: user?.phone ?? '', clubCity: '' },
  })

  if (user?.role !== 'COACH') return <Navigate to="/coach" replace />
  if (owned.loading) return <StatusView state="loading" title="Se verifică contul" />
  if (owned.error) {
    return (
      <StatusView
        state="error"
        title="Nu am putut verifica dacă ai deja un club."
        text="Verifică conexiunea și încearcă din nou."
        onRetry={owned.refetch}
      />
    )
  }
  if (owned.ownedClub) return <Navigate to="/club" replace />

  const onSubmit = async (values: Values) => {
    setFailure(null)
    try {
      await createOwnClub({
        clubName: values.clubName.trim(),
        phone: compactPhone(values.phone),
        companyCui: normalizeCui(values.companyCui),
        clubCity: values.clubCity?.trim() || undefined,
        sportIds,
      })
    } catch (error) {
      const known = error instanceof CreateOwnClubError ? error : null
      const message = known?.message ?? 'Nu am putut crea clubul. Încearcă din nou.'
      if (known?.code?.startsWith('CUI_')) {
        setError('companyCui', { message }, { shouldFocus: true })
        return
      }
      setFailure(message)
      if (known?.code === 'CLUB_ALREADY_OWNED') {
        void queryClient.invalidateQueries({ queryKey: ownedClubQueryKey(user.id) })
      }
      return
    }
    rememberPortalView(user.id, 'club')
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ownedClubQueryKey(user.id) }),
      queryClient.invalidateQueries({ queryKey: ['my-club'] }),
    ])
    navigate('/club', { replace: true })
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="space-y-1">
        <Link
          to="/coach"
          className="text-muted-foreground hover:text-foreground min-h-touch-target inline-flex items-center gap-1 text-sm font-medium"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Panou
        </Link>
        <h1 className="font-display text-foreground text-2xl font-bold">Creează clubul propriu</h1>
        <p className="text-muted-foreground text-sm">
          Rămâi antrenor și conduci clubul din același cont. Un administrator Motion aprobă clubul
          înainte să apară pe site.
        </p>
      </div>
      {failure && (
        <p
          role="alert"
          className="bg-destructive/10 text-destructive flex items-start gap-2 rounded-md px-3 py-2 text-sm"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {failure}
        </p>
      )}
      <form
        noValidate
        onSubmit={(event) => void handleSubmit(onSubmit)(event)}
        className="bg-card space-y-4 rounded-xl border p-4"
      >
        <Field
          id="clubName"
          label="Nume club"
          autoComplete="organization"
          error={errors.clubName?.message}
          {...register('clubName')}
        />
        <Field
          id="companyCui"
          label="CUI"
          inputMode="numeric"
          hint="Codul fiscal al firmei, PFA-ului sau asociației. Îl verificăm la ANAF."
          error={errors.companyCui?.message}
          {...register('companyCui')}
        />
        <Field
          id="phone"
          label="Telefon club"
          type="tel"
          autoComplete="tel"
          placeholder="+40..."
          error={errors.phone?.message}
          {...register('phone')}
        />
        <Field
          id="clubCity"
          label="Oraș (opțional)"
          autoComplete="address-level2"
          {...register('clubCity')}
        />
        <SportsField
          sports={sportsQuery.data ?? []}
          loading={sportsQuery.isPending}
          failed={sportsQuery.isError}
          onRetry={() => void sportsQuery.refetch()}
          value={sportIds}
          onChange={setSportIds}
        />
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Se creează…' : 'Creează clubul'}
        </Button>
      </form>
    </div>
  )
}
