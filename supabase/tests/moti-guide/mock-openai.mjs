import { createServer } from 'node:http'

const port = Number(process.argv[2] ?? process.env.MOTI_MOCK_PORT ?? 18431)
const stats = { requests: 0, rejected: 0, outcomes: {} }

const plain = (text) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

function shapeError(body) {
  if (body.model !== 'gpt-6-luna') return 'model'
  if (body.store !== false) return 'store'
  if (body.reasoning?.effort !== 'none') return 'reasoning'
  if (body.text?.format?.type !== 'json_schema' || body.text.format.strict !== true) return 'format'
  if (Object.keys(body).sort().join(',') !== 'input,instructions,max_output_tokens,model,reasoning,store,text') return 'keys'
  let input
  try {
    input = JSON.parse(body.input)
  } catch {
    return 'input'
  }
  if (Object.keys(input).sort().join(',') !== 'guides,question,screen') return 'input keys'
  for (const guide of input.guides) {
    if (Object.keys(guide).sort().join(',') !== 'id,onScreen,phrases,title') return 'guide keys'
  }
  return null
}

function choose(input) {
  const question = plain(input.question)
  if (question.includes('mock-clarify')) return { status: 'clarify', guideId: '' }
  if (question.includes('mock-foreign')) return { status: 'match', guideId: 'not-in-catalog' }
  const words = new Set(question.split(/[^a-z0-9]+/).filter((word) => word.length > 3))
  let best = null
  let bestScore = 0
  for (const guide of input.guides) {
    const texts = [guide.title, ...guide.phrases].map(plain)
    let score = texts.some((text) => question.includes(text)) ? 100 : 0
    for (const text of texts) {
      for (const word of text.split(/[^a-z0-9]+/)) if (words.has(word)) score += 1
    }
    if (guide.onScreen) score += 0.5
    if (score > bestScore) {
      best = guide
      bestScore = score
    }
  }
  return best && bestScore >= 1 ? { status: 'match', guideId: best.id } : { status: 'none', guideId: '' }
}

const server = createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/stats') return send(res, 200, stats)
  if (req.method !== 'POST' || req.url !== '/v1/responses') return send(res, 404, { error: 'not found' })
  const chunks = []
  req.on('data', (chunk) => chunks.push(chunk))
  req.on('end', async () => {
    stats.requests += 1
    const raw = Buffer.concat(chunks)
    if (!/^Bearer \S+$/.test(req.headers.authorization ?? '')) {
      stats.rejected += 1
      return send(res, 401, { error: 'missing key' })
    }
    let body
    try {
      body = JSON.parse(raw.toString('utf8'))
    } catch {
      stats.rejected += 1
      return send(res, 400, { error: 'json' })
    }
    const problem = shapeError(body)
    if (problem) {
      stats.rejected += 1
      return send(res, 400, { error: problem })
    }
    const input = JSON.parse(body.input)
    const question = plain(input.question)
    const count = (outcome) => {
      stats.outcomes[outcome] = (stats.outcomes[outcome] ?? 0) + 1
    }
    if (question.includes('mock-500')) {
      count('500')
      return send(res, 500, { error: 'server' })
    }
    if (question.includes('mock-429')) {
      count('429')
      return send(res, 429, { error: 'rate' })
    }
    if (question.includes('mock-wait')) {
      count('wait')
      await new Promise((resolve) => setTimeout(resolve, 5000))
    }
    if (question.includes('mock-slow')) {
      count('slow')
      await new Promise((resolve) => setTimeout(resolve, 15000))
    }
    const choice = choose(input)
    count(choice.status)
    if (question.includes('mock-huge')) {
      return send(res, 200, {
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(choice) }] }],
        usage: { input_tokens: 10000000, output_tokens: 12 },
      })
    }
    send(res, 200, {
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(choice) }] }],
      usage: { input_tokens: Math.ceil(raw.length / 4), input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 }, output_tokens: 12 },
    })
  })
})

server.listen(port, '0.0.0.0', () => console.log(`mock Responses API on http://127.0.0.1:${port}/v1`))
