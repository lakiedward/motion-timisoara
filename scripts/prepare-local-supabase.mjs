import { createHash, X509Certificate } from 'node:crypto'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const historicalBodies = [
  ['00072_competition_registrations.sql', 'can_view_competition_registrations', '8e05b15a52e147fb15dfcf3bc45dad34'],
  ['00073_competition_podium.sql', 'can_edit_competition_podium', '03b55ae2ebb965bbd5b716dd6fd76453'],
  ['00073_competition_podium.sql', 'get_published_competition_podium', 'c47a0cdb7ba690a32a3fe20c48501aef'],
]

const normalizeNewlines = (text) => text.replaceAll('\r\n', '\n')

async function localDockerProxy() {
  if (process.platform !== 'linux') return null
  const dockerDirectory = process.env.DOCKER_CONFIG || join(homedir(), '.docker')
  const config = await readFile(join(dockerDirectory, 'config.json'), 'utf8').then(JSON.parse, (error) => {
    if (error.code === 'ENOENT') return {}
    throw error
  })
  const context = process.env.DOCKER_CONTEXT || config.currentContext || 'default'
  const proxy = config.proxies?.[process.env.DOCKER_HOST] ?? config.proxies?.default
  if (context !== 'default' || (!proxy?.httpProxy && !proxy?.httpsProxy)) return null

  const hosts = (proxy.noProxy ?? '').split(',').map((host) => host.trim()).filter(Boolean)
  return { ...proxy, noProxy: [...new Set([...hosts, 'localhost', '127.0.0.1', '::1', 'kong'])].join(',') }
}

async function prepare(destination) {
  const source = fileURLToPath(new URL('../supabase', import.meta.url))
  if (destination === source || destination.startsWith(source + sep)) {
    throw new Error('Choose a destination outside the source supabase directory.')
  }

  const migrations = new Map()
  for (const [filename, name, expectedHash] of historicalBodies) {
    const sql = migrations.get(filename) ?? await readFile(join(source, 'migrations', filename), 'utf8')
    const definition = new RegExp(
      String.raw`(\bCREATE (?:OR REPLACE )?FUNCTION public\.${name}\s*\([\s\S]*?\bAS\s+(\$\w*\$))([\s\S]*?)\2`,
      'i',
    )
    const match = definition.exec(sql)
    if (!match) throw new Error(`${filename} does not define ${name}.`)

    const body = normalizeNewlines(match[3]).replaceAll('\n', '\r\n')
    const hash = createHash('md5').update(body).digest('hex')
    if (hash !== expectedHash) throw new Error(`${name} differs from its recorded migration fingerprint.`)
    migrations.set(filename, sql.replace(definition, (_, prefix, delimiter) => prefix + body + delimiter))
  }

  const project = join(destination, 'supabase')
  const projectConfig = await readFile(join(source, 'config.toml'), 'utf8')
  let config = projectConfig.replace(/^project_id\s*=.*$/m, 'project_id = "motion-local-e2e"')
  if (config === projectConfig) throw new Error('Could not set the isolated local project ID.')

  const caFile = process.env.MOTION_SUPABASE_CA_CERT || process.env.CODEX_PROXY_CERT
  let bundle
  const edgeCert = join(project, 'functions', 'local-proxy-ca.crt')
  if (caFile) {
    const pem = await readFile(caFile, 'utf8')
    const certs = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? []
    if (!certs.length) throw new Error('The local Edge trust bundle must contain PEM certificates.')
    bundle = certs.map((cert) => new X509Certificate(cert).toString()).join('')
    config += `\n[edge_runtime.secrets]\nDENO_TLS_CA_STORE = "mozilla,system"\nSSL_CERT_FILE = ${JSON.stringify(edgeCert.split(sep).join('/'))}\n`
  }

  const dockerProxy = await localDockerProxy()
  const dockerDirectory = join(destination, '.docker')
  await mkdir(destination)
  try {
    await writeFile(join(destination, '.gitignore'), '*\n')
    await mkdir(project)
    for (const name of ['migrations', 'functions', 'seed']) {
      await cp(join(source, name), join(project, name), {
        recursive: true,
        filter: (path) => !/^\.env(?:\.|$)/.test(basename(path)),
      })
    }
    for (const [filename, sql] of migrations) {
      await writeFile(join(project, 'migrations', filename), sql)
    }
    if (bundle) await writeFile(edgeCert, bundle)
    if (dockerProxy) {
      await mkdir(dockerDirectory, { mode: 0o700 })
      await writeFile(join(dockerDirectory, 'config.json'), JSON.stringify({ proxies: { default: dockerProxy } }), { mode: 0o600 })
    }
    await writeFile(join(project, 'config.toml'), config)
  } catch (error) {
    await rm(destination, { recursive: true, force: true })
    throw error
  }

  console.log(`Prepared isolated Supabase project in ${destination}`)
  console.log('Start it with npx --yes supabase@2.122.1 start --workdir <new-directory>.')
  if (dockerProxy) console.log(`Set DOCKER_CONFIG to ${dockerDirectory} when running the local Supabase CLI.`)
}

const [, , target, ...extra] = process.argv
if (!target || extra.length) {
  console.error('Usage: npm run supabase:prepare-local -- <new-directory>')
  process.exitCode = 1
} else {
  try {
    await prepare(resolve(target))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
