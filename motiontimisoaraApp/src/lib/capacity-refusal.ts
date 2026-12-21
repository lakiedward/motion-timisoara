export function capacityRefusal(error: unknown): string | null {
  const refusal = error as { hint?: unknown; message?: unknown } | null
  if (refusal?.hint !== 'capacity_below_enrolled') return null
  return typeof refusal.message === 'string' && refusal.message.trim()
    ? refusal.message
    : 'Numărul total de locuri nu poate fi mai mic decât numărul de înscriși.'
}
