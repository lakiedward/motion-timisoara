const PREA_MARE = 'Poza e prea mare și nu am putut-o micșora. Alege altă poză.'
const TIP_GRESIT = 'Formatul pozei nu e acceptat. Alege o poză JPG, PNG sau WebP.'
const GALERIE_PLINA = 'Galeria are deja 12 poze. Șterge una ca să adaugi alta.'
const GENERIC = 'Nu am putut urca poza. Verifică internetul și încearcă din nou.'

function campuri(eroare: unknown): string {
  if (!eroare || typeof eroare !== 'object') return String(eroare ?? '')
  const e = eroare as Record<string, unknown>
  return [e.message, e.hint, e.statusCode, e.status, e.error]
    .filter((v) => v !== undefined && v !== null)
    .map(String)
    .join(' ')
    .toLowerCase()
}

export function motivUrcareEsuata(eroare: unknown): string {
  const text = campuri(eroare)
  if (text.includes('gallery_full')) return GALERIE_PLINA
  if (text.includes('413') || text.includes('maximum allowed size') || text.includes('too large'))
    return PREA_MARE
  if (text.includes('415') || text.includes('mime type') || text.includes('not supported'))
    return TIP_GRESIT
  if (text.includes('poza trebuie să fie o imagine')) return 'Poza trebuie să fie o imagine.'
  return GENERIC
}
