export const HEALTH_FIELDS = ['allergies', 'medical_notes', 'dietary_restrictions'] as const

export const HEALTH_COPY = {
  consentLabel:
    'Sunt de acord ca datele de sănătate ale copilului (alergii, afecțiuni și medicație, restricții alimentare) să fie păstrate în Motion România și văzute de antrenorii și cluburile la care îl înscriu, doar cât timp e înscris, ca să-l țină în siguranță.',
  consentNote: 'Pot retrage acordul oricând; atunci datele se șterg.',
  details: 'Detalii',
  detailsHref: '/confidentialitate#datele-copiilor',
  disabledHint:
    'Bifează acordul ca să completezi datele de sănătate. Poți să le spui și direct antrenorului.',
  givenOn: (date: string | null) => (date ? `Acord dat pe ${date}.` : 'Acord dat.'),
  withdraw: 'Retrage acordul',
  withdrawTitle: 'Retragi acordul pentru datele de sănătate?',
  withdrawText:
    'Datele de sănătate ale copilului se șterg acum și antrenorii nu le mai văd. Continui?',
  withdrawAction: 'Retrage și șterge',
  withdrawn: 'Acord retras. Datele de sănătate au fost șterse.',
  withdrawFailed: 'Nu am putut retrage acordul. Încearcă din nou.',
  pending: (name: string) =>
    `Avem salvate date de sănătate pentru ${name}. Ca antrenorii să le vadă în continuare, avem nevoie de acordul tău.`,
  pendingGive: 'Dau acordul',
  pendingGiveTitle: 'Acord pentru datele de sănătate',
  pendingGiven: 'Acord dat. Datele de sănătate sunt din nou în profilul copilului.',
  pendingDelete: 'Șterge datele',
  pendingDeleteTitle: (name: string) => `Ștergi datele de sănătate salvate pentru ${name}?`,
  pendingDeleteText: 'Datele se șterg definitiv.',
  pendingDeleted: 'Datele de sănătate au fost șterse.',
  failed: 'Nu am putut salva alegerea. Încearcă din nou.',
  childSavedHealthFailed:
    'Copilul a fost adăugat, dar datele de sănătate nu s-au salvat. Încearcă din nou.',
  consentSavedDataFailed: 'Acordul a fost salvat, dar celelalte date nu. Încearcă din nou.',
  pendingChecking: 'Se verifică datele de sănătate…',
  pendingCheckFailed: 'Nu am putut verifica datele de sănătate.',
  organizerEmpty: 'Părintele nu a adăugat date de sănătate în aplicație.',
}

export function consentDate(at: string | null | undefined) {
  if (!at) return null
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('ro-RO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Europe/Bucharest',
  }).format(date)
}
