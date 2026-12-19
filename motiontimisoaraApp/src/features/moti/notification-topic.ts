type NotificationTopic =
  | 'announcement-new'
  | 'notifications'
  | 'browser-alerts'
  | 'payment-read'
  | 'none'

const notificationNoun =
  /\b(notificar\w*|clopotel\w*|alert(a|e|ei|ele|elor)|marche(?:z|aza) (?:pe )?toate ca citite)\b/
const alertVerb = /\b(alertez\w*|alertam|notific|notificam)\b/
const otherChannel = /\b(sms|whatsapp|telegram|messenger|email)\b/
const sending =
  /\b(dau|dam|fac|facem|scriu|scriem|public\w*|trimit\w*|expediez|postez|programez|anunt|anuntam|pun|creez|alertez|alertam|notific|notificam)\b/
const audience =
  /\b(parint\w*|famili\w*|cursant\w*|copi[il]\w*|elev\w*|participant\w*|inscrisi\w*|client\w*|tuturor|grup\w*)\b/
const ownNotifications =
  /\b(vad\w*|primesc|citesc|citeste|gasesc|deschid|istoric\w*|setari\w*|activez|dezactivez|opresc|pornesc|configurez|acces\w*|permit\w*|voie|ca citit[ae])\b/
const otherTask =
  /\b(marche\w*|confirm\w*|bifez|fac|adaug\w*|pun|schimb\w*|modific\w*|creez|anulez|inscriu)\b/
const otherSubject =
  /\b(prezent\w*|absent\w*|plat[ai]\w*|incasar\w*|cash|numerar|curs\w*|tab[ae]r\w*|activitat\w*|concurs\w*)\b/
const health = /\b(medical\w*|alergi\w*|sanatat\w*|boal\w*|boli|medicament\w*)\b/
const othersReceive =
  /\b(parintii|parintilor|pentru parinti|familiile|familiilor|cursantii|cursantilor)\b/
const receiving = /\b(prim(esc|it|easca)|activ\w*|dezactiv\w*|opresc|pornesc)\b/
const settings =
  /\b(activez|activare\w*|dezactiv\w*|opr\w*|porn\w*|setari\w*|configur\w*|push|permis\w*|alert(a|e|ei|ele|elor)|nu mai (vreau|primesc))\b/
const history = /\b(istoric\w*|list[ae]\w*|vad|vizualiz\w*|consult\w*|gasesc|deschid|necitit\w*)\b/

export function notificationTopic(q: string): NotificationTopic | undefined {
  const noun = notificationNoun.test(q)
  if (!noun && /\bmarche\w*\b/.test(q) && /\bca citit[ae]\b/.test(q) && /\bplat[ai]\w*\b/.test(q))
    return 'payment-read'
  if ((!noun && !alertVerb.test(q)) || otherChannel.test(q)) return undefined
  if (health.test(q)) return 'none'
  if (sending.test(q) && audience.test(q) && !ownNotifications.test(q)) return 'announcement-new'
  if (!noun || alertVerb.test(q) || /\b(trimit\w*|expediez|anunt\w*)\b/.test(q)) return undefined
  if (othersReceive.test(q) && receiving.test(q) && !/\bde la\b/.test(q)) return 'none'
  if (otherTask.test(q) && otherSubject.test(q) && !ownNotifications.test(q)) return undefined
  if (/\b(asistent\w*|mcp)\b/.test(q)) return 'none'
  if (/\b(ca citit[ae]|citesc|citeste|marche\w*)\b/.test(q)) return 'notifications'
  if (settings.test(q)) return 'browser-alerts'
  if (history.test(q)) return 'notifications'
  return /\bbrowser\w*\b/.test(q) ? 'browser-alerts' : 'notifications'
}
