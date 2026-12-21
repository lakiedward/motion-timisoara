import {
  schema,
  GOL,
  CAMP_FORM_STEPS,
  COSTURI_FIELDS,
  DETALII_FIELDS,
  num,
  spreAdult,
  type Values,
} from './camp-form-schema'
import { ofertaDinDraft, varsteDinDateSalvate } from './camp-form-totals'
import { eurFaraCurs, offerCurrencyValues } from '@/lib/pricing/offer-currency'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useForm, useWatch, type FieldErrors } from 'react-hook-form'
import { flushSync } from 'react-dom'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { toast } from 'sonner'

import { capacityRefusal } from '@/lib/capacity-refusal'

import {
  CampDeletedError,
  getCategoriile,
  getPretulAdult,
  getPreturilePeVarsta,
  getTabaraDeEditat,
  saveCampOffer,
  salveazaSablonTabara,
  stergeTabara,
} from '@/api/camps-admin'
import { schimbaPozaHero } from '@/api/camp-photos'
import { mesajHeroLipsa } from '@/lib/hero-photo'
import { getClubSelectableLocations } from '@/api/club'
import { getSelectableLocations, tabaraAreInscrieri } from '@/api/coach'
import { campRequirementsForSave, readCampRequirements } from '@/lib/camp-requirements'
import {
  campRulesFileContentType,
  campRulesFileFromRow,
  campRulesFileKindLabel,
  campRulesForSave,
  formatCampRulesFileSize,
} from '@/lib/camp-rules'
import { incarcaRegulamentFisier } from '@/api/camp-rules-file'
import { OfferPrefillNote } from '@/features/moti/offer/OfferPrefillNote'
import { useOfferPrefill } from '@/features/moti/offer/useOfferPrefill'
import { BackLink } from '@/components/page-header/PageHeader'
import { Button } from '@/components/ui/button'
import { useOfferLock } from '@/components/offer-lock/useOfferLock'
import { OfferDeleteAction } from '@/components/OfferDeleteAction'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusView } from '@/components/ui/status-view'
import { cn } from '@/lib/utils'
import { useProprietarTabere } from './useProprietarTabere'
import type { CampPortalBaza } from './camp-portal'
import { CAMP_DEPOSIT_LAUNCHED, depositFields, fromCamp } from './deposit'
import CampAgePricesSection from './CampAgePricesSection'
import CampFormDetailsStep from './CampFormDetailsStep'
import CampFormReviewStep from './CampFormReviewStep'
import CampTemplatePicker from './templates/CampTemplatePicker'
import CampTemplateSave from './templates/CampTemplateSave'
import CampTemplateOnCreate from './templates/CampTemplateOnCreate'
import {
  aplicaSablon,
  golesteCampuriCopiate,
  pasCuEroareSablon,
  payloadSablon,
  formularAreDate,
} from './templates/camp-template-draft'

export default function CampFormPage({ baza }: { baza: CampPortalBaza }) {
  const { id } = useParams()
  const eEditare = !!id
  const [newCampId, setNewCampId] = useState(() => crypto.randomUUID())
  const rollbackCampId = useRef<string | null>(null)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { proprietar, gata, eClub, eroare, reincearca } = useProprietarTabere()
  const [step, setStep] = useState(0)
  const [fisierLocal, setFisierLocal] = useState<File | null>(null)
  const [pozaHero, setPozaHero] = useState<File | null>(null)
  const [eroareHero, setEroareHero] = useState<string | null>(null)
  const [sablonSelectat, setSablonSelectat] = useState('')
  const [locatiePastrata, setLocatiePastrata] = useState<string | null>(null)
  const [siSablon, setSiSablon] = useState(false)
  const [numeSablon, setNumeSablon] = useState<string | null>(null)

  const {
    data: tabara,
    isFetchedAfterMount: tabaraCitita,
    isPaused: faraInternet,
    isError: eroareTabara,
    refetch: reincarcaTabara,
  } = useQuery({
    queryKey: ['tabara-de-editat', id],
    queryFn: () => getTabaraDeEditat(id as string),
    enabled: eEditare,
    refetchOnMount: 'always',
  })
  const lock = useOfferLock('camp', id, tabaraAreInscrieri)
  const { data: categorii, isSuccess: categoriiGata } = useQuery({
    queryKey: ['categoriile-taberei', id],
    queryFn: () => getCategoriile(id as string),
    enabled: eEditare,
  })
  const { data: varste, isSuccess: varsteGata } = useQuery({
    queryKey: ['preturile-pe-varsta', id],
    queryFn: () => getPreturilePeVarsta(id as string),
    enabled: eEditare,
  })
  const { data: adultSalvat, isSuccess: adultGata } = useQuery({
    queryKey: ['pretul-adult', id],
    queryFn: () => getPretulAdult(id as string),
    enabled: eEditare,
  })
  const locatiaSalvata = tabara?.location_id ?? locatiePastrata
  const { data: locatii, isError: eroareLocatii } = useQuery({
    queryKey: ['locatii-pentru-tabara', proprietar.clubId, eClub, locatiaSalvata],
    queryFn: () =>
      eClub
        ? getClubSelectableLocations(proprietar.clubId as string, locatiaSalvata)
        : getSelectableLocations(),
    enabled: gata && (!eClub || !!proprietar.clubId) && (!eEditare || !!tabara),
  })
  const locatiiGata = !!locatii || eroareLocatii

  const {
    register,
    handleSubmit,
    setError,
    reset,
    setValue,
    getValues,
    control,
    trigger,
    subscribe,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: GOL })
  const prefill = useOfferPrefill({
    kind: 'camp',
    active: !eEditare,
    locations: gata && locatiiGata ? (locatii ?? []) : null,
    getValues,
    setValue,
  })
  const [campuriVerificate, setCampuriVerificate] = useState<readonly string[] | null>(null)

  useEffect(() => {
    if (!campuriVerificate) return
    return subscribe({
      formState: { values: true },
      callback: ({ name }) => {
        const camp = campuriVerificate.find((c) => name === c || name?.startsWith(`${c}.`))
        if (camp) void trigger(camp as keyof Values)
      },
    })
  }, [campuriVerificate, subscribe, trigger])

  useEffect(() => {
    if (tabara && categoriiGata && varsteGata && locatiiGata && adultGata) {
      reset({
        ...offerCurrencyValues(tabara),
        title: tabara.title,
        slug: tabara.slug,
        period_start: tabara.period_start,
        period_end: tabara.period_end,
        location_id: tabara.location_id ?? '',
        location_text: tabara.location_text ?? '',
        capacity: tabara.capacity?.toString() ?? '',
        allow_cash: tabara.allow_cash,
        ...fromCamp(CAMP_DEPOSIT_LAUNCHED ? tabara : {}),
        description: tabara.description ?? '',
        rules: tabara.rules ?? '',
        necesar: readCampRequirements(tabara.camp_requirements).map((categorie) => ({
          name: categorie.name,
          items: categorie.items.map((articol) => ({
            name: articol.name,
            quantity: String(articol.quantity),
          })),
        })),
        varste: varsteDinDateSalvate({
          agePrices: varste ?? [],
          priceItems: categorii ?? [],
          campPrice: tabara.price,
        }),
        adult: adultSalvat
          ? spreAdult(adultSalvat)
          : { componente: [{ name: 'Participare', amount_lei: '0' }] },
      })
    }
  }, [
    tabara,
    categorii,
    categoriiGata,
    varste,
    varsteGata,
    locatiiGata,
    adultSalvat,
    adultGata,
    reset,
  ])

  const currency = useWatch({ control, name: 'currency' })
  const cursEur = useWatch({ control, name: 'eur_ron_rate' })
  const slugViu = useWatch({ control, name: 'slug' })
  const titluViu = useWatch({ control, name: 'title' })
  const faraCurs = eurFaraCurs(currency, cursEur)
  const fisierSalvat = tabara ? campRulesFileFromRow(tabara) : null
  const fisierRegulament =
    !eEditare && fisierLocal
      ? {
          name: fisierLocal.name,
          eticheta: campRulesFileKindLabel(campRulesFileContentType(fisierLocal) ?? ''),
          marime: formatCampRulesFileSize(fisierLocal.size),
        }
      : fisierSalvat
        ? {
            name: fisierSalvat.name,
            eticheta: campRulesFileKindLabel(fisierSalvat.contentType),
            marime: formatCampRulesFileSize(fisierSalvat.sizeBytes),
          }
        : null

  const pregatesteSablon = async (nume: string) => {
    const valori = getValues()
    const pas = pasCuEroareSablon(valori)
    if (pas !== null) {
      await trigger(pas === 1 ? [...COSTURI_FIELDS] : ['rules', 'necesar'])
      setStep(pas)
      return null
    }
    return payloadSablon(nume, valori)
  }

  const inapoiLaPas = (urmatorul: number) => {
    if (urmatorul < step) setStep(urmatorul)
  }

  const heroLipseste = () => {
    const cale = eEditare ? (tabara?.hero_photo_storage_path ?? null) : null
    const mesaj = mesajHeroLipsa(eEditare ? null : pozaHero, cale)
    setEroareHero(mesaj)
    return mesaj !== null
  }

  const next = async () => {
    if (step === 0) {
      const detalii = await trigger([...DETALII_FIELDS], { shouldFocus: true })
      if (!detalii) setCampuriVerificate(DETALII_FIELDS)
      const faraHero = heroLipseste()
      if (detalii && faraHero) {
        document
          .getElementById('camp-hero')
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      if (detalii && !faraHero) setStep(1)
      return
    }
    if (step === 1) {
      if (await trigger([...COSTURI_FIELDS], { shouldFocus: true })) setStep(2)
      else setCampuriVerificate(COSTURI_FIELDS)
    }
  }

  const onSubmit = async (v: Values) => {
    if (!gata) return
    if (heroLipseste()) {
      setStep(0)
      return
    }
    const oferta = ofertaDinDraft(v)
    try {
      const campId = id ?? newCampId
      await saveCampOffer(
        campId,
        oferta.amount,
        oferta.breakdown,
        oferta.offer,
        oferta.mode,
        oferta.agePrices,
        {
          title: v.title,
          slug: v.slug,
          description: v.description?.trim() ? v.description : null,
          rules: campRulesForSave(v.rules),
          period_start: v.period_start,
          period_end: v.period_end,
          location_id: v.location_id || null,
          location_text: v.location_text?.trim() ? v.location_text : null,
          capacity: num(v.capacity),
          allow_cash: depositFields(v).deposit_mode !== 'OFF' || v.allow_cash,
          ...depositFields(v),
          camp_requirements: campRequirementsForSave(v.necesar),
        },
        proprietar,
        oferta.adultPrice,
      )
      if (!eEditare && pozaHero) {
        try {
          await schimbaPozaHero(campId, pozaHero)
        } catch {
          rollbackCampId.current = campId
          await stergeTabara(campId)
          setNewCampId(crypto.randomUUID())
          toast.error('Fără poza din capul paginii tabăra nu se salvează.')
          return
        }
      }
      prefill?.saved()
      if (!eEditare && fisierLocal) {
        try {
          await incarcaRegulamentFisier(campId, fisierLocal)
        } catch {
          toast.error('Tabăra a fost creată. Încarcă din nou regulamentul din editare.')
          void qc.invalidateQueries({ queryKey: ['taberele-mele'] })
          setFisierLocal(null)
          setStep(0)
          navigate(`${baza}/${campId}/edit`)
          return
        }
      }
      if (!eEditare && siSablon) {
        const sablon = payloadSablon(numeSablon ?? v.title, v)
        try {
          if (!sablon) throw new Error()
          await salveazaSablonTabara(proprietar, sablon)
          void qc.invalidateQueries({ queryKey: ['sabloane-tabara'] })
        } catch {
          toast.error('Tabăra a fost creată, dar șablonul nu s-a salvat. Îl salvezi din editare.')
        }
      }
      void qc.invalidateQueries({ queryKey: ['taberele-mele'] })
      void qc.invalidateQueries({ queryKey: ['tabara-de-editat', campId] })
      void qc.invalidateQueries({ queryKey: ['categoriile-taberei', campId] })
      void qc.invalidateQueries({ queryKey: ['preturile-pe-varsta', campId] })
      void qc.invalidateQueries({ queryKey: ['pretul-adult', campId] })
      toast.success(eEditare ? 'Tabără actualizată.' : 'Tabără creată.')
      navigate(baza)
    } catch (e) {
      if (!eEditare && e instanceof CampDeletedError && rollbackCampId.current === newCampId) {
        setNewCampId(crypto.randomUUID())
        toast.error('Salvarea anterioară a fost anulată. Apasă din nou pe „Salvează”.')
        return
      }
      const refusal = capacityRefusal(e)
      if (refusal) {
        flushSync(() => setStep(0))
        setError('capacity', { message: refusal }, { shouldFocus: true })
        return
      }
      const mesaj = e instanceof Error ? e.message : ''
      toast.error(mesaj || 'Nu am putut salva tabăra.')
    }
  }

  const onInvalid = (invalide: FieldErrors<Values>) => {
    const primul = Object.keys(invalide)[0]
    if (DETALII_FIELDS.includes(primul as (typeof DETALII_FIELDS)[number])) setStep(0)
    else if (COSTURI_FIELDS.includes(primul as (typeof COSTURI_FIELDS)[number])) setStep(1)
  }

  const onFormSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (step < 2) void next()
    else void handleSubmit(onSubmit, onInvalid)()
  }

  const backLink = <BackLink to={baza}>Înapoi la tabere</BackLink>

  if (eEditare && (eroareTabara || (faraInternet && !tabaraCitita))) {
    return (
      <div className="mx-auto max-w-2xl">
        {backLink}
        <StatusView
          state="error"
          title="Nu am putut încărca tabăra."
          text="Verifică conexiunea și încearcă din nou."
          onRetry={() => void reincarcaTabara()}
          className="mt-4"
        />
      </div>
    )
  }

  if (eEditare && tabaraCitita && !tabara) {
    return (
      <div className="mx-auto max-w-2xl">
        {backLink}
        <StatusView
          state="empty"
          title="Tabăra nu a fost găsită."
          text="Poate a fost ștearsă sau linkul nu mai este valabil."
          className="mt-4"
        />
      </div>
    )
  }

  if (eEditare && !tabaraCitita) {
    return (
      <div className="mx-auto max-w-2xl">
        {backLink}
        <div role="status" aria-label="Se încarcă tabăra" className="mt-4 space-y-4">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-96 rounded-xl" />
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl">
      {backLink}
      <h1 className="font-display mt-2 text-2xl font-bold">
        {eEditare ? 'Editează tabăra' : 'Tabără nouă'}
      </h1>
      <OfferPrefillNote prefill={prefill} />
      {eEditare ? (
        <div className="mt-6">
          <CampTemplateSave
            proprietar={proprietar}
            gata={gata}
            numeImplicit={titluViu ?? ''}
            pregateste={pregatesteSablon}
          />
        </div>
      ) : (
        <div className="mt-6 mb-6">
          <CampTemplatePicker
            proprietar={proprietar}
            gata={gata}
            eroareProprietar={eroare}
            reincearcaProprietar={reincearca}
            selectatId={sablonSelectat}
            citesteAreDate={() => formularAreDate(getValues())}
            onAlege={(sablon) => {
              if (sablon) {
                reset(aplicaSablon(getValues(), sablon))
                setLocatiePastrata(sablon.location_id)
                setSablonSelectat(sablon.id)
              } else {
                reset(golesteCampuriCopiate(getValues()))
                setLocatiePastrata(null)
                setSablonSelectat('')
              }
            }}
            onSters={(id) => {
              if (sablonSelectat === id) setSablonSelectat('')
            }}
          />
        </div>
      )}
      <ol className="mt-6 mb-6 flex flex-wrap gap-2" aria-label="Pașii formularului">
        {CAMP_FORM_STEPS.map((label, i) => {
          const current = i === step
          const done = i < step
          const className = cn(
            'flex min-h-touch-target items-center gap-2 rounded-full px-3 py-1.5 text-sm',
            current
              ? 'bg-primary text-primary-foreground font-semibold'
              : 'bg-muted text-muted-foreground',
          )
          const inner = (
            <>
              <span className="grid size-5 place-items-center rounded-full border text-xs">
                {done ? <Check className="size-3" /> : i + 1}
              </span>
              {label}
            </>
          )
          return (
            <li key={label}>
              {done ? (
                <button type="button" className={className} onClick={() => inapoiLaPas(i)}>
                  {inner}
                </button>
              ) : (
                <span className={className} aria-current={current ? 'step' : undefined}>
                  {inner}
                </span>
              )}
            </li>
          )
        })}
      </ol>

      <form onSubmit={onFormSubmit} className="space-y-5" noValidate>
        {step === 0 && (
          <CampFormDetailsStep
            register={register}
            control={control}
            setValue={setValue}
            errors={errors}
            eEditare={eEditare}
            eClub={eClub}
            locatii={locatii}
            eroareLocatii={eroareLocatii}
            slugViu={slugViu ?? ''}
            tabara={tabara}
            fisierSalvat={fisierSalvat}
            fisierLocal={fisierLocal}
            onFisierLocal={setFisierLocal}
            eroareHero={eroareHero}
            onPozaHero={(fisier) => {
              setPozaHero(fisier)
              setEroareHero(null)
            }}
          />
        )}
        {step === 1 && (
          <CampAgePricesSection
            control={control}
            register={register}
            setValue={setValue}
            errors={errors}
            currency={currency}
            proprietar={proprietar}
            campId={id}
            gata={gata}
            lock={lock}
            savedRate={tabara?.eur_ron_rate_micros}
          />
        )}
        {step === 2 && (
          <CampFormReviewStep
            values={getValues()}
            locatii={locatii}
            fisierRegulament={fisierRegulament}
            pozaHero={pozaHero}
            onModifica={inapoiLaPas}
          />
        )}

        {step === 2 && !eEditare && (
          <CampTemplateOnCreate
            proprietar={proprietar}
            gata={gata}
            activ={siSablon}
            onActiv={setSiSablon}
            nume={numeSablon ?? titluViu ?? ''}
            onNume={setNumeSablon}
          />
        )}

        {!eEditare && step === 2 && (
          <p className="text-muted-foreground text-sm">
            Tabăra devine vizibilă public după salvare.
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          {step > 0 && (
            <Button
              type="button"
              variant="outline"
              className="h-touch-target min-h-touch-target px-6"
              onClick={() => inapoiLaPas(step - 1)}
            >
              Înapoi
            </Button>
          )}
          <Button
            type="submit"
            className="h-touch-target min-h-touch-target px-6"
            disabled={isSubmitting || faraCurs}
          >
            {isSubmitting
              ? 'Se salvează…'
              : step < 2
                ? 'Continuă'
                : 'Salvează'}
          </Button>
          {id && tabara && <OfferDeleteAction table="camps" id={id} listPath={baza} disabled={isSubmitting} />}
          {step === 2 && (
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => navigate(baza)}>
              Anulează
            </Button>
          )}
        </div>
      </form>
    </div>
  )
}
