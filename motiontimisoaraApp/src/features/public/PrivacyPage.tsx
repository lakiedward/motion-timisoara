import { useEffect } from 'react'
import { LegalPage } from './legal/LegalPage'
import { GDPR_SECTIONS } from './privacy/gdpr-sections'
import { LOCATION_SECTIONS } from './privacy/location-sections'

export default function PrivacyPage() {
  useEffect(() => {
    const id = window.location.hash.slice(1)
    if (id === 'alerte-browser' || id === 'opozitie-notificari') {
      document.getElementById(id)?.scrollIntoView()
    }
  }, [])
  return (
    <LegalPage
      title="Confidențialitate"
      intro="Ce date folosește Motion România, de ce, cine le vede, cât timp le păstrăm și ce drepturi ai, inclusiv pentru funcția „Locația antrenorului”."
      version="1.5"
      updated="17 decembrie 2026"
      sections={[...GDPR_SECTIONS, ...LOCATION_SECTIONS]}
      introSurfaceKey="manual:section:titlu:c4dd45e2-2ea9-411d-b99a-ab791e595ab7"
    />
  )
}
