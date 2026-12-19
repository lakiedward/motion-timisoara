import type { MotiGuide } from '../../../../supabase/functions/_shared/moti/catalog'
import { normalize } from './match'

type Route =
  | { open: 'announcement-new' | 'notifications' | 'browser-alerts' }
  | 'payment-read'
  | 'server'
  | 'local'

const NOUN =
  /\b(notificar\w*|clopotel\w*|alert(a|e|ei|ele|elor)|marche(z|aza) (pe )?toate ca citite)\b/
const ONE_TO_WRITE = /\b(notificare|notificarea|notificari|alerta|alerte)\b/
const EXISTING_ONES = /\b(notificarea|notificarile|notificarilor|clopotel\w*)\b/
const NOTIFY =
  /\b(alertez|alertam|notific|notificam|anunt|anuntam)\b|\b(pot|poti|putem|se|sa|voi|vom) (ii |le |i )?(alerta|alerteaza|notifica|anunta)\b/
const PEOPLE =
  /\b(parinti\w*|familii\w*|cursanti\w*|elevi\w*|copiii|copiilor|participanti\w*|sportivi\w*|membri\w*|clienti\w*|toata lumea|tuturor|grup\w*)\b/
const TO_PEOPLE =
  /\b(parintilor|familiilor|cursantilor|elevilor|copiilor|participantilor|inscrisilor|sportivilor|membrilor|clientilor|tuturor)\b|\b(pentru|catre|la) (toti |toate |toata )?(parinti\w*|familii\w*|cursanti\w*|elevi\w*|copii\w*|participanti\w*|sportivi\w*|membri\w*|clienti\w*|lumea)\b/
const TO_GROUP = /\b(grupei|grupelor)\b|\b(pentru|catre|la) (o |un |toata )?(grup\w*|curs\w*)\b/
const PEOPLE_RECEIVE =
  /\b(parintii|familiile|cursantii|elevii|copiii|participantii|sportivii|membrii)( \w+){0,3} (prim\w+|vad|vada)\b|\bprimite de (catre )?(parinti|familii|cursanti|elevi|copii|participanti|sportivi|membri)\b|\b(prim\w+|vad) (si |toti )?(parintii|familiile|cursantii|elevii|copiii|participantii|sportivii|membrii)\b/
const SEND = /\b(trimit\w*|expedi\w*|public|publicam|public[ae])\b/
const STAFF = /\b(antrenor\w*|coleg\w*|asistent\w*|mcp)\b/
const SETTINGS =
  /\b(activ(ez|am|a|area|eaza)|dezactiv\w*|opr(esc|im|i|it|ite|ita|easca|irea)|porn\w*|setari\w*|setez|configur\w*|permis\w*|blochez|nu mai (vreau|primesc|primi))\b/
const READING =
  /\b(vad|vada|vedea|vede|citesc|citi|gasesc|gasi|deschid|deschide|istoric\w*|list[ae]\w*|necitit\w*|clopotel\w*|vizualiz\w*|consult\w*)\b/
const RECEIVING = /\b(primesc|primit|primi|primeasca|vin|ajung)\b/
const AS_READ = /\bca (si )?(ne)?citit[ae]\b/
const HEALTH_ALERT = /\balert\w* (medical\w*|de (alergi|sanatat|boal)\w*)\b/
export function routeNotification(question: string): Route {
  const q = question.replace(/\bde la\b/g, 'dela')
  const noun = NOUN.test(q)
  if (!noun && AS_READ.test(q) && /\bplat[ai]\w*\b/.test(q)) return 'payment-read'
  const notify = /\b(alert|notific)\w*\b/.test(q) && NOTIFY.test(q.replace(/\bun anunt\b/g, ' '))
  if ((!noun && !notify) || /\b(sms|whatsapp|telegram|messenger|email)\b/.test(q)) return 'local'

  if (
    /\btrimis[ae]?\b|\b(sterg|anulez|retrag|modific|corectez|editez) (o )?(notificare|notificarea|alerta)\b/.test(
      q,
    ) &&
    TO_PEOPLE.test(q)
  )
    return 'server'
  const sends = SEND.test(q)
  const about = SETTINGS.test(q) || READING.test(q) || RECEIVING.test(q)
  if (!STAFF.test(q) && !/\bautomat\w*\b/.test(q)) {
    if (notify && PEOPLE.test(q) && !PEOPLE_RECEIVE.test(q)) return { open: 'announcement-new' }
    if (
      ONE_TO_WRITE.test(q) &&
      (TO_PEOPLE.test(q) || TO_GROUP.test(q)) &&
      (sends || (!about && !HEALTH_ALERT.test(q)))
    )
      return { open: 'announcement-new' }
  }
  if (STAFF.test(q) && /\b(asistent\w*|mcp)\b/.test(q)) return 'server'
  if (HEALTH_ALERT.test(q) || notify || TO_PEOPLE.test(q) || PEOPLE_RECEIVE.test(q)) return 'server'
  if (AS_READ.test(q)) return { open: 'notifications' }
  if (/\banunt\w*\b/.test(q) && !about) return 'local'
  if (sends) return 'server'
  if (SETTINGS.test(q)) return { open: 'browser-alerts' }
  if (/\balert(a|e|ei|ele|elor)\b/.test(q))
    return about || /\balertel(e|or)\b/.test(q) ? { open: 'browser-alerts' } : 'server'
  if (about || EXISTING_ONES.test(q)) return { open: 'notifications' }
  if (/\b(browser\w*|push)\b/.test(q)) return { open: 'browser-alerts' }
  return /^(unde (e|sunt) )?notificari$/.test(q) ? { open: 'notifications' } : 'server'
}

type AssistantRoute = 'assistant-disconnect' | 'assistant-inbox-access' | 'server' | 'local'

export function routeAssistant(question: string): AssistantRoute {
  const q = question.replace(/\bde la\b/g, 'dela')
  if (!/\b(asistent\w*|mcp)\b/.test(q)) return 'local'
  const inbox = /\bnotificar\w*\b/.test(q)
  const ai = /\b(ai|mcp|conectat\w*|cont(ul|ului)?)\b/.test(q)
  const team =
    /\bechip\w*\b/.test(q) ||
    /\basistent\w* (de antrenor|antrenor|(din|dela|al|pentru) (o |un )?(tab[ae]r|curs|grup)\w*)|\bantrenor\w* asistent\w*/.test(
      q,
    )
  if (team && !ai && !inbox)
    return /\b(scot|scoatem|elimin\w*|sterg\w*|retrag\w*|afara)\b/.test(q) ? 'server' : 'local'
  const leaves = /\b(deconect\w*|(elimin\w*|sterg\w*|scot) (un |acest )?asistent\w*)\b/.test(q)
  const revokesAccount =
    /\b(retrag\w*|revoc\w*|opresc)\b/.test(q) &&
    /\bacces(ul)?\b/.test(q) &&
    /\b(la|din) cont(ul)?\b/.test(q)
  if ((leaves || revokesAccount) && !/\b(fara|nu|notificar\w*|alert[ae]\w*)\b/.test(q))
    return 'assistant-disconnect'
  if (/\b(prezent\w*|absent\w*|sms|whatsapp)\b/.test(q)) return 'local'
  if (/\b(acces (oprit|permis)|asistenti conectati)\b/.test(q)) return 'assistant-inbox-access'
  const grant = /\b(acces\w*|permi\w*|autoriz\w*|voie|retrag\w*|revoc\w*)\b/.test(q)
  if (inbox && !/\b(trimit\w*|expedi\w*)\b/.test(q)) {
    if (grant) return 'assistant-inbox-access'
    if (
      !/\bbrowser\w*\b/.test(q) &&
      /\b(conect\w*|opr(esc|i)|blochez|vad\w*|vede\w*|cite\w*|citi|primesc|primeasca|la notificari\w*)\b/.test(
        q,
      )
    )
      return 'assistant-inbox-access'
  }
  if (inbox && grant && /\bacces\w*\b/.test(q)) return 'assistant-inbox-access'
  return inbox || /\b(conectez|conectam|conecta|conectarea)\b/.test(q) ? 'server' : 'local'
}

export function guidesOnSubject(text: string, guides: readonly MotiGuide[]): MotiGuide[] {
  const notification = NOUN.test(normalize(text))
  return guides.filter(
    ({ id }) =>
      !/\.assistant-/.test(id) && (notification || !/\.(notifications|browser-alerts)$/.test(id)),
  )
}
