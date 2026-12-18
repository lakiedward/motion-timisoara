// Loopback only. No filesystem route, no proxy, no production credentials.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { resolve } from 'node:path'
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
const container = process.env.MOTI_CONTAINER
if (!/^motion-agent-[a-f0-9]{32}$/.test(container)) throw Error('Missing isolated DB')
const { output } = await build({
  configFile: false,
  envFile: false,
  plugins: [react(), tailwind()],
  resolve: { alias: { '@': resolve('src') } },
  define: { 'import.meta.env.DEV': 'true' },
  build: { write: false, rollupOptions: { input: resolve('scripts/moti-db.web.tsx') } },
})
const js = output.find((f) => f.isEntry).code
const css = output.find((f) => f.fileName.endsWith('.css')).source
const html =
  '<!doctype html><html lang="ro"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Moti · Bază izolată</title><link rel="stylesheet" href="/pilot.css"><div id="root"></div><script type="module" src="/pilot.js"></script></html>'
async function connect(role) {
  const child = spawn(
    process.env.MOTI_DENO,
    [
      'run',
      '--cached-only',
      '--no-lock',
      '--node-modules-dir=none',
      '--allow-run=docker',
      process.env.MOTI_DRIVER,
      container,
      role,
    ],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  )
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const next = async () => JSON.parse((await lines.next()).value)
  const profile = await next()
  let queue = Promise.resolve()
  return {
    profile,
    call(action, body) {
      const task = queue.then(() => {
        child.stdin.write(JSON.stringify({ action, body }) + '\n')
        return next()
      })
      queue = task.catch(() => {})
      return task
    },
    stop: () => child.stdin.end(),
  }
}
const sessions = new Map()
for (const role of ['CLUB', 'COACH']) sessions.set(role, await connect(role))
const port = Number(process.env.MOTI_LOCAL_PORT ?? 3047)
const host = '127.0.0.1:' + port
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  )
  const send = (status, value, type = 'application/json') => {
    res.writeHead(status, { 'Content-Type': type + '; charset=utf-8' })
    res.end(type === 'application/json' ? JSON.stringify(value) : value)
  }
  try {
    if (req.headers.host !== host) return send(403, null)
    if (req.method === 'GET') {
      if (req.url === '/') return send(200, html, 'text/html')
      if (req.url === '/pilot.js') return send(200, js, 'text/javascript')
      if (req.url === '/pilot.css') return send(200, css, 'text/css')
      return send(404, null)
    }
    if (
      req.method !== 'POST' ||
      req.headers.origin !== 'http://' + host ||
      req.headers['content-type'] !== 'application/json'
    )
      return send(403, null)
    let text = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      text += chunk
      if (text.length > 100000) return send(413, null)
    }
    const { role, body } = JSON.parse(text)
    const session = sessions.get(role)
    if (!session) return send(400, null)
    if (req.url === '/session') return send(200, session.profile)
    if (req.url === '/read') return send(200, await session.call('read'))
    if (!['/handle', '/select'].includes(req.url) || body.accountId !== session.profile.userId)
      return send(403, null)
    const { status, data } = await session.call(req.url.slice(1), body)
    send(status, data)
  } catch {
    send(500, { ok: false })
  }
})
server.listen(port, '127.0.0.1', () => console.log('http://' + host + '/'))
function stop() {
  process.stdin.pause()
  server.close()
  for (const session of sessions.values()) session.stop()
}
setTimeout(stop, 15 * 60 * 1000).unref()
process.stdin.once('data', stop)
