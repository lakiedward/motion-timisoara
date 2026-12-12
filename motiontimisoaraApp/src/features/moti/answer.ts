import { askMoti } from '@/api/moti'
import {
  allowedGuide,
  visibleGuides,
  type MotiGuide,
  type MotiPlatform,
  type MotiRole,
  type MotiScreen,
} from '../../../../supabase/functions/_shared/moti/catalog'
import {
  looksSensitive,
  MOTI_QUESTION_MAX,
} from '../../../../supabase/functions/_shared/moti/privacy'
import { matchLocally } from './match'

export interface MotiContext {
  role: MotiRole
  platform: MotiPlatform
  screen: MotiScreen
}

export type ChoiceReason = 'unsure' | 'vague' | 'category'

export type MotiAnswer =
  | { kind: 'guide'; guide: MotiGuide }
  | { kind: 'choices'; guides: MotiGuide[]; reason: ChoiceReason }
  | { kind: 'none' }
  | { kind: 'sensitive' }

function fallback(local: ReturnType<typeof matchLocally>, reason: ChoiceReason): MotiAnswer {
  if (local.kind === 'match') return { kind: 'guide', guide: local.guide }
  if (local.kind === 'candidates') return { kind: 'choices', guides: local.guides, reason }
  return { kind: 'none' }
}

export async function answerQuestion(text: string, context: MotiContext): Promise<MotiAnswer> {
  const question = text.trim().slice(0, MOTI_QUESTION_MAX)
  if (!question) return { kind: 'none' }
  if (looksSensitive(question)) return { kind: 'sensitive' }
  const guides = visibleGuides(context.role, context.platform)
  const local = matchLocally(question, guides)
  if (local.kind === 'match') return { kind: 'guide', guide: local.guide }
  const reply = await askMoti(question, context.screen)
  if (reply.status === 'sensitive') return { kind: 'sensitive' }
  if (reply.status === 'match' && reply.guideId) {
    const guide = allowedGuide(reply.guideId, context.role, context.platform)
    if (guide) return { kind: 'guide', guide }
  }
  if (reply.status === 'none') return { kind: 'none' }
  return fallback(local, reply.status === 'clarify' ? 'vague' : 'unsure')
}
