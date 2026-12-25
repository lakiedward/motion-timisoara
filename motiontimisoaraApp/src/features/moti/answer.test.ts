import { describe, expect, test, vi } from 'vitest'

import { missingCapability } from '../../../../supabase/functions/_shared/moti/catalog'
import { answerWith, type MotiAnswer } from './answer'
import { matchLocally } from './match'
import { visibleGuides } from '../../../../supabase/functions/_shared/moti/catalog'

const club = { role: 'CLUB', platform: 'web', screen: 'dashboard' } as const
const coach = { role: 'COACH', platform: 'web', screen: 'dashboard' } as const

function ids(answer: MotiAnswer) {
  if (answer.kind === 'guide') return [answer.guide.id]
  if (answer.kind === 'choices') return answer.guides.map((g) => g.id)
  return []
}

describe.each([coach, club])('camp-rules offline $role', (context) => {
  test.each([
    'Cum adaug regulamentul taberei?',
    'Pot pune și text și fișier la regulamentul taberei?',
    'Ce acceptă părintele dacă schimb regulamentul taberei?',
    'Cum înlocuiesc fișierul cu regulamentul taberei?',
    'Pot crea tabăra fără regulament?',
    'Se acceptă regulamentul și la o tabără gratuită?',
    'Pot scrie doar text pentru regulamentul taberei?',
    'Cum șterg regulamentul taberei?',
  ])('%s', async (question) => {
    const ask = vi.fn(async () => ({ status: 'unavailable' as const }))
    const answer = await answerWith(question, context, ask)
    expect(answer.kind).toBe('guide')
    expect(ids(answer)).toEqual([context.role.toLowerCase() + '.camp-rules'])
    expect(ask).not.toHaveBeenCalled()
  })
})

describe('features Motion does not have', () => {
  test.each([
    'cum trimit SMS la toti parintii',
    'pot trimite un sms grupei de mâine?',
    'cum scriu pe WhatsApp la parinti',
    'Mesaj pe WhatsApp la părinți',
    'Cum postez un anunț fără WhatsApp? Cum trimit SMS părinților?',
    'cum trimit un SMS de confirmare după înscriere?',
    'cum trimit un anunț fără email, dar prin WhatsApp?',
    'cum dau un anunt pe Messenger',
    'trimit pe Telegram anuntul',
    'cum export lista de copii in Excel',
    'vreau un CSV cu prezența',
    'pot exporta incasarile?',
  ])('%s is answered as missing, without a guide and without the server', async (question) => {
    const ask = vi.fn(async () => ({ status: 'match' as const, guideId: 'club.announcement-new' }))
    const answer = await answerWith(question, club, ask)
    expect(answer.kind).toBe('none')
    expect(answer.kind === 'none' && answer.missing).toBeTruthy()
    expect(ask).not.toHaveBeenCalled()
  })

  test.each([
    'cum trimit un anunt la parinti',
    'printez codul de la intrare',
    'unde vad smsul de confirmare al platii cu cardul',
    'Unde văd confirmarea SMS a plății cu cardul?',
    'Unde văd notificarea SMS pentru plata cu cardul?',
    'Unde văd mesajul de confirmare pe WhatsApp?',
    'Cum creez un curs fără să-l export în Excel?',
    'Cum postez un anunț în aplicație, nu prin WhatsApp?',
    'Cum verific dacă am primit un mesaj de confirmare a plății cu cardul prin SMS?',
    'Văd o notificare pe WhatsApp despre plată?',
    'Cum trimit un anunț în aplicație? Unde văd SMS-ul de confirmare a plății cu cardul?',
  ])('%s is not a missing feature unless it names one', (question) => {
    expect(missingCapability(question)).toBeUndefined()
  })

  test.each([
    ['CLUB', 'Unde văd SMS-ul de confirmare a plății cu cardul?', 'club.card-payments'],
    ['CLUB', 'Cum postez un anunț în aplicație, fără WhatsApp?', 'club.announcement-new'],
    ['CLUB', 'Cum postez un anunț în aplicație, nu prin WhatsApp?', 'club.announcement-new'],
    [
      'CLUB',
      'Cum verific dacă am primit un mesaj de confirmare a plății cu cardul prin SMS?',
      'club.card-payments',
    ],
    [
      'COACH',
      'Cum verific dacă am primit un mesaj de confirmare a plății cu cardul prin SMS?',
      'coach.card-payments',
    ],
    ['COACH', 'Cum tipăresc codul de la intrare fără Excel?', 'coach.entrance-code'],
    ['COACH', 'Unde văd SMS-ul de confirmare a plății cu cardul?', 'coach.card-payments'],
  ] as const)(
    '%s: a channel that is only mentioned (%s) keeps the real guide',
    async (role, question, id) => {
      const ask = vi.fn(async () => ({ status: 'unavailable' as const }))
      const answer = await answerWith(question, { ...club, role }, ask)
      expect(ids(answer)).toEqual([id])
    },
  )
})

describe.each([coach, club])('camp deposits $role', (context) => {
  test.each([
    ['Cum cer avans la tabără?', 'camp-deposit'],
    ['Cum confirm avansul cash?', 'camp-installments'],
    ['Cum confirm restul de plată?', 'camp-installments'],
    ['Cum confirm plata cash?', 'cash-confirm'],
    ['Copilul gratuit plătește avans?', 'camp-deposit'],
    ['Cum pun avans procentual pentru adult?', 'camp-deposit'],
    ['Cum dezactivez avansul la tabără?', 'camp-deposit'],
    ['Cum confirm plata integrală cash?', 'cash-confirm'],
    ['Cum văd restul de achitat la tabără?', 'camp-installments'],
    ['Cum setez un avans fix?', 'camp-deposit'],
    ['Cum confirm diferența?', 'camp-installments'],
    [
      'Pentru a relua plata cu cardul, debifează participanții cu avans. Îi poți înscrie separat.',
      'camp-deposit',
    ],
    ['Cum modific selecția pentru a relua plata cu cardul la tabăra cu avans?', 'camp-deposit'],
  ])('%s', async (question, key) => {
    const ask = vi.fn(async () => ({ status: 'unavailable' as const }))
    const answer = await answerWith(question, context, ask)
    expect(ids(answer)).toEqual([context.role.toLowerCase() + '.' + key])
    expect(ask).not.toHaveBeenCalled()
  })
})

describe('vague questions', () => {
  test.each(['poze', 'plăți', 'galerie', 'locatie', 'poze poze', 'Plăți? plăți!'])(
    'one word (%s) is never answered locally with certainty',
    (question) => {
      for (const role of ['COACH', 'CLUB'] as const) {
        expect(matchLocally(question, visibleGuides(role, 'web')).kind).not.toBe('match')
      }
    },
  )

  test('Luna asks for clarification even with no local choices', async () => {
    const answer = await answerWith('nu merge', coach, async () => ({ status: 'clarify' }))
    expect(answer).toEqual({ kind: 'choices', guides: [], reason: 'vague' })
  })

  test('a vague word follows Luna instead of guessing', async () => {
    const answer = await answerWith('poze', club, async () => ({ status: 'clarify' }))
    expect(answer.kind).toBe('choices')
    expect(answer.kind === 'choices' && answer.reason).toBe('vague')
  })

  test.each([
    ['COACH', 'cum îmi schimb poza de profil', 'coach.profile'],
    ['CLUB', 'Unde pun pozele de la antrenament în galerie?', 'club.course-gallery'],
    ['CLUB', 'Cum creez un curs și îl dau unui antrenor?', 'club.course-new'],
    ['COACH', 'unde e codul de la intrare', 'coach.entrance-code'],
  ] as const)('%s: a clear question (%s) is still answered locally', async (role, question, id) => {
    const ask = vi.fn(async () => ({ status: 'unavailable' as const }))
    const answer = await answerWith(question, { ...club, role }, ask)
    expect(ids(answer)).toEqual([id])
    expect(ask).not.toHaveBeenCalled()
  })
})

describe('acting as club', () => {
  test('a coach in his club view asks the server with as=club, others without it', async () => {
    const ask = vi.fn(async () => ({ status: 'none' as const }))
    await answerWith('xyzzy plugh', { ...club, as: 'club' }, ask)
    await answerWith('xyzzy plugh', club, ask)
    expect(ask.mock.calls).toEqual([
      ['xyzzy plugh', 'dashboard', 'club'],
      ['xyzzy plugh', 'dashboard'],
    ])
  })
})

describe.each([coach, club])('Web notifications for $role', (context) => {
  test.each([
    'Cum dau asistentului acces la notificari?',
    'Cum acord acces unui asistent la notificări în browser?',
    'Cum permit unui asistent să citească notificările în browser?',
    'Cum dau voie asistentului să vadă notificările în browser?',
    'Cum opresc accesul la notificări fără să deconectez asistentul?',
    'Cum opresc accesul asistentului la notificari?',
    'Cum retrag accesul unui asistent la notificări?',
    'Cum retrag accesul asistentului la notificări în browser?',
    'Cum permit unui asistent să citească notificările?',
    'Ce înseamnă Acces oprit lângă asistent?',
  ])('%s opens the active profile with the service off', async (question) => {
    const ask = vi.fn().mockResolvedValue({ status: 'unavailable' })
    const answer = await answerWith(question, context, ask)
    const portal = context.role.toLowerCase()
    expect(answer).toMatchObject({
      kind: 'guide',
      guide: {
        id: portal + '.assistant-inbox-access',
        destination: { path: '/' + portal + '/profile' },
      },
    })
    expect(ask).not.toHaveBeenCalled()
  })

  test.each([
    ['Cum deconectez un asistent?', 'assistant-disconnect'],
    ['Cum retrag accesul unui asistent la cont?', 'assistant-disconnect'],
    ['Cum revoc accesul asistentului la contul meu?', 'assistant-disconnect'],
    ['Cum retrag accesul asistentului la notificările din cont?', 'assistant-inbox-access'],
    ['Cum deconectez complet asistentul din browser?', 'assistant-disconnect'],
    ['Cum elimin un asistent conectat?', 'assistant-disconnect'],
    ['Cum opresc alertele în browser?', 'browser-alerts'],
    ['Cum citesc notificările?', 'notifications'],
    ['Unde văd notificările?', 'notifications'],
    ['Unde găsesc lista de notificări?', 'notifications'],
    ['Ce înseamnă clopoțelul?', 'notifications'],
    ['Cum marchez o notificare ca citită?', 'notifications'],
    ['Cum marchez toate notificările ca citite?', 'notifications'],
    ['Cum marchez toate notificările ca citite în browser?', 'notifications'],
    ['În browser cum marchez o notificare ca citită?', 'notifications'],
    ['Cum citesc notificările în browser?', 'notifications'],
    ['Unde văd istoricul notificărilor în browser?', 'notifications'],
    ['Cum văd toate notificările în browser?', 'notifications'],
    ['Unde găsesc lista notificărilor în browser?', 'notifications'],
    ['Unde văd setările de notificare în browser?', 'browser-alerts'],
    ['Cum opresc toate notificările în browser?', 'browser-alerts'],
    ['Cum opresc alertele din browser?', 'browser-alerts'],
    ['Marchează toate ca citite', 'notifications'],
    ['Cum activez alertele în browser?', 'browser-alerts'],
    ['Cum dezactivez notificările?', 'browser-alerts'],
    ['Serviciul de alerte este oprit, mai văd istoricul?', 'browser-alerts'],
    ['Cum marchez prezența la o ședință?', 'attendance-mark'],
    ['Cum marchez un copil absent?', 'attendance-mark'],
  ])('%s works with the service off', async (question, key) => {
    const ask = vi.fn().mockResolvedValue({ status: 'unavailable' })
    const answer = await answerWith(question, context, ask)
    expect(ids(answer)).toEqual([context.role.toLowerCase() + '.' + key])
    expect(ask).not.toHaveBeenCalled()
  })

  test.each([
    'Cum opresc accesul asistentului la notificări?',
    'Cum dau asistentului acces la notificări?',
    'Cum retrag accesul asistentului la notificări în browser?',
  ])('%s never opens the personal inbox or browser settings', async (question) => {
    const ask = vi.fn().mockResolvedValue({ status: 'unavailable' })
    const answer = await answerWith(question, context, ask)
    const portal = context.role.toLowerCase()
    expect(ids(answer)).not.toContain(portal + '.browser-alerts')
    expect(ids(answer)).not.toContain(portal + '.notifications')
    expect(ask).not.toHaveBeenCalled()
  })

  test('browser guides stay off native', () => {
    expect(visibleGuides(context.role, 'native').some((g) => g.category === 'Notificări')).toBe(false)
  })
})

describe.each([coach, club])('Notification words in other questions for $role', (context) => {
  const portal = context.role.toLowerCase()
  const on = (platform: 'web' | 'native') => ({ ...context, platform })
  const off = () => vi.fn().mockResolvedValue({ status: 'unavailable' })

  describe.each(['web', 'native'] as const)('on %s', (platform) => {
    test.each([
      'Cum dau o notificare părinților?',
      'Cum alertez părinții?',
      'Cum programăm o notificare pentru cursanți?',
      'Cum se face o notificare pentru părinți?',
      'Cum pot alerta părinții?',
      'Cum se notifică părinții?',
      'Aș vrea să notific sportivii că s-a schimbat ora',
      'Cum dau de știre printr-o notificare tuturor membrilor?',
      'Vreau o notificare către toată lumea',
      'Unde scriu o notificare pentru părinți?',
      'Se poate trimite o notificare la grupa de marți?',
      'Cum le spun părinților printr-o alertă că plouă?',
      'Cum trimit părinților o notificare despre adeverința medicală?',
      'Cum anunț printr-o notificare părinții că trebuie fișa medicală?',
    ])('%s opens the announcement guide', async (question) => {
      const ask = off()
      expect(ids(await answerWith(question, on(platform), ask))).toEqual([
        portal + '.announcement-new',
      ])
      expect(ask).not.toHaveBeenCalled()
    })

    test.each([
      ['Cum trec prezența dintr-o notificare?', 'attendance-mark'],
      ['Cum notez prezența direct din notificare?', 'attendance-mark'],
      ['Cum conectez Stripe?', 'card-payments'],
      ['Cum trimit un anunț cu notificare?', 'announcement-new'],
      ['Asistentul nu a venit la curs, cum îl trec absent?', 'attendance-mark'],
    ])('%s opens %s', async (question, key) => {
      expect(ids(await answerWith(question, on(platform), off()))).toEqual([portal + '.' + key])
    })

    test.each([
      'Cum adaug o alertă medicală la copil?',
      'Unde văd alertele medicale ale copiilor?',
      'De ce nu au primit părinții notificarea?',
      'Cum activez notificările pentru părinți?',
      'Văd părinții notificările mele?',
      'Cum opresc notificările primite de părinți?',
      'Cum alertez antrenorii?',
      'Cum fac o notificare?',
      'Cum elimin asistentul din echipa clubului?',
      'Cum elimin un asistent din echipa taberei?',
      'Cum scot asistentul de antrenor de la curs?',
      'Cum scot un asistent de la curs?',
      'Cum șterg un asistent din tabără?',
      'Cum trimit o notificare unui asistent?',
      'Cum las asistentul să trimită notificări părinților?',
      'Cum conectez un asistent AI?',
      'Cum șterg o notificare trimisă părinților?',
    ])('%s goes to the server and suggests no guide without it', async (question) => {
      const ask = off()
      const answer = await answerWith(question, on(platform), ask)
      expect(ask).toHaveBeenCalledOnce()
      expect(answer.kind).toBe('choices')
      expect(ids(answer)).toEqual([])
    })
  })

  test.each([
    ['Cum activez alertele când părinții plătesc?', 'browser-alerts'],
    ['Cum opresc notificările când părinții anulează?', 'browser-alerts'],
    ['Cum opresc notificările de la curs?', 'browser-alerts'],
    ['Pot primi o alertă pe telefon?', 'browser-alerts'],
    ['Cum scap de alertele de la tabără?', 'browser-alerts'],
    ['Cum deschid tabăra dintr-o notificare?', 'notifications'],
    ['Cum fac să nu mai primesc notificări?', 'browser-alerts'],
    ['Vreau să primesc notificare când un părinte înscrie copilul', 'notifications'],
    ['Cum deschid notificarea despre părinții care au plătit?', 'notifications'],
    ['Cum fac să văd notificările de la părinți?', 'notifications'],
    ['Cum modific notificările pentru un curs?', 'notifications'],
    ['Cum marchez notificarea despre plată ca citită?', 'notifications'],
    ['Cum deconectez asistentul din contul de antrenor?', 'assistant-disconnect'],
    ['Cum scot asistentul AI de la contul clubului?', 'assistant-disconnect'],
    ['Cum conectez asistentul la notificări?', 'assistant-inbox-access'],
    ['Ce notificări vede asistentul?', 'assistant-inbox-access'],
    ['Cum dau asistentului voie să vadă notificările de la curs?', 'assistant-inbox-access'],
  ])('%s opens %s on web and no wrong guide on the phone', async (question, key) => {
    expect(ids(await answerWith(question, on('web'), off()))).toEqual([portal + '.' + key])
    const ask = off()
    const phone = await answerWith(question, on('native'), ask)
    expect(ask).toHaveBeenCalledOnce()
    expect(phone.kind).toBe('choices')
    expect(ids(phone)).toEqual([])
  })

  test('a payment marked as read asks which one is meant, only where both exist', async () => {
    const question = 'Cum marchez plata ca citită?'
    expect(ids(await answerWith(question, on('web'), off()))).toEqual([
      portal + '.cash-confirm',
      portal + '.notifications',
    ])
    expect(ids(await answerWith(question, on('native'), off())).length).not.toBe(1)
  })

  test('the server answer is used when the local rules are unsure', async () => {
    const guideId = portal + '.announcement-new'
    const ask = vi.fn().mockResolvedValue({ status: 'match', guideId })
    expect(ids(await answerWith('Cum fac o notificare?', on('web'), ask))).toEqual([guideId])
  })
})
