import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const migrations = join(here, '../../migrations')
const out = process.argv[2]
if (!out) throw new Error('Scrie folderul în care se salvează pachetul.')
const read = (path) => readFileSync(path, 'utf8').replace(/\r/g, '').trimEnd()
const names = readdirSync(migrations).filter((name) => /^0019[4-8]_.*\.sql$/.test(name)).sort()
if (names.length !== 5) throw new Error(`Aștept cinci migrații, am găsit ${names.length}.`)

const history = `DO $history$
DECLARE
    v_name TEXT;
    v_step INTEGER := 0;
BEGIN
    FOREACH v_name IN ARRAY ARRAY[${names.map((name) => `'${name.slice(6, -4)}'`).join(', ')}] LOOP
        INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
        VALUES (to_char(now() AT TIME ZONE 'UTC' + make_interval(secs => v_step), 'YYYYMMDDHH24MISS'), v_name,
            ARRAY['supabase/releases/notification-history']);
        v_step := v_step + 1;
    END LOOP;
END;
$history$;`

const parts = names.map((name) => `-- ${name}\n${read(join(migrations, name))}`)
const files = {
  'pause.sql': read(join(here, 'pause.sql')),
  'package.sql': ['BEGIN;', read(join(here, 'guard.sql')), ...parts, history, 'COMMIT;'].join('\n\n'),
  'resume.sql': read(join(here, 'resume.sql')),
  ...Object.fromEntries(
    ['rollback-00199.sql', 'rollback-00194-00198.sql', 'rollback-00193.sql'].map((name) => [name, read(join(here, name))]),
  ),
}
mkdirSync(out, { recursive: true })
for (const [name, text] of Object.entries(files)) {
  writeFileSync(join(out, name), `${text}\n`)
  console.log(createHash('sha256').update(`${text}\n`).digest('hex'), name)
}
