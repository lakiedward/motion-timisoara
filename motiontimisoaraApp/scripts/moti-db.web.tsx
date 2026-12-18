import '@/index.css'
import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { ConnectedAgent } from '@/features/moti/agent/ConnectedAgent'
import type { Connection } from '@/features/moti/agent/local'

async function connect(role: string) {
  const post = (path: string, body?: unknown) =>
    fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, body }),
    })
  const { userId, locationId, prompt } = await (await post('/session')).json()
  const connection: Connection = {
    example: prompt,
    accountId: userId,
    userId,
    role,
    handler: async (req) => post('/handle', await req.json()),
    storage: {
      location: { id: locationId, name: role === 'CLUB' ? 'Club pool' : 'Test' },
      list: async () => (await post('/read')).json(),
    },
    selectFile: async (form) => {
      const file = form.get('file') as File
      if (file.size > 20000) throw Error('Test only')
      return post('/select', {
        ...Object.fromEntries(form),
        file: {
          bytes: [...new Uint8Array(await file.arrayBuffer())],
          name: file.name,
          type: file.type,
        },
      })
    },
  }
  return { connection, prompt }
}
export function Pilot() {
  const [role, setRole] = useState('CLUB')
  const [data, set] = useState<Awaited<ReturnType<typeof connect>>>()
  const [error, fail] = useState(false)
  useEffect(() => {
    let active = true
    connect(role)
      .then((result) => {
        if (active) set(result)
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
    }
  }, [role])
  return (
    <main className="mx-auto max-w-lg space-y-3 p-4 text-sm">
      {error && <p role="alert">Serverul local nu răspunde.</p>}
      {data && (
        <ConnectedAgent
          connection={data.connection}
          onProfileChange={(next) => {
            set(undefined)
            fail(false)
            setRole(next)
          }}
        />
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<Pilot />)
