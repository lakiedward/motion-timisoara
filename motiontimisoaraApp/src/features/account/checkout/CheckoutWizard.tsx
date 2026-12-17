import { termsMatch } from '@/features/camps/terms/deposit-terms'
import { DepositTermsPanel } from '@/features/camps/terms/DepositTermsPanel'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  EnrollmentRequestError,
  createEnrollment,
  validateEnrollment,
  type BillingDetails,
  type EnrollmentKind,
  type PaymentMethod,
} from '@/api/checkout'
import { createChild, getMyChildren } from '@/api/account'
import { useAuth } from '@/lib/auth-context'
import { formatRonOffer } from '@/lib/money'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  CheckoutPaymentMethods,
  CheckoutPaymentStep,
  ORGANIZER_NO_CARD,
} from './CheckoutPaymentStep'
import { DepositQuote } from '@/features/payments/Installments'
import { CheckoutOrderSummary, CheckoutPriceReview } from './CheckoutOrderSummary'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusView } from '@/components/ui/status-view'
import { CheckoutSteps, CheckoutBack, CheckoutHeading, CheckoutPriceIssue } from './CheckoutSteps'
import { CheckoutPackagePicker } from './CheckoutPackagePicker'
import {
  DEFAULT_SESSION_COUNT,
  choiceDays,
  choiceKey,
  choiceRequest,
  effectiveChoice,
  type CheckoutChoice,
} from '@/lib/course-packages/checkout-choice'
import type { Offering } from '../CheckoutPage'
import { AddChildInline, CheckoutAdultRow, CheckoutChildRow } from './CheckoutFormFields'
import { CheckoutBillingFields } from './CheckoutBillingFields'
import { CheckoutRulesConsent } from './CheckoutRulesConsent'
import { usePaymentAdapter } from './usePaymentAdapter'
import { TERMS_VERSION, acceptanceResetCode } from './checkout-acceptance'
import { processEnrollmentPayments, paymentResultMessage } from '@/api/payments/process'
import { startStripeCheckout } from '@/api/payments/checkout-session'
import {
  KIND_LABEL,
  campPaymentPlan,
  orderLines,
  checkoutIsFree,
  checkoutParticipantCount,
  stepCopy,
  advanceHint,
  billingIsValid,
  checkoutStepLabels,
  enrollmentNeedsCardPayment,
  quoteIsPriced,
} from './checkout-flow'

export default function CheckoutWizard({
  kind,
  offering,
  initialMethod,
}: {
  kind: EnrollmentKind
  offering: Offering
  initialMethod: PaymentMethod
}) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { user } = useAuth()
  const payment = usePaymentAdapter()
  const attempt = useRef<AbortController | null>(null)
  const createdIds = useRef<string[]>([])
  useEffect(() => () => attempt.current?.abort(), [user?.id])

  const participants = useRef<HTMLElement>(null)
  const [step, setStep] = useState(0)
  const [selected, setSelected] = useState<string[]>([])
  const [includeSelf, setIncludeSelf] = useState(false)
  const [chosen, setChoice] = useState<CheckoutChoice>({ sessions: DEFAULT_SESSION_COUNT })
  const choice = effectiveChoice(offering.coursePackages, chosen)
  const [accepted, setAccepted] = useState(false)
  const [acceptedPrices, setAcceptedPrices] = useState<string | null>(null)
  const [chosenMethod, setMethod] = useState<PaymentMethod | null>(null)
  const [billing, setBilling] = useState<BillingDetails>(() => ({
    name: user?.name ?? '',
    email: user?.email ?? '',
    addressLine1: '',
    city: '',
    postalCode: '',
  }))
  const [progress, setProgress] = useState<string | null>(null)

  const {
    data: children = [],
    isLoading: childrenLoading,
    isError: childrenFailed,
    refetch: refetchChildren,
  } = useQuery({
    queryKey: ['children'],
    queryFn: getMyChildren,
  })
  const childIds = useMemo(() => children.map((c) => c.id), [children])
  const {
    data: validation,
    isSuccess: validationReady,
    isFetching: validationFetching,
    isError: validationFailed,
    error: validationError,
    refetch: refetchValidation,
  } = useQuery({
    queryKey: [
      'validate-enrollment',
      kind,
      offering.id,
      childIds,
      offering.perSession ? choiceKey(choice) : 1,
    ],
    queryFn: () =>
      validateEnrollment(
        kind,
        offering.id,
        childIds,
        offering.perSession ? choice : { sessions: 1 },
      ),
    enabled: kind === 'CAMP' || childIds.length > 0,
  })

  function refreshOffer() {
    void qc.invalidateQueries({ queryKey: ['checkout-offering'] })
    void refetchValidation()
  }
  const verdictFor = (childId: string) => validation?.results.find((r) => r.childId === childId)
  const adult = kind === 'CAMP' ? (validation?.adult ?? null) : null
  const selfSelected = includeSelf && !!adult && adult.eligible !== false
  const quotes = [...selected.map(verdictFor), ...(selfSelected ? [adult] : [])]
  const { installments, mixed, validDeposits } = campPaymentPlan(
    kind === 'CAMP' ? quotes : [],
    !!offering.depositRequired,
  )
  const allowCash = validation?.allowCash ?? kind !== 'CAMP'
  const cashBlocked =
    selected.some((cid) => verdictFor(cid)?.severity === 'warning') ||
    (selfSelected && adult?.severity === 'warning')
  const cashAvailable = allowCash && !cashBlocked
  const organizerTakesCard = validation?.cardAvailable !== false
  const cardReady = !installments && payment.ready && organizerTakesCard
  const preferredMethod = chosenMethod ?? (cardReady ? initialMethod : 'CASH')
  const method = installments
    ? 'CASH'
    : preferredMethod === 'CASH' && !cashAvailable
      ? 'CARD'
      : preferredMethod
  const selectedMethodAvailable = method === 'CARD' ? cardReady : cashAvailable
  const paymentMethods = {
    method,
    allowCash,
    cashBlocked,
    cardAvailable: cardReady,
    cardNote: organizerTakesCard ? undefined : ORGANIZER_NO_CARD,
    paymentAvailable: cardReady || cashAvailable,
  }

  const priceFor = (childId: string) => verdictFor(childId)?.amount
  const childrenPriced = selected.every((childId) => quoteIsPriced(verdictFor(childId)))
  const adultPriced = !selfSelected || quoteIsPriced(adult)
  const priced = validationReady && childrenPriced && adultPriced
  const termsChanged = priced && !termsMatch(quotes, offering)
  const pricesReady = priced && validDeposits && !termsChanged
  const participantCount = checkoutParticipantCount(selected, selfSelected)
  const total = pricesReady
    ? selected.reduce((sum, childId) => sum + (priceFor(childId) ?? 0), 0) +
      (selfSelected ? (adult?.amount ?? 0) : 0)
    : 0
  const isFree = checkoutIsFree(participantCount, pricesReady, total)
  const steps = checkoutStepLabels(isFree, method, kind === 'CAMP')
  const lastStep = steps.length - 1
  const priceVersions = Object.fromEntries([
    ...selected.map((childId) => [childId, verdictFor(childId)?.priceVersion ?? '']),
    ...(selfSelected && adult ? [[adult.adultProfileId, adult.priceVersion ?? '']] : []),
  ])
  const currentPrices = JSON.stringify([priceVersions, offering.depositTermsVersion])
  const hasAccepted = pricesReady && accepted && acceptedPrices === currentPrices

  const billingValid = billingIsValid(billing)

  const capacityOk = (() => {
    if (validation?.capacity.available == null) return true
    const newSeatsNeeded =
      selected.filter((cid) => verdictFor(cid)?.severity !== 'warning').length +
      (selfSelected && adult?.severity !== 'warning' ? 1 : 0)
    return validation.capacity.available >= newSeatsNeeded
  })()

  const canAdvance = (() => {
    if (step === 0) {
      if (participantCount === 0) return false
      if ((kind === 'CAMP' || childIds.length > 0) && !validationReady) return false
      return capacityOk && pricesReady
    }
    if (step === 1) return hasAccepted && pricesReady && (isFree || selectedMethodAvailable)
    if (steps[step] === 'Facturare') return billingValid
    return true
  })()

  const finalize = useMutation({
    mutationFn: async () => {
      if (!validationReady || !pricesReady || !hasAccepted || participantCount === 0) {
        throw new Error('Verifică din nou participanții și prețurile înainte de înscriere.')
      }
      if (!isFree && method === 'CARD' && !billingValid) {
        throw new Error('Completează datele de facturare')
      }
      if (!isFree && method === 'CASH' && (cashBlocked || !allowCash)) {
        throw new Error(
          cashBlocked
            ? 'Există o înscriere neplătită; alege plata cu cardul.'
            : 'Plata cash nu este disponibilă pentru această ofertă.',
        )
      }
      if (!capacityOk) {
        throw new Error('Nu mai sunt locuri suficiente pentru selecția ta.')
      }

      if (!isFree && method === 'CARD' && !cardReady) {
        throw new Error('Plata nu este pregătită. Reîncearcă după încărcarea formularului.')
      }
      if (createdIds.current.length) {
        throw new Error('Înscrierile sunt deja salvate. Reia plata din Înscrieri.')
      }
      attempt.current = new AbortController()
      setProgress('Se creează înscrierile…')
      const created = await createEnrollment({
        kind,
        entityId: offering.id,
        childIds: selected,
        includeSelf: selfSelected,
        paymentMethod: isFree ? 'CARD' : method,
        priceVersions,
        ...(offering.perSession ? choiceRequest(choice) : {}),
        billingDetails: isFree || method !== 'CARD' ? undefined : billing,
        acceptance: { termsVersion: TERMS_VERSION, rulesFingerprint: offering.rulesFingerprint },
      })

      createdIds.current = created.enrollmentIds
      if (method === 'CASH' && !isFree) return { cash: true as const, free: false as const }
      if (installments) return { cash: false as const, free: isFree }
      if (!enrollmentNeedsCardPayment(total, created.requiresPaymentIntent)) {
        return { cash: false as const, free: isFree }
      }
      if (!payment.android) {
        setProgress('Te ducem la Stripe…')
        const started = await startStripeCheckout(created.enrollmentIds)
        if (started === 'redirected')
          return { redirected: true as const, cash: false as const, free: false as const }
        return {
          cash: false as const,
          free: false as const,
          result: {
            outcome: 'ready' as const,
            completed: created.enrollmentIds.length,
            total: created.enrollmentIds.length,
          },
        }
      }
      const result = await processEnrollmentPayments(
        created.enrollmentIds,
        payment.adapter,
        (value) =>
          setProgress(
            value.confirming
              ? 'Confirmăm plata…'
              : `Plata ${value.index} din ${value.total} · ${value.child}`,
          ),
        attempt.current.signal,
      )
      return { cash: false as const, free: false as const, result }
    },
    onSuccess: (result) => {
      void qc.invalidateQueries({ queryKey: ['enrollments'] })
      if (attempt.current?.signal.aborted || 'redirected' in result) return
      setProgress(null)
      if (result.free) {
        toast.success('Înscriere confirmată. Nu este nevoie de plată.')
      } else if (result.cash) {
        toast.success(
          installments
            ? 'Locul este rezervat. Plătește avansul în numerar organizatorului.'
            : 'Înscriere înregistrată. Plata se face cash la antrenor.',
        )
      } else if (result.result) {
        const message = paymentResultMessage(result.result)
        if (result.result.outcome === 'ready') toast.success(message)
        else toast.message(message)
      }
      navigate('/account/enrollments')
    },
    onError: (e: Error) => {
      if (attempt.current?.signal.aborted) return
      if (e instanceof EnrollmentRequestError && acceptanceResetCode(e.code)) {
        setAccepted(false)
        setStep(1)
        void qc.invalidateQueries({ queryKey: ['checkout-offering'] })
        if (e.code === 'PRICE_CHANGED') void refetchValidation()
      }
      setProgress(null)
      toast.error(e.message)
      if (createdIds.current.length) navigate('/account/enrollments')
    },
  })

  const addChild = useMutation({
    mutationFn: (input: { name: string; birth_date: string }) => createChild(input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['children'] })
      toast.success('Copil adăugat.')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const summaryLines = orderLines(selected, children, verdictFor, selfSelected ? adult : null)
  const quote = installments && pricesReady && !isFree && (
    <DepositQuote lines={summaryLines} cashAvailable={cashAvailable} />
  )
  const goNext = () => {
    if (step === 1 && !isFree) setMethod(method)
    setStep((s) => Math.min(s + 1, lastStep))
  }
  const goBack = () => setStep((s) => Math.max(s - 1, 0))

  function switchMethod(next: PaymentMethod) {
    setMethod(next)
    if (next === 'CARD' && !billingValid) {
      toast.message('Completează datele de facturare pentru plata cu cardul.')
      setStep(2)
    } else {
      setStep(next === 'CARD' ? 3 : 2)
    }
  }

  const busy = finalize.isPending || Boolean(finalize.data && 'redirected' in finalize.data)

  const hint =
    step < lastStep && !canAdvance ? advanceHint(steps[step], participantCount, hasAccepted) : null
  const copy = stepCopy(steps[step], installments)
  const stepHeader = (
    <div>
      <h2 className="font-display text-lg font-semibold">{copy?.title ?? steps[step]}</h2>
      {copy && <p className="text-muted-foreground mt-1 text-sm">{copy.text}</p>}
    </div>
  )

  const body = (
    <>
      {step <= 1 && offering.perSession && (
        <CheckoutPackagePicker
          packages={offering.packages}
          coursePackages={offering.coursePackages}
          currency={offering.currency}
          value={choice}
          onChange={setChoice}
        />
      )}
      {step === 0 && (
        <section ref={participants} aria-labelledby="checkout-participants" className="space-y-3">
          {offering.perSession && (
            <h3 id="checkout-participants" className="text-sm font-semibold">
              {kind === 'CAMP' ? 'Participanți' : 'Copii'}
            </h3>
          )}
          {childrenLoading ? (
            <Skeleton className="h-20 rounded-xl" />
          ) : childrenFailed ? (
            <StatusView
              state="error"
              title="Nu am putut încărca lista de copii."
              onRetry={() => void refetchChildren()}
            />
          ) : children.length === 0 && !adult ? (
            <StatusView state="empty" title="Nu ai copii înregistrați. Adaugă unul mai jos." />
          ) : (
            <>
              {adult && (
                <CheckoutAdultRow
                  adult={adult}
                  includeSelf={selfSelected}
                  onToggle={setIncludeSelf}
                />
              )}
              {children.map((child) => (
                <CheckoutChildRow
                  key={child.id}
                  child={child}
                  verdict={verdictFor(child.id)}
                  checked={selected.includes(child.id)}
                  onToggle={(next) =>
                    setSelected((prev) =>
                      next ? [...prev, child.id] : prev.filter((c) => c !== child.id),
                    )
                  }
                />
              ))}
            </>
          )}

          {validationFailed && (
            <div className="border-destructive/40 bg-destructive/5 space-y-2 rounded-lg border p-3 text-sm">
              <p className="text-destructive">
                Nu am putut verifica eligibilitatea:{' '}
                {validationError instanceof Error ? validationError.message : 'încearcă din nou.'}
              </p>
              <Button type="button" variant="outline" size="sm" onClick={refreshOffer}>
                Reîncearcă
              </Button>
            </div>
          )}

          {validation && !capacityOk && (
            <p className="text-destructive text-sm">
              Locuri insuficiente: mai sunt {validation.capacity.available}, ai nevoie de{' '}
              {selected.filter((cid) => verdictFor(cid)?.severity !== 'warning').length +
                (selfSelected && adult?.severity !== 'warning' ? 1 : 0)}
              .
            </p>
          )}

          <AddChildInline onAdd={(v) => addChild.mutate(v)} pending={addChild.isPending} />
        </section>
      )}
      {step === 1 && (
        <section className={cn('space-y-5', installments && 'max-sm:space-y-1')}>
          <CheckoutPriceReview lines={summaryLines} total={pricesReady ? total : undefined} />

          {installments && pricesReady && (
            <DepositTermsPanel compact terms={offering.depositTerms} />
          )}
          <CheckoutRulesConsent
            withTerms={Boolean(installments && pricesReady && offering.depositTermsVersion)}
            kind={kind}
            title={offering.title}
            rules={offering.rules}
            checked={hasAccepted}
            onCheckedChange={(value) => {
              setAccepted(value)
              setAcceptedPrices(currentPrices ?? null)
            }}
          />
          {quote}
          {pricesReady && !isFree && !installments && (
            <CheckoutPaymentMethods {...paymentMethods} switchMethod={setMethod} />
          )}
        </section>
      )}
      {steps[step] === 'Facturare' && (
        <CheckoutBillingFields billing={billing} setBilling={setBilling} />
      )}
      {steps[step] === 'Plată' &&
        (installments ? (
          <>
            {quote}
            {pricesReady && <DepositTermsPanel compact terms={offering.depositTerms} />}
          </>
        ) : (
          <CheckoutPaymentStep
            summary={
              <CheckoutOrderSummary
                title={offering.title}
                kindLabel={KIND_LABEL[kind]}
                packageSize={offering.perSession ? choice.sessions : undefined}
                packageMonth={offering.perSession ? choice.month : undefined}
                packageDays={
                  offering.perSession ? choiceDays(offering.coursePackages, choice) : undefined
                }
                lines={summaryLines}
                total={pricesReady ? total : undefined}
              />
            }
            childCount={participantCount}
            total={pricesReady ? total : undefined}
            {...paymentMethods}
            switchMethod={switchMethod}
          />
        ))}
      {!validationFetching &&
        participantCount > 0 &&
        (!pricesReady || (accepted && !hasAccepted)) && (
          <CheckoutPriceIssue
            termsChanged={termsChanged}
            mixed={mixed && validationReady}
            pricesReady={pricesReady}
            onAction={() => {
              setStep(pricesReady ? 1 : 0)
              setAccepted(false)
              if (mixed && validationReady) {
                requestAnimationFrame(() =>
                  participants.current
                    ?.querySelector<HTMLInputElement>('input[data-deposit]:checked')
                    ?.focus(),
                )
              } else refreshOffer()
            }}
          />
        )}
    </>
  )

  const hintLine = hint ? (
    <p id="checkout-advance-hint" className="text-muted-foreground text-sm">
      {hint}
    </p>
  ) : null

  const depositReview = step === 1 && installments
  const primary =
    step < lastStep ? (
      <Button
        className={depositReview ? 'max-sm:flex-1' : 'w-full sm:w-auto'}
        size="lg"
        onClick={goNext}
        disabled={!canAdvance}
        aria-describedby={hint ? 'checkout-advance-hint' : undefined}
      >
        Continuă
        <ArrowRight aria-hidden="true" />
      </Button>
    ) : (
      <Button
        className="h-auto min-h-touch-target w-full whitespace-normal sm:w-auto"
        size="lg"
        onClick={() => finalize.mutate()}
        disabled={
          busy ||
          participantCount === 0 ||
          (!isFree && !selectedMethodAvailable) ||
          !validationReady ||
          !pricesReady ||
          !hasAccepted
        }
      >
        {busy && <Loader2 className="size-4 animate-spin" />}
        {busy
          ? (progress ?? 'Se procesează…')
          : !isFree && method === 'CARD' && !payment.android && pricesReady
            ? `Plătește ${formatRonOffer(total)} pe Stripe`
            : method === 'CASH' && total > 0
              ? 'Înscriere cu obligație de plată'
              : 'Finalizează'}
      </Button>
    )

  const back =
    step > 0 ? (
      <Button variant="ghost" size="lg" onClick={goBack} disabled={busy}>
        Înapoi
      </Button>
    ) : null

  return (
    <div className="mx-auto max-w-2xl pb-20 lg:pb-0">
      <CheckoutBack />
      <div className={cn('mt-2 space-y-6', step === 1 && installments && 'max-sm:space-y-2')}>
        <CheckoutHeading title={offering.title} label={KIND_LABEL[kind]} />
        <CheckoutSteps steps={steps} current={step} />
        <div className="bg-card rounded-xl border">
          <div
            className={cn(
              'space-y-6 p-5 sm:p-6',
              step === 1 && installments && 'max-sm:space-y-2 max-sm:p-3',
            )}
          >
            {stepHeader}
            {body}
          </div>
          <div
            className={cn(
              'space-y-3 border-t p-5 sm:px-6',
              depositReview &&
                'max-sm:bg-card max-sm:sticky max-sm:bottom-0 max-sm:z-20 max-sm:space-y-2 max-sm:rounded-b-xl max-sm:p-2 max-sm:pb-[max(0.5rem,env(safe-area-inset-bottom))]',
            )}
          >
            {hintLine}
            <div
              className={cn(
                'flex gap-2 sm:flex-row sm:items-center sm:justify-between',
                depositReview ? 'flex-wrap' : 'flex-col-reverse',
              )}
            >
              {back ?? <span className="hidden sm:block" />}
              {primary}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
