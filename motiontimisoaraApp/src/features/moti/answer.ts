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
import { matchLocally, normalize } from './match'
import { guidesOnSubject, withoutNotificationSource } from './notification-topic'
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

function matchOnSubject(question: string, guides: readonly MotiGuide[]) {
  const q = withoutNotificationSource(normalize(question))
  return matchLocally(q, guidesOnSubject(q, guides))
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
  const topic = resolveTopic(question, guides)
  if (topic && topic !== 'server') return topic
  const local = topic ? ({ kind: 'none' } as const) : matchOnSubject(question, guides)
  if (local.kind === 'match') return { kind: 'guide', guide: local.guide }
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

export function answerQuestion(text: string, context: MotiContext): Promise<MotiAnswer> {
  return answerWith(text, context, askMoti)
}
