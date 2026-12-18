import { LeaveFormDialog } from '@/components/leave-form/LeaveFormDialog'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { formatRon } from '@/lib/money'
import { Files } from './Files'
import {
  advanceProblem,
  amounts,
  fields,
  kinds,
  missing,
  plan,
  type Proposal,
  type Tool,
} from './proposal'

type Props = { user: string; account: string; role: string }
const locations = ['Sala Centrală', 'Bazinul Municipal']
type Item = { id: string; draft: Proposal }
type Confirmation = { item: Item; remove: boolean; expiresAt: number }
export function Agent(props: Props) {
  if (!['COACH', 'CLUB'].includes(props.role) || !props.user || !props.account) return null
  return <Session key={JSON.stringify(props)} {...props} />
}
function Session({ user, account }: Props) {
  const key = JSON.stringify(['moti-pilot', user, account])
  const [preferred, prefer] = useState(
    () => locations.find((l) => l === localStorage.getItem(key)) ?? '',
  )
  const [location, choose] = useState(preferred)
  const [items, save] = useState<Item[]>([])
  const [message, type] = useState('')
  const [request, ask] = useState('')
  const [active, set] = useState<Item>()
  const [review, prepare] = useState<Confirmation>()
  const [leaving, leave] = useState(false)
  const [notice, say] = useState('')
  const month = new Date().toISOString().slice(0, 7)
  const usageKey = key + month
  const [usedBani, meter] = useState(() => Number(sessionStorage.getItem(usageKey)))
  const budgetBani = 100
  const blocked = usedBani >= budgetBani
  const draft = active?.draft
  function reset() {
    leave(false)
    set(undefined)
    prepare(undefined)
    type('')
    ask('')
    say('')
  }
  function consume() {
    sessionStorage.setItem(usageKey, String(usedBani + 10))
    meter(usedBani + 10)
  }
  function start(tool: Tool) {
    if (blocked) return
    reset()
    ask(message.trim() || kinds[tool])
    set({ id: crypto.randomUUID(), draft: plan(tool, message, preferred) })
    consume()
  }
  function confirm() {
    if (!review) return
    prepare(undefined)
    if (Date.now() >= review.expiresAt) {
      say('Confirmarea a expirat. Verifică din nou.')
      return
    }
    const rest = items.filter((i) => i.id !== review.item.id)
    save(review.remove ? rest : [review.item, ...rest])
    reset()
    say(
      review.remove ? 'Am șters oferta locală.' : 'Am salvat local. Poți verifica oferta mai jos.',
    )
  }
  function followUp() {
    if (!active || blocked) return
    const match = message.match(/^(titlu|program|locație|locuri|preț|avans)\s*:\s*(.+)$/i)
    const names: Record<string, keyof Proposal['args']> = {
      titlu: 'title',
      program: 'schedule',
      locație: 'location',
      locuri: 'capacity',
      preț: 'price',
      avans: 'percent',
    }
    if (
      !match ||
      !match[2].trim() ||
      (match[1].toLowerCase() === 'avans' && active.draft.tool !== 'save_camp')
    ) {
      say('Scrie un câmp și valoarea lui, de exemplu „Titlu: Înot”.')
      return
    }
    set({
      ...active,
      draft: {
        ...active.draft,
        args: { ...active.draft.args, [names[match[1].toLowerCase()]]: match[2].trim() },
      },
    })
    ask(message)
    type('')
    say('Am actualizat propunerea.')
    consume()
  }
  const shown = review?.item.draft ?? draft
  const problem = shown?.tool === 'save_camp' ? advanceProblem(shown.args) : undefined
  const editing = items.some((i) => i.id === active?.id)
  return (
    <>
      <div className="flex items-center justify-between gap-2 rounded-lg bg-muted px-3">
        <span>
          Simulare · {month}
          <br />
          <strong>
            {formatRon(usedBani)} din {formatRon(budgetBani)}
          </strong>
        </span>
        <LeaveFormDialog open={leaving} onOpenChange={leave} onLeave={reset} />
        <Button
          variant="outline"
          onClick={() =>
            message.trim() || (active && !items.includes(active)) ? leave(true) : reset()
          }
        >
          Chat nou
        </Button>
      </div>
      {usedBani >= 80 && (
        <p role="status">
          {blocked
            ? 'Buget epuizat. Propunerile noi sunt oprite.'
            : 'Ai folosit cel puțin 80% din buget.'}
        </p>
      )}
      {!shown && (
        <>
          <details>
            <summary className="min-h-touch-target cursor-pointer py-3">
              Locație memorată · {preferred || 'Niciuna'}
            </summary>
            <select
              aria-label="Preferință locație"
              className="h-touch-target w-full rounded-md border bg-background"
              value={location}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Alege locația</option>
              {locations.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
            <p className="mt-2 text-muted-foreground">
              Locația rămâne în acest browser pentru profilul ales, inclusiv după reîncărcare. O
              folosim la ofertele noi. „Uită locația” șterge preferința și lasă ofertele existente
              neschimbate.
            </p>
            <div className="flex gap-2 py-2">
              <Button
                disabled={!location || location === preferred}
                onClick={() => {
                  localStorage.setItem(key, location)
                  prefer(location)
                }}
              >
                Memorează
              </Button>
              {preferred && (
                <Button
                  variant="outline"
                  onClick={() => {
                    localStorage.removeItem(key)
                    prefer('')
                    choose('')
                  }}
                >
                  Uită locația
                </Button>
              )}
            </div>
          </details>
          <section className="space-y-3 rounded-xl border p-3">
            <label className="block font-medium">
              Ce pregătim?
              <Textarea
                value={message}
                onChange={(e) => type(e.target.value)}
                placeholder="30 de locuri, 1.500 lei, avans 30%"
              />
            </label>
            <p>Alege tipul pentru o propunere · 0,10 lei simulați</p>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(kinds) as Tool[]).map((t) => (
                <Button className="px-1" key={t} disabled={blocked} onClick={() => start(t)}>
                  {kinds[t]}
                </Button>
              ))}
            </div>
          </section>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {shown && (
        <section className="space-y-3 rounded-xl border p-3">
          {request && (
            <p
              className="ml-6 max-h-24 overflow-y-auto break-words rounded-lg bg-muted p-3"
              tabIndex={0}
            >
              {request}
            </p>
          )}
          <h2 className="text-lg font-semibold">
            {review
              ? review.remove
                ? 'Ștergi oferta locală?'
                : editing
                  ? 'Înlocuiești oferta locală?'
                  : 'Creezi o ofertă locală?'
              : 'Propunere · ' + kinds[shown.tool]}
          </h2>
          {review ? (
            <>
              <p>
                {kinds[shown.tool]} ·{' '}
                {review.remove
                  ? 'Elimini toate detaliile și fișierele din simulare.'
                  : 'Salvezi aceste detalii și fișiere doar în această filă.'}
              </p>
              <dl>
                {Object.entries(shown.args).map(
                  ([k, v]) =>
                    v && (
                      <div key={k} className="border-b py-1">
                        <dt className="text-muted-foreground">
                          {fields[k as keyof Proposal['args']]}
                        </dt>
                        <dd className="break-words">
                          {v.length > 100 || v.includes('\n') ? (
                            <details>
                              <summary className="min-h-touch-target cursor-pointer py-3">
                                Vezi tot · {fields[k as keyof Proposal['args']]}
                              </summary>
                              <p
                                tabIndex={0}
                                className="max-h-40 overflow-y-auto whitespace-pre-wrap"
                              >
                                {v}
                              </p>
                            </details>
                          ) : (
                            v
                          )}
                        </dd>
                      </div>
                    ),
                )}
              </dl>
              <strong>{amounts(shown.args)}</strong>
              <Files draft={shown} />
              <div className="sticky bottom-0 flex flex-wrap gap-2 bg-background py-2">
                <Button variant="outline" onClick={() => prepare(undefined)}>
                  Anulează
                </Button>
                <Button
                  variant={review.remove ? 'destructive' : 'default'}
                  onClick={(e) => {
                    if (e.detail < 2) confirm()
                  }}
                >
                  {review.remove ? 'Confirm ștergerea' : 'Confirm salvarea'}
                </Button>
              </div>
            </>
          ) : (
            active && (
              <>
                <p role="status">
                  {missing(shown)
                    ? 'Mai am nevoie de ' + missing(shown) + '.'
                    : 'Verifică datele înainte de salvare.'}
                </p>
                <div className="flex gap-2">
                  <Input
                    aria-label="Mesaj nou"
                    placeholder="Program: luni la 18"
                    value={message}
                    onChange={(e) => type(e.target.value)}
                  />
                  <Button disabled={blocked || !message.trim()} onClick={followUp}>
                    Aplică · 0,10
                  </Button>
                </div>
                <strong className="block">{amounts(shown.args)}</strong>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(fields) as (keyof Proposal['args'])[]).map((k) => {
                    if (k === 'percent' && shown.tool !== 'save_camp') return null
                    const large = k === 'description' || k === 'rules'
                    const Control = large ? Textarea : Input
                    return (
                      <label
                        key={k}
                        className={k === 'capacity' || k === 'price' ? 'min-w-0' : 'col-span-2'}
                      >
                        {fields[k]}
                        <Control
                          className={large ? 'h-20 min-h-20' : undefined}
                          aria-label={fields[k]}
                          aria-invalid={k === 'percent' && !!problem}
                          aria-describedby={
                            k === 'percent' && problem ? 'moti-percent-error' : undefined
                          }
                          maxLength={k === 'rules' ? 8000 : undefined}
                          value={shown.args[k]}
                          onChange={(e) =>
                            set({
                              ...active,
                              draft: { ...shown, args: { ...shown.args, [k]: e.target.value } },
                            })
                          }
                        />{' '}
                        {k === 'percent' && problem && (
                          <span
                            id="moti-percent-error"
                            role="alert"
                            className="block text-destructive"
                          >
                            {problem}
                          </span>
                        )}
                      </label>
                    )
                  })}
                </div>
                <Files draft={shown} change={(d) => set({ ...active, draft: d })} />
                <div className="sticky bottom-0 bg-background py-2">
                  <Button
                    className="w-full"
                    disabled={!!missing(shown)}
                    onClick={() => {
                      say('')
                      prepare({ item: active, remove: false, expiresAt: Date.now() + 60000 })
                    }}
                  >
                    Verifică oferta
                  </Button>
                </div>
              </>
            )
          )}
        </section>
      )}
      {!shown && items.length > 0 && (
        <section>
          <h2 className="font-semibold">Oferte locale</h2>
          {items.map((i) => (
            <div key={i.id} className="flex items-center gap-2 border-b py-2">
              <span className="min-w-0 flex-1 truncate">{i.draft.args.title}</span>
              <Button
                variant="outline"
                onClick={() => {
                  reset()
                  set(i)
                }}
              >
                Editează
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  reset()
                  prepare({ item: i, remove: true, expiresAt: Date.now() + 60000 })
                }}
              >
                Șterge
              </Button>
            </div>
          ))}
        </section>
      )}
    </>
  )
}
