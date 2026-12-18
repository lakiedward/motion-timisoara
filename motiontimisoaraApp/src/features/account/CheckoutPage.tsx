import { readTerms, type DepositTerms } from '@/features/camps/terms/deposit-terms'
import { fromCamp } from '@/features/camps/deposit'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  getCheckoutCamp,
  PARENT_ACCOUNT_REQUIRED,
  type EnrollmentKind,
  type PaymentMethod,
} from '@/api/checkout'
import { getActivity, getCourse } from '@/api/public'
import { getCoursePackages } from '@/api/course-packages'
import type { CoursePackage } from '@/lib/course-packages/course-packages'
import { saleablePackages } from '@/lib/course-packages/checkout-choice'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusView } from '@/components/ui/status-view'
import CheckoutWizard from './checkout/CheckoutWizard'
import RenewalWizard from './checkout/RenewalWizard'
import type { OfferingRules } from './checkout/CheckoutRulesConsent'
import {
  ACTIVITY_RULES_FILE_BUCKET,
  CAMP_RULES_FILE_BUCKET,
  COURSE_RULES_FILE_BUCKET,
  rulesFileAfisabil,
} from '@/api/camp-rules-file'
import { campRulesForDisplay } from '@/lib/camp-rules'
import { rulesFingerprint } from './checkout/checkout-acceptance'
import { useAuth } from '@/lib/auth-context'

const DEFAULT_PACKAGES = [5, 10, 20]

export interface Offering {
  id: string
  title: string
  perSession: boolean
  packages: number[]
  coursePackages: CoursePackage[]
  depositRequired?: boolean
  depositTerms?: DepositTerms
  depositTermsVersion?: string | null
  currency?: string
  rules?: OfferingRules
  rulesFingerprint?: string
}

function parsePackages(raw: string | null): number[] {
  if (!raw) return DEFAULT_PACKAGES
  try {
    const parsed = JSON.parse(raw)
    const sizes = (Array.isArray(parsed) ? parsed : parsed?.sizes)
      ?.map((v: unknown) =>
        typeof v === 'number' ? v : Number((v as { sessions?: number })?.sessions),
      )
      ?.filter((n: number) => Number.isFinite(n) && n > 0)
    return sizes?.length ? sizes : DEFAULT_PACKAGES
  } catch {
    return DEFAULT_PACKAGES
  }
}

export default function CheckoutPage() {
  const [params] = useSearchParams()
  const kind = (params.get('kind') ?? 'COURSE').toUpperCase() as EnrollmentKind
  const id = params.get('id')
  const slug = params.get('slug')
  const renew = kind === 'COURSE' ? params.get('renew') : null
  const { user } = useAuth()
  const parentAccount = user?.role === 'PARENT'

  const {
    data: offering,
    isFetching,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['checkout-offering', kind, id, slug],
    queryFn: async (): Promise<Offering | null> => {
      if (kind === 'CAMP') {
        const camp = await getCheckoutCamp(id, slug)
        const file = camp && rulesFileAfisabil(CAMP_RULES_FILE_BUCKET, camp)
        if (camp?.rules_file_storage_path && !file)
          throw new Error('Regulamentul nu este disponibil.')
        return camp
          ? {
              id: camp.id,
              title: camp.title,
              ...readTerms(camp),
              depositRequired: fromCamp(camp).depositMode !== 'OFF',
              perSession: false,
              packages: [],
              coursePackages: [],
              rules: {
                text: campRulesForDisplay(camp.rules),
                file: file ?? null,
              },
              rulesFingerprint: await rulesFingerprint(camp.rules_file_storage_path, camp.rules),
            }
          : null
      }
      if (kind === 'ACTIVITY' && id) {
        const activity = await getActivity(id)
        return activity
          ? {
              id: activity.id,
              title: activity.name,
              perSession: false,
              packages: [],
              coursePackages: [],
              rules: { text: null, file: rulesFileAfisabil(ACTIVITY_RULES_FILE_BUCKET, activity) },
              rulesFingerprint: await rulesFingerprint(activity.rules_file_storage_path, null),
            }
          : null
      }
      if (kind === 'COURSE' && id) {
        const [course, coursePackages] = await Promise.all([getCourse(id), getCoursePackages(id)])
        return course
          ? {
              id: course.id,
              title: course.name,
              perSession: true,
              packages: parsePackages(course.package_options),
              coursePackages: saleablePackages(coursePackages),
              currency: course.currency,
              rules: { text: null, file: rulesFileAfisabil(COURSE_RULES_FILE_BUCKET, course) },
              rulesFingerprint: await rulesFingerprint(course.rules_file_storage_path, null),
            }
          : null
      }
      return null
    },
    enabled: parentAccount && Boolean(id || slug),
  })

  if (!parentAccount) {
    return (
      <Invalid
        title={PARENT_ACCOUNT_REQUIRED}
        message="Contul cu care ești conectat nu este de părinte. Ca să înscrii un copil, intră cu un cont de părinte."
      />
    )
  }

  if (!id && !slug) {
    return (
      <Invalid
        title="Alege mai întâi un curs"
        message="Ca să te înscrii, deschide un curs, o activitate sau o tabără și apasă butonul de înscriere."
      />
    )
  }
  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64 rounded-md" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    )
  }
  if (isError && (!offering || kind !== 'CAMP')) {
    return (
      <StatusView
        state="error"
        title="Nu am putut încărca oferta."
        titleAs="h1"
        text="Verifică conexiunea și încearcă din nou."
        onRetry={() => void refetch()}
        className="mx-auto max-w-lg"
      />
    )
  }
  if (!offering) {
    return (
      <Invalid
        title="Nu am găsit acest program"
        message="Poate a fost șters sau linkul e greșit. Caută altul din listă."
      />
    )
  }

  if (renew) {
    return (
      <RenewalWizard
        key={`renew:${renew}`}
        enrollmentId={renew}
        offering={offering}
        initialMethod={readMethod(params.get('payment'))}
      />
    )
  }

  return (
    <CheckoutWizard
      key={`${kind}:${offering.id}`}
      offerFailed={isError}
      refreshingOffer={kind === 'CAMP' && isFetching}
      kind={kind}
      offering={offering}
      initialMethod={readMethod(params.get('payment'))}
    />
  )
}

function readMethod(raw: string | null): PaymentMethod {
  return raw?.toUpperCase() === 'CASH' ? 'CASH' : 'CARD'
}

function Invalid({ title, message }: { title: string; message: string }) {
  return (
    <div className="mx-auto max-w-lg py-10 text-center sm:py-16">
      <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
      <p className="text-muted-foreground mt-3 text-base leading-relaxed">{message}</p>
      <Button asChild size="lg" className="mt-8">
        <Link to="/cursuri">Vezi cursurile</Link>
      </Button>
    </div>
  )
}
