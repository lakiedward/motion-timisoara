import { describe, expect, test, vi } from 'vitest'

import { visibleGuides } from '../../../../supabase/functions/_shared/moti/catalog'
import { answerWith, type MotiAnswer } from './answer'

const roles = ['COACH', 'CLUB'] as const
const platforms = ['web', 'native'] as const

function ids(answer: MotiAnswer) {
  if (answer.kind === 'guide') return [answer.guide.id]
  return answer.kind === 'choices' ? answer.guides.map((guide) => guide.id) : []
}

const contexts: [string, (question: string) => string][] = [
  ['received first', (q) => `Am primit o notificare, ${q}?`],
  ['received without punctuation', (q) => `am primit o notificare ${q}`],
  ['received from a parent', (q) => `Am o notificare de la un părinte, ${q}?`],
  ['already read', (q) => `Am citit notificarea. ${q}?`],
  ['when it arrives', (q) => `${q} când vine notificarea?`],
  ['when it arrives, first', (q) => `Când îmi vine notificarea ${q}?`],
  ['after receiving', (q) => `${q} după ce primesc o alertă?`],
  ['from the notification', (q) => `${q} direct din notificare?`],
  ['without one', (q) => `${q} fără notificare către părinți?`],
  ['without sending one', (q) => `${q} fără să trimit o notificare părinților?`],
  ['parents must not get one', (q) => `${q}, dar să nu primească părinții notificare?`],
  ['and send one', (q) => `${q} și trimit notificare părinților?`],
  ['and tell parents', (q) => `${q} și anunț părinții?`],
  ['with one', (q) => `${q} cu notificare la părinți?`],
  ['so that parents get one', (q) => `${q} ca să primească părinții o notificare?`],
  ['is one sent', (q) => `${q} și se trimite automat notificare?`],
]

describe.each(roles)('a task with a notification around it, %s', (role) => {
  describe.each(platforms)('on %s', (platform) => {
    const context = { role, platform, screen: 'dashboard' } as const
    const answer = (question: string) =>
      answerWith(question, context, vi.fn().mockResolvedValue({ status: 'unavailable' }))

    test.each(contexts)('%s keeps the guide of every task', async (_, wrap) => {
      const changed: string[] = []
      const tasks = visibleGuides(role, platform).filter(
        ({ id }) => !/notifications|browser-alerts|assistant-/.test(id),
      )
      for (const guide of tasks) {
        const task = guide.title.replace(/\?$/, '').replace(/^./, (first) => first.toLowerCase())
        const expected = ids(await answer(task))
        const received = ids(await answer(wrap(task)))
        if (expected.length === 1 && received.join() !== expected.join())
          changed.push(wrap(task) + ' → ' + received.join())
      }
      expect(tasks.length).toBeGreaterThan(20)
      expect(changed).toEqual([])
    })

    test.each([
      ['Am primit o notificare de plată cash, cum o confirm?', 'cash-confirm'],
      ['Cum confirm plata cash când îmi vine notificarea?', 'cash-confirm'],
      ['Am primit alertă că s-a plătit cash la curs, unde confirm?', 'cash-confirm'],
      ['A venit o alertă: plată cash de confirmat. Unde intru?', 'cash-confirm'],
      ['Cum confirm plata cash fără notificare la părinți?', 'cash-confirm'],
      ['Am primit notificare că începe ședința, cum fac prezența?', 'attendance-mark'],
      ['Pot face prezența din clopoțel?', 'attendance-mark'],
      ['Cum șterg un curs fără notificare către părinți?', 'offer-hide'],
      ['Dacă șterg cursul, se trimite notificare părinților?', 'offer-hide'],
      ['Primesc părinții notificare când șterg un curs?', 'offer-hide'],
      ['Cum creez un curs fără să trimit notificare părinților?', 'course-new'],
      ['Cum schimb ora cursului și trimit notificare părinților?', 'course-edit'],
      ['Schimb prețul cursului, primesc părinții notificare?', 'course-edit'],
      ['Vreau să șterg tabăra și să anunț părinții cu o notificare', 'camp-delete'],
      ['Cum șterg concursul și le spun părinților printr-o notificare?', 'competition-delete'],
      ['Cum fac un pachet de ședințe și îl anunț părinților prin notificare?', 'course-packages'],
      ['Am deschis notificarea cu plata cash. Cum o marchez ca încasată?', 'cash-confirm'],
      ['Am notificări de plată cash, cum le marchez ca încasate?', 'cash-confirm'],
      ['Cum trimit părinților o notificare despre plata cash?', 'announcement-new'],
      ['Cum trimit părinților o notificare despre cum se plătește cash?', 'announcement-new'],
      ['Cum trimit o notificare părinților când schimb ora cursului?', 'announcement-new'],
      ['Vreau să trimit o notificare părinților că am schimbat ora cursului', 'announcement-new'],
      ['Dacă anulez antrenamentul, cum anunț părinții printr-o notificare?', 'announcement-new'],
    ])('%s opens %s', async (question, key) => {
      expect(ids(await answer(question))).toEqual([role.toLowerCase() + '.' + key])
    })
  })

  test.each([
    ['Am primit o notificare, unde o găsesc?', 'notifications'],
    ['Am plătit cash, cum văd notificarea?', 'notifications'],
    ['Am multe notificări necitite, cum le marchez?', 'notifications'],
    ['Nu primesc alerte la plăți cash, cum le activez?', 'browser-alerts'],
    ['Nu am alerte la înscrieri, cum le pornesc?', 'browser-alerts'],
    ['Unde văd notificarea că s-a plătit cash?', 'notifications'],
    ['Cum marchez ca citită notificarea de plată cash?', 'notifications'],
    ['Cum activez alertele când părinții plătesc cash?', 'browser-alerts'],
    ['Cum opresc notificările despre înscrieri la tabără?', 'browser-alerts'],
  ])('%s is still about notifications', async (question, key) => {
    const answer = await answerWith(
      question,
      { role, platform: 'web', screen: 'dashboard' },
      vi.fn().mockResolvedValue({ status: 'unavailable' }),
    )
    expect(ids(answer)).toEqual([role.toLowerCase() + '.' + key])
  })
})

test('a club still finds how to add an assistant coach', async () => {
  const answer = await answerWith(
    'Cum adaug un antrenor asistent?',
    { role: 'CLUB', platform: 'web', screen: 'dashboard' },
    vi.fn().mockResolvedValue({ status: 'unavailable' }),
  )
  expect(ids(answer)).toEqual(['club.coach-add'])
})
