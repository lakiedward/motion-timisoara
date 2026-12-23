import { askMoti, type MotiReply } from '@/api/moti'
import {
  allowedGuide,
  missingCapability,
  visibleGuides,
  type MotiMissingCapability,
  type MotiGuide,
  type MotiPlatform,
  type MotiRole,
  type MotiScreen,
} from '../../../../supabase/functions/_shared/moti/catalog'
import {
  looksSensitive,
  MOTI_QUESTION_MAX,
} from '../../../../supabase/functions/_shared/moti/privacy'
import { matchLocally, type LocalMatch } from './match'
import { asksAttendance, taskBesideNotification } from './notification-context'
import { guidesOnSubject } from './notification-topic'
import { coachInviteShare, resolveTopic } from './topics'

export interface MotiContext {
  role: MotiRole
  platform: MotiPlatform
  screen: MotiScreen
  as?: 'club'
}

export type ChoiceReason = 'unsure' | 'vague' | 'category' | 'rate' | 'duration'

export type MotiAnswer =
  | { kind: 'guide'; guide: MotiGuide }
  | { kind: 'choices'; guides: MotiGuide[]; reason: ChoiceReason }
  | { kind: 'none'; missing?: MotiMissingCapability }
  | { kind: 'sensitive'; source: 'local' | 'server' }
  | { kind: 'notice'; text: string }

function fallback(local: ReturnType<typeof matchLocally>, reason: ChoiceReason): MotiAnswer {
  if (local.kind === 'match') return { kind: 'guide', guide: local.guide }
  if (local.kind === 'candidates') return { kind: 'choices', guides: local.guides, reason }
  return { kind: 'choices', guides: [], reason }
}

type Local = { answer: MotiAnswer } | { hints: LocalMatch }

const NO_HINTS: Local = { hints: { kind: 'none' } }

function found(local: LocalMatch): Local {
  return local.kind === 'match'
    ? { answer: { kind: 'guide', guide: local.guide } }
    : { hints: local }
}

function taskAnswer(question: string, guides: readonly MotiGuide[]): Local | undefined {
  const task = taskBesideNotification(question)
  if (!task) return undefined
  const others = guidesOnSubject('', guides)
  let hints = NO_HINTS
  for (const text of task.texts) {
    const topic = resolveTopic(text, others, false)
    if (topic && topic !== 'server' && topic.kind !== 'none') return { answer: topic }
    const local = found(matchLocally(text, others))
    if ('answer' in local) return local
    const attendance = others.find((guide) => guide.id.endsWith('.attendance-mark'))
    if (attendance && asksAttendance(text)) return { answer: { kind: 'guide', guide: attendance } }
    if (hints === NO_HINTS && local.hints.kind === 'candidates') hints = local
  }
  if (task.unclear === 'server') return hints
  return task.unclear === 'candidates' && hints !== NO_HINTS ? hints : undefined
}

function localAnswer(question: string, guides: readonly MotiGuide[]): Local {
  const topic = resolveTopic(question, guides)
  if (topic === 'server') return NO_HINTS
  if (topic) return { answer: topic }
  return found(matchLocally(question, guidesOnSubject(question, guides)))
}

type Ask = (question: string, screen: MotiScreen, as?: 'club') => Promise<MotiReply>

export async function answerWith(
  text: string,
  context: MotiContext,
  ask: Ask,
): Promise<MotiAnswer> {
  const question = text.trim().slice(0, MOTI_QUESTION_MAX)
  if (!question) return { kind: 'none' }
  if (looksSensitive(question)) return { kind: 'sensitive', source: 'local' }
  const guides = visibleGuides(context.role, context.platform)
  const capability = missingCapability(question)
  if (capability) {
    const invite = capability.id === 'export' ? undefined : coachInviteShare(question, guides)
    return invite ?? { kind: 'none', missing: capability }
  }
  const result = taskAnswer(question, guides) ?? localAnswer(question, guides)
  if ('answer' in result) return result.answer
  const local = result.hints
  const reply = context.as
    ? await ask(question, context.screen, context.as)
    : await ask(question, context.screen)
  if (reply.status === 'sensitive') return { kind: 'sensitive', source: 'server' }
  if (reply.status === 'match' && reply.guideId) {
    const guide = allowedGuide(reply.guideId, context.role, context.platform)
    if (guide) return { kind: 'guide', guide }
  }
  if (reply.status === 'none') return { kind: 'none' }
  if (reply.status === 'clarify' && local.kind === 'none') {
    return { kind: 'choices', guides: [], reason: 'vague' }
  }
  return fallback(local, reply.status === 'clarify' ? 'vague' : 'unsure')
}

export function answerLocally(text: string, context: MotiContext): Promise<MotiAnswer> {
  return answerWith(text, context, () => Promise.resolve({ status: 'unavailable' }))
}

export function answerQuestion(text: string, context: MotiContext): Promise<MotiAnswer> {
  return answerWith(text, context, askMoti)
}
