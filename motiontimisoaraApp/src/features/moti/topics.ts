import type { MotiGuide } from '../../../../supabase/functions/_shared/moti/catalog'
import type { MotiAnswer } from './answer'
import { normalize } from './match'
import { notificationTopic } from './notification-topic'

function notice(text: string): MotiAnswer {
  return { kind: 'notice', text }
}

function asksToChangeSessionPrice(question: string): boolean {
  const session =
    /\b(pe|la|pentru) (o |fiecare )?(sedint\w*|intalnir\w*|antrenament\w*|lecti\w*)\b|\bcand (vin|vine|particip\w*) la (antrenament\w*|sedint\w*|lecti\w*)\b/
  const edit = /\b(schimb\w*|modific\w*|ajustez|stabilesc|setez|maresc|micsorez|cresc|scad|reduc)\b/
  const paymentAmount = /\bcat (se )?plat(es[ct]\w*|it\w*)\b/
  const chargeAmount = /\bcer(e|em)? (o |un |alte? )?(valoar\w*|sum[ae]\w*|pret\w*|tarif\w*)\b/
  const anotherTask =
    /\b(cash|numerar\w*|incas\w*|confirm\w*|am primit|am incasat|anunt\w*|poze|fotograf\w*|imagin\w*|galerie|curs nou|grupa noua)\b/
  return (
    session.test(question) &&
    !anotherTask.test(question) &&
    ((edit.test(question) && paymentAmount.test(question)) || chargeAmount.test(question))
  )
}

export function coachInviteShare(
  text: string,
  guides: readonly MotiGuide[],
): MotiAnswer | undefined {
  const guide = guides.find((g) => g.id === 'club.coach-add')
  if (!guide) return undefined
  const q = normalize(text)
  if (!/\b(link\w*|invitati\w*)\b/.test(q)) return undefined
  const coach = /\bantrenor\w*\b/.test(q)
  const invitation = /\binvitati\w*\b/.test(q)
  const other =
    /\b(curs\w*|activitat\w*|tab[ae]r\w*|concurs\w*|anunt\w*|parint\w*|famili\w*|copi[il]\w*|oferta\w*|inscri\w*|plat\w*|locati\w*|program\w*|orar\w*|poz\w*)\b/.test(
      q,
    )
  return coach || (invitation && !other) ? { kind: 'guide', guide } : undefined
}

export function resolveTopic(text: string, guides: readonly MotiGuide[]): MotiAnswer | undefined {
  const q = normalize(text)
  const find = (key: string) => guides.find((g) => g.id.endsWith('.' + key))
  function open(key: string): MotiAnswer {
    const guide = find(key)
    return guide ? { kind: 'guide', guide } : { kind: 'none' }
  }
  function clarify(...keys: string[]) {
    return {
      kind: 'choices',
      reason: 'vague',
      guides: keys.flatMap((key) => find(key) ?? []),
    } as const
  }

  if (
    /\b(alt(ui)? club|altor cluburi|club(ul)? (altcuiva|vecin)|alte cluburi)\b/.test(q) &&
    /\b(dat(e|ele)|acces|informatii\w*|profil\w*|inscri\w*|lista|membri\w*)\b/.test(q)
  ) {
    return notice(
      'Moti nu poate afișa datele private ale altui club. Poți consulta doar informațiile pe care clubul le-a publicat sau la care ai acces.',
    )
  }
  if (
    /\b(apel\w* video|video ?(apel|call|conferint)\w*|conferint\w* video|sun\w* (pe |cu )?video)\b/.test(
      q,
    )
  ) {
    return notice('Motion nu oferă apeluri video în aplicație.')
  }
  const assistant = /\b(asistent\w*|mcp)\b/.test(q)
  const teamAssistant =
    assistant &&
    /\b(echip\w*|tab[ae]r\w*|curs\w*|grup\w*|antrenor\w*)\b/.test(q) &&
    /\b(elimin\w*|sterg\w*|scot|retrag\w*|deconect\w*)\b/.test(q) &&
    !/\b(ai|mcp|conectat\w*|notificar\w*)\b/.test(q)
  const unsupportedAssistantTask =
    assistant &&
    (/\b(conectez|conectam|conectare\w*|conecta)\b/.test(q) ||
      (/\b(trimit\w*|expediez|scriu|(dau|fac) o (notificare|alerta))\b/.test(q) &&
        /\b(notificar\w*|alert(a|e))\b/.test(q) &&
        !/\b(parint\w*|famili\w*|cursant\w*)\b/.test(q)))
  if (teamAssistant || unsupportedAssistantTask) return { kind: 'none' }
  const revokeAccountAccess =
    /\b(retrag\w*|revoc\w*|opresc)\b/.test(q) && /\bacces(ul)?\b/.test(q) && /\bla cont(ul)?\b/.test(q)
  if (
    assistant &&
    (revokeAccountAccess ||
      /\b(deconect\w*|(?:elimin\w*|sterg\w*|scot) (?:un |acest )?asistent\w*)\b/.test(q)) &&
    !/\b(fara|nu|notificar\w*|alert[ae]\w*)\b/.test(q)
  )
    return open('assistant-disconnect')
  if (
    assistant &&
    /\b(notificar\w*|acces (oprit|permis)|asistenti conectati)\b/.test(q) &&
    !/\b(prezent\w*|absent\w*|sms|whatsapp)\b/.test(q) &&
    (!/\bbrowser\w*\b/.test(q) || /\b(acces\w*|permi\w*|autoriz\w*|dau voie)\b/.test(q))
  )
    return open('assistant-inbox-access')
  const notification = notificationTopic(q)
  if (notification === 'payment-read') return clarify('cash-confirm', 'notifications')
  if (notification === 'none') return { kind: 'none' }
  if (notification && find(notification)) return open(notification)
  if (/\b(factur\w*|document\w* fiscal\w*)\b/.test(q)) {
    const family =
      /\b(famil\w*|parint\w*|copi[il]\w*|curs\w*|grup\w*|sedint\w*|lecti\w*|client\w*|participant\w*|tabar\w*)\b/.test(
        q,
      )
    if (family)
      return notice(
        'Motion nu are un buton pentru emiterea facturii către familie. Folosește sistemul de facturare al organizatorului. Confirmarea încasării nu emite o factură.',
      )
    if (/\b(motion|platform\w*|plan\w*|contului)\b/.test(q)) return open('plan')
    return notice(
      'Te referi la o factură pentru o familie sau la una de la Motion? Precizează pentru cine este factura.',
    )
  }

  if (
    find('feedback') &&
    ((/\b(parer\w*|recenzi\w*|feedback\w*|review\w*|rating\w*)\b/.test(q) &&
      /\b(parint\w*|famili\w*|tab[ae]r\w*|curs\w*|ofert\w*|vad|vede\w*|citesc|gasesc|ascun\w*|afis\w*|noi|primit\w*|primesc)\b/.test(
        q,
      ) &&
      !/\b(las|dau|trimit|scriu|ofer)\b/.test(q)) ||
      /\bce (zic|spun|cred) (parintii|familiile)\b/.test(q)) &&
    !/\b(stripe|cont\w*|aplicati\w*|motion|echip\w*|anunt\w*|prezent\w*|pret\w*|tarif\w*|copil\w*)\b/.test(
      q,
    )
  )
    return open('feedback')
  if (
    /\b(respin\w*|retras\w*|retrimi\w*|reverific\w*)\b/.test(q) &&
    /\b(club\w*|aprobar\w*|verificar\w*|motiv\w*)\b/.test(q) &&
    !/\b(plat\w*|card\w*|stripe|inscri\w*|cerer\w*|parint\w*|copi[il]\w*|antrenor\w*|invitati\w*|curs\w*|ofert\w*)\b/.test(
      q,
    ) &&
    (find('club-rejected') || find('own-club'))
  )
    return open(find('club-rejected') ? 'club-rejected' : 'own-club')
  if (
    find('own-club') &&
    (/\bclub\w* propri\w*\b/.test(q) ||
      /\b(fac|creez|deschid|infiintez|pornesc)\w* (si )?(un |o )?(cont (de |pentru )?)?club(ul)?\b/.test(
        q,
      ) ||
      (/\b(comut\w*|trec\w*|schimb\w*)\b/.test(q) &&
        /\b(intre|panou\w*)\b/.test(q) &&
        /\bantrenor\b/.test(q) &&
        /\bclub\b/.test(q)))
  )
    return open('own-club')
  if (
    find('coach-view') &&
    (/\b(panou\w* (de )?antrenor|(revin|inapoi|comut\w*) (la|pe) antrenor)\b/.test(q) ||
      (/\b(comut\w*|trec\w*|schimb\w*)\b/.test(q) &&
        /\bintre\b/.test(q) &&
        /\bantrenor\b/.test(q) &&
        /\bclub\w*\b/.test(q)))
  )
    return open('coach-view')
  if (
    /\bcoleg\w*\b/.test(q) &&
    /\b(acces\w*|intr[aeu]\w*|cont(ul|uri)?|cod\w*|invit\w*|adaug\w*)\b/.test(q)
  ) {
    if (!find('coach-add'))
      return notice(
        'Pentru acces ca antrenor, cere clubului să îi creeze colegului un cont sau să îi dea un cod de invitație.',
      )
    return /\b(antren\w*|preda|invit\w*|cod\w*)\b/.test(q)
      ? open('coach-add')
      : clarify('coach-add')
  }
  if (
    /\b(poz[ae]\w*|fotografi\w*|imagin\w*)\b/.test(q) &&
    !/\b(profil\w*|logo\w*|copert\w*|tabar\w*|concurs\w*|activitat\w*|cod\w*)\b/.test(q)
  ) {
    if (/\b(curs\w*|antrenament\w*|sedint\w*|intalnir\w*|lecti\w*)\b/.test(q))
      return open('course-gallery')
    return clarify('course-gallery', 'profile')
  }

  if (
    /\b(tuturor|parintilor|familiilor)\b/.test(q) &&
    /\b(scriu|vestea|anunt\w*|informez)\b/.test(q)
  )
    return open('announcement-new')
  if (
    /\b(lista|listele)\b/.test(q) &&
    !/\b(curs\w*|tab\w*|excursi\w*|cantonament\w*|concurs\w*|antrenor\w*|plat\w*|cash|numerar|incas\w*|coleg\w*|locati\w*|activitat\w*)\b/.test(
      q,
    )
  )
    return clarify('enrollments-where', 'camp-participants')
  if (
    /\b(sincroniz\w*|automat\w*)\b/.test(q) &&
    /\b(calendar\w*|transport\w*|autocar\w*)\b/.test(q)
  )
    return { kind: 'none' }
  if (
    /\bgrup(a|e|ele|ei)\b/.test(q) &&
    /\b(pred\w*|cree\w*|noua)\b/.test(q) &&
    !/\b(tarif\w*|pret\w*|abonament\w*|pachet\w*)\b/.test(q)
  )
    return open('course-new')

  if (
    find('camp-rules') &&
    /\b(tab[ae]r\w*|cantonament\w*)\b/.test(q) &&
    (/\bregulament\w*\b/.test(q) || (/\btext\w*\b/.test(q) && /\bfisier\w*\b/.test(q)))
  )
    return open('camp-rules')
  const deposit = /\b(avans(ul|ului|uri|urile)?|trans[ae](le|lor)?)\b/.test(q)
  const balance =
    (/\b(rest(ul)?|sold(ul)?)\b/.test(q) &&
      /\b(confirm\w*|achit\w*|plat\w*|tab[ae]r\w*|cash|avans\w*|incas\w*)\b/.test(q)) ||
    /\b(confirm\w*|incasez|primit) (si )?diferenta\b/.test(q)
  if (find('camp-deposit') && (deposit || balance)) {
    if (
      balance ||
      /\b(confirm\w*|primit|incasez|incasat\w*|achitat\w*|inregistr\w*|ramas|bifez)\b/.test(q)
    )
      return open('camp-installments')
    return open('camp-deposit')
  }

  const excursion = /\b(excursi\w*|iesir\w*)\b/.test(q)
  if (
    (excursion || /\bcantonament\w*\b/.test(q)) &&
    !/\b(cash|numerar|incas\w*|plat\w*)\b/.test(q)
  ) {
    if (/^cantonament\w*$/.test(q)) return clarify('camp-new', 'camp-participants')
    if (/\b(sterg\w*|anulez)\b/.test(q))
      return excursion ? clarify('activity-hide', 'camp-delete') : open('camp-delete')
    const multiDay = /\b(zile|nopti|weekend|cantonament\w*)\b/.test(q)
    if (
      multiDay &&
      /\b(vin|vine|participanti\w*|inscrisi\w*|lista|prezenti|cine|inscrier\w*)\b/.test(q)
    )
      return open('camp-participants')
    if (multiDay) return open('camp-new')
    if (/\b(zi|sambata|duminica|azi|maine)\b/.test(q)) return open('activity-new')
    return { ...clarify('activity-new', 'camp-new'), reason: 'duration' }
  }
  if (
    (/\b(cash|numerar\w*|in mana|pe loc|fizic)\b/.test(q) &&
      /\b(plat\w*|achit\w*|incas\w*|primi\w*|iau|bani\w*|sum[ae]\w*|confirm\w*|bifez)\b/.test(q)) ||
    /\bsum\w* primite la (intalnir|sedint)\w*/.test(q)
  )
    return open('cash-confirm')
  if (
    /\b(unde|cum)\b/.test(q) &&
    /\b(intra|ajung) banii\b/.test(q) &&
    !/\b(card\w*|stripe|online)\b/.test(q)
  )
    return clarify('cash-confirm', 'card-payments')

  if (/\binscri\w*\b/.test(q) && /\blecti\w*\b/.test(q)) return open('enrollments-where')
  if (/\babsent\w*\b/.test(q)) return open('attendance-mark')
  if (/\b(abonament\w*|pachet\w*)\b/.test(q) && /\b(grup\w*|sedint\w*|curs\w*|lecti\w*)\b/.test(q))
    return open('course-packages')
  if (
    !/\b(tab[ae]r\w*|concurs\w*|activitat\w*|abonament\w*|pachet\w*|motion|platform\w*)\b/.test(q)
  ) {
    if (asksToChangeSessionPrice(q)) return open('course-edit')
    const rate = /\b(tarif\w*|pret\w*|suma|costul|cer mai (mult|putin))\b/.test(q)
    if (rate && /\b(saptaman\w*|lunar\w*)\b/.test(q))
      return { ...clarify('course-edit', 'course-packages'), reason: 'rate' }
    if (rate && /\b(intalnir\w*|sedint\w*|lecti\w*|curs\w*|grup\w*)\b/.test(q))
      return open('course-edit')
    if (/\btarif\w*\b/.test(q))
      return { ...clarify('course-edit', 'course-packages'), reason: 'rate' }
  }
}
