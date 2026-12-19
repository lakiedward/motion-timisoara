import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import PrivacyPage from '../PrivacyPage'

function renderPage() {
  return render(
    <MemoryRouter>
      <PrivacyPage />
    </MemoryRouter>,
  )
}

const sectionIds = [
  'operator',
  'date-colectate',
  'scop-si-temei',
  'datele-copiilor',
  'furnizori-si-control',
  'durata-pastrarii',
  'drepturile-tale',
  'centru-notificari',
  'opozitie-notificari',
  'cookie-uri',
  'ce-se-partajeaza',
  'cine-poate-vedea-pozitia',
  'cat-timp-raman-datele',
]

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  window.history.replaceState(null, '', '/')
})

it.each([
  ['#centru-notificari', ['centru-notificari']],
  ['#opozitie-notificari', ['opozitie-notificari']],
  ['', []],
  ['#sectiune-inexistenta', []],
])('un link cu „%s” deschide pagina la secțiunea lui', (hash, opened) => {
  window.history.replaceState(null, '', `/confidentialitate${hash}`)
  const scrolled = vi.fn()
  Element.prototype.scrollIntoView = scrolled
  renderPage()
  expect(scrolled.mock.contexts.map((section) => (section as Element).id)).toEqual(opened)
})

describe('PrivacyPage', () => {
  it('shows the legal header with version and update date', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Confidențialitate' })).toBeInTheDocument()
    expect(
      screen.getByText(/Versiunea 1\.4 · ultima actualizare: 16 decembrie 2026/),
    ).toBeInTheDocument()
  })

  it('links every section from the table of contents in order', () => {
    renderPage()
    const toc = screen.getByRole('navigation', { name: 'Cuprins' })
    const hrefs = Array.from(toc.querySelectorAll('a')).map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual(sectionIds.map((id) => `#${id}`))
    for (const id of sectionIds) expect(document.getElementById(id)).not.toBeNull()
  })

  it('shows the operator company data and the privacy email', () => {
    renderPage()
    const operator = document.getElementById('operator')!
    const expected: Record<string, string> = {
      Denumire: 'TITUS CLUB SWIM&FUN S.R.L.',
      CUI: '49252540',
      'Nr. Registrul Comerțului': 'J35/4752/2023',
      Sediu: 'Str. Arieș nr. 2, sat Ghiroda, comuna Ghiroda, județul Timiș',
      'Email pentru date personale': 'office@motionromania.ro',
    }
    for (const [label, value] of Object.entries(expected)) {
      expect(within(operator).getByText(label).parentElement).toHaveTextContent(value)
    }
    expect(within(operator).queryByText('De completat')).not.toBeInTheDocument()
  })

  it('states a legal basis for each purpose, including health data and photos', () => {
    renderPage()
    const text = document.getElementById('scop-si-temei')!.textContent
    for (const basis of [
      'art. 6 alin. 1 lit. b',
      'art. 6 alin. 1 lit. c',
      'art. 9 alin. 2 lit. a',
      'art. 6 alin. 1 lit. a',
      'art. 6 alin. 1 lit. f',
    ]) {
      expect(text).toContain(basis)
    }
  })

  it('names the Google Play publisher and keeps the operator as controller', () => {
    renderPage()
    const text = document.getElementById('operator')!.textContent
    expect(text).toContain('publicată în Google Play de Romcad Design Inc. (New York, SUA)')
    expect(text).toContain('în numele operatorului de mai sus')
  })

  it('explains parental consent for children', () => {
    renderPage()
    const text = document.getElementById('datele-copiilor')!.textContent
    expect(text).toContain('Părintele creează profilul copilului')
    expect(text).toContain('16 ani')
  })

  it('names every data processor the app uses and the transfer safeguards', () => {
    renderPage()
    const section = document.getElementById('furnizori-si-control')!
    for (const name of [
      'Supabase',
      'Stripe',
      'Google',
      'Netlify',
      'CARTO',
      'OpenStreetMap',
      'Photon',
      'clauzele contractuale standard',
    ]) {
      expect(section.textContent).toContain(name)
    }
  })

  it('lists the rights, the contact routes and the ANSPDCP complaint', () => {
    renderPage()
    const rights = document.getElementById('drepturile-tale')!
    expect(within(rights).getByRole('link', { name: 'pagina de contact' })).toHaveAttribute(
      'href',
      '/contact',
    )
    expect(within(rights).getByRole('link', { name: 'office@motionromania.ro' })).toHaveAttribute(
      'href',
      'mailto:office@motionromania.ro',
    )
    expect(within(rights).getByRole('link', { name: 'dataprotection.ro' })).toHaveAttribute(
      'href',
      'https://www.dataprotection.ro',
    )
    expect(rights.textContent).toContain('ANSPDCP')
  })

  it('lists the access rules for courses, camps and stopping', () => {
    renderPage()
    const items = document.getElementById('cine-poate-vedea-pozitia')!.querySelectorAll('li')
    expect(Array.from(items).map((li) => li.querySelector('strong')?.textContent)).toEqual([
      'La cursuri:',
      'În tabără:',
      'Cum oprești:',
    ])
  })

  it('marks the header and the tracked sections with their Team Tracker surface keys', () => {
    const { container } = renderPage()
    const keys = Array.from(container.querySelectorAll('[data-section]')).map(
      (el) => el.getAttribute('data-section')?.split(':')[2],
    )
    expect(keys).toEqual([
      'titlu',
      'cine-raspunde-de-datele-tale',
      'ce-date-colectam',
      'de-ce-le-folosim-si-pe-ce-temei',
      'datele-copiilor',
      'furnizori-si-control',
      'cat-timp-pastram-datele',
      'drepturile-tale',
      'cookie-uri-si-stocare-locala',
      'ce-se-partajeaza',
      'cine-poate-vedea-pozitia',
      'cat-timp-raman-datele',
    ])
  })
})

describe('PrivacyPage v1.4', () => {
  it('explains the notification history and the objection, without web alerts', () => {
    renderPage()
    expect(document.getElementById('opozitie-notificari')).toHaveTextContent(
      'Dreptul tău la opoziție',
    )
    expect(document.getElementById('opozitie-notificari')).toHaveTextContent(
      'Dacă te răzgândești, scrie-ne la aceeași adresă. După reluare, notificările șterse nu mai apar.',
    )
    expect(document.getElementById('opozitie-notificari')).toHaveTextContent(
      'Dacă admitem integral opoziția, ștergem istoricul și oprim adăugarea de notificări în centru. Notificările din aplicația Android se opresc separat, din Profilul meu. Ca să respectăm opoziția și după o schimbare de rol, folosim o listă de excludere.',
    )
    expect(document.getElementById('centru-notificari')).toHaveTextContent(
      'ca antrenor, actualizări despre înscrieri, retrageri și păreri, iar dacă deții un club, și despre schimbările din echipa lui',
    )
    expect(document.getElementById('centru-notificari')).toHaveTextContent(
      'Dacă ești antrenor sau club și ai conectat un asistent AI, el vede lista doar dacă îi permiți separat accesul.',
    )
    expect(document.body).toHaveTextContent(
      'Notificări în aplicația Android: doar după ce le permiți din aplicație și din setările telefonului.',
    )
    expect(document.body).toHaveTextContent(
      'Google: conectarea cu contul Google, dacă o alegi, și notificările din aplicația Android.',
    )
    expect(document.body).not.toHaveTextContent('iPhone')
    expect(document.getElementById('opozitie-notificari')).toHaveTextContent(
      'Păstrăm acest identificator pentru a ne îndeplini obligația legală de a respecta opoziția ta (art. 6 alin. 1 lit. c și art. 21 din GDPR).',
    )
    expect(document.getElementById('centru-notificari')).toHaveTextContent(
      '30 de zile de la creare',
    )
    expect(document.getElementById('alerte-browser')).not.toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/alertele (din|în) browser|alertele web/i)
  })
  it('describes the separate health consent, AI assistants and cookies', () => {
    renderPage()
    const purposes = document.getElementById('scop-si-temei')!
    expect(purposes).toHaveTextContent('doar dacă bifezi acordul separat din profilul copilului')
    const children = document.getElementById('datele-copiilor')!
    expect(children).toHaveTextContent('Nu vede datele de sănătate, contactele de urgență')
    const providers = document.getElementById('furnizori-si-control')!
    expect(providers).toHaveTextContent('OpenAI:')
    expect(providers).toHaveTextContent('Asistentul AI ales de tine:')
    expect(document.body).toHaveTextContent(
      'Dacă legătura cu asistentul încetează sau este înlocuită, permisiunea veche nu mai funcționează.',
    )
    expect(document.body).toHaveTextContent(
      'Ștergem permisiunile rămase fără o conectare valabilă la următoarea curățare, programată din oră în oră.',
    )
    expect(providers).toHaveTextContent('lista notificărilor din ultimele 30 de zile')
    expect(providers).toHaveTextContent(
      'Dacă ești antrenor și deții un club, lista include și notificările despre înscrierile și retragerile de la ofertele clubului și despre schimbările din echipa lui.',
    )
    expect(providers).not.toHaveTextContent(/alerte(le|lor)?\b/i)
    expect(providers).toHaveTextContent('fără textul notificărilor sau datele dispozitivului')
    expect(document.body).toHaveTextContent('jurnalul nu păstrează identificatorul notificării')
    expect(document.getElementById('cookie-uri')).toHaveTextContent(
      'Nu folosim cookie-uri de reclamă sau de statistică.',
    )
  })
})

it('spune cine vede părerile, cât le păstrăm și ce rămâne din marcarea prezenței', () => {
  renderPage()
  expect(document.getElementById('date-colectate')).toHaveTextContent(
    'Părerile nu sunt publice. Te rugăm să nu scrii în ele numele copilului sau date despre sănătate.',
  )
  expect(document.getElementById('datele-copiilor')).not.toHaveTextContent('Părerile despre')
  expect(document.getElementById('furnizori-si-control')).toHaveTextContent(
    'văd nota și răspunsurile, fără numele tău. Din ce scrii, un antrenor își poate da totuși seama cine ești.',
  )
  const kept = document.getElementById('durata-pastrarii')!
  expect(kept).toHaveTextContent(
    'Părerile despre tabere și cursuri: 24 de luni de la trimitere, apoi se șterg automat, la curățarea zilnică.',
  )
  expect(kept).toHaveTextContent(
    'Înregistrările tehnice ale marcării prezenței: 30 de zile, apoi se șterg automat, la curățarea zilnică.',
  )
  expect(kept).toHaveTextContent(
    'Prezența în sine rămâne în istoricul înscrierii. Înregistrările tehnice pot rămâne până la acest termen și după ce îți ștergi contul.',
  )
  expect(kept).toHaveTextContent(
    'După ștergerea contului pot rămâne, fără numele tău sau al copilului, înscrierile, prezența, sosirea și plecarea din tabără și rezultatele la concursuri. Din data nașterii copilului rămâne doar anul. La concursuri rămâne și vârsta de la înscriere, iar data nașterii adultului înscris se șterge.',
  )
  expect(kept).toHaveTextContent(
    'Dovada că ai acceptat termenii și regulamentul ofertei: oferta, înscrierile, metoda de plată, versiunea sau textul acceptat, data și ora.',
  )
  expect(kept).toHaveTextContent(
    'Nu are încă un termen automat de ștergere. Poți cere oricând să o ștergem; îți spunem dacă legea sau o reclamație deschisă ne obligă să o păstrăm.',
  )
  expect(kept).toHaveTextContent(
    'Mesajele din formularul de contact: numele, emailul, subiectul și mesajul scrise de tine. Nu sunt legate de cont, deci rămân și după ștergerea lui.',
  )
  expect(kept).toHaveTextContent(
    'Jurnalele de autentificare: cel mult 7 zile, pentru securitate. Pot conține emailul, data și tipul acțiunii, de exemplu conectarea sau schimbarea parolei. Se șterg automat la termen, și dacă ți-ai șters contul între timp.',
  )
  expect(kept).toHaveTextContent(
    'Copiile de siguranță și celelalte jurnale tehnice ale furnizorilor au propriile termene de păstrare, așa că datele șterse din cont dispar din ele mai târziu.',
  )
  expect(document.body).not.toHaveTextContent('nu conțin numele copilului.')
})

it('spune ce date ale cardului păstrăm și ce ajunge doar la Stripe', () => {
  renderPage()
  const kept = 'La plata cu cardul păstrăm marca și ultimele patru cifre ale cardului'
  expect(document.body).toHaveTextContent(
    `${kept}, ca să recunoaștem plata. Nu păstrăm numărul complet, data expirării sau codul CVC.`,
  )
  expect(document.body).toHaveTextContent(
    `${kept}. Nu păstrăm numărul complet, data expirării sau codul CVC.`,
  )
  expect(document.body).toHaveTextContent(
    'Numărul complet al cardului ajunge doar la Stripe. Stripe păstrează datele scrise în pagina lui de plată, de exemplu emailul, după regulile lui.',
  )
  expect(document.body).not.toHaveTextContent('Datele cardului ajung doar la Stripe')
})

it('distinge data nașterii colectată pe site de vârsta transmisă asistentului', () => {
  renderPage()
  expect(document.getElementById('date-colectate')).toHaveTextContent('nume, data nașterii')
  expect(document.body).not.toHaveTextContent('vârsta sau data nașterii')
  expect(document.body).toHaveTextContent('numele, vârsta și prezența')
})
