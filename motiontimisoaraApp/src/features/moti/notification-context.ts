import { normalize } from './match'

export interface TaskBesideNotification {
  texts: string[]
  unclear: 'server' | 'candidates' | 'notification'
}

const MENTION =
  /\b(?:(?:o|un|niste|vreo|nicio) )?(?:notificar\w*|clopotel\w*|alert(?:a|e|ei|ele|elor|ez|am|ati|eaza)|notific(?:a|am|ati)?|(?:anunt|anuntam|anunta) (?:pe )?(?:toti |toate )?(?:parintii|familiile|cursantii|elevii|copiii|participantii|sportivii|membrii|grupa))\b/
const SOURCE = /\b(?:direct )?din(?:tr o)? (?:notificar(?:e|ea|i|ile)|clopotel(?:ul)?)\b/
const REQUEST = /\b(cum|unde|pot|putem|vreau|vrem|as vrea|cat|ce|care|trebuie)\b/
const OWN_ACTION =
  /\b(sterg|schimb|mut|pun|fac|adaug|trec|confirm|ascund|scot|modific|las|inscriu|public|(?!platez)\w{3,}ez)\b/
const BOUNDARY =
  /\b(?:fara|ca sa|si|iar|dar|apoi|cu|cand|daca|dupa ce|inainte sa|(?:li )?se (?:mai )?trimit\w*|(?:vor )?prim(?:esc|i))\b|\|/g
const SENDING =
  /\b(trimit\w*|transmit\w*|spun|zic|anunt|dau|dam|fac|pun|scriu|public\w*|emit|lansez|programez|se|sa|prim\w+|afla|activ(?:ez|am)|dezactivez|opresc|vad|citesc|deschid)\b/
const MESSAGE_TO_PARENTS =
  /^.*\b(trimit\w*|transmit\w*|dau|spun|scriu|zic)\b.*\b(parintilor|familiilor|cursantilor|sportivilor|membrilor|tuturor)\b/
const ABOUT = /\b(despre|ca|cu|stie|stiu|afla|scrie|spun|spune|privind)$/
const ABOUT_NOTIFICATION =
  /\b(o|le) (mai )?(vad|gasesc|citesc|deschid|regasesc|sterg|opresc|dezactivez|ascund)\b|\ble (mai )?(activez|pornesc|marchez(?! ca (incas|plat|achit)))\b|\b(de|la|cu) ele\b|\bca (ne)?citit[ae]\b/
const NOTHING_SPECIFIC =
  /^(cum|unde|ce|ce pot|ce sa|pot)( (sa )?(fac|face|procedez|rezolv|verific|repar))?$/
const MONEY_OR_PRESENCE = /\b(prezent\w*|absent\w*|plat[ai]\w*|incas\w*|cash|numerar|inscri\w*)\b/
const NOT_RECEIVED = /\bnu( (imi|mi|ne))?( mai)? (prim\w+|vin|apar|ajung)\b/

function besideQuestion(before: string, after: string): TaskBesideNotification | undefined {
  const asks = /\b(cum|unde|ce (?:pot|sa|fac)|pot|vreau|trebuie|cat|de ce)\b/g
  for (const match of after.matchAll(asks)) {
    const lead = after.slice(0, match.index).trim()
    if (ABOUT.test(lead)) continue
    const task = after.slice(match.index).replace(/\|/g, ' ').trim()
    if (REQUEST.test(before) && !(/(\||\bsi|\biar|\bapoi)$/.test(lead) && OWN_ACTION.test(task)))
      return undefined
    if (MENTION.test(task) || ABOUT_NOTIFICATION.test(task)) return undefined
    const subject = lead.replace(/^(de la|de|despre|ca|cu|pentru) /, '').replace(/\|/g, ' ')
    const specific = !NOTHING_SPECIFIC.test(task) && !NOT_RECEIVED.test(before)
    return {
      texts: [task, task + ' ' + subject, task + ' ' + before.replace(/\|/g, ' ')],
      unclear: specific ? 'server' : 'notification',
    }
  }
  return undefined
}

function besideStatement(before: string, after: string): TaskBesideNotification | undefined {
  for (const match of [...before.matchAll(BOUNDARY)].reverse()) {
    const head = before.slice(0, match.index).replace(/\|/g, ' ').trim()
    const tail = before.slice(match.index + match[0].length).trim()
    const link = match[0]
    if (!head || REQUEST.test(tail)) continue
    if (!(/\b(cum|unde|pot|vreau|as vrea|trebuie|cat|de ce)\b/.test(head) || OWN_ACTION.test(head)))
      continue
    if (
      (link === 'si' || link === '|') &&
      !SENDING.test(tail) &&
      !/^(alert|notific(?!ar)|anunt)/.test(after)
    )
      continue
    if (link === 'daca' && OWN_ACTION.test(tail)) continue
    const message = link !== 'fara' && MESSAGE_TO_PARENTS.exec(head)
    if (message) return { texts: [message[0]], unclear: 'notification' }
    return { texts: [head], unclear: link === 'fara' ? 'server' : 'candidates' }
  }
  return undefined
}

function afterMention(before: string, after: string): TaskBesideNotification | undefined {
  const joined = /\b(?:si|apoi|iar)(?: (?:le|o|ii|imi))? ((?:\w+).*)$/.exec(after)
  if (joined && new RegExp('^' + OWN_ACTION.source).test(joined[1]))
    return { texts: [joined[1]], unclear: 'notification' }
  const condition = /\b(?:daca|cand) (.*)$/.exec(after)
  const isSent =
    /\b(se trimit\w*|prim\w+ (si )?(parintii|familiile)|parintii( vor)? prim\w+)\b/.test(before)
  if (condition && isSent && !/\b(cum|unde|vreau)\b/.test(before) && OWN_ACTION.test(condition[1]))
    return { texts: [condition[1]], unclear: 'notification' }
  return undefined
}

export function taskBesideNotification(text: string): TaskBesideNotification | undefined {
  const q = text
    .split(/[,.;:!?\n]+/)
    .map(normalize)
    .filter(Boolean)
    .join(' | ')
  if (/\b(asistent\w*|mcp|sms|whatsapp|telegram|messenger|email)\b/.test(q)) return undefined
  const withoutSource = q.replace(SOURCE, ' ')
  if (withoutSource !== q && !MENTION.test(withoutSource)) {
    const task = withoutSource.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim()
    return { texts: [task], unclear: MONEY_OR_PRESENCE.test(task) ? 'candidates' : 'notification' }
  }
  const mention = MENTION.exec(q)
  if (!mention || /\balert\w* (medical|de (alergi|sanatat|boal))/.test(q)) return undefined
  const before = q.slice(0, mention.index).trim()
  const after = q.slice(mention.index + mention[0].length).trim()
  return (
    besideQuestion(before, after) ??
    besideStatement(before, mention[0] + ' ' + after) ??
    afterMention(before, after)
  )
}

export function asksAttendance(text: string): boolean {
  const q = normalize(text)
  return /\b(prezent\w*|absent\w*)\b/.test(q) && !/\b(cod\w*|qr|scan\w*)\b/.test(q)
}
