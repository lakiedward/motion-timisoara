import { useState } from 'react'
import { Agent } from './Agent'

export function Pilot() {
  const [role, setRole] = useState('CLUB')
  return (
    <main className="mx-auto max-w-lg space-y-3 p-4 text-sm">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Moti Agent</h1>
        <select
          className="h-touch-target rounded-md border bg-background px-2"
          aria-label="Profil fictiv"
          value={role}
          onChange={(e) => setRole(e.target.value)}
        >
          <option value="CLUB">Club</option>
          <option value="COACH">Antrenor</option>
        </select>
      </header>
      <p className="text-muted-foreground">
        Simulare locală · Fără publicare sau costuri. Ofertele se pierd la reîncărcare sau
        schimbarea profilului.
      </p>
      <Agent key={role} user="demo" account={role} role={role} />
    </main>
  )
}
