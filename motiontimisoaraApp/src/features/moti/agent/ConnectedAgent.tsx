import { LeaveFormDialog } from '@/components/leave-form/LeaveFormDialog'
import { useRef, useState, useEffect, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { formatRon } from '@/lib/money'
import { matchesReadback, localClient, type Draft, type Preview, type Connection } from './local'
import { kinds } from './local-files'

import { z } from 'zod'
const offerRows = z.array(
  z
    .object({ id: z.uuid(), name: z.string().optional(), title: z.string().optional() })
    .passthrough()
    .refine((o) => !!o.title || !!o.name),
)
type Props = { connection: Connection; onProfileChange?: (role: string) => void }
export function ConnectedAgent({ connection, onProfileChange }: Props) {
  if (!import.meta.env.DEV || !['COACH', 'CLUB'].includes(connection.role)) return null
  return (
    <Conversation
      key={JSON.stringify([
        connection.userId,
        connection.accountId,
        connection.role,
        connection.activity?.id,
      ])}
      connection={connection}
      onProfileChange={onProfileChange}
    />
  )
}
function details(d: Draft) {
  const a = d.args
  const pending = a.pending as Record<string, unknown> | undefined
  const schedule = Array.isArray(a.schedule) ? a.schedule[0] : pending
  const day = ['', 'luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă', 'duminică'][
    Number(schedule?.weekday)
  ]
  const fee =
    typeof a.adultPrice === 'number'
      ? a.adultPrice
      : Array.isArray(a.adultPrice)
        ? a.adultPrice.reduce((s, p) => s + Number(p.amount), 0)
        : a.pricePerSession
  return [
    kinds[d.tool],
    a.title ?? a.name,
    day,
    schedule?.start,
    schedule?.end,
    pending?.location ?? a.locationText,
    a.activityDate,
    a.startTime,
    a.endTime,
    typeof a.capacity === 'number' ? String(a.capacity) + ' locuri' : null,
    typeof a.price === 'number' ? formatRon(a.price) : null,
    a.periodStart,
    a.periodEnd,
    typeof fee === 'number' && (a.currency === 'RON' || typeof a.adultPrice === 'number')
      ? formatRon(fee)
      : null,
    a.depositMode === 'PERCENT' ? String(a.depositValue) + '% avans' : null,
  ]
    .filter(Boolean)
    .join(' · ')
}
function Conversation({ connection, onProfileChange }: Props) {
  const [destination, ask] = useState('')
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const client = useMemo(() => localClient(connection), [connection])
  const [error, fail] = useState('')
  const storage = connection.storage
  const [usage, showUsage] = useState<Awaited<ReturnType<typeof client.usage>>>()
  const [preferred, remember] = useState<string | null>()
  const [offers, list] = useState<Draft[]>([])
  const [opened, open] = useState<Draft>()
  useEffect(() => {
    if (!storage) return
    let valid = true
    void Promise.all([client.memory('memory.get'), client.usage()])
      .then(([m, u]) => {
        if (valid) {
          remember(m.locationId)
          showUsage(u)
        }
      })
      .catch(() => {
        if (valid) fail('Nu pot încărca preferința și consumul.')
      })
    return () => {
      valid = false
    }
  }, [client, storage])
  const lock = useRef(false)
  const [busy, wait] = useState(false)
  const [message, type] = useState('')
  const [last, asked] = useState('')
  const [reply, say] = useState('')
  const [current, set] = useState<Draft>()
  const [choices, choose] = useState<Draft[]>([])
  const [ready, allow] = useState(false)
  const [hero, attach] = useState<File>()
  const [preview, review] = useState<Preview>()
  const [checking, verify] = useState(false)
  const [saved, read] = useState<Record<string, unknown> | undefined>(
    connection.activity ? { ...connection.activity, tool: 'save_activity' } : undefined,
  )

  async function run(action: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    wait(true)
    fail('')
    try {
      await action()
    } catch (e) {
      fail(
        e instanceof Error && e.message === 'Buget epuizat.'
          ? e.message
          : 'Operația nu a fost verificată. Reîncearcă.',
      )
    } finally {
      lock.current = false
      wait(false)
    }
  }
  async function cancel() {
    if (preview) {
      await client.cancel(preview.confirmationId)
      review(undefined)
    }
  }
  function select(d?: Draft) {
    if (!d || d.tool !== current?.tool || d.args.intent !== current?.args.intent) attach(undefined)
    set(d)
    choose([])
    allow(!!d && !('pending' in d.args))
  }
  async function talk() {
    allow(false)
    choose([])
    open(undefined)
    list([])
    await cancel()
    const answer = await client.plan(
      message.trim(),
      (current && hero && current.args.intent === 'create'
        ? { ...current, args: { ...current.args, heroFileId: await client.cover(current, hero) } }
        : current) ??
        (saved?.tool === 'save_activity'
          ? { tool: 'save_activity', args: { intent: 'update', id: saved.id } }
          : undefined),
    )
    if (storage)
      try {
        showUsage(await client.usage())
      } catch {
        showUsage(undefined)
        fail('Nu pot verifica acum consumul.')
      }
    asked(message)
    type('')
    const percentage = message.match(/(?:^|[^\d.,])(\d+)\s*%/)
    const invalidDeposit =
      answer.needsInput &&
      !answer.cancelled &&
      (/\bavans\w*/i.test(message) || current?.tool === 'save_camp') &&
      percentage &&
      (Number(percentage[1]) === 0 || Number(percentage[1]) > 99)
    say(invalidDeposit ? 'Alege un avans de 1–99% din prețul taberei.' : answer.reply)
    if (answer.draft || answer.cancelled || answer.drafts) read(undefined)
    if (answer.cancelled) {
      select()
      return
    }
    if (answer.drafts) {
      select()
      choose(answer.drafts)
      return
    }
    if (answer.draft) {
      const next = { ...answer.draft, args: { ...answer.draft.args } }
      delete next.args.heroFileId
      select(next)
      if (answer.needsInput) allow(false)
    }
  }
  async function confirm() {
    if (!preview) return
    if (!checking && !(Date.parse(preview.expiresAt) > Date.now())) {
      review(undefined)
      say('Confirmarea a expirat. Verifică din nou.')
      return
    }
    verify(true)
    const outcome = await client.confirm(preview.confirmationId)
    if (outcome.status === 'partial') {
      say('Salvarea așteaptă verificarea.')
      return
    }
    const r = outcome.result
    if (!matchesReadback(preview.draft, r)) throw Error()
    read({ ...r, tool: preview.draft.tool })
    review(undefined)
    verify(false)
    select()
    say('Ofertă recitită după salvare.')
  }
  return (
    <>
      {onProfileChange && (
        <>
          <header className="flex items-center justify-between">
            <h1 className="text-xl font-bold">Moti · Probă locală</h1>
            <select
              className="min-h-touch-target rounded-md border bg-background px-2"
              aria-label="Profil fictiv"
              value={connection.role}
              disabled={busy || checking}
              onChange={(e) => {
                const next = e.target.value
                if (next === connection.role) return
                if (message.trim() || current || choices.length || preview) ask(next)
                else onProfileChange(next)
              }}
            >
              <option value="CLUB">Club</option>
              <option value="COACH">Antrenor</option>
            </select>
          </header>
          <p>
            Începe cu exemplul de test
            {connection.role === 'COACH' ? ' după ce memorezi locația' : ''}. Alege coperta de test
            înainte de corecturi.
          </p>
          <LeaveFormDialog
            open={!!destination}
            onOpenChange={(open) => {
              if (!open) ask('')
            }}
            onLeave={() => {
              ask('')
              void run(async () => {
                await cancel()
                if (active.current) onProfileChange(destination)
              })
            }}
          />
        </>
      )}
      <section className="space-y-3 rounded-xl border p-3 text-sm">
        {storage && (
          <>
            <p className="text-muted-foreground">
              Bază locală · Profil, propuneri și costuri simulate. Coperta este temporară. Fără
              publicare.
            </p>
            {usage && (
              <p>
                Consum {usage.month} · {formatRon(usage.usedBani)} din {formatRon(usage.budgetBani)}{' '}
                · Rezervat {formatRon(usage.reservedBani)} · Facturat{' '}
                {formatRon(usage.billableBani)}
                {usage.blocked ? ' · Buget epuizat' : usage.warning ? ' · Aproape de limită' : ''}
              </p>
            )}
            {!preview && !current && !choices.length && (
              <>
                <p>
                  Locație preferată ·{' '}
                  {preferred === undefined
                    ? 'Indisponibilă'
                    : preferred === null
                      ? 'Niciuna'
                      : preferred === storage.location.id
                        ? storage.location.name
                        : 'Altă locație'}
                </p>
                <Button
                  disabled={busy || preferred === undefined}
                  variant="outline"
                  onClick={() =>
                    run(async () => {
                      const removing = preferred === storage.location.id
                      const result = await client.memory(
                        removing ? 'memory.delete' : 'memory.set',
                        removing ? undefined : storage.location.id,
                      )
                      remember(result.locationId)
                    })
                  }
                >
                  {preferred === storage.location.id
                    ? 'Uită locația'
                    : 'Memorează ' + storage.location.name}
                </Button>
                <Button
                  disabled={busy}
                  variant="outline"
                  onClick={() =>
                    run(async () => {
                      list([])
                      open(undefined)
                      const items = offerRows.parse(await storage.list())
                      list(
                        items.map((args) => ({
                          tool: args.title ? 'save_camp' : 'save_course',
                          args,
                        })),
                      )
                      if (!items.length) say('Nu sunt oferte salvate.')
                    })
                  }
                >
                  Oferte salvate
                </Button>
                {offers.map((o) => (
                  <Button
                    disabled={busy}
                    variant="outline"
                    key={String(o.args.id)}
                    onClick={() => open(o)}
                  >
                    Redeschide {String(o.args.title ?? o.args.name)}
                  </Button>
                ))}
                {opened && (
                  <p>
                    Din baza locală · {details(opened)}
                    {opened.args.locationId === storage.location.id
                      ? ' · ' + storage.location.name
                      : ''}
                  </p>
                )}
                {saved && (
                  <Button
                    disabled={busy || !!message}
                    onClick={() => {
                      read(undefined)
                      asked('')
                      say('')
                      open(undefined)
                      list([])
                    }}
                  >
                    Chat nou
                  </Button>
                )}
              </>
            )}
          </>
        )}
        {last && <p className="break-words rounded-lg bg-muted p-3">{last}</p>}
        <p role="status" className="whitespace-pre-wrap break-words">
          {reply || 'Ce vrei să pregătim?'}
        </p>
        {saved && (
          <strong>
            {saved.tool === 'save_activity'
              ? details({ tool: 'save_activity', args: saved })
              : String(saved.title ?? saved.name)}
          </strong>
        )}
        {current && <p className="break-words">{details(current)}</p>}
        {choices.map((d, i) => (
          <Button
            key={i}
            disabled={busy || !!message}
            variant="outline"
            className="h-auto min-h-touch-target w-full whitespace-normal"
            onClick={() => select(d)}
          >
            {i + 1}. {details(d)}
          </Button>
        ))}
        {!checking && (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (message.trim() && (!storage || (usage && !usage.blocked))) void run(talk)
            }}
          >
            {connection.example && !current && !choices.length && !preview && (
              <Button
                type="button"
                disabled={busy}
                className="w-full h-auto whitespace-normal"
                variant="outline"
                onClick={() => type(connection.example ?? '')}
              >
                {connection.example}
              </Button>
            )}
            <Textarea
              aria-label="Mesaj pentru Moti"
              placeholder="Vreau un curs de înot luni la 18"
              maxLength={4000}
              disabled={busy}
              value={message}
              onChange={(e) => type(e.target.value)}
            />
            <Button disabled={!message.trim() || busy || (!!storage && (!usage || usage.blocked))}>
              Trimite
            </Button>
          </form>
        )}
        {current?.args.intent === 'create' &&
          !preview &&
          (connection.example ? (
            <Button
              variant="outline"
              disabled={busy || !!hero}
              onClick={() =>
                attach(
                  new File([new Uint8Array([255, 216, 255, 1])], 'demo.jpg', {
                    type: 'image/jpeg',
                  }),
                )
              }
            >
              {hero ? 'Copertă de test aleasă' : 'Alege coperta de test'}
            </Button>
          ) : (
            <label className="block">
              Copertă {hero?.name}
              <Input
                key={current.tool}
                disabled={busy}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  attach(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
          ))}
        {current && ready && !preview && (
          <Button
            disabled={busy || !!message || (current.args.intent === 'create' && !hero)}
            onClick={() => run(async () => review(await client.prepare(current, hero)))}
          >
            Verifică oferta
          </Button>
        )}
        {preview && (
          <div className="space-y-2 break-words">
            <h2 className="font-semibold">{preview.summary}</h2>
            {preview.effects.map((effect, i) => (
              <p key={i}>{effect}</p>
            ))}
            <div className="flex flex-wrap gap-2">
              {!checking && (
                <Button variant="outline" disabled={busy} onClick={() => run(cancel)}>
                  Anulează
                </Button>
              )}
              <Button disabled={busy || !!message} onClick={() => run(confirm)}>
                {checking ? 'Reia verificarea' : 'Confirm salvarea'}
              </Button>
            </div>
          </div>
        )}
        {busy && <p>Verific…</p>}
        {error && <p role="alert">{error}</p>}
      </section>
    </>
  )
}
