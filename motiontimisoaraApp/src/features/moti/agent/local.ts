import { z } from 'zod'
import { valid } from './local-files'
const draft = z.object({
  tool: z.enum(['save_camp', 'save_course', 'save_activity']),
  args: z.record(z.string(), z.unknown()),
})
const plan = z.object({
  reply: z.string(),
  cancelled: z.boolean().optional(),
  needsInput: z.boolean().optional(),
  draft: draft.optional(),
  drafts: z.array(draft).min(2).max(4).optional(),
})
const preview = z.object({
  draft,
  confirmationId: z.uuid(),
  expiresAt: z.string(),
  summary: z.string(),
  effects: z.array(z.string()),
  version: z.string(),
})
const outcome = z.object({
  status: z.enum(['partial', 'succeeded']),
  result: z.object({ id: z.uuid() }).passthrough(),
})
export type Draft = z.infer<typeof draft>
export type Preview = z.infer<typeof preview>
export type Connection = {
  example?: string
  accountId: string
  storage?: { location: { id: string; name: string }; list: () => Promise<unknown> }
  activity?: { id: string; name: string }
  userId: string
  role: string
  handler: (req: Request) => Promise<Response>
  selectFile: (body: FormData) => Promise<Response>
}
async function unwrap(res: Response) {
  const body = await res.json()
  if (!res.ok || body.ok !== true)
    throw Error(body.error?.code === 'LIMIT' ? 'Buget epuizat.' : 'Nu am putut verifica operația.')
  return body.data
}
const selectionIds = new WeakMap<File, string>()
export function localClient({ accountId, handler, selectFile }: Connection) {
  const send = async (action: string, data: object) =>
    unwrap(
      await handler(
        new Request('http://localhost/moti-agent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, accountId, requestId: crypto.randomUUID(), ...data }),
        }),
      ),
    )
  async function cover(input: Draft, hero?: File) {
    const args = input.args
    if (!hero || !valid(hero, false) || 'id' in args) throw Error('Verifică oferta și coperta.')
    const body = new FormData()
    const requestId = selectionIds.get(hero) ?? crypto.randomUUID()
    selectionIds.set(hero, requestId)
    body.set('requestId', requestId)
    body.set('accountId', accountId)
    body.set('purpose', 'hero')
    body.set(
      'table',
      { save_camp: 'camps', save_course: 'courses', save_activity: 'activities' }[input.tool],
    )
    body.set('file', hero)
    const ref = z
      .object({ fileId: z.uuid(), expiresAt: z.number() })
      .parse(await unwrap(await selectFile(body)))
    if (ref.expiresAt <= Date.now()) throw Error('Coperta a expirat.')
    return ref.fileId
  }
  return {
    cover,
    usage: async () =>
      z
        .object({
          month: z.string(),
          usedBani: z.int().nonnegative(),
          reservedBani: z.int().nonnegative(),
          billableBani: z.int().nonnegative(),
          budgetBani: z.int().nonnegative(),
          warning: z.boolean(),
          blocked: z.boolean(),
        })
        .parse(await send('usage', {})),
    memory: async (action: 'memory.get' | 'memory.set' | 'memory.delete', locationId?: string) =>
      z
        .object({ locationId: z.uuid().nullable() })
        .parse(await send(action, locationId ? { locationId } : {})),
    plan: async (message: string, current?: Draft) =>
      plan.parse(await send('plan', { message, draft: current })),
    cancel: (confirmationId: string) => send('cancel', { confirmationId }),
    prepare: async (input: Draft, hero?: File) => {
      const args = { ...input.args }
      if (input.tool === 'save_activity' && args.intent === 'update') activityPatch.parse(args)
      if ('pending' in args) throw Error('Lipsesc detalii.')
      if (args.intent === 'create') {
        args.heroFileId = await cover(input, hero)
      } else if (args.intent !== 'update' || !z.uuid().safeParse(args.id).success)
        throw Error('Țintă invalidă.')
      return preview.parse(await send('prepare', { draft: { tool: input.tool, args } }))
    },
    confirm: async (confirmationId: string) =>
      outcome.parse(await send('confirm', { confirmationId })),
  }
}
const activityPatch = z
  .strictObject({
    intent: z.literal('update'),
    id: z.uuid(),
    name: z.string().trim().min(1).optional(),
    activityDate: z.iso.date().optional(),
    startTime: z.iso.time({ precision: -1 }).optional(),
    endTime: z.iso.time({ precision: -1 }).optional(),
    locationId: z.uuid().optional(),
    capacity: z.int().positive().optional(),
    price: z.int().nonnegative().optional(),
  })
  .refine((a) => Object.keys(a).length > 2)
export function matchesReadback(d: Draft, result: Record<string, unknown>) {
  const a = d.args
  if (a.intent === 'update' && a.id !== result.id) return false
  if (d.tool === 'save_activity') {
    return (
      typeof result.name === 'string' &&
      ['name', 'activityDate', 'startTime', 'endTime', 'locationId', 'capacity', 'price'].every(
        (k) => !(k in a) || a[k] === result[k],
      )
    )
  }
  const name = a.title ?? a.name
  return !!name && name === (result.title ?? result.name)
}
