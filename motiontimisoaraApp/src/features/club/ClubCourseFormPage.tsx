import { OfferLockAlert, OfferLockNote } from '@/components/offer-lock/OfferLockNotes'
import { OfferPriceSection } from '@/components/offer-lock/OfferPriceSection'
import { useOfferLock } from '@/components/offer-lock/useOfferLock'
import CourseProgramFields from '@/components/CourseProgramFields'
import {
  offerAmountSchema,
  offerCurrencyShape,
  validateOfferCurrency,
  offerCurrencyInput,
  offerCurrencyValues,
  parseScaledDecimal,
  eurFaraCurs,
} from '@/lib/pricing/offer-currency'
import {
  courseProgramSchema,
  emptyCourseProgram,
  parseRecurrenceRule,
  requireSerializedProgram,
  validateCourseProgramFields,
} from '@/lib/course-program/recurrence'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import {
  createClubCourse,
  getClubCourseById,
  setClubCourseActive,
  updateClubCourse,
} from '@/api/club'
import { cursulAreInscrieri } from '@/api/coach'
import { incarcaRegulamentCurs, stergeRegulamentCurs } from '@/api/camp-rules-file'
import { schimbaPozaOferta } from '@/api/offer-hero'
import { useCourseCreation } from '@/components/course-packages/use-course-creation'
import { publicUrl } from '@/api/public'
import { HeroPhotoField } from '@/components/HeroPhotoField'
import GalleryPhotosSection from '@/features/photo-gallery/GalleryPhotosSection'
import { mesajHeroLipsa } from '@/lib/hero-photo'
import { fetchSports } from '@/api/sports'
import { OfferRulesFieldset } from '@/components/RulesFileField'
import { campRulesFileFromRow, type CampRulesFileMeta } from '@/lib/camp-rules'
import { baniToRon } from '@/lib/money'
import { BackLink } from '@/components/page-header/PageHeader'
import { Button } from '@/components/ui/button'
import { OfferDeleteAction } from '@/components/OfferDeleteAction'
import { FieldMessage, fieldDescription } from '@/components/ui/field'
import { AGE_RANGE_HINT, MAX_AGE, validateAgeRangeFields } from '@/lib/age-range/age-range'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusView } from '@/components/ui/status-view'
import { FormSelectMenu } from '@/components/ui/form-select-menu'
import { levelOptions } from '@/lib/level'
import { getCoursePackages } from '@/api/course-packages'
import { CoursePackagesFields } from '@/components/course-packages/CoursePackagesFields'
import {
  refreshPublicCourses,
  storeCoursePackages,
} from '@/components/course-packages/store-course-packages'
import { coursePackagesSchema, packagesToForm } from '@/lib/course-packages/course-packages'
import { FormSection, RequiredFieldsNote, RequiredMark } from '@/components/FormSection'
import { CourseOwnerField } from './course-form/CourseOwnerField'
import { useCourseFormOwner, type CourseFormPortal } from './course-form/useCourseFormOwner'

const schema = z
  .object({
    ...offerCurrencyShape,
    name: z.string().min(3, 'Minim 3 caractere'),
    sport_id: z.string().min(1, 'Alege un sport'),
    location_id: z.string().min(1, 'Alege o locație'),
    coach_id: z.string().min(1, 'Alege un antrenor'),
    level: z.string().optional(),
    age_from: z.string().optional(),
    age_to: z.string().optional(),
    capacity: z.string().optional(),
    price_per_session_lei: offerAmountSchema,
    description: z.string().trim().min(1, 'Descrierea este obligatorie.'),
    program: courseProgramSchema,
    packages: coursePackagesSchema,
  })
  .superRefine((value, ctx) => {
    validateOfferCurrency(value, ctx)
    validateAgeRangeFields(value, ctx)
    validateCourseProgramFields(value, ctx)
  })
type Values = z.infer<typeof schema>
const num = (s: string | undefined) => (s && s.trim() ? Number(s) : null)
export default function ClubCourseFormPage({ portal = 'club' }: { portal?: CourseFormPortal }) {
  const { id } = useParams()
  const isEdit = !!id
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { data: sports = [], isSuccess: sportsReady } = useQuery({
    queryKey: ['sports'],
    queryFn: fetchSports,
  })
  const {
    data: existing,
    isPending: seIncarca,
    isError: aEsuatCitirea,
    refetch,
  } = useQuery({
    queryKey: ['club-course-edit', id],
    queryFn: () => getClubCourseById(id as string),
    enabled: isEdit,
    gcTime: 0,
  })
  const lock = useOfferLock('course', id, cursulAreInscrieri)
  const pachete = useQuery({
    queryKey: ['course-packages', id],
    queryFn: () => getCoursePackages(id as string),
    enabled: isEdit,
  })
  const {
    isAdmin,
    owner,
    setOwner,
    clubs,
    clubId,
    hasOwner,
    ownerReady,
    coaches,
    coachesReady,
    locations,
    locationsReady,
    listPath,
    listQueryKey,
  } = useCourseFormOwner(portal, existing, isEdit)
  const [eroareOrganizator, setEroareOrganizator] = useState<string | null>(null)

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      currency: 'RON',
      eur_ron_rate: '',
      capacity: '',
      description: '',
      program: emptyCourseProgram(),
      packages: [],
    },
  })
  const [fisierLocal, setFisierLocal] = useState<File | null>(null)
  const [pozaHero, setPozaHero] = useState<File | null>(null)
  const { hasDraft, saveCourse } = useCourseCreation()
  const [eroareHero, setEroareHero] = useState<string | null>(null)
  const [fisierSuprascris, setFisierSuprascris] = useState<CampRulesFileMeta | null | undefined>(
    undefined,
  )
  const fisierSalvat =
    fisierSuprascris !== undefined
      ? fisierSuprascris
      : existing
        ? campRulesFileFromRow(existing)
        : null
  const currency = useWatch({ control, name: 'currency' })
  const cursEur = useWatch({ control, name: 'eur_ron_rate' })
  const faraCurs = eurFaraCurs(currency, cursEur)
  useEffect(() => {
    if (existing && pachete.data && coachesReady && locationsReady) {
      reset({
        ...offerCurrencyValues(existing),
        name: existing.name,
        sport_id: existing.sport_id,
        location_id: existing.location_id,
        coach_id: existing.coach_id,
        level: existing.level ?? '',
        age_from: existing.age_from?.toString() ?? '',
        age_to: existing.age_to?.toString() ?? '',
        capacity: existing.capacity?.toString() ?? '',
        price_per_session_lei: String(baniToRon(existing.price_per_session)),
        description: existing.description ?? '',
        program: parseRecurrenceRule(existing.recurrence_rule),
        packages: packagesToForm(pachete.data),
      })
    }
  }, [existing, pachete.data, coachesReady, locationsReady, reset])

  const verificaOrganizator = () => {
    const lipsa = isAdmin && !hasOwner ? 'Alege organizatorul' : null
    setEroareOrganizator(lipsa)
    return !lipsa
  }
  const schimbaOrganizator = (urmator: string) => {
    setOwner(urmator)
    setEroareOrganizator(null)
    setValue('coach_id', '')
    setValue('location_id', '')
  }

  const onSubmit = async (v: Values) => {
    if (!verificaOrganizator()) return
    if (!hasOwner) {
      toast.error('Clubul nu a fost găsit.')
      return
    }
    const lipsa = hasDraft
      ? null
      : mesajHeroLipsa(pozaHero, existing?.hero_photo_storage_path ?? null)
    setEroareHero(lipsa)
    if (lipsa) return
    const payload = {
      ...offerCurrencyInput(v),
      name: v.name,
      sport_id: v.sport_id,
      location_id: v.location_id,
      coach_id: v.coach_id,
      level: v.level || null,
      age_from: num(v.age_from),
      age_to: num(v.age_to),
      capacity: num(v.capacity),
      price_per_session: parseScaledDecimal(v.price_per_session_lei, 2)!,
      description: v.description,
      recurrence_rule: requireSerializedProgram(v.program),
    }
    try {
      if (isEdit) {
        await updateClubCourse(id as string, payload)
        if (pozaHero) await schimbaPozaOferta('courses', 'course-photos', id as string, pozaHero)
        if (!(await storeCoursePackages(qc, id as string, v.packages, 'edit'))) {
          refreshPublicCourses(qc)
          void qc.invalidateQueries({ queryKey: [listQueryKey] })
          return
        }
      } else {
        const courseId = await saveCourse({
          create: (active) => createClubCourse(clubId, payload, active),
          update: (courseId) => updateClubCourse(courseId, payload),
          activate: (courseId) => setClubCourseActive(courseId, true),
          refreshLists: () => {
            void qc.invalidateQueries({ queryKey: [listQueryKey] })
          },
          hero: pozaHero,
          packages: v.packages,
        })
        if (!courseId) return
        if (fisierLocal) {
          try {
            await incarcaRegulamentCurs(courseId, fisierLocal)
          } catch {
            toast.error('Cursul a fost creat. Încarcă din nou regulamentul din editare.')
            refreshPublicCourses(qc)
            void qc.invalidateQueries({ queryKey: [listQueryKey] })
            navigate(`${listPath}/${courseId}/edit`)
            return
          }
        }
      }
      await qc.invalidateQueries({ queryKey: [listQueryKey], refetchType: 'all' })
      refreshPublicCourses(qc)
      toast.success(
        isEdit
          ? 'Curs actualizat. Ședințele viitoare urmează programul.'
          : 'Curs creat. Ședințele au fost generate din program.',
      )
      navigate(listPath)
    } catch {
      toast.error('Nu am putut salva cursul.')
    }
  }

  const noCoaches = coachesReady && !coaches.length
  const noLocations = locationsReady && !locations.length
  const optiuniSeIncarca = !sportsReady || (hasOwner && (!coachesReady || !locationsReady))
  const camp = (nume: keyof Values, nota?: string) => ({
    'aria-invalid': !!errors[nume],
    'aria-describedby':
      [nota, fieldDescription(nume, undefined, errors[nume]?.message)].filter(Boolean).join(' ') ||
      undefined,
  })
  const etichetaGoala = (gata: boolean) => (gata ? '—' : 'Se încarcă…')

  const backLink = <BackLink to={listPath}>Înapoi la cursuri</BackLink>
  const alAltuiClub = !isAdmin && !!existing && existing.club_id !== owner

  if (isEdit && (aEsuatCitirea || pachete.isError)) {
    return (
      <div className="mx-auto max-w-2xl">
        {backLink}
        <StatusView
          state="error"
          title="Nu am putut încărca cursul."
          text="Verifică conexiunea și încearcă din nou."
          onRetry={() => void (aEsuatCitirea ? refetch() : pachete.refetch())}
          className="mt-4"
        />
      </div>
    )
  }

  if (isEdit && !seIncarca && ownerReady && (!existing || alAltuiClub)) {
    return (
      <div className="mx-auto max-w-2xl">
        {backLink}
        <StatusView
          state="empty"
          title="Cursul nu a fost găsit."
          text="Poate a fost șters sau linkul nu mai este valabil."
          className="mt-4"
        />
      </div>
    )
  }

  if (isEdit && (seIncarca || pachete.isPending || !ownerReady)) {
    return (
      <div className="mx-auto max-w-2xl">
        {backLink}
        <div role="status" aria-label="Se încarcă cursul" className="mt-4 space-y-4">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-96 rounded-xl" />
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl">
      {backLink}
      <h1 className="font-display mt-4 text-2xl font-bold">
        {isEdit ? 'Editează cursul' : 'Curs nou'}
      </h1>
      <RequiredFieldsNote />
      <OfferLockAlert lock={lock} />

      {!isAdmin && (noCoaches || noLocations) && !isEdit && (
        <div className="bg-highlight/10 text-foreground/80 mt-4 rounded-xl border p-4 text-sm">
          {noCoaches && (
            <p>
              Nu ai antrenori în club.{' '}
              <Link to="/club/coaches" className="text-primary font-semibold">
                Adaugă un antrenor
              </Link>{' '}
              înainte de a crea un curs.
            </p>
          )}
          {noLocations && (
            <p>
              Nu ai locații.{' '}
              <Link to="/club/locations/new" className="text-primary font-semibold">
                Adaugă o locație
              </Link>{' '}
              înainte de a crea un curs.
            </p>
          )}
        </div>
      )}

      <form
        onSubmit={handleSubmit(onSubmit, () =>
          setEroareHero(mesajHeroLipsa(pozaHero, existing?.hero_photo_storage_path ?? null)),
        )}
        onSubmitCapture={verificaOrganizator}
        className="mt-6 space-y-6"
        noValidate
      >
        <FormSection
          title="Cine îl organizează"
          description={
            isAdmin
              ? 'Clubul și antrenorul care țin cursul.'
              : 'Antrenorul din club care ține cursul.'
          }
        >
          {isAdmin && (
            <CourseOwnerField
              value={owner}
              clubs={clubs}
              locked={isEdit || hasDraft}
              error={eroareOrganizator}
              required
              onChange={schimbaOrganizator}
            />
          )}
          {isAdmin && hasOwner && (noCoaches || noLocations) && (
            <div className="bg-highlight/10 text-foreground/80 rounded-xl border p-4 text-sm">
              {noCoaches && <p>Organizatorul ales nu are antrenori.</p>}
              {noLocations && <p>Organizatorul ales nu are locații active.</p>}
            </div>
          )}
          <div className="space-y-1.5 sm:max-w-[calc(50%-0.5rem)]">
            <Label htmlFor="coach_id">
              Antrenor <RequiredMark />
            </Label>
            <FormSelectMenu
              control={control}
              name="coach_id"
              id="coach_id"
              {...camp('coach_id')}
              searchable={coaches.length > 8}
              emptyLabel={etichetaGoala(!hasOwner || coachesReady)}
              options={coaches.map((c) => ({ value: c.user_id, label: c.name }))}
            />
            <FieldMessage id="coach_id" error={errors.coach_id?.message} />
          </div>
        </FormSection>

        <FormSection title="Despre curs" description="Ce vede părintele pe pagina cursului.">
          <div className="space-y-1.5">
            <Label htmlFor="name">
              Nume curs <RequiredMark />
            </Label>
            <Input id="name" required {...register('name')} {...camp('name')} />
            <FieldMessage id="name" error={errors.name?.message} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="sport_id">
                Sport <RequiredMark />
              </Label>
              <FormSelectMenu
                control={control}
                name="sport_id"
                id="sport_id"
                {...camp('sport_id', lock.sportNote && 'sport-blocat')}
                disabled={lock.locked}
                searchable={sports.length > 8}
                emptyLabel={etichetaGoala(sportsReady)}
                options={sports.map((c) => ({ value: c.id, label: c.name }))}
              />
              <OfferLockNote id="sport-blocat" text={lock.sportNote} />
              <FieldMessage id="sport_id" error={errors.sport_id?.message} />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="location_id">
                Locație <RequiredMark />
              </Label>
              <FormSelectMenu
                control={control}
                name="location_id"
                id="location_id"
                {...camp('location_id', lock.locationNote && 'locatie-blocata')}
                disabled={lock.locked}
                searchable={locations.length > 8}
                emptyLabel={etichetaGoala(!hasOwner || locationsReady)}
                options={locations.map((c) => ({ value: c.id, label: c.name }))}
              />
              <OfferLockNote id="locatie-blocata" text={lock.locationNote} />
              <FieldMessage id="location_id" error={errors.location_id?.message} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="description">
              Descriere <RequiredMark />
            </Label>
            <Textarea
              id="description"
              rows={4}
              required
              {...register('description')}
              {...camp('description')}
            />
            <FieldMessage id="description" error={errors.description?.message} />
          </div>
        </FormSection>

        <CourseProgramFields control={control} setValue={setValue} errors={errors} />

        <FormSection
          title="Copii și locuri"
          description="Pentru cine e cursul și câți copii primești."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="level">Nivel</Label>
              <FormSelectMenu
                control={control}
                name="level"
                id="level"
                emptyLabel="—"
                options={levelOptions}
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="capacity">Capacitate</Label>
              <Input
                id="capacity"
                type="number"
                aria-describedby="capacitate-hint"
                {...register('capacity')}
              />
              <p id="capacitate-hint" className="text-muted-foreground text-sm">
                Lasă gol dacă nu ai limită.
              </p>
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="age_from">Vârstă minimă</Label>
              <Input
                id="age_from"
                type="number"
                min={0}
                max={MAX_AGE}
                step={1}
                aria-invalid={!!errors.age_from}
                aria-describedby={[
                  'varste-hint',
                  fieldDescription('age_from', undefined, errors.age_from?.message),
                ]
                  .filter(Boolean)
                  .join(' ')}
                {...register('age_from')}
              />
              <FieldMessage id="age_from" error={errors.age_from?.message} />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="age_to">Vârstă maximă</Label>
              <Input
                id="age_to"
                type="number"
                min={0}
                max={MAX_AGE}
                step={1}
                aria-invalid={!!errors.age_to}
                aria-describedby={[
                  'varste-hint',
                  fieldDescription('age_to', undefined, errors.age_to?.message),
                ]
                  .filter(Boolean)
                  .join(' ')}
                {...register('age_to')}
              />
              <FieldMessage id="age_to" error={errors.age_to?.message} />
            </div>
            <p id="varste-hint" className="text-muted-foreground text-sm sm:col-span-2">
              {AGE_RANGE_HINT}
            </p>
          </div>
        </FormSection>

        <OfferPriceSection
          description="Cât plătește părintele pentru o ședință."
          label="Preț / ședință"
          currency={currency}
          currencyField={register('currency')}
          setValue={setValue}
          priceField={register('price_per_session_lei')}
          error={errors.price_per_session_lei?.message}
          lock={lock}
          savedRate={existing?.eur_ron_rate_micros}
        />
        <CoursePackagesFields
          control={control}
          register={register}
          errors={errors}
          currency={currency}
        />

        <HeroPhotoField
          savedUrl={publicUrl('course-photos', existing?.hero_photo_storage_path)}
          error={eroareHero}
          onFile={(fisier) => {
            setPozaHero(fisier)
            setEroareHero(null)
          }}
        />
        <GalleryPhotosSection
          fel="curs"
          id={isEdit ? (id as string) : null}
          invalidate={[['course', id]]}
        />
        <OfferRulesFieldset
          entityId={isEdit ? id : undefined}
          saved={fisierSalvat}
          localFile={fisierLocal}
          onLocalFile={setFisierLocal}
          onSaved={setFisierSuprascris}
          upload={incarcaRegulamentCurs}
          remove={stergeRegulamentCurs}
          intro="Fișierul apare pe pagina publică a cursului. Părinții îl pot deschide; nu trebuie să îl accepte la înscriere."
        />
        <div className="flex flex-wrap items-center gap-2 pt-2">
          {(optiuniSeIncarca || !isEdit) && (
            <p role={optiuniSeIncarca ? 'status' : undefined} className="text-muted-foreground basis-full text-sm">
              {optiuniSeIncarca ? 'Se încarcă opțiunile…' : 'Cursul devine vizibil public după salvare.'}
            </p>
          )}
          <Button type="submit" disabled={isSubmitting || faraCurs || optiuniSeIncarca}>
            {isSubmitting ? 'Se salvează…' : 'Salvează'}
          </Button>
          {id && existing && <OfferDeleteAction table="courses" id={id} listPath={listPath} disabled={isSubmitting} />}
          <Button type="button" variant="outline" asChild>
            <Link to={listPath}>Anulează</Link>
          </Button>
        </div>
      </form>
    </div>
  )
}
