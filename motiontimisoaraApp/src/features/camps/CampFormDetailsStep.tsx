import { Link } from 'react-router-dom'
import { useWatch } from 'react-hook-form'
import type { Control, FieldErrors, UseFormRegister, UseFormSetValue } from 'react-hook-form'
import { FormSection, RequiredFieldsNote } from '@/components/FormSection'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormSelectMenu } from '@/components/ui/form-select-menu'
import CampFormField from './CampFormField'
import CampPeriodSection from './CampPeriodSection'
import CampPhotosSection from './CampPhotosSection'
import CampCoachesSection from './CampCoachesSection'
import CampRequirementsSection from './CampRequirementsSection'
import CampRulesSection from './CampRulesSection'
import { slugDinTitlu } from '@/api/camps-admin'
import { HeroPhotoField } from '@/components/HeroPhotoField'
import type { CampRulesFileMeta } from '@/lib/camp-rules'
import { CAMP_DEPOSIT_LAUNCHED } from './deposit'
import type { Values } from './camp-form-schema'
import { Checkbox } from '@/components/ui/checkbox'

type LocatieOptiune = { id: string; name: string; city: string | null }

export default function CampFormDetailsStep({
  register,
  control,
  setValue,
  errors,
  eEditare,
  eClub,
  locatii,
  eroareLocatii,
  slugViu,
  tabara,
  fisierSalvat,
  fisierLocal,
  onFisierLocal,
  eroareHero,
  onPozaHero,
}: {
  register: UseFormRegister<Values>
  control: Control<Values>
  setValue: UseFormSetValue<Values>
  errors: FieldErrors<Values>
  eEditare: boolean
  eClub: boolean
  locatii: LocatieOptiune[] | undefined
  eroareLocatii: boolean
  slugViu: string
  tabara: { id: string; hero_photo_storage_path: string | null } | null | undefined
  fisierSalvat: CampRulesFileMeta | null
  fisierLocal: File | null
  onFisierLocal: (fisier: File | null) => void
  eroareHero: string | null
  onPozaHero: (fisier: File) => void
}) {
  const mode = useWatch({ control, name: 'depositMode' })
  const titluReg = register('title')

  return (
    <section className="space-y-5" aria-labelledby="pas-detalii">
      <div>
        <h2 id="pas-detalii" className="font-display text-lg font-bold">
          Detalii
        </h2>
        <RequiredFieldsNote />
      </div>

      <FormSection title="Despre tabără" description="Numele și textul pe care le vede părintele.">
        <CampFormField obligatoriu eticheta="Titlu" eroare={errors.title?.message}>
          <Input
            {...titluReg}
            aria-invalid={!!errors.title}
            onBlur={(e) => {
              titluReg.onBlur(e)
              if (!eEditare && !slugViu) setValue('slug', slugDinTitlu(e.target.value))
            }}
          />
        </CampFormField>

        <CampFormField
          obligatoriu
          eticheta="Adresa paginii"
          eroare={errors.slug?.message}
          ajutor={`/tabere/${slugViu || '...'}`}
        >
          <Input {...register('slug')} aria-invalid={!!errors.slug} />
        </CampFormField>

        <CampFormField eticheta="Descriere">
          <Textarea
            {...register('description')}
            rows={4}
            className="[field-sizing:content] max-h-64"
          />
        </CampFormField>
      </FormSection>

      <CampPeriodSection control={control} setValue={setValue} errors={errors} />

      <FormSection title="Loc și locuri" description="Unde are loc tabăra și câți copii primești.">
        <CampFormField
          eticheta="Loc"
          ajutor={
            eroareLocatii
              ? 'Nu am putut încărca locațiile. Poți salva tabăra și alege locul mai târziu.'
              : 'Un loc din platformă: așa ajunge tabăra pe hartă.'
          }
        >
          <FormSelectMenu
            control={control}
            name="location_id"
            searchable={(locatii ?? []).length > 8}
            emptyLabel="— fără loc ales —"
            options={(locatii ?? []).map((l) => ({
              value: l.id,
              label: l.city ? `${l.name} · ${l.city}` : l.name,
            }))}
          />
        </CampFormField>
        <Link
          to={eClub ? '/club/locations/new' : '/coach/locations/new'}
          className="text-primary -mt-2 inline-flex min-h-touch-target items-center text-sm underline-offset-4 hover:underline"
        >
          Locul nu e în listă? Adaugă o locație nouă, cu pin pe hartă
        </Link>

        <CampFormField
          eticheta="Detalii despre loc"
          ajutor="Text liber, se vede pe pagina publică: cabana, intrarea, punctul de întâlnire."
        >
          <Input {...register('location_text')} />
        </CampFormField>

        <CampFormField
          eticheta="Locuri"
          ajutor="Lasă gol pentru tabără fără limită."
          eroare={errors.capacity?.message}
        >
          <Input
            type="number"
            min={0}
            {...register('capacity')}
            aria-invalid={!!errors.capacity}
          />
        </CampFormField>
      </FormSection>

      <CampRulesSection
        control={control}
        register={register}
        errors={errors}
        campId={tabara?.id}
        fisierSalvat={fisierSalvat}
        fisierLocal={fisierLocal}
        onFisierLocal={onFisierLocal}
      />

      <CampRequirementsSection control={control} register={register} errors={errors} />

      <FormSection
        title="Plată"
        description={
          CAMP_DEPOSIT_LAUNCHED ? 'Pentru taberele cu avans se acceptă doar plata cash.' : undefined
        }
      >
        {mode && mode !== 'OFF' ? (
          <p className="text-sm">Avans activ. Îl poți modifica la pasul „Categorii și costuri”.</p>
        ) : (
          <label className="flex min-h-touch-target items-center gap-3 text-sm">
            <Checkbox {...register('allow_cash')} />
            Acceptă plata cash
          </label>
        )}
      </FormSection>

      {eEditare && tabara ? (
        <>
          {eroareHero && (
            <p id="camp-hero" className="text-destructive text-sm" role="alert">
              {eroareHero}
            </p>
          )}
          <CampPhotosSection campId={tabara.id} heroCale={tabara.hero_photo_storage_path} />
          <CampCoachesSection campId={tabara.id} />
        </>
      ) : (
        <FormSection
          id="camp-hero"
          title="Poza din capul paginii"
          description="Obligatorie. Se vede în banda de deasupra titlului, pe pagina publică. Galeria și antrenorii se adaugă după ce tabăra există."
        >
          <HeroPhotoField framed={false} savedUrl={null} error={eroareHero} onFile={onPozaHero} />
        </FormSection>
      )}
    </section>
  )
}
