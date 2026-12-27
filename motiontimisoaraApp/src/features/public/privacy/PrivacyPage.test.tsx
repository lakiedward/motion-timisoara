import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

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
  'cookie-uri',
  'ce-se-partajeaza',
  'cine-poate-vedea-pozitia',
  'cat-timp-raman-datele',
]

describe('PrivacyPage', () => {
  it('shows the legal header with version and update date', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Confidențialitate' })).toBeInTheDocument()
    expect(
      screen.getByText(/Versiunea 1\.4\.6 · ultima actualizare: 24 decembrie 2026/),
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
  it('lists everything the browser keeps and for how long', () => {
    renderPage()
    expect(document.getElementById('cookie-uri')).toHaveTextContent(
      'În browser păstrăm doar ce e necesar ca site-ul să funcționeze: sesiunea de autentificare, tema aleasă (luminoasă sau întunecată), identificatorul pentru notificări, dacă le-ai permis, iar pentru antrenori și ecranul ales, codul de invitație, valabil 10 minute, și scanările de prezență. Scanările netrimise rămân până se trimit. Cele confirmate se șterg la ieșirea din cont sau la prima deschidere în altă zi, iar cele respinse după cel mult 30 de zile, la prima deschidere. De aceea',
    )
  })

  it('says when a child profile can be deleted from the account', () => {
    renderPage()
    const kept = document.getElementById('durata-pastrarii')!
    expect(kept).toHaveTextContent(
      'Un profil de copil îl poți șterge din cont dacă nu are plăți, plăți cu cardul începute, restituiri, prezență, sosire la tabără sau rezultate la concursuri. Dacă are, scrie-ne din pagina de contact ca să îi ștergem datele personale; îți răspundem în cel mult o lună. Contul întreg îl ștergi din Profilul meu, cu pașii de pe pagina de ștergere a contului.',
    )
    expect(kept).toHaveTextContent(
      'cât timp e valabil acordul tău. Îl poți retrage oricând din profilul copilului, iar atunci le ștergem imediat. Le ștergem și când se șterge profilul copilului sau contul.',
    )
    expect(kept).not.toHaveTextContent('șterge oricând')
  })

  it('describes the separate health consent, AI assistants and cookies', () => {
    renderPage()
    const purposes = document.getElementById('scop-si-temei')!
    expect(purposes).toHaveTextContent('doar dacă bifezi acordul separat din profilul copilului')
    const children = document.getElementById('datele-copiilor')!
    expect(children).toHaveTextContent('Nu vede datele de sănătate, contactele de urgență')
    const providers = document.getElementById('furnizori-si-control')!
    expect(providers).toHaveTextContent(
      'OpenAI: este furnizorul funcțiilor cu inteligență artificială ale asistentului Moti. Acum aceste funcții sunt oprite: mesajele scrise în Moti sunt prelucrate de Motion și nu ajung la OpenAI. Dacă le pornim din nou, actualizăm înainte această politică. Întrebările trimise înainte de oprire pot fi păstrate de OpenAI pentru securitate, de regulă cel mult 30 de zile, sau mai mult dacă legea o cere ori pentru a preveni un abuz.',
    )
    expect(providers).toHaveTextContent(
      'Printre ei sunt OpenAI, Resend și, dacă îi conectezi, furnizorul asistentului AI ales.',
    )
    expect(document.body).not.toHaveTextContent(/GPT-6 Luna|store: false|Zero Data Retention/)
    expect(providers).toHaveTextContent('moti-covers')
    expect(providers).toHaveTextContent('Ce vede publicul.')
    expect(document.getElementById('date-colectate')).toHaveTextContent(
      'Asistentul Moti (pentru antrenori și cluburi): mesajul scris, ecranul pe care ești și, când pregătești o ofertă, detaliile ei. Nu includem intenționat textul conversației în baza de date sau în jurnalele aplicației',
    )
    expect(document.getElementById('durata-pastrarii')).toHaveTextContent(
      '24 de ore de la emiterea rezumatului complet',
    )
    expect(document.getElementById('durata-pastrarii')).toHaveTextContent(
      '25 de ore de la încărcare',
    )
    expect(document.getElementById('durata-pastrarii')).toHaveTextContent('100 de zile')
    expect(providers).toHaveTextContent('Asistentul AI ales de tine:')
    expect(providers).toHaveTextContent(
      'Acum asistenții conectați nu pot vedea sau modifica notificările tale. Dacă pornim această funcție, actualizăm înainte această politică.',
    )
    expect(document.body).not.toHaveTextContent(
      /Accesul asistenților AI la notificări|Accesul la notificări|identificatorul notificării/,
    )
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
    'Poți cere oricând să le ștergem. Dacă trebuie să păstrăm ceva pentru lege, o înscriere activă sau plătită, o participare, o reclamație ori o restituire deschisă, îți spunem de ce și până când sau când verificăm din nou.',
  )
  expect(kept).toHaveTextContent(
    'Plăți și facturi: cât cere legislația contabilă și fiscală, chiar dacă ștergi contul. Pe plățile încasate, inclusiv cele restituite, rămân numele, emailul și adresa de facturare, dacă au fost completate.',
  )
  expect(kept).toHaveTextContent(
    'Dovada că ai acceptat termenii și regulamentul ofertei: oferta, înscrierile, metoda de plată, versiunea sau textul acceptat, data și ora.',
  )
  expect(kept).toHaveTextContent(
    'Nu are încă un termen automat de ștergere. Poți cere oricând să o ștergem. O ștergem dacă înscrierea nu mai este activă, nu s-a plătit nimic, nu a existat participare și nu există o reclamație, o restituire sau o plată cu cardul deschisă. Altfel, îți spunem de ce o păstrăm și până când.',
  )
  expect(kept).toHaveTextContent(
    'Mesajele din formularul de contact: numele, emailul, subiectul și mesajul scrise de tine. Nu sunt legate de cont, deci rămân și după ștergerea lui.',
  )
  expect(kept).toHaveTextContent(
    'Plăți cu cardul începute sau eșuate, din care nu s-a încasat nimic: dacă ștergi contul, cerem oprirea plății la Stripe și păstrăm înregistrarea ei și un cont golit, fără numele și emailul tău, ca să putem recunoaște și restitui banii dacă se încasează totuși. Nu au încă un termen automat de ștergere. Poți cere oricând să le ștergem. Verificăm întâi dacă plata s-a închis la Stripe, dacă s-au încasat bani și dacă există o factură, o restituire sau o contestație deschisă, apoi îți spunem ce am șters, ce păstrăm și de ce.',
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
