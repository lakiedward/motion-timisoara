// Offline test process only. No listener. Synthetic identities and planner output.
import { createHandler } from './supabase/functions/moti-agent/handler.ts'
import { atomicOffers } from './supabase/functions/moti-agent/atomic.ts'
import { createInterpreter } from './supabase/functions/_shared/moti-agent/interpreter.ts'
import {
  prepareOperation,
  type OperationContext,
} from './supabase/functions/_shared/moti-agent/operations.ts'
import { bindFiles } from './supabase/functions/_shared/moti-agent/file-binding.ts'
import { openLocal, selectionRoute, localFiles } from './scripts/moti-local/store.ts'
import { createInterface } from 'node:readline'
import { stdin } from 'node:process'
const [container, role] = Deno.args
function check(value: unknown): asserts value {
  if (!value) throw Error('assertion failed')
}
check(/^motion-agent-[a-f0-9]{32}$/.test(container))
const quote = (s: string) => "'" + s.replaceAll("'", "''") + "'"
const json = (o: unknown) => quote(JSON.stringify(o)) + '::jsonb'
async function sql(q: string) {
  const result = await new Deno.Command('docker', {
    args: [
      'exec',
      container,
      'psql',
      '-XAtq',
      '-U',
      'supabase_admin',
      '-d',
      'agent_test',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      q,
    ],
  }).output()
  if (!result.success) throw Error(new TextDecoder().decode(result.stderr))
  return JSON.parse(new TextDecoder().decode(result.stdout).trim() || 'null')
}
const sport = crypto.randomUUID(),
  clubLoc = crypto.randomUUID(),
  loc = crypto.randomUUID(),
  coach = crypto.randomUUID(),
  club = crypto.randomUUID(),
  owner = crypto.randomUUID()
await sql(`begin;
set local session_replication_role=replica;
insert into auth.users(id,email) values ('${coach}','${coach}@local.test'),('${owner}','${owner}@local.test');
insert into public.profiles(id,email,name,role,enabled) values ('${coach}','${coach}@local.test','Test','COACH',true),('${owner}','${owner}@local.test','Test','CLUB',true);
insert into public.coach_profiles(id,user_id) values(gen_random_uuid(),'${coach}');
insert into public.clubs(id,name,owner_user_id,approved_at) values('${club}','Test','${owner}',now());
insert into public.locations(id,name,type,created_by_user_id,is_active) values('${loc}','Test','POOL','${coach}',true);
insert into public.club_coaches(club_id,coach_profile_id,is_head) select '${club}',id,false from public.coach_profiles where user_id='${coach}';
insert into public.locations(id,name,type,club_id,is_active) values('${clubLoc}','Club pool','POOL','${club}',true);
insert into public.sports(id,code,name) values('${sport}','${sport.slice(0, 8)}','Test');
insert into private.agent_budget values('${coach}',100,200),('${club}',100,200); commit;`)

check(role === 'COACH' || role === 'CLUB')
const camp = role === 'CLUB',
  userId = camp ? owner : coach,
  payer = camp ? club : coach
const pair = quote(userId) + ',' + quote(payer)
const db = openLocal(':memory:')
const actor = {
  userId,
  role,
  clubId: camp ? club : null,
  clubPending: false,
  now: () => new Date(),
} as unknown as OperationContext
const ctx = bindFiles(actor, localFiles(db, actor))
const select = selectionRoute(async () => actor, db)
const state = (op: string, data: unknown) =>
  sql('select public.moti_agent_state(' + pair + ',' + quote(op) + ',' + json(data) + ')')
const fee = [{ name: 'Tabără', amount: 150000 }]
const tool: 'save_camp' | 'save_course' = camp ? 'save_camp' : 'save_course'
const names = camp ? ['Vara', 'Munții'] : ['Înot', 'Bazin']
const prompt = camp
  ? 'Tabără 1500 lei adult și copil, avans 30%'
  : 'Curs 50 lei la locația preferată'
// Independent synthetic responses, keyed by test message, never by turn number.
const responses = new Map<string, unknown>([
  ['Nu o mai salva', { kind: 'cancel' }],
  ...(camp
    ? ([
        ['Avans între 20 și 30%', { kind: 'clarify', tool, field: 'percent' }],
        ['Mai bine avans 25%', { kind: 'patch', tool, changes: { percent: 25 } }],
      ] as const)
    : ([
        ['Între 15 și 20 lei', { kind: 'clarify', tool, field: 'price' }],
        ['Schimbă prețul la 15,50 lei', { kind: 'patch', tool, changes: { price: 1550 } }],
        ['Mai bine la 6 și un sfert seara', { kind: 'patch', tool, changes: { time: '18:15' } }],
      ] as const)),
])
const interpret = createInterpreter(role, async ({ message }) => responses.get(message))
const handler = createHandler({
  enabled: () => true,
  authenticate: async () => ({ role, userId, payer, state }),
  plan: async (input, meter) => {
    if (input.draft) return interpret(input)
    if (input.message !== prompt || (!camp && input.locationId !== loc))
      return {
        reply: 'Folosește exemplul de test și memorează locația pentru curs.',
        needsInput: true,
      }
    // Complete fixture records, independent of any display-only price or day.
    const drafts = names.map((name) => ({
      tool,
      args: camp
        ? {
            intent: 'create',
            title: name,
            periodStart: '2027-07-01',
            periodEnd: '2027-07-07',
            capacity: 30,
            currency: 'RON',
            depositMode: 'PERCENT',
            depositValue: 30,
            allowCash: true,
            agePrices: [{ ageFrom: 7, ageTo: 9, components: fee }],
            adultPrice: fee,
            rules: 'Respectăm natura.',
          }
        : {
            intent: 'create',
            name,
            currency: 'RON',
            sportId: sport,
            locationId: input.locationId,
            pricePerSession: 5000,
            schedule: [{ weekday: 2, start: '18:00', end: '19:00' }],
          },
    }))
    const reservation = await meter.reserve(1)
    await meter.settle(reservation, 1, true)
    return { reply: 'Alege o singură variantă de test.', drafts }
  },
  atomic: atomicOffers({
    revision: (_, d) => sql('select to_json(private.agent_revision(' + pair + ',' + json(d) + '))'),
    prepare: async (_, d) => {
      const prepared = await prepareOperation(ctx, d)
      return {
        ...prepared,
        effects: prepared.effects.map((effect) => {
          if (effect === 'Salvare în Motion') return 'Salvare în baza locală'
          if (effect === 'Oferta devine publică' || effect === 'Publică oferta')
            return 'Doar local, fără publicare.'
          return effect.replace(/^Fișier public:/, 'Fișier de test:')
        }),
      }
    },
    hero: async (_, d) => 'fixture/' + d.args.heroFileId + '.jpg',
    write: (_, id) => sql('select private.agent_write(' + pair + ',' + quote(id) + ')'),
    verify: (_, id) => sql('select private.agent_verify(' + pair + ',' + quote(id) + ')'),
  }),
})
const emit = (data: unknown) => console.log(JSON.stringify(data))
emit({ userId, role, prompt, locationId: camp ? clubLoc : loc })
for await (const line of createInterface({ input: stdin })) {
  try {
    const { action, body } = JSON.parse(line)
    if (action === 'read') {
      const filter = camp ? 'club_id' : 'coach_id'
      const query = camp
        ? 'select id,title,capacity,period_start as "periodStart",period_end as "periodEnd",(select amount from public.camp_adult_prices where camp_id=camps.id) as "adultPrice",deposit_value as "depositValue", deposit_mode as "depositMode", (select json_agg(json_build_object(\'ageFrom\',age_from,\'ageTo\',age_to,\'components\',components) order by display_order) from public.camp_age_prices where camp_id=camps.id) as "agePrices" from public.camps'
        : 'select id,name,price_per_session as price,location_id as "locationId", (select count(*) from public.course_occurrences where course_id=courses.id) as sessions,recurrence_rule::json as rule from public.courses'
      const records = await sql(
        "select coalesce(json_agg(r),'[]') from (" +
          query +
          ' where ' +
          filter +
          '=' +
          quote(payer) +
          ') r',
      )
      if (!camp)
        for (const row of records) {
          row.schedule = Object.entries(row.rule.daySchedules).map(([weekday, times]) => ({
            weekday: Number(weekday),
            ...(times as object),
          }))
          delete row.rule
        }
      emit(records)
      continue
    }
    let res
    if (action === 'select') {
      const form = new FormData()
      const { file, ...fields } = body
      for (const [k, v] of Object.entries(fields)) form.set(k, String(v))
      form.set('file', new File([new Uint8Array(file.bytes)], file.name, { type: file.type }))
      res = await select(
        new Request('http://localhost/moti-agent/files', { method: 'POST', body: form }),
      )
    } else
      res = await handler(
        new Request('http://localhost/moti-agent', { method: 'POST', body: JSON.stringify(body) }),
      )
    emit({ status: res.status, data: await res.json() })
  } catch (e) {
    console.error(e)
    emit({ status: 500, data: { ok: false } })
  }
}
db.close()
