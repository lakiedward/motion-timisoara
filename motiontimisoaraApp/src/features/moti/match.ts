import type { MotiGuide } from '../../../../supabase/functions/_shared/moti/catalog'

const STOP_WORDS = new Set(
  [
    'a ai al ale am as asta au ca care ce cu cum de din e este eu fac face fi i il',
    'imi in iti la le lui ma mea meu mi mai nu o pe pentru pot pun sa se si sunt un',
    'una unde unei unui vreau vad cand cat acum aici dau trebuie poate mele mei',
    'noastre nostru clubul clubului copii copiii copil copilul copilului copiilor',
    'parinti parintii parintilor parintele site',
  ]
    .join(' ')
    .split(' '),
)

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[şș]/g, 's')
    .replace(/[ţț]/g, 't')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function stem(word: string): string {
  return word.length > 4 ? word.slice(0, 4) : word
}

export function tokens(text: string): string[] {
  return normalize(text)
    .split(' ')
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word))
    .map(stem)
}

function overlap(question: string[], candidate: string[]): number {
  if (candidate.length === 0) return 0
  const words = new Set(question)
  const hits = candidate.filter((word) => words.has(word)).length
  return hits / Math.max(candidate.length, 2) + hits * 0.1
}

export function scoreGuide(question: string[], guide: MotiGuide): number {
  const sources = [guide.title, ...guide.phrases].map(tokens)
  return Math.max(...sources.map((source) => overlap(question, source)))
}

const vocabularies = new WeakMap<MotiGuide, Set<string>>()

function vocabulary(guide: MotiGuide): Set<string> {
  let words = vocabularies.get(guide)
  if (!words) {
    words = new Set([guide.title, ...guide.phrases].flatMap(tokens))
    vocabularies.set(guide, words)
  }
  return words
}

function distinctive(question: string[], guide: MotiGuide, guides: readonly MotiGuide[]) {
  const own = vocabulary(guide)
  const shared = [...new Set(question.filter((word) => own.has(word)))]
  if (shared.length >= 2) return true
  return (
    shared.length === 1 &&
    question.length >= 2 &&
    guides.filter((other) => vocabulary(other).has(shared[0])).length === 1
  )
}

export type LocalMatch =
  | { kind: 'match'; guide: MotiGuide }
  | { kind: 'candidates'; guides: MotiGuide[] }
  | { kind: 'none' }

// Common verbs and adjectives may rank relevant guides but cannot establish a subject.
const GENERIC = new Set(
  tokens(
    'adaug nou noua creez schimb modific arat pun aleg organizez facut intru introduce direct gasesc lista verific vara iarna munte motion aplicatie fost respins retras retrimit feedback parere recenzie review rating',
  ),
)

const CONFIDENT = 0.6
const MARGIN = 0.2
const CANDIDATE = 0.3

export function matchLocally(text: string, guides: readonly MotiGuide[]): LocalMatch {
  const question = [...new Set(tokens(text))]
  if (question.length === 0) return { kind: 'none' }
  const ranked = guides
    .map((guide) => ({ guide, score: scoreGuide(question, guide) }))
    .filter(
      ({ guide, score }) =>
        score >= CANDIDATE &&
        question.some((word) => !GENERIC.has(word) && vocabulary(guide).has(word)),
    )
    .sort((a, b) => b.score - a.score)
  if (ranked.length === 0) return { kind: 'none' }
  const [best, second] = ranked
  if (
    best.score >= CONFIDENT &&
    (!second || best.score - second.score >= MARGIN) &&
    distinctive(question, best.guide, guides)
  ) {
    return { kind: 'match', guide: best.guide }
  }
  return { kind: 'candidates', guides: ranked.slice(0, 3).map((item) => item.guide) }
}
