import { depositError } from '@/features/camps/deposit'
import { formatRon, ronToBani } from '@/lib/money'
export const kinds = { save_camp: 'Tabără', save_course: 'Curs', save_activity: 'Activitate' }
export type Tool = keyof typeof kinds
export const fields = {
  title: 'Titlu',
  schedule: 'Program',
  location: 'Locație',
  capacity: 'Locuri',
  price: 'Preț (lei)',
  percent: 'Avans (%)',
  description: 'Descriere',
  rules: 'Regulament',
}
export type Photo = { file: File; id: string }
export type Proposal = {
  tool: Tool
  args: Record<keyof typeof fields, string>
  photos: Photo[]
  pdf?: File
  consent: boolean
}
export function plan(tool: Tool, message: string, location: string): Proposal {
  const value = (pattern: RegExp) => message.match(pattern)?.[1] ?? ''
  return {
    tool,
    photos: [],
    consent: false,
    args: {
      title: '',
      schedule:
        value(
          /(?:^|\s)((?:(?:luni|mar[tț]i|miercuri|joi|vineri|s[âa]mb[ăa]t[ăa]|duminic[ăa])\s+)?(?:la\s+)?(?:ora\s+)?(?:[01]?\d|2[0-3]):[0-5]\d)\b/i,
        ) ||
        value(
          /(?:^|\s)((?:(?:luni|mar[tț]i|miercuri|joi|vineri|s[âa]mb[ăa]t[ăa]|duminic[ăa])\s+)?(?:la|ora)\s+(?:ora\s+)?(?:[01]?\d|2[0-3]))(?=\s*(?:[,;]|$|la\b))/i,
        ).replace(/\d+$/, (h) => h.padStart(2, '0') + ':00'),
      location:
        value(
          /(?:^|[\s,;])(?:locație:|la)\s+(?!ora\b|[0-9])([^,;\n]+?)(?=\s+(?:la\s+|ora\s+)?\d|[,;\n]|$)/i,
        ).trim() || location,
      capacity: value(/(\d+)\s*(?:de\s+)?locuri/i),
      price: value(/(?:^|[\s:])(\d+(?:\.\d{3})*(?:,\d{1,2})?)\s*lei/i)
        .replaceAll('.', '')
        .replace(',', '.'),
      percent: tool === 'save_camp' ? value(/avans\s*(\d+)\s*%/i) : '',
      description: kinds[tool] + ' cu exerciții progresive, adaptate nivelului grupei.',
      rules: 'Respectăm indicațiile antrenorului și folosim echipamentul recomandat.',
    },
  }
}
export function amounts({ price, percent }: Pick<Proposal['args'], 'price' | 'percent'>) {
  if (!/^\d{1,7}([.,]\d{1,2})?$/.test(price)) return ''
  const total = ronToBani(Number(price.replace(',', '.')))
  if (!percent) return formatRon(total)
  if (depositError({ depositMode: 'PERCENT', depositInput: percent }, [total])) return ''
  const advance = Math.round((total * Number(percent)) / 100)
  return 'Avans ' + formatRon(advance) + ' · Rest ' + formatRon(total - advance)
}
export function advanceProblem({ price, percent }: Proposal['args']) {
  if (!percent) return
  const rates = amounts({ price, percent: '' }) ? [ronToBani(Number(price.replace(',', '.')))] : []
  if (!rates.length && Number(percent) > 0 && /^\d{1,2}$/.test(percent.trim())) return
  return depositError({ depositMode: 'PERCENT', depositInput: percent }, rates)
}
export function missing({ args, photos, consent }: Proposal) {
  return [
    !args.title.trim() && 'titlul',
    !args.schedule.trim() && 'programul',
    !args.location.trim() && 'locația',
    !/^[1-9]\d*$/.test(args.capacity) && 'numărul de locuri',
    !amounts({ ...args, percent: '' }) && 'prețul',
    advanceProblem(args) && 'avansul',
    !photos.length && 'coperta',
    photos.length > 1 && !consent && 'acordul pentru galerie',
  ]
    .filter(Boolean)
    .join(', ')
}
export function valid(file: File, pdf: boolean) {
  return (
    file.size > 0 &&
    file.size <= (pdf ? 10 : 8) * 1024 * 1024 &&
    (pdf
      ? file.type === 'application/pdf' && /\.pdf$/i.test(file.name)
      : ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) &&
        /\.(jpe?g|png|webp)$/i.test(file.name))
  )
}
